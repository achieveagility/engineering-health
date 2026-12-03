# Engineering Health

Engineering Health reports which GitHub pull requests need attention and can send a daily summary to Slack.

## Quick start

In the repository where you want the workflow to run, save this file as `.github/workflows/pr-health.yml` on the default branch. Replace the example repository names with the repos you want to monitor. Use a private workflow repository for private PR data, because repository names and findings appear in its Actions logs and job summary.

```yaml
name: PR Health Digest
on:
  schedule:
    - cron: "15 9 * * *"
  workflow_dispatch:
    inputs:
      send:
        description: Post one digest to Slack
        type: boolean
        default: false

permissions:
  contents: read
  pull-requests: read

concurrency:
  group: pr-health-digest

jobs:
  digest:
    if: github.ref_name == github.event.repository.default_branch && (github.event_name == 'workflow_dispatch' || vars.PR_HEALTH_ENABLED == 'true')
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: aaos/engineering-health@v1
        with:
          config: |
            version: 1
            github:
              repositories:
                - your-org/repo-one
                - your-org/repo-two
          github-token: ${{ secrets.PR_HEALTH_GITHUB_TOKEN || github.token }}
          slack-webhook-url: ${{ secrets.SLACK_WEBHOOK_URL }}
          send: ${{ github.event_name == 'schedule' || inputs.send }}
```

You can also copy [the workflow file](examples/pr-health-workflow.yml) directly.

1. **Preview the digest.** In your repository's **Actions** tab, open **PR Health Digest → Run workflow** and leave **send** unchecked. Open the completed run's job summary to see the report. If the workflow monitors only its own repository, the built-in token is enough. For other repositories, add `PR_HEALTH_GITHUB_TOKEN` as an Actions secret with read access to each target repository before running the workflow. [GitHub workflow token permissions](https://docs.github.com/en/actions/concepts/security/github_token)
2. **Connect Slack.** Create an [incoming webhook](https://api.slack.com/messaging/webhooks) for the destination channel and save its URL as the `SLACK_WEBHOOK_URL` Actions secret in the workflow repository. Run again with **send** checked to post one digest.
3. **Enable daily posting.** In the workflow repository, go to **Settings → Secrets and variables → Actions → Variables** and set `PR_HEALTH_ENABLED` to `true`. The example posts daily at 09:15 UTC. Edit the cron expression in the workflow to change the schedule.

## Example digest

```text
PR Health · 2026-12-03 UTC

acme/web
13 open · 4 approved · 3 awaiting first review · 2 changes requested · 1 merge blocked · 2 drafts · 1 stale

Needs attention
• acme/web#142 — Awaiting first review for 3 days. Assign or complete a review.
```

## Action inputs

Pass either `config` or `config-path`. The [sample configuration](engineering-health.yml) shows how to override the PR age thresholds.

| Input | What to pass |
| --- | --- |
| `config` | Inline YAML with your repository list and optional thresholds. |
| `config-path` | Path to a YAML file relative to the caller repository. Check out that repo before running the action. |
| `github-token` | A token with read access to the target repos. Defaults to the workflow token. |
| `slack-webhook-url` | The destination channel's webhook URL, passed from an Actions secret. Required when sending. |
| `send` | Set to `true` to post once to Slack. Defaults to `false`. |

The digest shows incomplete data when a repository cannot be read and exits nonzero so failed reads are visible. Slack caps the list at ten repositories and eight findings. The full report stays available in the console and JSON outputs.

## How the counts and rules work

Open includes drafts. Drafts are counted separately and excluded from findings. Summary counts can overlap. An approved PR with a known merge blocker counts as both approved and merge blocked. Approval uses GitHub's aggregate review decision. A missing decision stays unknown.

Thresholds are elapsed 24-hour days. First-review age starts when the PR became ready or was reopened, whichever happened later. Changes requested are flagged while the head is still the reviewed commit. Approved PRs are flagged when GitHub reports a clean merge state and the approval or latest code update is old enough. Stale measures time since the most recent of PR creation, readiness, reopening, the head commit timestamp, or a submitted review. Ordinary comments and label edits do not reset that clock.

The workflow reports findings and suggestions. It uses read-only GitHub permissions and leaves closing decisions to maintainers.

## Run locally

Use Node.js 24 and the pnpm version in `package.json`. Edit [engineering-health.yml](engineering-health.yml) to list the repositories you want to check. For a local-only list, copy the config to `engineering-health.local.yml` and pass it via `--config`.

Set `GITHUB_TOKEN` in your environment to a token with read access to the listed repositories, then run:

```sh
pnpm install --frozen-lockfile
pnpm digest --format slack
pnpm --silent digest --format json
```

These commands preview the report. To post it, set `SLACK_WEBHOOK_URL` to an [incoming webhook](https://api.slack.com/messaging/webhooks) for the target channel and run `pnpm digest --send`.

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
