import fs from 'node:fs/promises'
import path from 'node:path'
import allureReporter from '@wdio/allure-reporter'

const BASELINE_DIR = path.join(process.cwd(), 'baselines')
const DEFAULT_THRESHOLD = 20 // 20% regression threshold

// ─── Types ───────────────────────────────────────────────────────────────────
// Metric groups are `type` aliases (not interfaces) so they are assignable to MetricTree.

/** A single measured value. null/undefined means "not captured". */
export type MetricValue = number | null | undefined

/** Arbitrarily nested metric groups, as walked by compareMetrics(). */
export type MetricTree = { [key: string]: MetricValue | MetricTree }

export type CoreWebVitals = { FCP?: MetricValue; TTFB?: MetricValue; LCP?: MetricValue; CLS?: MetricValue }
export type NetworkSummary = { totalRequests?: MetricValue; totalTransferSize?: MetricValue; averageDuration?: MetricValue }
export type TimingMetrics = { domContentLoaded?: MetricValue; firstContentfulPaint?: MetricValue; actionDuration?: MetricValue }
export type ApiMetrics = { totalApiCalls?: MetricValue; totalApiDuration?: MetricValue }

/** Raw metrics object passed in by tests. Only the groups below are persisted. */
export interface RawMetrics {
    coreWebVitals?: CoreWebVitals
    networkSummary?: NetworkSummary
    timing?: TimingMetrics
    apiMetrics?: ApiMetrics
    [key: string]: unknown
}

/** The subset of RawMetrics stored in / compared against a baseline file. */
export type KeyMetrics = {
    coreWebVitals?: CoreWebVitals
    network?: NetworkSummary
    timing?: TimingMetrics
    api?: ApiMetrics
}

export interface BaselineFile {
    testName: string
    createdAt: string
    updatedAt: string
    metrics: KeyMetrics
}

export interface BaselineInfo {
    file: string
    testName: string
    createdAt: string
    updatedAt: string
}

/** Row for a metric present in both baseline and current run. */
export interface DeltaRow {
    metric: string
    baseline: number
    current: number
    delta: number
    deltaPercent: number
    status: 'PASS' | 'WARN' | 'FAIL' | 'IMPROVED'
    threshold: number
}

/** Row for a metric that exists now but not in the baseline. */
export interface NewMetricRow {
    metric: string
    baseline: 'N/A'
    current: number
    delta: 'N/A'
    deltaPercent: 'N/A'
    status: 'NEW'
    threshold: number
}

/** Row for a metric that was in the baseline but is missing now. */
export interface MissingMetricRow {
    metric: string
    baseline: number
    current: 'N/A'
    delta: 'N/A'
    deltaPercent: 'N/A'
    status: 'MISSING'
    threshold: number
}

export type ComparisonRow = DeltaRow | NewMetricRow | MissingMetricRow

export interface ComparisonSummary {
    total: number
    passed: number
    failed: number
    warnings: number
    improved: number
    new: number
    missing: number
    overallStatus: 'PASS' | 'WARNING' | 'REGRESSION'
}

/** Returned by compare() when a baseline was created/updated instead of compared. */
export interface NewBaselineResult {
    hasBaseline: false
    isNewBaseline: true
    message: string
    metrics: KeyMetrics
}

/** Returned by compare() when current metrics were compared to an existing baseline. */
export interface ComparedResult {
    hasBaseline: true
    isNewBaseline: false
    baselineDate: string
    comparison: ComparisonRow[]
    summary: ComparisonSummary
}

export type CompareResult = NewBaselineResult | ComparedResult

function isMetricTree(value: unknown): value is MetricTree {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Performance Baseline Utility
 * Stores, loads, and compares performance metrics against baselines
 */
class PerformanceBaseline {
    baselines: Record<string, BaselineFile>
    thresholds: Record<string, number>

    constructor() {
        this.baselines = {}
        this.thresholds = {
            // Core Web Vitals thresholds (percentage allowed regression)
            FCP: 15,
            TTFB: 15,
            LCP: 20,
            CLS: 50, // CLS is a score, allow more variance

            // Network metrics
            totalRequests: 25,
            totalTransferSize: 30,
            averageDuration: 20,

            // Timing metrics
            domContentLoaded: 20,
            firstContentfulPaint: 15,
            actionDuration: 25,

            // Default for any other metric
            default: DEFAULT_THRESHOLD
        }
    }

    /**
     * Get baseline file path for a specific test
     * @param testName - Name of the test/scenario
     * @returns Full path to baseline file
     */
    getBaselineFilePath(testName: string): string {
        const sanitizedName = testName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase()
        return path.join(BASELINE_DIR, `${sanitizedName}.json`)
    }

    /**
     * Ensure baseline directory exists
     */
    async ensureBaselineDir(): Promise<void> {
        try {
            await fs.mkdir(BASELINE_DIR, { recursive: true })
        } catch {
            // Directory might already exist
        }
    }

    /**
     * Load baseline for a specific test
     * @param testName - Name of the test/scenario
     * @returns Baseline data or null if not found
     */
    async loadBaseline(testName: string): Promise<BaselineFile | null> {
        try {
            const filePath = this.getBaselineFilePath(testName)
            const data = await fs.readFile(filePath, 'utf-8')
            const baseline = JSON.parse(data) as BaselineFile
            this.baselines[testName] = baseline
            return baseline
        } catch {
            console.log(`[Baseline] No baseline found for "${testName}" - will create new baseline`)
            return null
        }
    }

    /**
     * Save baseline for a specific test
     * @param testName - Name of the test/scenario
     * @param metrics - Performance metrics to save
     */
    async saveBaseline(testName: string, metrics: RawMetrics): Promise<BaselineFile> {
        await this.ensureBaselineDir()

        const baseline: BaselineFile = {
            testName,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            metrics: this.extractKeyMetrics(metrics)
        }

        const filePath = this.getBaselineFilePath(testName)
        await fs.writeFile(filePath, JSON.stringify(baseline, null, 2))

        console.log(`[Baseline] Saved baseline for "${testName}" to ${filePath}`)
        this.baselines[testName] = baseline

        return baseline
    }

    /**
     * Extract key metrics from raw performance data
     * @param metrics - Raw metrics object
     * @returns Extracted key metrics
     */
    extractKeyMetrics(metrics: RawMetrics): KeyMetrics {
        const extracted: KeyMetrics = {}

        // Core Web Vitals
        if (metrics.coreWebVitals) {
            extracted.coreWebVitals = {
                FCP: metrics.coreWebVitals.FCP,
                TTFB: metrics.coreWebVitals.TTFB,
                LCP: metrics.coreWebVitals.LCP,
                CLS: metrics.coreWebVitals.CLS
            }
        }

        // Network summary
        if (metrics.networkSummary) {
            extracted.network = {
                totalRequests: metrics.networkSummary.totalRequests,
                totalTransferSize: metrics.networkSummary.totalTransferSize,
                averageDuration: metrics.networkSummary.averageDuration
            }
        }

        // Timing metrics
        if (metrics.timing) {
            extracted.timing = {
                domContentLoaded: metrics.timing.domContentLoaded,
                firstContentfulPaint: metrics.timing.firstContentfulPaint,
                actionDuration: metrics.timing.actionDuration
            }
        }

        // API metrics
        if (metrics.apiMetrics) {
            extracted.api = {
                totalApiCalls: metrics.apiMetrics.totalApiCalls,
                totalApiDuration: metrics.apiMetrics.totalApiDuration
            }
        }

        return extracted
    }

    /**
     * Compare current metrics against baseline
     * @param testName - Name of the test/scenario
     * @param currentMetrics - Current performance metrics
     * @returns Comparison results
     */
    async compare(testName: string, currentMetrics: RawMetrics): Promise<CompareResult> {
        const baseline = await this.loadBaseline(testName)
        const isUpdateMode = process.env.UPDATE_BASELINE === 'true'

        // If no baseline exists or update mode, save current as baseline
        if (!baseline || isUpdateMode) {
            await this.saveBaseline(testName, currentMetrics)

            if (isUpdateMode) {
                console.log(`[Baseline] UPDATE_BASELINE=true - Updated baseline for "${testName}"`)
            }

            return {
                hasBaseline: false,
                isNewBaseline: true,
                message: isUpdateMode ? 'Baseline updated' : 'New baseline created',
                metrics: this.extractKeyMetrics(currentMetrics)
            }
        }

        // Compare metrics
        const current = this.extractKeyMetrics(currentMetrics)
        const comparison = this.compareMetrics(baseline.metrics, current)

        return {
            hasBaseline: true,
            isNewBaseline: false,
            baselineDate: baseline.updatedAt,
            comparison,
            summary: this.generateSummary(comparison)
        }
    }

    /**
     * Compare two metric objects recursively
     * @param baseline - Baseline metrics
     * @param current - Current metrics
     * @param prefix - Key prefix for nested objects
     * @returns Comparison results
     */
    compareMetrics(baseline: MetricTree | undefined, current: MetricTree | undefined, prefix = ''): ComparisonRow[] {
        const results: ComparisonRow[] = []

        const allKeys = new Set([
            ...Object.keys(baseline || {}),
            ...Object.keys(current || {})
        ])

        for (const key of allKeys) {
            const fullKey = prefix ? `${prefix}.${key}` : key
            const baseValue = baseline?.[key]
            const currValue = current?.[key]

            // Handle nested objects (on either side, so a group present in only one
            // of the two is reported metric-by-metric instead of as a single object)
            if (isMetricTree(baseValue) || isMetricTree(currValue)) {
                results.push(...this.compareMetrics(
                    isMetricTree(baseValue) ? baseValue : undefined,
                    isMetricTree(currValue) ? currValue : undefined,
                    fullKey
                ))
                continue
            }

            // Skip null/undefined values
            if (baseValue == null && currValue == null) continue

            // Calculate delta
            const result = this.calculateDelta(fullKey, baseValue, currValue)
            if (result) {
                results.push(result)
            }
        }

        return results
    }

    /**
     * Calculate delta between baseline and current value
     * @param key - Metric key
     * @param baseValue - Baseline value
     * @param currValue - Current value
     * @returns Delta result, or null if neither side has a value
     */
    calculateDelta(key: string, baseValue: MetricValue, currValue: MetricValue): ComparisonRow | null {
        // Get threshold for this metric
        const metricName = key.split('.').pop() ?? key
        const threshold = this.thresholds[metricName] || this.thresholds.default

        // Handle missing values
        if (baseValue == null) {
            if (currValue == null) return null

            return {
                metric: key,
                baseline: 'N/A',
                current: currValue,
                delta: 'N/A',
                deltaPercent: 'N/A',
                status: 'NEW',
                threshold
            }
        }

        if (currValue == null) {
            return {
                metric: key,
                baseline: baseValue,
                current: 'N/A',
                delta: 'N/A',
                deltaPercent: 'N/A',
                status: 'MISSING',
                threshold
            }
        }

        // Calculate percentage change
        const delta = currValue - baseValue
        const deltaPercent = baseValue !== 0 ? (delta / baseValue) * 100 : 0

        // Determine status
        let status: DeltaRow['status'] = 'PASS'
        if (deltaPercent > threshold) {
            status = 'FAIL'
        } else if (deltaPercent > threshold * 0.5) {
            status = 'WARN'
        } else if (deltaPercent < -10) {
            status = 'IMPROVED'
        }

        return {
            metric: key,
            baseline: baseValue,
            current: currValue,
            delta,
            deltaPercent,
            status,
            threshold
        }
    }

    /**
     * Generate summary from comparison results
     * @param comparison - Comparison results
     * @returns Summary object
     */
    generateSummary(comparison: ComparisonRow[]): ComparisonSummary {
        const summary: ComparisonSummary = {
            total: comparison.length,
            passed: 0,
            failed: 0,
            warnings: 0,
            improved: 0,
            new: 0,
            missing: 0,
            overallStatus: 'PASS'
        }

        for (const result of comparison) {
            switch (result.status) {
                case 'PASS': summary.passed++; break
                case 'FAIL': summary.failed++; break
                case 'WARN': summary.warnings++; break
                case 'IMPROVED': summary.improved++; break
                case 'NEW': summary.new++; break
                case 'MISSING': summary.missing++; break
            }
        }

        summary.overallStatus = summary.failed > 0 ? 'REGRESSION' :
                                summary.warnings > 0 ? 'WARNING' : 'PASS'

        return summary
    }

    /**
     * Report comparison results to Allure
     * @param comparisonResult - Result from compare()
     */
    reportToAllure(comparisonResult: CompareResult): void {
        if (!comparisonResult.hasBaseline) {
            allureReporter.addStep(`[Baseline] ${comparisonResult.message}`)
            allureReporter.addAttachment(
                'New Baseline Metrics',
                JSON.stringify(comparisonResult.metrics, null, 2),
                'application/json'
            )
            return
        }

        const { comparison, summary, baselineDate } = comparisonResult

        // Add summary step
        const statusIcon = summary.overallStatus === 'PASS' ? '✓' :
                          summary.overallStatus === 'WARNING' ? '⚠' : '✗'

        allureReporter.addStep(
            `[Baseline] Performance comparison: ${statusIcon} ${summary.overallStatus} ` +
            `(${summary.passed} passed, ${summary.failed} failed, ${summary.warnings} warnings, ${summary.improved} improved)`
        )

        // Build comparison table
        const tableRows = comparison.map(r => {
            const statusIcon = r.status === 'PASS' ? '✓' :
                              r.status === 'IMPROVED' ? '↑' :
                              r.status === 'WARN' ? '⚠' :
                              r.status === 'FAIL' ? '✗' : '?'

            const baseDisplay = typeof r.baseline === 'number' ? this.formatValue(r.metric, r.baseline) : r.baseline
            const currDisplay = typeof r.current === 'number' ? this.formatValue(r.metric, r.current) : r.current
            const deltaDisplay = typeof r.deltaPercent === 'number' ?
                `${r.deltaPercent >= 0 ? '+' : ''}${r.deltaPercent.toFixed(1)}%` : r.deltaPercent

            return `| ${r.metric} | ${baseDisplay} | ${currDisplay} | ${deltaDisplay} | ${statusIcon} ${r.status} |`
        }).join('\n')

        const comparisonTable = `
## Performance Baseline Comparison

**Baseline Date:** ${baselineDate}
**Overall Status:** ${statusIcon} ${summary.overallStatus}

| Metric | Baseline | Current | Delta | Status |
|--------|----------|---------|-------|--------|
${tableRows}

### Summary
- ✓ Passed: ${summary.passed}
- ✗ Failed: ${summary.failed}
- ⚠ Warnings: ${summary.warnings}
- ↑ Improved: ${summary.improved}
`

        allureReporter.addAttachment(
            'Baseline Comparison Report',
            comparisonTable,
            'text/markdown'
        )

        // Also attach raw JSON
        allureReporter.addAttachment(
            'Baseline Comparison (JSON)',
            JSON.stringify({ comparison, summary, baselineDate }, null, 2),
            'application/json'
        )

        // Add individual arguments for key failing metrics
        comparison
            .filter((r): r is DeltaRow => r.status === 'FAIL')
            .forEach(r => {
                allureReporter.addArgument(
                    `REGRESSION: ${r.metric}`,
                    `${this.formatValue(r.metric, r.current)} (was ${this.formatValue(r.metric, r.baseline)}, +${r.deltaPercent.toFixed(1)}%)`
                )
            })
    }

    /**
     * Format metric value for display
     * @param metric - Metric name
     * @param value - Value to format
     * @returns Formatted value
     */
    formatValue(metric: string, value: MetricValue): string {
        if (value == null) return 'N/A'

        const metricLower = metric.toLowerCase()

        // Size metrics (bytes)
        if (metricLower.includes('size') || metricLower.includes('body')) {
            return `${(value / 1024).toFixed(2)} KB`
        }

        // CLS is a score
        if (metricLower.includes('cls')) {
            return value.toFixed(4)
        }

        // Count metrics
        if (metricLower.includes('count') || metricLower.includes('requests') || metricLower.includes('calls')) {
            return value.toString()
        }

        // Default: assume milliseconds
        return `${value.toFixed(2)}ms`
    }

    /**
     * Check if any metrics failed threshold
     * @param comparisonResult - Result from compare()
     * @returns True if any metrics failed
     */
    hasRegressions(comparisonResult: CompareResult): boolean {
        return comparisonResult.hasBaseline && comparisonResult.summary.failed > 0
    }

    /**
     * Set custom threshold for a metric
     * @param metric - Metric name
     * @param threshold - Threshold percentage
     */
    setThreshold(metric: string, threshold: number): void {
        this.thresholds[metric] = threshold
    }

    /**
     * Get all baselines info
     * @returns List of baseline info
     */
    async listBaselines(): Promise<BaselineInfo[]> {
        try {
            await this.ensureBaselineDir()
            const files = await fs.readdir(BASELINE_DIR)
            const baselines: BaselineInfo[] = []

            for (const file of files) {
                if (file.endsWith('.json')) {
                    const filePath = path.join(BASELINE_DIR, file)
                    const data = JSON.parse(await fs.readFile(filePath, 'utf-8')) as BaselineFile
                    baselines.push({
                        file,
                        testName: data.testName,
                        createdAt: data.createdAt,
                        updatedAt: data.updatedAt
                    })
                }
            }

            return baselines
        } catch {
            return []
        }
    }
}

// Export singleton instance
const performanceBaseline = new PerformanceBaseline()
export default performanceBaseline
export { PerformanceBaseline }
