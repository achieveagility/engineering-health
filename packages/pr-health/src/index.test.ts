import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, defaultThresholds } from "./index.ts";
import type { ChangeRequest } from "./index.ts";

test("summarizes every open request, excludes drafts from findings, and flags unreadable repos", async () => {
  const now = new Date("2026-12-03T09:00:00Z");
  const awaiting: ChangeRequest = {
    number: 1, url: "https://github.com/acme/web/pull/1", draft: false,
    review: "review-required", merge: "unknown", readySince: "2026-12-01T09:00:00Z",
    lastProgressAt: "2026-12-01T09:00:00Z", firstReviewPending: true,
  };
  const ancient = "2026-10-01T09:00:00Z";
  const approved: ChangeRequest = {
    ...awaiting, number: 2, review: "approved", merge: "ready", firstReviewPending: false,
    approvedSince: "2026-12-02T09:00:00Z", lastProgressAt: "2026-12-02T09:00:00Z",
  };
  const report = await buildReport({
    async listOpen(repo) {
      if (repo === "acme/private") throw new Error("Access denied");
      if (repo === "acme/empty") return [];
      return [
        awaiting,
        approved,
        { ...approved, number: 3, merge: "blocked" },
        { ...awaiting, number: 4, draft: true, lastProgressAt: ancient },
        { ...awaiting, number: 5, review: "changes-requested", firstReviewPending: false,
          authorResponseSince: ancient, lastProgressAt: ancient },
        { ...awaiting, number: 6, review: "changes-requested", firstReviewPending: false },
      ];
    },
  }, ["acme/web", "acme/private", "acme/empty"], defaultThresholds, now);
  assert.deepEqual(report.repositories[0], {
    repository: "acme/web", open: 6, drafts: 1, approved: 2, awaitingFirstReview: 1,
    changesRequested: 2, mergeBlocked: 1, stale: 1,
  });
  assert.equal(report.repositories[1].open, 0);
  assert.deepEqual(report.unavailableRepositories, ["acme/private"]);
  assert.deepEqual(report.findings.map(f => [f.ruleId, f.item.label]), [
    ["changes-requested", "acme/web#5"],
    ["stale", "acme/web#5"],
    ["awaiting-first-review", "acme/web#1"],
    ["approved-not-merged", "acme/web#2"],
  ]);
});
