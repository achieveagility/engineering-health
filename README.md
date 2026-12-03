# Engineering Health

Engineering working agreements as code. The first feature is a daily Slack digest for open GitHub pull requests. It runs locally or in GitHub Actions with your credentials.

```text
PR Health · 2026-12-03 UTC

acme/web
13 open · 4 approved · 3 awaiting first review · 2 changes requested · 1 merge blocked · 2 drafts · 1 stale

Needs attention
• acme/web#142 — Awaiting first review for 3 days. Assign or complete a review.
```

## Run locally

Use Node.js 24 and the pnpm version in `package.json`. Edit [engineering-health.yml](engineering-health.yml) to list the repositories you want to check. For a local-only list, copy the config to `engineering-health.local.yml` and pass it via `--config`.

Set `GITHUB_TOKEN` in your environment to a token with read access to the listed repositories, then run:

```sh
pnpm install --frozen-lockfile
pnpm digest --format slack
pnpm --silent digest --format json
```

These commands preview the report. To post it, set `SLACK_WEBHOOK_URL` to an [incoming webhook](https://api.slack.com/messaging/webhooks) for the target channel and run `pnpm digest --send`.

## Install the GitHub Action

Copy [the workflow](examples/pr-health-workflow.yml) to `.github/workflows/pr-health.yml` on the caller repository's default branch. List your repositories in the inline config and replace `REPLACE_WITH_COMMIT_SHA` with the SHA of a published Engineering Health revision. The action sets up its own runtime on the runner. Repo names and findings appear in the caller's logs and job summary, so use a private caller for private repo data.

1. Add `PR_HEALTH_GITHUB_TOKEN` as an Actions secret if you monitor repositories outside the caller. Give it read access to the listed repos. The default [workflow token](https://docs.github.com/en/actions/concepts/security/github_token) is scoped to the caller repository.
2. Add `SLACK_WEBHOOK_URL` as an Actions secret for the channel that should receive the digest.
3. Run **Actions → PR Health Digest → Run workflow** with **send** unchecked to preview the report or checked to post one digest. Set the repository variable `PR_HEALTH_ENABLED` to `true` when you want the same workflow to post daily at 09:15 UTC.

The step can also be added to an existing workflow. Grant it `contents: read` and `pull-requests: read`, and pass either `config` (inline YAML) or `config-path` (relative to the caller workspace after checkout). `github-token` defaults to the workflow token. `send` defaults to `false` and requires `slack-webhook-url` when enabled.

The digest shows incomplete data when a repository cannot be read and exits nonzero so failed reads are visible. Slack caps the list at ten repositories and eight findings. The full report stays available in the console and JSON outputs.

## How the counts and rules work

Open includes drafts. Drafts are counted separately and excluded from findings. Summary counts can overlap. An approved PR with a known merge blocker counts as both approved and merge blocked. Approval uses GitHub's aggregate review decision. A missing decision stays unknown.

Thresholds are elapsed 24-hour days. First-review age starts when the PR became ready or was reopened, whichever happened later. Changes requested are flagged while the head is still the reviewed commit. Approved PRs are flagged when GitHub reports a clean merge state and the approval or latest code update is old enough. Stale measures time since the most recent of PR creation, readiness, reopening, the head commit timestamp, or a submitted review. Ordinary comments and label edits do not reset that clock.

The workflow reports findings and suggestions. It uses read-only GitHub permissions and leaves closing decisions to maintainers.

## Workspace

- `apps/cli` reads config and coordinates the run.
- `packages/engine` evaluates rules and defines the shared finding shape.
- `packages/pr-health` owns the change-request contract, PR rules, and report.
- `packages/source-github` maps GitHub GraphQL data onto that contract.
- `packages/reporter-slack` renders and delivers the digest.

A GitLab source can implement the same change-request contract. Linear issue linting can own a separate work-item contract and use the same rule evaluator.

```sh
pnpm typecheck
pnpm test
```

## Release the GitHub Action

After the pull request is merged and CI passes, update the `v1` tag to the latest `main` commit so workflows using `aaos/engineering-health@v1` receive the release.

Run `git remote -v` first and confirm that `origin` points to `aaos/engineering-health`.

```bash
git switch main
git pull --ff-only origin main
git tag -fa v1 -m "Update v1 to latest main"
git push --force origin v1
```
