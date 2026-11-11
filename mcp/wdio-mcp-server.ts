/**
 * WebdriverIO MCP Server
 *
 * Exposes browser automation capabilities as MCP tools so AI assistants
 * (e.g. Claude) can drive a browser, inspect pages, and generate test
 * artifacts through the Model Context Protocol.
 *
 * Usage:
 *   npm run mcp:server
 *
 * Then configure your MCP client (Claude Desktop, etc.) to connect to this
 * server via stdio transport.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { remote, type RemoteOptions } from "webdriverio";
import * as fs from "fs";
import * as path from "path";

let wdioClient: WebdriverIO.Browser | null = null;

async function getClient(): Promise<WebdriverIO.Browser> {
  if (!wdioClient) {
    throw new Error(
      "Browser not initialised — call wdio_start_browser first."
    );
  }
  return wdioClient;
}

const server = new Server(
  { name: "wdio-mcp-server", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "wdio_start_browser",
      description:
        "Launch a WebdriverIO browser session. Call this before any other wdio_ tool.",
      inputSchema: {
        type: "object",
        properties: {
          browser: {
            type: "string",
            enum: ["chrome", "firefox"],
            description: "Browser to launch (default: chrome)",
          },
          headless: {
            type: "boolean",
            description: "Run headless (default: true)",
          },
          baseUrl: {
            type: "string",
            description: "Base URL for relative navigation",
          },
        },
      },
    },
    {
      name: "wdio_stop_browser",
      description: "Close the current browser session.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wdio_navigate",
      description: "Navigate to a URL.",
      inputSchema: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string", description: "URL to navigate to" },
        },
      },
    },
    {
      name: "wdio_click",
      description: "Click an element matched by a CSS selector.",
      inputSchema: {
        type: "object",
        required: ["selector"],
        properties: {
          selector: { type: "string", description: "CSS or XPath selector" },
        },
      },
    },
    {
      name: "wdio_type",
      description: "Type text into an input element.",
      inputSchema: {
        type: "object",
        required: ["selector", "text"],
        properties: {
          selector: { type: "string" },
          text: { type: "string", description: "Text to type" },
          clear: {
            type: "boolean",
            description: "Clear field first (default: true)",
          },
        },
      },
    },
    {
      name: "wdio_get_text",
      description: "Get the visible text of an element.",
      inputSchema: {
        type: "object",
        required: ["selector"],
        properties: {
          selector: { type: "string" },
        },
      },
    },
    {
      name: "wdio_get_page_source",
      description: "Return the full HTML source of the current page.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wdio_screenshot",
      description:
        "Take a screenshot and save it to disk. Returns the file path.",
      inputSchema: {
        type: "object",
        properties: {
          filename: {
            type: "string",
            description:
              "Output filename (default: screenshot-<timestamp>.png)",
          },
        },
      },
    },
    {
      name: "wdio_wait_for",
      description: "Wait until an element is displayed.",
      inputSchema: {
        type: "object",
        required: ["selector"],
        properties: {
          selector: { type: "string" },
          timeout: {
            type: "number",
            description: "Timeout in ms (default: 5000)",
          },
        },
      },
    },
    {
      name: "wdio_execute_script",
      description: "Execute arbitrary JavaScript in the browser context.",
      inputSchema: {
        type: "object",
        required: ["script"],
        properties: {
          script: {
            type: "string",
            description: "JS to execute — may return a serialisable value",
          },
        },
      },
    },
    {
      name: "wdio_get_url",
      description: "Return the current page URL.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wdio_get_title",
      description: "Return the current page title.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wdio_select",
      description: "Select an option in a <select> element by visible text.",
      inputSchema: {
        type: "object",
        required: ["selector", "value"],
        properties: {
          selector: { type: "string" },
          value: {
            type: "string",
            description: "Visible text of the option",
          },
        },
      },
    },
    {
      name: "wdio_find_elements",
      description:
        "Return count and text content of all elements matching a selector.",
      inputSchema: {
        type: "object",
        required: ["selector"],
        properties: {
          selector: { type: "string" },
        },
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;

  try {
    switch (name) {
      case "wdio_start_browser": {
        const browserName = (args.browser as string) ?? "chrome";
        const headless = (args.headless as boolean) ?? true;
        const opts: RemoteOptions = {
          capabilities: {
            browserName,
            ...(browserName === "chrome"
              ? {
                  "goog:chromeOptions": {
                    args: headless
                      ? [
                          "--headless",
                          "--disable-gpu",
                          "--no-sandbox",
                          "--disable-dev-shm-usage",
                          "--window-size=1920,1080",
                        ]
                      : [],
                  },
                }
              : {}),
          },
          logLevel: "silent",
          ...(args.baseUrl ? { baseUrl: args.baseUrl as string } : {}),
        };
        wdioClient = await remote(opts);
        return { content: [{ type: "text", text: "Browser started." }] };
      }

      case "wdio_stop_browser": {
        if (wdioClient) {
          await wdioClient.deleteSession();
          wdioClient = null;
        }
        return { content: [{ type: "text", text: "Browser stopped." }] };
      }

      case "wdio_navigate": {
        const client = await getClient();
        await client.url(args.url as string);
        const currentUrl = await client.getUrl();
        return {
          content: [{ type: "text", text: `Navigated to: ${currentUrl}` }],
        };
      }

      case "wdio_click": {
        const client = await getClient();
        const el = await client.$(args.selector as string);
        await el.waitForClickable({ timeout: 5000 });
        await el.click();
        return {
          content: [
            {
              type: "text",
              text: `Clicked element: ${args.selector}`,
            },
          ],
        };
      }

      case "wdio_type": {
        const client = await getClient();
        const el = await client.$(args.selector as string);
        await el.waitForDisplayed({ timeout: 5000 });
        if ((args.clear as boolean) !== false) await el.clearValue();
        await el.setValue(args.text as string);
        return {
          content: [
            {
              type: "text",
              text: `Typed into ${args.selector}`,
            },
          ],
        };
      }

      case "wdio_get_text": {
        const client = await getClient();
        const el = await client.$(args.selector as string);
        await el.waitForDisplayed({ timeout: 5000 });
        const text = await el.getText();
        return { content: [{ type: "text", text }] };
      }

      case "wdio_get_page_source": {
        const client = await getClient();
        const source = await client.getPageSource();
        return {
          content: [{ type: "text", text: source.substring(0, 50000) }],
        };
      }

      case "wdio_screenshot": {
        const client = await getClient();
        const filename =
          (args.filename as string) ??
          `screenshot-${Date.now()}.png`;
        const outputDir = path.join(process.cwd(), "allure-results");
        fs.mkdirSync(outputDir, { recursive: true });
        const filePath = path.join(outputDir, filename);
        await client.saveScreenshot(filePath);
        return {
          content: [
            { type: "text", text: `Screenshot saved to: ${filePath}` },
          ],
        };
      }

      case "wdio_wait_for": {
        const client = await getClient();
        const timeout = (args.timeout as number) ?? 5000;
        const el = await client.$(args.selector as string);
        await el.waitForDisplayed({ timeout });
        return {
          content: [
            { type: "text", text: `Element displayed: ${args.selector}` },
          ],
        };
      }

      case "wdio_execute_script": {
        const client = await getClient();
        const result = await client.execute(args.script as string);
        return {
          content: [
            { type: "text", text: JSON.stringify(result, null, 2) },
          ],
        };
      }

      case "wdio_get_url": {
        const client = await getClient();
        const url = await client.getUrl();
        return { content: [{ type: "text", text: url }] };
      }

      case "wdio_get_title": {
        const client = await getClient();
        const title = await client.getTitle();
        return { content: [{ type: "text", text: title }] };
      }

      case "wdio_select": {
        const client = await getClient();
        const el = await client.$(args.selector as string);
        await el.selectByVisibleText(args.value as string);
        return {
          content: [
            {
              type: "text",
              text: `Selected "${args.value}" in ${args.selector}`,
            },
          ],
        };
      }

      case "wdio_find_elements": {
        const client = await getClient();
        const elements = await client.$$(args.selector as string);
        const texts: string[] = [];
        for (const el of elements) {
          texts.push(await el.getText());
        }
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ count: elements.length, texts }, null, 2),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error: ${message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("WDIO MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
