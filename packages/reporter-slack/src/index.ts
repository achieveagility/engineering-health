import type { PrHealthReport } from "@engineering-health/pr-health";

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function renderSlack(report: PrHealthReport): string {
  const sections = [`*PR Health · ${report.generatedAt.slice(0, 10)} UTC*`];
  if (report.unavailableRepositories.length) {
    const unavailable = report.unavailableRepositories.slice(0, 5).map(escape).join(", ");
    const remaining = report.unavailableRepositories.length - 5;
    sections.push(`*Incomplete data* · Could not read ${unavailable}${remaining > 0 ? ` and ${remaining} more` : ""}.`);
  }

  const repositories = report.repositories.slice(0, 10).map(repo =>
    `*${escape(repo.repository)}*\n${repo.open} open · ${repo.approved} approved · ${repo.awaitingFirstReview} awaiting first review · ${repo.changesRequested} changes requested · ${repo.mergeBlocked} merge blocked · ${repo.drafts} drafts · ${repo.stale} stale`);
  sections.push(...repositories);
  if (report.repositories.length > repositories.length) {
    sections.push(`_${report.repositories.length - repositories.length} more repositories in the full report._`);
  }

  const findings = report.findings.slice(0, 8).map(finding =>
    `• <${escape(finding.item.url)}|${escape(finding.item.label)}>` +
    ` — ${escape(finding.message)}. ${escape(finding.suggestedAction)}.`);
  if (findings.length) {
    sections.push(`*Needs attention*\n${findings.join("\n")}`);
  } else if (report.repositories.length) {
    sections.push("No PRs crossed the configured thresholds in the repositories checked.");
  }
  if (report.findings.length > findings.length) {
    sections.push(`_${report.findings.length - findings.length} more findings in the full report._`);
  }
  return sections.join("\n\n");
}

export async function publishSlack(webhook: string, report: PrHealthReport, request = fetch): Promise<void> {
  let url: URL;
  try {
    url = new URL(webhook);
  } catch {
    throw new Error("SLACK_WEBHOOK_URL must be a valid Slack incoming webhook");
  }
  if (url.protocol !== "https:" || !["hooks.slack.com", "hooks.slack-gov.com"].includes(url.host) ||
      !url.pathname.startsWith("/services/") || url.username || url.password) {
    throw new Error("SLACK_WEBHOOK_URL must be a valid Slack incoming webhook");
  }
  let response: Response;
  try {
    response = await request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: renderSlack(report), unfurl_links: false, unfurl_media: false }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error("Could not send the Slack digest");
  }
  if (!response.ok) throw new Error(`Slack rejected the digest (HTTP ${response.status})`);
}
