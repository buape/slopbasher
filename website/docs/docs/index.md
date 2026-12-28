# Run your first check

From the root of a project you trust, install Slopbasher and run a read-only check:

```sh
bun add -d slopbasher
bun x slopbasher
```

Use Node.js 22.12 or newer. With no arguments, Slopbasher runs `check` across the checkout. It uses the default `buape` preset and detects which packs apply to each workspace. See [which rules run by default](./detection.md) before adding [configuration](./configuration.md).

## Follow a warning back to the code

Suppose `src/save.ts` calls an async function from `draft.ts`:

```ts
import { save } from "./draft"

await save().catch(() => undefined)
console.log("Saved")
```

Here’s the relevant part of the report:

```text
src/save.ts:3:20  warn  core/no-swallowed-error
  Promise rejection is discarded without recovery.
  Propagate the rejection or handle it before continuing.
```

Open line 3, column 20. The arrow function returns `undefined` on failure. That fulfills the promise, so the next line prints “Saved” even when the save failed.

If the caller handles errors, let the rejection reach it:

```ts
await save()
console.log("Saved")
```

Run the check again for that file:

```sh
bun x slopbasher check src/save.ts
```

For an explanation in your terminal, copy the rule ID from the report:

```sh
bun x slopbasher explain core/no-swallowed-error
```

## Choose what to review next

| If you want to… | Run |
| --- | --- |
| Find the files with the most findings | `bun x slopbasher stats` |
| Review one workspace | `bun x slopbasher check --workspace apps/dashboard` |
| Check the text in a guide | `bun x slopbasher check README.md` |
| Preview import fixes | `bun x slopbasher fix --dry-run` |
| See what your branch introduces | `bun x slopbasher check --changed origin/main` |

Warnings pass by default. Errors fail the check. If a scan stops early, [read the coverage notes](./diagnostics.md) before relying on the result.

## Run a local build

If you’re working on Slopbasher itself, run `bun install --frozen-lockfile` in its checkout. Then change to the project you want to inspect and run:

```sh
bun /path/to/slopbasher/src/cli/index.ts check
```

To try the packaged CLI, run `bun pm pack` in the Slopbasher checkout. Install the resulting tarball in your target project with `bun add -d ./path/to/slopbasher-VERSION.tgz`.
