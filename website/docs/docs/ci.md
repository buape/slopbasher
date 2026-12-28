# Lefthook and CI

Use the index for a fast local check and the merge base for a pull request. A staged check alone cannot catch a deleted caller that leaves an export unused in another file.

## Pre-commit

Add this command to the existing `lefthook.yml`:

```yaml
pre-commit:
  commands:
    slopbasher:
      run: bun x slopbasher check --staged
```

The hook reads staged blobs, including the staged portion of a partially staged file. It compares policy against HEAD, reports changed paths and checks message and UI contracts against installed declarations. It defers the project graph and project-wide reference counts to a full run. It never runs fixes or stages changes.

## Pull requests

Fetch the target branch and enough history to find its merge base. In a clean checkout with dependencies installed, run the trusted CLI from the repository root:

```sh
slopbasher check --changed origin/main --format github
```

Replace `origin/main` with the actual base ref. The check compares full findings at the merge base and in the tracked working tree. It reports new findings even in untouched files. A line shift or file rename alone does not make an existing finding new. Replacing a flagged line can trigger review even if the diagnostic text stays the same. Untracked files aren't in the comparison. Both snapshots use the installed dependency tree. For dependency changes, also run a full check against the intended lockfile.

:::warning
Project tools can load executable configuration. Never run an untrusted checkout in a privileged job. Use a disposable runner without secrets, write permissions or persisted checkout credentials. Install the pinned CLI from a trusted build outside the proposed tree. Don't let a pull request choose the required command, binary or comparison ref.
:::

## Policy review

The base configuration governs both scans. Changing the proposed warning budget, disabling rules, adding ignores or introducing suppressions can trigger separate policy findings. Switching a required pack from `on` to `auto` can turn checks off in files without detection signals. New generated-file markers also require review. Protected workflows, hooks, required scripts and analyzer versions need owner review. Add project-specific paths with `protectedFiles`. A review finding doesn't establish intent.

Git checks compare inherited project rule levels, exclusions and workspace ignores as well as Slopbasher overrides. Use JSON, JSONC or a literal config export for these settings. If a comparison needs to evaluate dynamic project settings, the check stops with exit code 2 rather than running proposed configuration.

Keep required commands in package scripts so reviewers can see which analyzer or budget changed. For example, compare these two versions of `package.json`:

```json
{ "scripts": { "check": "bun run lint && tsc --noEmit", "lint": "slopbasher check --max-warnings 0 && oxlint ." } }
```

```json
{ "scripts": { "check": "bun run lint", "lint": "slopbasher check --max-warnings=20" } }
```

The second version drops typechecking and Oxlint and permits 20 warnings. A custom shell wrapper still needs owner review.

For JSON Oxlint settings, the check compares severities and limits such as `max-lines` after applying matching overrides to tracked files. Reformatting a suppression baseline or removing entries doesn’t add a suppression.

Keep the required check and approval policy under trusted repository controls. Run `slopbasher check` separately on the main branch to see outstanding findings. Keep [Oxlint, formatting and typechecking](./standards.md) in their own jobs.
