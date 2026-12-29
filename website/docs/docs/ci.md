---
description: Choose between working-tree, staged, and branch checks, then run Slopbasher in a Git hook or CI.
---

# Review changes in Git and CI

| Command | What it reads | What it reports |
| --- | --- | --- |
| `bun x slopbasher check` | The working tree, including visible untracked files | Findings across the checkout |
| `bun x slopbasher check --staged` | The Git index | Local findings in staged files and changes to policy |
| `bun x slopbasher check --changed origin/main` | The merge base and tracked working-tree files, including unstaged edits to those files | New findings, including in affected files you didn't edit, and changes to policy |

Run Git checks from the repository root. Leave out file paths and choose one Git scope per command.

## Check staged files with Lefthook

Add the command under `pre-commit.commands` in `lefthook.yml`:

```yaml
pre-commit:
  commands:
    lint:
      run: bun x slopbasher check --staged
    format:
      run: bun x slopbasher format --check --staged
```

Both commands read the index without writing. If you staged half a file, the hook sees that version. Lint checks the whole staged file, not just changed lines, and reviews policy against `HEAD`.

A staged check defers project-wide analysis. For example, deleting the only caller of an export can leave an unused function in a file you never touched. Use a branch comparison to catch that.

## Review a branch

In a trusted checkout with dependencies installed, fetch the base branch and run:

```sh
git fetch origin main
bun x slopbasher check --changed origin/main
```

Replace `origin/main` with your target branch. Slopbasher finds the merge base and compares its findings with the tracked working tree. This includes unstaged changes to tracked files. Stage a new file before checking a branch that imports it.

A finding that moves down a few lines can still match the base. Replacing the flagged line can make it a new finding. Both scans use the installed third-party dependencies, so run a full check with the intended lockfile when dependencies change.

:::note[Type information in Git checks]
Workspace imports must resolve within the snapshot. Use relative config paths and imports that stay inside the repository. If an enabled type-aware rule needs a declaration that only exists in a local build, or if `compilerOptions.noCheck` disables analysis, the Git check exits with `2`. Use declarations or source entry points available to the snapshot, or run a full checkout check to lint against local build output.
:::

## Annotate a GitHub pull request

:::warning[Untrusted pull requests]
Project tools can load executable configuration. Run untrusted changes on disposable runners with read-only access, no secrets and no persisted checkout credentials. Keep the CLI, required command and base ref under trusted control.
:::

In a trusted workflow, fetch enough history to reach the merge base. Install the project dependencies in the checkout. Install a pinned CLI outside the proposed tree, then use this step. Here `SLOPBASHER_BIN` points to that executable.

```yaml
- name: Review new findings
  env:
    BASE_SHA: ${{ github.event.pull_request.base.sha }}
  run: '"$SLOPBASHER_BIN" check --changed "$BASE_SHA" --format github'
```

For a merge queue, supply the merge group’s base SHA instead. Use [exit codes](./cli.md#exit-codes) to distinguish review findings from incomplete analysis.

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
    "lint": "slopbasher check --max-warnings 0"
  }
}
```

A change to `lint` can weaken `check` even when its own line stays the same. Inspect custom shell wrappers separately. Add project-specific review paths with [protectedFiles](./configuration.md#other-root-settings).

Use JSON, JSONC or a literal configuration export for settings the comparison needs to read. If it can’t determine the policy statically, the command exits with 2. Run a full scan on the main branch to track the remaining backlog.
