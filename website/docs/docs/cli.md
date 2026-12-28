# CLI

```sh
slopbasher
slopbasher check src scripts
slopbasher stats --workspace @app/dashboard
```

The default command is `check`. Paths and `--workspace` restrict the reported findings. Other files still supply references and project context. Use a workspace package name or its directory relative to the repository root.

## Commands

| Command | Result |
| --- | --- |
| `check [paths...]` | Run a read-only analysis. |
| `stats [paths...]` | Group the same diagnostics by rule, workspace and file in text mode. |
| `rules` | List active rules with severity, source, preset or configuration origin and fix availability. |
| `rules --all` | Include inactive rules and evidence for detected and inactive packs. |
| `rules --why carbon` | Show the evidence and mode for one pack per workspace. Use a pack name, not a rule ID. |
| `explain carbon/require-allowed-mentions` | Read the rule, example, action, alternative, limits and configuration offline. |
| `init` | Preview a minimal configuration. Confirm interactively or pass `--yes` to write it. Noninteractive preview writes nothing. Existing files are protected. |
| `fix [paths...] --dry-run` | Preview [eligible replacements](./fixes.md) without writing. |
| `fix [paths...]` | Apply verified edits, then check the result. |
| `watch [paths...]` | Rerun full analysis when discovered files or configuration change. Stop with Ctrl+C. |

Watch checks for changes about twice a second between scans. It writes a fresh report on each run. Use `--output` outside the project to retain the latest snapshot. Successive JSON reports on stdout are separate documents.

## Options

| Option | Applies to |
| --- | --- |
| `--workspace <name>` | Checks, stats, fixes, watch and rule discovery. |
| `--staged` | Check or stats against the Git index. |
| `--changed <ref>` | Check or stats against the merge base with a Git ref. |
| `--config <path>` | Select a JSON or JSONC file instead of automatic discovery. |
| `--format text\|json\|sarif\|github` | Analysis commands. Rules and explain accept text and JSON. |
| `--output <path>` | Write the report to a file instead of stdout. Use a dedicated file; existing content is replaced. |
| `--max-warnings <n>` | Fail when the warning count exceeds this nonnegative budget. |
| `--no-color` | Plain text, also the default. |
| `-h`, `--help`, `-v`, `--version` | Show usage or version and exit. |

Use one [Git scope](./ci.md) at a time, without positional path filters. Run Git checks from the repository root. See [exit codes](./diagnostics.md#exit-codes).
