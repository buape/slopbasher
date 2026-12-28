# Reading diagnostics

```text
src/billing/format.ts:7:14  warn  imports/no-single-use-export
  formatPrice has one verified reference.
  Consider moving the binding to its only consumer if it owns no separate policy.
  → src/checkout.ts:33:9
```

The first location is the declaration. The arrow points to the consumer. Line and column numbers start at one. A dependency finding may name only the manifest.

## What counts as a use?

Importing a name doesn't mean the program reads it. Calling the name twice gives two references, even if both are in one file. A call inside a loop is one source reference regardless of how often it runs. Type references count for types. A public barrel can make a binding part of a contract without calling it.

A value used only inside its defining module may need to become private. Keep its implementation. For an unreachable file, check runtime loaders, package entry points and scripts before deciding what to change. Read the coverage notes for computed imports and other uncertainty.

## Machine reports

```sh
slopbasher check --format json --output report.json
slopbasher stats --format json
slopbasher check --format sarif --output report.sarif
slopbasher check --format github
```

JSON reports include `schemaVersion`, `status`, `findings`, `summary`, `coverage`, `elapsedMs` and `peakMemoryKiB`. Inspect `related` for other locations and `fixable` for an available edit. Read `coverage.engines`, `skipped`, `notes` and `failures` before interpreting a zero count. Fatal input errors can return just the version, status and error.

SARIF carries locations and rule links. GitHub mode prints workflow annotations. Text stats group the same findings by rule, workspace and path.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | No errors and within the warning budget. |
| 1 | At least one error or too many warnings. `--max-warnings 0` fails on the first warning. |
| 2 | Invalid input, missing required analysis or execution failure. Fix the cause and rerun before trusting the result. |

A watch session continues across findings. Use a single check for CI.
