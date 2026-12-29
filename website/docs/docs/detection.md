---
description: Find which Slopbasher rules apply to a workspace or file and why a rule is enabled.
---

# Which rules run here?

Run `bun x slopbasher rules` from the repository root to see which rules are active in each workspace. With no configuration, Slopbasher uses the `buape` preset and turns on packs that match your project. A TypeScript bot and a React dashboard can run different rules in the same repository. Policy rules run only with [`--staged` or `--changed <ref>`](./ci.md).

## Rules, packs and presets

| Term | What it controls | Example |
| --- | --- | --- |
| Rule | One check that can report a finding. Set its level under `rules`. | `core/arrow-functions` flags ordinary functions that could be arrows. |
| Pack | A group of related checks. Slopbasher detects packs from files and dependencies; set `packs` to override detection. The first part of a rule ID names its pack. | `core` applies where there is JavaScript or TypeScript. |
| Base preset | How many general conventions to enforce. Choose one in `extends`. | The default `buape` includes `strict`, which includes `recommended`. |

For example, `core/arrow-functions` belongs to the `core` pack and is part of the `buape` preset. Switch to `recommended` and the `core` pack stays active, but `core/arrow-functions` turns off by default. A Carbon rule such as `carbon/require-allowed-mentions` does not depend on that preset choice. It can run with any base preset when the Carbon pack applies.

Some rules need a second pack. For example, [`architecture/module-boundaries`](/rules/architecture/module-boundaries) needs both `architecture` and `modules`. See [configuration](./configuration.md) to change a preset, pack or rule.

## See what applies to your project

```sh
bun x slopbasher rules
bun x slopbasher rules --all
bun x slopbasher rules --why carbon
```

`rules` lists enabled rules and levels by workspace. Add `--all` to include disabled rules and packs. Use `--why` to see what activated a particular pack. In a repository with a bot that depends on Carbon and a dashboard that doesn't, the output might look like this:

```text
@app/bot
  carbon: enabled (auto) · direct @buape/carbon dependency

@app/dashboard
  carbon: disabled (auto) · no matching evidence
```

These commands show workspace settings. File overrides and file-specific checks can change the result. To see findings for one file, run `bun x slopbasher check` with its path.

## What Slopbasher detects

| Pack | What activates it |
| --- | --- |
| `buape` | The `buape` base preset, selected by default. |
| `project` | A package manifest. Run a full check from the root for cross-workspace references. |
| `core`, `imports`, `architecture`, `config`, `comments` | JavaScript or TypeScript source. |
| `typescript` | TypeScript files, including TSX. |
| `eslint`, `oxc`, `unicorn` | JavaScript or TypeScript source. These are bundled rule groups. |
| `async-safety` | Opt in with `extends: ["buape", "async-safety"]` to check promise handling. |
| `modules` | A module entry such as `modules/billing/index.ts` alongside files in `functions/`, `premades/`, `events/` or `commands/`. |
| `carbon` | A direct Carbon dependency or import. |
| `react` | React imports or a React dependency. |
| `web` | A browser runtime, browser entry point or DOM elements in JSX. |
| `ui` | Shared controls, configured component exports, or a React workspace with layouts, icons or theme tokens. |
| `tailwind` | A Tailwind dependency with stylesheet directives. |
| `prisma`, `drizzle`, `saykit` | The corresponding packages, imports, schemas or configuration. |
| `docs` | Markdown, MDX or JSDoc remarks. |
| `ai-writing` | Repository text in any programming language, including extensionless files. |
| `policy` | A Git checkout with enforcement settings. Use a [Git comparison](./ci.md) to review changes. |

## Why one file gets a finding

The closest workspace declared in the root manifest or workspace YAML owns the file. A pack can be active there while a particular rule still needs more evidence.

- **Carbon:** a message check follows the type of the sender or payload. A method called `reply` could belong to a different library.
- **Shared UI:** checks for shared controls, layouts, icons and design tokens also need `web`. The external spacing rule needs `tailwind`. A suggested button must handle the props and children in the original JSX. [Map a shared control](./configuration.md#register-a-shared-control) if it lives outside the usual folders.
- **Design tokens:** import the stylesheet in the component or its application entry. A global `:root` color can match a literal. A component-local variable may be out of scope.
- **Database results:** generate the client and install the workspace dependencies. Slopbasher needs the query’s result type to [compare a handwritten type](/rules/typescript/prefer-derived-type).

## Review writing across the repository

```sh
bun x slopbasher rules --why ai-writing
bun x slopbasher check README.md
```

The `docs` pack focuses on authored Markdown and skips fenced examples and quotations. The `ai-writing` pack reads text as written, including code samples, string literals, comments and test names. It skips binary files and respects project exclusions. The phrase checks target English.

The [absence narration rule](/rules/ai-writing/no-absence-narration) flags passages about removed behavior. The [test rule](/rules/ai-writing/no-absence-tests) groups nearby negative checks so you can review them together. Keep a restriction if it changes what the reader should do or protects a real requirement.

Some checks draw on [Wikipedia’s guide to signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing). Use a match to review the wording. A phrase alone can’t tell you who wrote it.

## Check the scan scope

Slopbasher follows `.gitignore` and skips symlinks, dependencies and common build directories. Recognized generated files and declarations appear under `coverage.skipped`. Use [overrides](./configuration.md) to change a rule for a particular path.
