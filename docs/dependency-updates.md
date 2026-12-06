# Dependency updates

Dependabot (`.github/dependabot.yml`) checks npm (pnpm workspace, root), GitHub Actions and the API `Dockerfile` every Monday morning (Europe/Madrid). Minor and patch updates come as one grouped PR per ecosystem; each major update gets its own PR. At most 5 Dependabot PRs are open per ecosystem. Titles start with `chore(deps)` and carry the `dependencies` label.

Routine:

- **Grouped minor/patch PR:** auto-merged once `check` is green (see Auto-merge below); merge it by hand if the workflow is paused. The Netlify preview is skipped on Dependabot PRs (they get no repository secrets); that is expected.
- **Major PR (npm, Docker):** read the changelog and migration notes first, then merge when `check` is green.
- **`check` is red:** nothing merges. Fix it on the Dependabot branch (push a commit, or `@dependabot rebase` after fixing main), or close the PR with `@dependabot ignore this major version` (or `ignore this dependency`) if the update is not worth it. For a grouped PR, `@dependabot ignore <dependency>` drops the culprit and the rest is recreated.
- **Open-PR limit reached:** Dependabot waits until you merge or close one. Clear the backlog before expecting new PRs.
- **Workspace packages** (`@week/*`) are not on the registry. If Dependabot reports an unresolvable dependency, check that the package is referenced with `workspace:*`; the Dependabot tab shows the error.

## Auto-merge

`.github/workflows/dependabot-auto-merge.yml` enables squash auto-merge on Dependabot PRs when **every** updated dependency is a minor or patch bump (checked with the pinned `dependabot/fetch-metadata`). For the `github_actions` ecosystem, majors are auto-merged too; npm and Docker majors stay manual. PRs not authored by Dependabot, and any PR not authored by Dependabot, are never touched. Auto-merge only waits: GitHub merges once the required check `check` is green, so branch protection is unchanged and a red PR stays open. The workflow runs on `pull_request` (never `pull_request_target`), does not check out PR code, and has `contents: write` and `pull-requests: write` only.

- **Setting needed:** Settings → General → Pull Requests → *Allow auto-merge* (already on; check with `gh api repos/miquelarranz/week --jq .allow_auto_merge`). Keep *Allow squash merging* on and `check` required on `main`.
- **Merging deploys.** Every merge to `main` goes to production. GitHub does not start workflows from events created with `GITHUB_TOKEN`, so a merge made with it does not trigger Deploy. To make Deploy fire, add an optional repository secret `AUTO_MERGE_TOKEN`; the merge step uses it when set. Without it the step falls back to `GITHUB_TOKEN` and prints a warning; then start Deploy with `gh workflow run Deploy` after the merge (it has `workflow_dispatch`), or the next merge you make yourself deploys everything.
- **Creating `AUTO_MERGE_TOKEN`:** create a fine-grained personal access token (GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens), resource owner the account that owns the repository, *Only select repositories* → this repository, a short expiry (rotate it when it lapses). Repository permissions, minimum: **Contents: Read and write** and **Pull requests: Read and write** (Metadata: Read-only is added automatically). Nothing else. Then store it: `gh secret set AUTO_MERGE_TOKEN` (paste the value at the prompt; never put it in a file, a command argument or a log). Dependabot PRs read *Actions* secrets, so for them to see it, also add it under Settings → Secrets and variables → **Dependabot** with `gh secret set AUTO_MERGE_TOKEN --app dependabot`.
- **Pause:** disable the workflow (`gh workflow disable "Dependabot auto-merge"`), or switch off *Allow auto-merge*. Cancel one PR with `gh pr merge --disable-auto <number>`.
- **Revert:** squash merges are one commit, so `git revert <sha>` on a branch, PR it, merge, and Deploy runs. Add `@dependabot ignore this dependency` if the bump keeps coming back.

Security alerts and Dependabot security updates are repository settings (Settings → Code security): keep them enabled; they are the owner's setting, not part of this config.
