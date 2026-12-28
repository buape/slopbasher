# Which rules run here?

If a bot and a dashboard share a repository, you can check which workspaces use Carbon:

```sh
bun x slopbasher rules --why carbon
```

For example, a bot may import Carbon while a dashboard uses React:

```text
@app/bot
  carbon: enabled (auto) · direct @buape/carbon dependency, @buape/carbon imports

@app/dashboard
  carbon: disabled (auto) · no matching evidence
```

The mode in parentheses comes from [configuration](./configuration.md). The text after it tells you what Slopbasher found. Run `bun x slopbasher rules --all --workspace @app/bot` to see individual levels.

## Presets and packs

A **preset** chooses a set of conventions. The default `buape` preset includes `recommended` and `strict`. A **pack** groups checks that apply to a particular kind of project or file. For example, a React app can use the React pack with any of those presets.

| Pack | What activates it |
| --- | --- |
| `buape` | The default team conventions. |
| `project` | A package manifest. Run a full check from the root for cross-workspace references. |
| `core`, `imports`, `architecture`, `config`, `comments` | JavaScript or TypeScript source. |
| `typescript` | TypeScript files, including TSX. |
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
- **Shared UI:** a suggested button must handle the props and children in the original JSX. [Map a shared control](./configuration.md#register-a-shared-control) if it lives outside the usual folders.
- **Design tokens:** import the stylesheet in the component or its application entry. A global `:root` color can match a literal. A component-local variable may be out of scope.
- **Database results:** generate the client and install the workspace dependencies. Slopbasher needs the query’s result type to [compare a handwritten type](/rules/typescript/prefer-derived-type).

A module-specific rule can need two packs. For example, [module boundaries](/rules/architecture/module-boundaries) belongs to `architecture` and uses the `modules` preset. Check both names with `rules --why`.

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
