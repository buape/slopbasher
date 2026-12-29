---
description: Diagnose incomplete checks, missing rules, editor disagreements, and findings that need manual review.
---

# Troubleshooting

## The command exits with 2

Find the first `incomplete:` line in text output. In JSON, check `error` or the first entry in `coverage.failures`.

| Symptom | What to check |
| --- | --- |
| Invalid configuration | Read the reported key and check that you have one default [configuration file](./configuration.md). |
| Project analysis fails to load | Install dependencies and run again from the repository root. |
| TypeScript declaration missing in a Git check | Check which declarations are visible to the [snapshot](./ci.md#review-a-branch). Local build output may be outside it. |
| Missing database client declarations | Run the project's database client generation script. |
| Missing merge base | Fetch both branches and enough history to find their common ancestor. |
| Unknown workspace | Run `bun x slopbasher rules` and copy the workspace name or use its repository-relative directory. |

## A rule is missing

Run `bun x slopbasher rules --all` and find the rule under the workspace that owns the file. Use `rules --why <pack>` to see [why its pack is enabled](./detection.md#see-what-applies-to-your-project). If the rule is enabled, check [file overrides](./configuration.md#limit-a-change-to-certain-files) and run `check <path>` for the file itself.

## The hook and my editor disagree

```sh
git diff --cached
git diff
bun x slopbasher check --staged
```

The first diff shows what the hook reads. The second shows unstaged edits. VS Code can also see unsaved text. If the difference is formatting, run `bun x slopbasher format --check --staged` to inspect the index.

## An import fails only in changed mode

Run `git status --short`. A `??` file is untracked. Review it and stage it if it belongs in the change. A branch comparison can then resolve an import of that file.

## A finding needs manual review

- **An unused file runs in production.** Find the loader or entry point that reaches it. Keep the file until you can account for that caller. See [Read and resolve findings](./diagnostics.md).
- **`fix` leaves a finding.** Check `fixable` in the [JSON report](./cli.md#report-formats) and review the [fix requirements](./diagnostics.md#preview-and-apply-a-fix).
- **A writing warning points to an example.** The [AI-writing pack](./detection.md#review-writing-across-the-repository) checks strings, snippets, and test names. If the file intentionally contains sample conversations, scope the relevant [rule override](./configuration.md#limit-a-change-to-certain-files) to those examples.

## Share a reproducible finding

Include the version, exact command, rule ID, repository-relative path, and smallest relevant snippet. Add redacted coverage notes if the issue involves a loader or missing types. Remove credentials and private data before sharing.
