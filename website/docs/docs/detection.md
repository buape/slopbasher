# Automatic detection

```sh
slopbasher rules --why carbon
slopbasher rules --why ui
slopbasher rules --all --format json
```

A bot and dashboard can live in the same repository. Check the workspace name on each result. A Carbon import in the bot doesn't make the dashboard's `components` array a message.

## What activates a pack?

| Pack | Evidence |
| --- | --- |
| `buape` | Default team preset. |
| `project` | Package manifest. The full graph starts from the project root. |
| `core`, `imports`, `architecture`, `config`, `comments` | JavaScript or TypeScript sources. |
| `typescript` | TypeScript source, including TSX. |
| `carbon` | Direct Carbon dependency or import. Message checks resolve the sender’s signature or the payload type. A method named `send` alone does not establish a Discord message. |
| `modules` | Module entries alongside implementation folders such as `functions` or `premades`. |
| `react`, `web` | React dependencies or imports activate React checks. DOM JSX, a browser entry or a web runtime enables web-specific control, layout, SVG and token suggestions. |
| `ui` | Shared control exports, configured component paths, or a React workspace with shared layouts, icons or theme tokens. Substitutions require a matching implementation and compatible props, including required fields, events and children. |
| `tailwind` | A Tailwind dependency and stylesheet directives enable margin utility and arbitrary color checks. |
| `docs` | Markdown, MDX or JSDoc remarks. |
| `prisma`, `drizzle`, `saykit` | Relevant client imports, packages, schemas or configuration. |
| `policy` | A Git checkout with enforcement files. Comparisons use the trusted base settings. |

The Drizzle and Prisma packs let [the derived type check](/rules/typescript/prefer-derived-type) compare handwritten rows with resolved query results. For example, this Drizzle query already infers the selected fields:

```ts
import { drizzle } from "drizzle-orm/postgres-js"
import { pgTable, text } from "drizzle-orm/pg-core"

const users = pgTable("users", { id: text("id").primaryKey() })
const db = drizzle.mock()
type User = { id: string }
const rows: User[] = await db.select().from(users)
```

Remove the repeated annotation when you can rely on inference. Use the pack overrides to disable database checks without turning off general TypeScript checks.

## Workspace versus file

Slopbasher reads workspace patterns from the root manifest or workspace YAML. The closest recognized workspace owns a file. A workspace's active list is a starting point: React checks target JSX or React imports, and prose checks skip fenced examples and quotations. Generated paths, declaration files and recognized build outputs are listed under skipped files. Adding a generated comment to ordinary source does not exclude it.

For a design-token suggestion, import the stylesheet from the component or from an application entry that imports the component. Slopbasher checks global declarations such as `:root` and skips private selectors and colors that vary by theme, including overrides in another imported stylesheet.

If a pack lacks evidence, check that the dependency belongs to the right package and the source isn't ignored. Use [a scoped configuration](./configuration.md) for exceptions. Forcing a pack on cannot create a missing shared component or prove what a dynamic loader imports.
