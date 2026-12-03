import assert from "node:assert/strict";
import { test } from "node:test";
import { githubSource } from "./index.ts";

test("paginates PRs and suppresses the author clock after the reviewed commit is replaced", async () => {
  const pr = {
    number: 1, url: "https://github.com/acme/web/pull/1", isDraft: false,
    createdAt: "2026-10-01T00:00:00Z", headRefOid: "reviewed",
    reviewDecision: "CHANGES_REQUESTED", mergeStateStatus: "BLOCKED",
    commits: { nodes: [{ commit: { committedDate: "2026-11-01T00:00:00Z" } }] },
    ready: { nodes: [{ createdAt: "2026-11-02T00:00:00Z" }] },
    reopened: { nodes: [] },
    submitted: { nodes: [{ submittedAt: "2026-11-03T00:00:00Z" }] },
    approvals: { nodes: [] },
    requestedChanges: { nodes: [{ submittedAt: "2026-11-03T00:00:00Z", commit: { oid: "reviewed" } }] },
  };
  const cursors: (string | null)[] = [];
  const source = githubSource("test-token", async (url, options) => {
    assert.equal(url, "https://api.github.com/graphql");
    const { variables } = JSON.parse(String(options?.body));
    assert.equal(variables.owner, "acme");
    assert.equal(variables.name, "web");
    cursors.push(variables.cursor);
    const first = variables.cursor === null;
    return Response.json({
      data: { repository: { pullRequests: {
        pageInfo: { hasNextPage: first, endCursor: first ? "next" : null },
        nodes: [first ? pr : { ...pr, number: 2, headRefOid: "updated" }],
      } } },
    });
  });
  const requests = await source.listOpen("acme/web");
  assert.deepEqual(cursors, [null, "next"]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].readySince, "2026-11-02T00:00:00Z");
  assert.equal(requests[0].lastProgressAt, "2026-11-03T00:00:00Z");
  assert.equal(requests[0].firstReviewPending, false);
  assert.equal(requests[0].authorResponseSince, "2026-11-03T00:00:00Z");
  assert.equal(requests[1].authorResponseSince, undefined);
});

test("rejects partial GraphQL pages instead of inventing a repository count", async () => {
  const source = githubSource("test-token", async () => Response.json({
    data: { repository: null }, errors: [{ message: "Could not resolve repository" }],
  }));
  await assert.rejects(source.listOpen("acme/web"), /Could not resolve repository/);
});
