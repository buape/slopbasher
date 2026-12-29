# Check a commit or pull request

Choose the snapshot that matches the question you want to answer.

| Question | Command |
| --- | --- |
| What’s in the next commit? | `bun x slopbasher check --staged` |
| Which findings does this branch introduce? | `bun x slopbasher check --changed origin/main` |
| What needs attention across the checkout? | `bun x slopbasher check` |

Run Git checks from the repository root. Leave out file paths and choose one Git scope per command.

## Check staged files with Lefthook

Add the command under `pre-commit.commands` in `lefthook.yml`:

```yaml
pre-commit:
  commands:
    slopbasher:
      run: bun x slopbasher check --staged
```

The hook reads the index. If you staged half a file, the hook sees that version. It reports local findings anywhere in each changed file and checks policy against `HEAD`. It leaves your working tree and staging choices alone.

A staged check defers project-wide analysis. For example, deleting the only caller of an export can leave an unused function in a file you never touched. Use a branch comparison to catch that.

## Review a branch

In a trusted checkout with dependencies installed, fetch the base branch and run:

```sh
git fetch origin main
bun x slopbasher check --changed origin/main
```

Replace `origin/main` with your target branch. Slopbasher finds the merge base and compares its findings with the tracked working tree. This includes unstaged changes to tracked files. Stage a new file before checking a branch that imports it.

A finding that moves down a few lines can still match the base. Replacing the flagged line can make it a new finding. Both scans use the installed third-party dependencies, so run a full check with the intended lockfile when dependencies change. Workspace imports resolve within each snapshot. Use relative TypeScript config paths and imports that stay inside the repository. Git checks report incomplete analysis if those paths point outside the snapshot or if an enabled type-aware rule needs a declaration that only exists in a local build. Use snapshot-visible declarations or source entry points for Git checks; use a full checkout check to lint against local build output.

## Annotate a GitHub pull request

:::warning
Project tools can load executable configuration. Run untrusted changes on disposable runners with read-only access, no secrets and no persisted checkout credentials. Keep the CLI, required command and base ref under trusted control.
:::

In a trusted workflow, fetch enough history to reach the merge base. Install the project dependencies in the checkout. Install a pinned CLI outside the proposed tree, then use this step. Here `SLOPBASHER_BIN` points to that executable.

```yaml
- name: Review new findings
  env:
    BASE_SHA: ${{ github.event.pull_request.base.sha }}
  run: '"$SLOPBASHER_BIN" check --changed "$BASE_SHA" --format github'
```

For a merge queue, supply the merge group’s base SHA instead. Use [exit codes](./diagnostics.md#exit-codes) to distinguish review findings from incomplete analysis.

## Review changes to enforcement

The base configuration governs both scans. Imagine a pull request that fixes a warning by increasing `maxWarnings`. Reviewers need to see the original warning and the budget change.

| Finding | What to compare |
| --- | --- |
| [Weakened rules](/rules/policy/no-weakened-rules) | Rule levels, limits, required commands and warning budgets. |
| [Expanded ignores](/rules/policy/no-expanded-ignores) | Files that lose coverage through globs, overrides or project settings. |
| [New suppressions](/rules/policy/no-new-suppressions) | Added directives, changed suppression targets, generated markers and new baseline entries. |
| [Protected checks](/rules/policy/protect-checks) | Workflow, hook, required script and analyzer changes to flag for owner review. |

Protected-check findings are notices by default. For example, an action version bump is visible in CI without failing it, even with `--max-warnings 0`. Require code owner approval to enforce review. Findings about weakened rules, expanded ignores and new suppressions still fail by default.

Keep required checks visible in package scripts so reviewers can trace a command through its helpers. For example:

```json
{
  "scripts": {
    "check": "bun run lint && tsc --noEmit",
    "lint": "slopbasher check --max-warnings 0 && oxlint ."
  }
}
```

A change to `lint` can weaken `check` even when its own line stays the same. Inspect custom shell wrappers separately. Add project-specific review paths with [protectedFiles](./configuration.md#other-root-settings).

Use JSON, JSONC or a literal configuration export for settings the comparison needs to read. If it can’t determine the policy statically, the command exits with 2. Run a full scan on the main branch to track the remaining backlog.
