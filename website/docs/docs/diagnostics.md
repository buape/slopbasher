---
description: Read a finding, review related code, and preview or apply a verified lint fix.
---

# Read and resolve findings

A finding gives you a location, a severity, and a rule ID. Follow the arrow to see code that informed the finding.

```text
src/billing/format.ts:7:14  warn  imports/no-single-use-export
  formatPrice has one verified reference.
  Consider moving the export to its only caller if that caller owns the behavior.
  → src/checkout/summary.ts:22:9
```

Open `src/billing/format.ts` at line 7, column 14, and inspect the call in `src/checkout/summary.ts`. Both positions start at 1. A loop that calls `formatPrice` for every item still counts as one source reference. Decide whether the caller should own the formatting before moving the function.

To see what a rule checks and what it leaves to review, use its ID:

```sh
bun x slopbasher explain imports/no-single-use-export
```

| Finding | Before changing code |
| --- | --- |
| [One external reference](/rules/imports/no-single-use-export) | Check whether the caller should own the behavior. |
| [Unused export](/rules/project/unused-exports) | Check local uses. You may only need to remove `export`. |
| [Unused file](/rules/project/unused-files) | Check if a command, worker, or plugin loads it by name. |

## Check coverage

Read the coverage notes before acting on a surprising result. A staged scan defers project-wide checks, and missing declarations can limit type information. Exit `2` means the input was invalid or analysis was incomplete. Read `error` or `coverage.failures` before treating the findings as a complete report. See [report fields and exit codes](./cli.md#exit-codes).

## Preview and apply a fix

Use `fix --dry-run` to see whether a finding has an edit Slopbasher can apply:

```sh
bun x slopbasher fix src --dry-run
```

The preview shows replacements without writing. For example, if `~/*` maps to `src/*`, an eligible edit in `src/bot/commands/close.ts` can keep the import pointed at `src/env.ts`:

```diff
 import { log } from "~/log"
-import { env } from "../../env"
+import { env } from "~/env"
```

An import suggestion is only fixable when Slopbasher verifies that both paths reach the same target in the same workspace. A value import also needs evidence of a value import through that alias prefix in the same file. Review public entry points and explicit JavaScript extensions manually, and confirm your runtime supports the alias.

Apply the edits after reviewing the preview:

```sh
bun x slopbasher fix src
git diff -- src
```

`fix` writes eligible edits and reruns analysis. Review the diff and run the project's typecheck before staging. For a finding that remains, check `fixable` in the [JSON report](./cli.md#report-formats) and use its rule ID to decide what to change manually.
