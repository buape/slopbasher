# CLI reference

Run commands from the repository root. The examples use a local installation. If the executable is already on your PATH, you can call `slopbasher` directly.

```sh
bun x slopbasher [command] [paths...] [options]
```

## Check a file, directory or workspace

```sh
bun x slopbasher
bun x slopbasher check src/bot scripts/seed.ts
bun x slopbasher stats --workspace @app/dashboard
```

With no arguments, `slopbasher` runs `check` across the checkout. See [which rules are enabled by default](./detection.md). Paths and `--workspace` filter the reported findings. A caller in another workspace can still count as a reference. For a workspace, use its package name or repository-relative directory.

| Command | When to use it |
| --- | --- |
| `check [paths...]` | Read each finding and its suggested action. |
| `stats [paths...]` | Group findings by rule, workspace and file. The grouping is for text output. |
| `watch [paths...]` | Rerun the check as you edit. Stop with Ctrl+C. |
| `fix [paths...] --dry-run` | [Preview eligible edits](./fixes.md). |
| `fix [paths...]` | Apply the edits and check the result. |

Watch polls files and configuration about twice a second between scans. With `--format json`, each run prints a separate JSON document. Use `--output` outside the checkout to keep the latest report.

## Format files

```sh
bun x slopbasher format src
bun x slopbasher format --check
bun x slopbasher format --check --staged
bun x slopbasher format --stdin-filepath src/index.ts < src/index.ts
```

`format` writes to the working tree. `--check` reports differences without writing; add `--staged` in pre-commit hooks to check the index without touching unstaged edits. `--stdin-filepath` accepts buffer text on stdin and prints the result. Use `format` in [Slopbasher configuration](./configuration.md#formatting) to set style and file exceptions.

## Use Slopbasher in an editor

In VS Code, open the project with the Oxc extension installed to use its checked-in Slopbasher workspace settings. If you maintain the workspace, use the `editor/vscode` settings from the Slopbasher package as a template. The two launchers provide formatting and lint diagnostics without separate engine installs.

Editors that accept a custom language server can start `slopbasher lsp` over stdin/stdout. Editors with external formatter support can use `slopbasher format --stdin-filepath <file>`.

## Inspect a rule

```sh
bun x slopbasher rules --why carbon
bun x slopbasher explain carbon/require-allowed-mentions
```

Use a pack name with `--why` and a full rule ID with `explain`. See [rules, packs and presets](./detection.md#rules-packs-and-presets) for how they fit together.

| Command | Result |
| --- | --- |
| `rules` | Active rules, their severity and where the level came from. |
| `rules --all` | Also show disabled rules and packs. |
| `rules --why <pack>` | Show the pack’s activation mode and evidence for each workspace. |
| `explain <rule>` | Read an offline example, a suggested edit and the default setting. |
| `init` | Preview a [configuration](./configuration.md). In a terminal, confirm to write it. |
| `init --yes` | Write `slopbasher.json` immediately if neither default config file exists. |

Use `--workspace` with `rules` to narrow the list. Choose either `--all` or `--why`. A noninteractive `init` prints the preview unless you pass `--yes`.

## Compare Git snapshots

```sh
bun x slopbasher check --staged
bun x slopbasher stats --changed origin/main
```

Use one [Git scope](./ci.md) with `check` or `stats`. Leave out positional paths. You can still filter by workspace.

## Reporting options

| Option | Effect |
| --- | --- |
| `--config <path>` | Read a specific JSON or JSONC file for analysis or formatting. |
| `--format <format>` | Choose `text`, `json`, `sarif` or `github`. Use text or JSON for `rules` and `explain`. |
| `--output <path>` | Write the report to a file, replacing its contents. |
| `--max-warnings <n>` | Fail above this many warnings. Set 0 to require a clean run. |
| `--no-color` | Request plain text, also the default. |
| `-h`, `--help` | Print usage. |
| `-v`, `--version` | Print the installed version. |

See [report formats and exit codes](./diagnostics.md#exit-codes) for CI integration.
