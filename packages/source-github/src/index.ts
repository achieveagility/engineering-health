import type { ChangeRequest, ChangeRequestSource } from "@engineering-health/pr-health";

const query = `
  query OpenPullRequests($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequests(first: 50, after: $cursor, states: [OPEN], orderBy: {field: CREATED_AT, direction: ASC}) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number url isDraft createdAt headRefOid reviewDecision mergeStateStatus
          commits(last: 1) { nodes { commit { committedDate } } }
          ready: timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) {
            nodes { ... on ReadyForReviewEvent { createdAt } }
          }
          reopened: timelineItems(last: 1, itemTypes: [REOPENED_EVENT]) {
            nodes { ... on ReopenedEvent { createdAt } }
          }
          submitted: reviews(last: 1, states: [APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED]) {
            nodes { submittedAt }
          }
          approvals: reviews(last: 1, states: [APPROVED]) { nodes { submittedAt } }
          requestedChanges: reviews(last: 1, states: [CHANGES_REQUESTED]) {
            nodes { submittedAt commit { oid } }
          }
        }
      }
    }
  }
`;

type Nodes<T> = { nodes: (T | null)[] };
type Event = { createdAt: string };
type Review = { submittedAt: string | null; commit?: { oid: string } | null };

interface PullRequest {
  number: number;
  url: string;
  isDraft: boolean;
  createdAt: string;
  headRefOid: string;
  reviewDecision: string | null;
  mergeStateStatus: string;
  commits: Nodes<{ commit: { committedDate: string } }>;
  ready: Nodes<Event>;
  reopened: Nodes<Event>;
  submitted: Nodes<Review> | null;
  approvals: Nodes<Review> | null;
  requestedChanges: Nodes<Review> | null;
}

interface Payload {
  errors?: { message: string }[];
  data?: {
    repository: {
      pullRequests: Nodes<PullRequest> & {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } | null;
  };
}

function latest(first: string, ...dates: (string | null | undefined)[]): string {
  return dates.reduce<string>((current, date) =>
    date && Date.parse(date) > Date.parse(current) ? date : current, first);
}

function toChangeRequest(pr: PullRequest): ChangeRequest {
  const readySince = latest(pr.createdAt, pr.ready.nodes[0]?.createdAt, pr.reopened.nodes[0]?.createdAt);
  const lastCommit = pr.commits.nodes[0]?.commit.committedDate;
  const submitted = pr.submitted?.nodes[0]?.submittedAt;
  const approval = pr.approvals?.nodes[0]?.submittedAt;
  const changes = pr.requestedChanges?.nodes[0];
  const review = {
    APPROVED: "approved",
    CHANGES_REQUESTED: "changes-requested",
    REVIEW_REQUIRED: "review-required",
  } as const;
  const reviewState = review[pr.reviewDecision as keyof typeof review] ?? "unknown";
  const mergeState = pr.mergeStateStatus;
  const mergeBlocked = ["BLOCKED", "BEHIND", "DIRTY"].includes(mergeState);

  return {
    number: pr.number,
    url: pr.url,
    draft: pr.isDraft,
    review: reviewState,
    merge: mergeState === "CLEAN" ? "ready" : mergeBlocked ? "blocked" : "unknown",
    readySince,
    firstReviewPending: pr.submitted?.nodes.length === 0 &&
      reviewState !== "approved" && reviewState !== "changes-requested",
    lastProgressAt: latest(readySince, lastCommit, submitted),
    approvedSince: approval ? latest(readySince, approval, lastCommit) : undefined,
    authorResponseSince: changes?.submittedAt && changes.commit?.oid === pr.headRefOid
      ? latest(readySince, changes.submittedAt)
      : undefined,
  };
}

export function githubSource(token: string, request = fetch): ChangeRequestSource {
  return {
    async listOpen(repository) {
      const [owner, name] = repository.split("/");
      const requests = new Map<number, ChangeRequest>();
      let cursor: string | null = null;
      for (;;) {
        const response = await request("https://api.github.com/graphql", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ query, variables: { owner, name, cursor } }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
        const payload = await response.json() as Payload;
        if (payload.errors?.length) throw new Error(payload.errors[0].message);
        const page = payload.data?.repository?.pullRequests;
        if (!page) throw new Error("GitHub did not return this repository");
        for (const pr of page.nodes) {
          if (pr) requests.set(pr.number, toChangeRequest(pr));
        }
        if (!page.pageInfo.hasNextPage) return [...requests.values()];
        if (!page.pageInfo.endCursor || page.pageInfo.endCursor === cursor) {
          throw new Error("GitHub returned an invalid pagination cursor");
        }
        cursor = page.pageInfo.endCursor;
      }
    },
  };
}
