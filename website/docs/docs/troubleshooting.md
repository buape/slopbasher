# Troubleshooting

## The command exits with 2

Find the first `incomplete:` line in the text report. In JSON, check `error` or the first entry in `coverage.failures`.

| Symptom | What to try |
| --- | --- |
| Invalid configuration | Check the reported key. Use one default config file or pass `--config` explicitly. |
| Project analysis fails to load | Run from the workspace root, install the checkout’s dependencies and check the project configuration. |
| Missing client declarations | Run the project’s database generation script, then rerun the check. |
| Missing merge base | Fetch both branches and enough history to find their common ancestor. |
| Unknown workspace | Run `bun x slopbasher rules` and copy the package name or use its repository-relative directory. |

## A rule is missing

Run `bun x slopbasher rules --all` and find the rule under the workspace that owns the file. If the level is `off`, check the preset, then use `rules --why <pack>` to see [why the pack is enabled or disabled](./detection.md). The first part of the rule ID, before `/`, names its pack. Some rules require an additional pack.

If the workspace lists the rule as enabled, check file overrides and exclusions. Run `bun x slopbasher explain <rule-id>` for the conditions that trigger it, then `bun x slopbasher check <path>` for findings on that file.

For `ui/prefer-shared-control`, check both `ui` and `web`. Confirm the shared button accepts the props you supplied. You can [register its export](./configuration.md#register-a-shared-control) when it lives in a design package.

## An unused file runs in production

Find the command, worker or plugin that loads the file. A path assembled at runtime can hide the connection from a static scan. Check the package entry points and the loader notes in the report. Keep the file until you can account for the production caller.

## The hook and my editor disagree

```sh
git diff --cached
git diff
bun x slopbasher check --staged
```

The first diff shows what the hook reads. The second shows edits you’re still working on. For project-wide reference counts, run a full check. For a branch review, [compare against the merge base](./ci.md#review-a-branch).

## A new import fails only in changed mode

Run `git status --short`. A file marked `??` is untracked. Review it and stage it if it belongs in the change. The branch comparison can then resolve imports of that file.

## The fix command leaves a finding

```sh
bun x slopbasher fix --dry-run
```

Check `fixable` on the finding in [JSON output](./diagnostics.md#save-a-report). Only verified alias edits qualify. [Review the eligibility checks](./fixes.md#why-an-import-needs-review) if an import looks safe.

## A writing warning points to an example

The writing pack reads quoted text, code samples and test names. If your project intentionally stores sample conversations, [scope a rule override](./configuration.md#limit-a-change-to-certain-files) to that directory. Keep useful tests for privacy and permissions.

## Share a reproducible finding

Include the installed version, command, rule ID, repository-relative path and the smallest relevant code or configuration excerpt. Add redacted coverage notes if the issue involves a loader or missing types. Remove credentials and private data before sharing.
