# Preview and apply fixes

Slopbasher can rewrite an import when it verifies that the project alias and the relative path reach the same file. Start with a preview:

```sh
bun x slopbasher fix src --dry-run
```

Suppose `~/*` points to `src/*`. In `src/bot/commands/close.ts`, this edit keeps the target at `src/env.ts`:

```diff
 import { log } from "~/log"
-import { env } from "../../env"
+import { env } from "~/env"
```

The preview lists each proposed replacement and reports findings against the files on disk. Check that your runtime supports the alias before applying the patch.

## Apply the patch

```sh
bun x slopbasher fix src
git diff -- src
```

Slopbasher writes eligible edits, reruns analysis and returns the status of the remaining findings. Review the diff, run the project’s typecheck and stage the changes yourself.

## Why an import needs review

An [alias suggestion](/rules/imports/prefer-project-alias) and a safe edit have different requirements. Look at `fixable` on the individual JSON finding.

- For a value import, the same file must already import a value through that alias prefix. A type-only import has no runtime lookup.
- Public entry points and explicit JavaScript extensions can affect how consumers load the module. Review those paths manually.
- Both paths must resolve to the same target in the same workspace. Check for conflicting build-tool aliases.

If a file changes during the scan, edits overlap or the result fails to parse, inspect `git diff` before retrying. Pause any editor action that rewrites files on save.

For decisions about public exports, Discord recipients or writing, open the [rule reference](/rules/) and compare the example with your code.
