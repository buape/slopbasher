---
description: Look up Slopbasher commands, Git options, report formats, JSON fields, and exit codes.
---

# CLI and report formats

Run commands from the repository root. With no arguments, `slopbasher` runs `check`. These examples use Bun to run the installed binary; see [Quickstart](./index.mdx) for npm, pnpm, and Yarn.

## Commands

| Command | Result |
| --- | --- |
| `check [paths...]` | Report lint findings without changing source files. |
| `stats [paths...]` | Show counts by rule, workspace, and file in text output. |
| `watch [paths...]` | Rerun the check as files change. With JSON output, each run prints its own document. |
| `fix [paths...] --dry-run` | Preview [eligible lint edits](./diagnostics.md#preview-and-apply-a-fix). |
| `fix [paths...]` | Apply eligible edits and report remaining findings. |
| `rules` | List active rules and levels by workspace. |
| `rules --all` | Include disabled rules and packs. |
| `rules --why <pack>` | Show what enabled or disabled a pack. |
| `explain <rule>` | Show the rule's guidance and a configuration example. |
| `init [--yes]` | Preview starter configuration. Confirm in a terminal or use `--yes` to write `slopbasher.json`. |
| `lsp` | Serve Slopbasher formatting and lint diagnostics over stdin/stdout. See [VS Code](./vscode.mdx). |

For `check`, `stats`, `fix`, and `watch`, paths and `--workspace <name>` filter reported findings. Analysis can still consider callers elsewhere in the repo. `rules --workspace <name>` limits the list to a workspace. Use a package name or repository-relative directory.

## Formatting

| Command | Input and output |
| --- | --- |
| `format [paths...]` | Rewrite eligible working-tree files. |
| `format [paths...] --check` | Report formatting differences without writing. |
| `format --check --staged` | Check formatting in the Git index without writing. |
| `format --stdin-filepath <file>` | Read buffer text from stdin and send formatted text to stdout. The path selects the language and file-specific settings. |

See [Format code](./formatting.md) for examples and settings.

## Git options

| Option | Scope |
| --- | --- |
| `--staged` | Read the index and report local findings in staged files, plus policy findings. |
| `--changed <ref>` | Report new findings since the merge base using tracked working-tree content. |

With `check` or `stats`, choose one [Git scope](./ci.md) and omit paths. You can still filter by workspace. For formatting, only `format --check --staged` accepts a Git scope.

## Report formats

```sh
bun x slopbasher check --format json --output ../report.json
bun x slopbasher check --format sarif --output ../report.sarif
bun x slopbasher check --format github
```

Text is the default. Use `github` for workflow annotations, `sarif` for code-scanning tools, and `json` for scripts that consume findings. `rules` and `explain` accept `text` or `json`.

| JSON field | Contents |
| --- | --- |
| `schemaVersion` | Report schema version. |
| `status` | Exit status. Check this before interpreting the findings. |
| `findings` | Rule ID, location, severity, message, suggested action, related locations, and whether an edit is available. Lines and columns start at 1. |
| `summary` | Counts by severity, rule, workspace, and file, plus the number of fixable findings. |
| `coverage` | Files checked, engines used, skipped paths, notes, and failures. |
| `elapsedMs`, `peakMemoryKiB` | Run time and peak memory. |

A fatal input error may return only `schemaVersion`, `status`, and `error`. Handle both that shape and the full report.

## Other options

| Option | Effect |
| --- | --- |
| `--config <path>` | Read a specific Slopbasher JSON or JSONC file. |
| `--format <format>` | Choose `text`, `json`, `sarif`, or `github` where supported. |
| `--output <path>` | Write the report to a file. This replaces its contents. For watch mode, a subsequent scan replaces the file again. |
| `--max-warnings <n>` | Fail above the warning budget. `0` allows no warnings. |
| `--no-color` | Use plain text. |
| `-h`, `--help` | Print usage. |
| `-v`, `--version` | Print the installed version. |

## Exit codes

| Code | Lint | Format check |
| --- | --- | --- |
| `0` | Completed within the warning budget, with no errors. | Files match the formatter. |
| `1` | Found errors or exceeded the warning budget. | Files need formatting. |
| `2` | Invalid input or incomplete analysis. | Formatting could not complete. |

With `--max-warnings 3`, three warnings pass and four fail. Without a budget, warnings alone pass. Notices do not affect the exit code. For exit `2`, [find the failure and retry](./troubleshooting.md#the-command-exits-with-2) before using the result in CI or automation.
