import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrHealthReport } from "@engineering-health/pr-health";
import { publishSlack, renderSlack } from "./index.ts";

const report: PrHealthReport = {
  generatedAt: "2026-12-03T09:00:00Z",
  repositories: [{
    repository: "acme/web", open: 13, drafts: 2, approved: 4, awaitingFirstReview: 4,
    changesRequested: 2, mergeBlocked: 1, stale: 1,
  }],
  findings: [{
    ruleId: "awaiting-first-review", item: { label: "acme/web#12", url: "https://github.com/acme/web/pull/12" },
    message: "Awaiting first review for 3 days", suggestedAction: "Complete a review", since: "2026-11-30T09:00:00Z",
  }],
  unavailableRepositories: ["acme/private"],
};

test("posts one digest with linked findings, summary counts and partial data notices", async () => {
  let calls = 0;
  await publishSlack("https://hooks.slack.com/services/fake", report, async (_url, options) => {
    calls++;
    const { text } = JSON.parse(String(options?.body));
    assert.match(text, /13 open · 4 approved/);
    assert.match(text, /<https:\/\/github.com\/acme\/web\/pull\/12\|acme\/web#12>/);
    assert.match(text, /Could not read acme\/private/);
    assert.equal(text, renderSlack(report));
    return new Response("ok");
  });
  assert.equal(calls, 1);
});

test("omits the webhook URL from transport errors", async () => {
  await assert.rejects(publishSlack("https://hooks.slack.com/services/fake-secret", report, async url => {
    throw new Error(String(url));
  }), { message: "Could not send the Slack digest" });
});
