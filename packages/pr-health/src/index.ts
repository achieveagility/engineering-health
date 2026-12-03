import { evaluate } from "@engineering-health/engine";
import type { Finding, Rule } from "@engineering-health/engine";

export interface ChangeRequest {
  number: number;
  url: string;
  draft: boolean;
  review: "approved" | "changes-requested" | "review-required" | "unknown";
  merge: "ready" | "blocked" | "unknown";
  readySince: string;
  lastProgressAt: string;
  firstReviewPending: boolean;
  authorResponseSince?: string;
  approvedSince?: string;
}

export interface ChangeRequestSource {
  listOpen(repository: string): Promise<ChangeRequest[]>;
}

export const defaultThresholds = {
  awaitingFirstReview: 2,
  changesRequested: 3,
  approvedNotMerged: 1,
  stale: 30,
};

export type Thresholds = typeof defaultThresholds;

export interface RepositorySummary {
  repository: string;
  open: number;
  drafts: number;
  approved: number;
  awaitingFirstReview: number;
  changesRequested: number;
  mergeBlocked: number;
  stale: number;
}

export interface PrHealthReport {
  generatedAt: string;
  repositories: RepositorySummary[];
  findings: Finding[];
  unavailableRepositories: string[];
}

const dayInMs = 86_400_000;

function summarize(repository: string, requests: ChangeRequest[], stale: number): RepositorySummary {
  return {
    repository,
    open: requests.length,
    drafts: requests.filter(pr => pr.draft).length,
    approved: requests.filter(pr => !pr.draft && pr.review === "approved").length,
    awaitingFirstReview: requests.filter(pr => !pr.draft && pr.firstReviewPending).length,
    changesRequested: requests.filter(pr => !pr.draft && pr.review === "changes-requested").length,
    mergeBlocked: requests.filter(pr => !pr.draft && pr.review === "approved" && pr.merge === "blocked").length,
    stale,
  };
}

function rulesFor(repository: string, thresholds: Thresholds): Rule<ChangeRequest>[] {
  function after(
    ruleId: string,
    days: number,
    clock: (pr: ChangeRequest) => string | undefined,
    message: string,
    suggestedAction: string,
  ): Rule<ChangeRequest> {
    return {
      evaluate(pr, now) {
        const since = pr.draft ? undefined : clock(pr);
        if (!since) return;
        const elapsed = now.getTime() - Date.parse(since);
        if (!Number.isFinite(elapsed) || elapsed < days * dayInMs) return;
        const age = Math.floor(elapsed / dayInMs);
        return {
          ruleId, since,
          item: { label: `${repository}#${pr.number}`, url: pr.url },
          message: `${message} for ${age} ${age === 1 ? "day" : "days"}`,
          suggestedAction,
        };
      },
    };
  }

  return [
    after("awaiting-first-review", thresholds.awaitingFirstReview,
      pr => pr.firstReviewPending ? pr.readySince : undefined,
      "Awaiting first review", "Assign or complete a review"),
    after("changes-requested", thresholds.changesRequested,
      pr => pr.review === "changes-requested" ? pr.authorResponseSince : undefined,
      "Awaiting an update after changes were requested", "Check in with the author"),
    after("approved-not-merged", thresholds.approvedNotMerged,
      pr => pr.review === "approved" && pr.merge === "ready" ? pr.approvedSince : undefined,
      "Approved and still open", "Check whether this PR can be merged"),
    after("stale", thresholds.stale, pr => pr.lastProgressAt,
      "No code or review progress", "Ask whether to continue or close the PR"),
  ];
}

export async function buildReport(
  source: ChangeRequestSource,
  repositories: readonly string[],
  thresholds: Thresholds,
  now = new Date(),
  onUnavailable?: (repository: string, error: unknown) => void,
): Promise<PrHealthReport> {
  const report: PrHealthReport = {
    generatedAt: now.toISOString(),
    repositories: [],
    findings: [],
    unavailableRepositories: [],
  };
  for (const repository of repositories) {
    let requests: ChangeRequest[];
    try {
      requests = await source.listOpen(repository);
    } catch (error) {
      report.unavailableRepositories.push(repository);
      onUnavailable?.(repository, error);
      continue;
    }
    const findings = evaluate(requests, rulesFor(repository, thresholds), now);
    report.repositories.push(summarize(repository, requests, findings.filter(f => f.ruleId === "stale").length));
    report.findings.push(...findings);
  }
  report.findings.sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
  return report;
}
