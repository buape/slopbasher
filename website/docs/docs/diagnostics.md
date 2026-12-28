# Read a report

A finding gives you a location, a severity and a rule ID. When a decision involves more than one file, follow the arrows.

```text
src/billing/format.ts:7:14  warn  imports/no-single-use-export
  formatPrice has one verified reference.
  Consider moving the export to its only caller if that caller owns the behavior.
  → src/checkout/summary.ts:22:9
```

Open `format.ts` at line 7, column 14, then look at the call in `summary.ts`. Both numbers start at 1. For a dependency problem, the first location might be a package manifest.

## Decide what the reference count means

A loop that calls `formatPrice` for every item is one source reference. Follow the reported location to see how often the loop can call it.

| Finding | Question to ask |
| --- | --- |
| [One external reference](/rules/imports/no-single-use-export) | Should the checkout page own this display format? |
| [Unused export](/rules/project/unused-exports) | Can I keep the function and make it private? |
| [Unused file](/rules/project/unused-files) | Does a worker, plugin or command load this file by name? |

For a price formatter, moving the function may save a jump between files. For a refund calculation, keeping a single well-named implementation makes the business rule easier to audit.

## Check coverage

Read the notes under the findings. A missing database client can limit type information. A staged scan defers project-wide checks. If a result surprises you, look at the [active packs](./detection.md) and check which files the scan covered.

## Save a report

```sh
bun x slopbasher check --format json --output ../report.json
bun x slopbasher check --format sarif --output ../report.sarif
bun x slopbasher check --format github
```

Use GitHub output for workflow annotations and SARIF for tools that consume code-scanning results. A JSON report includes:

| Field | What to read |
| --- | --- |
| `findings` | Rule, location, severity, action, related locations and whether the finding has a fix. |
| `summary` | Error, warning, notice and fix counts, plus totals by rule, workspace and file. |
| `coverage` | Files checked, engines used, skipped paths, notes and failures. |
| `schemaVersion`, `status` | Report version and exit status. |
| `elapsedMs`, `peakMemoryKiB` | Run time and peak memory. |

A fatal input error can return just `schemaVersion`, `status` and `error`. Check the status before reading the findings array.

## Exit codes

| Code | Meaning | Next step |
| --- | --- | --- |
| 0 | Completed within the warning budget. | Review any warnings or notices. |
| 1 | Errors or too many warnings. | Open the first failing finding. |
| 2 | Invalid input or incomplete analysis. | [Resolve the failure](./troubleshooting.md) and rerun. |

With `--max-warnings 3`, three warnings pass and four fail. Without a budget, warnings alone pass. Notices do not affect the exit code. Use a single check for CI; watch keeps running across findings.
