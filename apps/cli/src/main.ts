import { parseArgs } from "node:util";
import { buildReport } from "@engineering-health/pr-health";
import type { PrHealthReport } from "@engineering-health/pr-health";
import { githubSource } from "@engineering-health/source-github";
import { publishSlack, renderSlack } from "@engineering-health/reporter-slack";
import { readConfig } from "./config.ts";

function renderConsole(report: PrHealthReport): string {
  const lines = [`PR Health · ${report.generatedAt.slice(0, 10)} UTC`];
  for (const repo of report.repositories) {
    lines.push("", repo.repository,
      `  ${repo.open} open · ${repo.approved} approved · ${repo.awaitingFirstReview} awaiting first review`,
      `  ${repo.changesRequested} changes requested · ${repo.mergeBlocked} merge blocked · ${repo.drafts} drafts · ${repo.stale} stale`);
  }
  if (report.unavailableRepositories.length) {
    lines.push("", `Incomplete data: ${report.unavailableRepositories.join(", ")}`);
  }
  if (report.findings.length) {
    lines.push("", "Needs attention");
    for (const finding of report.findings) {
      lines.push(`- ${finding.item.label}: ${finding.message}. ${finding.suggestedAction}. ${finding.item.url}`);
    }
  } else if (report.repositories.length) {
    lines.push("", "No PRs crossed the configured thresholds in the repositories checked.");
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      config: { type: "string", default: "engineering-health.yml" },
      format: { type: "string", default: "text" },
      send: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log("Usage: pnpm digest [--config path.yml] [--format text|json|slack] [--send]");
    return;
  }
  if (!["text", "json", "slack"].includes(values.format)) {
    throw new Error("--format must be text, json, or slack");
  }
  const config = await readConfig(values.config);
  const token = process.env.GITHUB_TOKEN;
  const webhook = process.env.SLACK_WEBHOOK_URL;
  if (!token) throw new Error("Set GITHUB_TOKEN to a token with read access to the configured repositories");
  if (values.send && !webhook) throw new Error("--send requires SLACK_WEBHOOK_URL");
  const report = await buildReport(githubSource(token), config.repositories, config.thresholds, new Date(),
    (repository, error) => {
      console.error(`${repository}: ${error instanceof Error ? error.message : "Could not read PRs"}`);
    });
  const output = values.format === "json" ? JSON.stringify(report, null, 2)
    : values.format === "slack" ? renderSlack(report)
    : renderConsole(report);
  console.log(output);
  if (webhook && values.send && report.repositories.length) await publishSlack(webhook, report);
  if (report.unavailableRepositories.length) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not generate the digest");
  process.exitCode = 1;
});
