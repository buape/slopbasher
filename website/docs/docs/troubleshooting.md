# Troubleshooting

## A check exits with 2

Read the first failure in the text report or `coverage.failures` in JSON. Check the configuration path and rule ID, install the target project's dependencies and generate required clients. Run from the directory that owns the workspace manifest. For a missing merge base, fetch both branches and sufficient history.

## A rule isn't listed

```sh
slopbasher rules --all
slopbasher rules --why ui
slopbasher explain ui/prefer-shared-control
```

Check the target workspace, then check the file type and matching overrides. A UI dependency alone doesn't establish that a shared Button exists. Supply a verified export in [configuration](./configuration.md) when the control lives outside the detected paths.

## An unused file runs in production

Find the entry point that starts it. A string assembled at runtime may be invisible to static analysis. Check the loader notes and the actual package exports. Preserve the file while you verify registration. For a report, include the rule ID, relative path, relevant import and loader, and a redacted coverage note.

## The hook and the full scan disagree

Inspect `git diff --cached` and `git diff` separately. The hook sees staged content and defers project-wide analysis. Run `slopbasher check` to inspect all files. Use [changed mode](./ci.md) to separate new findings from the base branch.

## There is no automatic edit

Check `fixable` on the individual finding. Even a fix-capable rule can require manual review. See [safe fixes](./fixes.md).
