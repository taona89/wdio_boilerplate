import allureReporter from "@wdio/allure-reporter";

export class AllureHelper {
  static addFeature(name: string): void {
    allureReporter.addFeature(name);
  }

  static addStory(name: string): void {
    allureReporter.addStory(name);
  }

  static addStep(name: string, status: "passed" | "failed" | "broken" = "passed"): void {
    allureReporter.addStep(name, {}, status);
  }

  static addAttachment(name: string, content: string, type = "text/plain"): void {
    allureReporter.addAttachment(name, Buffer.from(content), type);
  }

  static addDescription(description: string, type: "html" | "markdown" = "markdown"): void {
    allureReporter.addDescription(description, type);
  }

  static addEnvironmentInfo(key: string, value: string): void {
    allureReporter.addEnvironment(key, value);
  }

  static startStep(name: string): void {
    allureReporter.startStep(name);
  }

  static endStep(status: "passed" | "failed" | "broken" = "passed"): void {
    allureReporter.endStep(status);
  }
}
