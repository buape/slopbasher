import type { BundledRule } from "./bundled.ts"
import type { RuleId } from "./registry.ts"

export const examples = {
	"project/unused-files": {
		title: "Find the entry point for a file",
		language: "ts",
		why: "A worker loads a task by name. You can run the task in production even if a search for imports of `reset.ts` comes up empty. For a fixed set of queues, list the tasks at the point where you dispatch them.",
		example: `// worker.ts
const task = await import(\`./tasks/\${queue}.ts\`)
await task.run()`,
		action: "Trace the file back to a script, worker or application entry before deleting it.",
		alternative: `// worker.ts
const tasks = {
  reset: () => import("./tasks/reset"),
  archive: () => import("./tasks/archive")
}
const task = await tasks[queue]()
await task.run()`,
		limitations:
			"Here the caller has already narrowed `queue` to `reset` or `archive`. If a framework discovers tasks for you, register its actual entry points in the project analysis settings instead."
	},
	"project/unused-subpaths": {
		title: "Retire an unused package path",
		language: "json",
		why: "A package can keep a private import alias long after the last caller switched to a different path. In this manifest, the application still imports `#mail`.",
		example: `{
  "imports": {
    "#mail": "./src/mail.js",
    "#old-mail": "./src/legacy.js"
  }
}`,
		action: "Check consumers of the reported path before editing the package map.",
		alternative: `{
  "imports": {
    "#mail": "./src/mail.js"
  }
}`,
		limitations:
			"Removing a mapping and deleting its target are separate decisions. If you also check public exports, look for consumers in other repositories before changing a published path."
	},
	"project/unused-dependencies": {
		title: "Check who loads a runtime dependency",
		language: "json",
		why: "After a switch to `Intl.DateTimeFormat`, the application still installs a date library. The manifest is a useful place to start, but a plugin loader can also request a package by name.",
		example: '{ "dependencies": { "date-fns": "^4.0.0", "zod": "^4.0.0" } }',
		action: "Check runtime imports and plugin registration, then remove the unused package from its workspace.",
		alternative: "bun remove date-fns",
		limitations:
			"Run the command in the package that owns the dependency. Start the app and exercise the feature that used the library before committing the manifest and lockfile.",
		alternativeLanguage: "sh"
	},
	"project/unused-dev-dependencies": {
		title: "Trace a tool back to a build step",
		language: "json",
		why: "The build runs `tsc`, but the workspace also installs a bundler. Check the release workflow and local scripts before deciding which tool still earns its place.",
		example: `{
  "scripts": { "build": "tsc" },
  "devDependencies": { "typescript": "^5.0.0", "tsup": "^8.0.0" }
}`,
		action: "Check CI and tool configuration before removing a development dependency.",
		alternative: `bun remove tsup
bun run build`,
		limitations:
			"A release command maintained outside the checkout can still use the binary. Run that command from a clean install if this package ships separately.",
		alternativeLanguage: "sh"
	},
	"project/referenced-optional-peers": {
		title: "Decide whether a peer is optional",
		language: "json",
		why: "Imagine a package that imports React at the top of its only entry point. Everyone who loads the package needs React, even if the manifest tells the installer otherwise.",
		example: `{
  "peerDependencies": { "react": "^19.0.0" },
  "peerDependenciesMeta": { "react": { "optional": true } }
}`,
		action: "Require the peer if every caller loads it. Otherwise isolate the integration that uses it.",
		alternative: '{ "peerDependencies": { "react": "^19.0.0" } }',
		limitations:
			"Checks static imports, re-exports and direct top-level require calls from the package root. Peers confined to a separate adapter or loaded on demand can stay optional."
	},
	"project/unlisted-dependencies": {
		title: "Declare a dependency where you import it",
		language: "ts",
		why: "An app can find a package installed by a sibling workspace. Deploy that app on its own and the import can fail at startup.",
		example: `// apps/api/src/config.ts
import { z } from "zod"

export const port = z.coerce.number().parse(process.env.PORT)`,
		action: "Declare the package in the workspace that imports it.",
		alternative: `cd apps/api
bun add zod`,
		limitations:
			"Use a runtime dependency for this example because the server parses the port at startup. For a package used only by build tooling, use the development dependency flag.",
		alternativeLanguage: "sh"
	},
	"project/unlisted-binaries": {
		title: "Give a script its own executable",
		language: "json",
		why: "Your shell may find `tsx` on your laptop while a clean CI runner only has the binaries installed for this workspace.",
		example: '{ "scripts": { "seed": "tsx scripts/seed.ts" } }',
		action: "Declare the package that provides the command in the workspace running the script.",
		alternative: "bun add -d tsx",
		limitations:
			"Use a runtime dependency if production runs the script after pruning development packages. For a system command, check the runner image instead.",
		alternativeLanguage: "sh"
	},
	"project/unresolved-imports": {
		title: "Fix an import that points to the wrong file",
		language: "ts",
		why: "From `src/routes/invite.ts`, a path starting with `./` looks inside `routes`. The mailer in this project lives one directory higher, at `src/mail.ts`.",
		example: `// src/routes/invite.ts
import { send } from "./mail"`,
		action: "Check the target path, filename case and any alias mapping from the importing file.",
		alternative: `// src/routes/invite.ts
import { send } from "../mail"`,
		limitations:
			"If the target is generated, run the project’s generation step first. A path that works on a case-insensitive laptop can still fail on Linux."
	},
	"project/unused-exports": {
		title: "Make a local value private",
		language: "ts",
		why: "The mailer reads `timeout` every time it sends a request. Does any other module need to import that setting?",
		example: `export const timeout = 5000
export const send = (body: string) =>
  post(body, { timeout })`,
		action: "Check external consumers before making the export private.",
		alternative: `const timeout = 5000
export const send = (body: string) =>
  post(body, { timeout })`,
		limitations:
			"Follow the related locations to see local reads. A published package can have callers outside this checkout, so check its documented API before changing an export."
	},
	"project/unused-types": {
		title: "Keep an implementation type local",
		language: "ts",
		why: "Callers can pass a draft to `save` without importing its type by name. Exporting `Draft` separately gives them another API to depend on.",
		example: `export type Draft = { title: string }
export const save = (draft: Draft) => db.insert(draft)`,
		action: "Keep the type local if only this module needs its name.",
		alternative: `type Draft = { title: string }
export const save = (draft: Draft) => db.insert(draft)`,
		limitations:
			"Check the package’s declaration files and downstream type imports. Consumers of a library may need to name a type even when every local call uses inference."
	},
	"project/unused-namespace-exports": {
		title: "Check values behind a namespace import",
		language: "ts",
		why: "An import like `import * as prices` puts a whole module under one name. Here the receipt uses `prices.format`, while `round` only helps the formatter.",
		example: `// prices.ts
export const round = (n: number) => Math.round(n)
export const format = (cents: number) => (round(cents) / 100).toFixed(2)

// receipt.ts
import * as prices from "./prices"
printTotal(prices.format(total))`,
		action: "Check which properties callers read before making a namespace export private.",
		alternative: `// prices.ts
const round = (n: number) => Math.round(n)
export const format = (cents: number) => (round(cents) / 100).toFixed(2)`,
		limitations:
			"If a caller passes the whole namespace to a plugin or reads prices[key], inspect how it chooses the key. A direct property search can miss that use."
	},
	"project/unused-namespace-types": {
		title: "Check type names behind a namespace import",
		language: "ts",
		why: "The editor names `Api.Draft` and infers the result of `Api.save`. A separate export for `Receipt` only helps callers that refer to it by name.",
		example: `// api.ts
export type Draft = { title: string }
export type Receipt = { id: string }
export const save = (draft: Draft): Receipt => store(draft)

// editor.ts
import * as Api from "./api"
const draft: Api.Draft = { title: "Notes" }
const receipt = Api.save(draft)`,
		action: "Look for consumers of the qualified type name before changing its visibility.",
		alternative: `// api.ts
export type Draft = { title: string }
type Receipt = { id: string }
export const save = (draft: Draft): Receipt => store(draft)`,
		limitations:
			"Check downstream declarations as well as application code. Keep the export if library users need to annotate their own receipts."
	},
	"project/unused-enum-members": {
		title: "Preserve stored enum values",
		language: "ts",
		why: "Suppose a database stores `Sent` as `2`. Deleting a member in the middle of an automatically numbered enum would change the number written for every new sent message.",
		example: `enum State {
  Draft,
  Queued,
  Sent
}`,
		action: "Check stored values and wire formats before changing an enum.",
		alternative: `enum State {
  Draft = 0,
  Sent = 2
}`,
		limitations:
			"Only retire Queued after checking for rows, messages and older clients that still use 1. If they exist, keep that member until those readers and writers agree."
	},
	"project/unused-namespace-members": {
		title: "Trim a TypeScript namespace",
		language: "ts",
		why: "Callers use `Files.path` to build download URLs. Only the namespace itself needs the directory name.",
		example: `export namespace Files {
  export const root = "/downloads"
  export const path = (name: string) => \`\${root}/\${name}\`
}`,
		action: "Keep the member private if callers only use the enclosing namespace’s other members.",
		alternative: `export namespace Files {
  const root = "/downloads"
  export const path = (name: string) => \`\${root}/\${name}\`
}`,
		limitations:
			"Check for merged namespace declarations in other files before changing visibility. This rule deals with a declared namespace, distinct from a module imported with `import * as`."
	},
	"project/duplicate-exports": {
		title: "Choose one name for a binding",
		language: "ts",
		why: "Both imports lead to the same function. If one team imports `load` and another imports `fetchProfile`, a search for either name will miss callers.",
		example: `const load = (id: string) => api.profiles.get(id)
export { load, load as fetchProfile }`,
		action: "Choose one public name and update its callers together.",
		alternative: "export const fetchProfile = (id: string) => api.profiles.get(id)",
		limitations:
			"A compatibility alias may be part of a published API. Keep it through the promised support period."
	},
	"project/unused-catalog-entries": {
		title: "Remove an unused version from a catalog",
		language: "json",
		why: "The workspace pins two packages in its shared catalog, but only `zod` has a matching `catalog:` dependency. Updating the other pin has no effect on those installs.",
		example: '{ "catalog": { "zod": "^4.0.0", "tsx": "^4.0.0" } }',
		action: "Check package manifests and named catalogs, then retire the unused version entry.",
		alternative: '{ "catalog": { "zod": "^4.0.0" } }',
		limitations:
			"A workspace that declares its own version of `tsx` uses that version directly. If it should follow the catalog, change the workspace reference instead."
	},
	"project/unresolved-catalog-references": {
		title: "Point a package at the right catalog",
		language: "json",
		why: "The root manifest puts `tsx` under `catalogs.tools`. An empty catalog name selects the default catalog, so the workspace looks in the wrong place.",
		example: '{ "devDependencies": { "tsx": "catalog:" } }',
		action: "Match the dependency name and catalog name to the entry in the workspace root.",
		alternative: '{ "devDependencies": { "tsx": "catalog:tools" } }',
		limitations:
			"If the package belongs in the default catalog, declare it there instead. Run the workspace install to verify the reference resolves."
	},
	"project/cycles": {
		title: "Break a runtime import cycle",
		language: "ts",
		why: "The router loads the auth middleware, which reads a constant from the router during startup. Depending on which module runs first, that read can happen before the constant has a value.",
		example: `// router.ts
import { guard } from "./auth"
export const login = "/login"
router.use(guard)

// auth.ts
import { login } from "./router"
export const guard = requireLogin(login)`,
		action: "Follow the cycle through the related locations and move the shared value to a module both sides can load.",
		alternative: `// paths.ts
export const login = "/login"

// auth.ts
import { login } from "./paths"
export const guard = requireLogin(login)

// router.ts
import { guard } from "./auth"
router.use(guard)`,
		limitations:
			"If a dependency only supplies a TypeScript type, use `import type`. For runtime values, check which modules read them during initialization."
	},
	"core/no-redundant-alias": {
		title: "Use the value you already have",
		language: "ts",
		why: "To find where a request goes, a reader has to follow `target` back to `endpoint`. Both names point to the same value for the entire request.",
		example: `const target = endpoint
await fetch(target, options)`,
		action: "Use the original binding when the second name adds no meaning.",
		alternative: "await fetch(endpoint, options)",
		limitations:
			"Keep a name that records a meaningful distinction, such as a snapshot of mutable state. This check looks at simple const assignments."
	},
	"core/no-pass-through-wrapper": {
		title: "Call the function that does the work",
		language: "ts",
		why: "Opening `loadMember` takes you straight to `fetchMember` with the same ID. The extra function gives a caller another definition to navigate.",
		example: `const loadMember = (id: string) => fetchMember(id)
const owner = await loadMember(ownerId)`,
		action: "Call the underlying function directly when the wrapper only forwards its arguments.",
		alternative: "const owner = await fetchMember(ownerId)",
		limitations:
			"A wrapper can be the right place to enforce access checks, bind a receiver or adapt a public API. Preserve that boundary if callers rely on it."
	},
	"core/no-low-use-helper": {
		title: "Put a short expression next to its use",
		language: "ts",
		why: "The label reads more easily when you can see the two names and the separator together. The helper has one caller and simply joins two strings.",
		example: `const joinNames = (a: string, b: string) => \`\${a} \${b}\`
const label = joinNames(firstName, lastName)`,
		action: "Inline a short expression when its name adds little for the reader.",
		alternative: "const label = `${firstName} ${lastName}`",
		limitations:
			"Slopbasher checks short private expressions with one or two references. Keep a named calculation when it captures a business rule, such as how to round a refund."
	},
	"core/no-swallowed-error": {
		title: "Let the caller know a save failed",
		language: "ts",
		why: "The success toast runs even when the server rejects the save. Returning `undefined` from the rejection handler lets execution continue to the next line.",
		example: `await save(draft).catch(() => undefined)
showToast("Saved")`,
		action: "Propagate the rejection or handle it before continuing.",
		alternative: `await save(draft)
showToast("Saved")`,
		limitations:
			"This version assumes the caller handles errors. If this is the last handler, show a recovery action here and return before the success path."
	},
	"core/arrow-functions": {
		title: "Use an arrow for an ordinary function",
		language: "ts",
		why: "Buape uses arrows for standalone functions like this label formatter. The parameter types and return value stay together at the point of definition.",
		example: `function label(count: number) {
  return \`\${count} open\`
}`,
		action: "Check hoisting and the function’s receiver before converting it to an arrow.",
		alternative: "const label = (count: number) => `${count} open`",
		limitations:
			"Keep a declaration if a caller needs it before this line. Generators, overloaded declarations and functions that rely on their own `this` or `arguments` need different treatment."
	},
	"imports/no-single-use-export": {
		title: "Put a helper near its only caller",
		language: "ts",
		why: "Follow the arrow in the report from `formatTotal` to the checkout page. If checkout owns this display format, you can edit the label and its formatting together.",
		example: `// format.ts
export const formatTotal = (cents: number) => \`$\${(cents / 100).toFixed(2)}\`

// checkout.ts
import { formatTotal } from "./format"
summary.textContent = formatTotal(total)`,
		action: "Consider moving the export to its only caller if that caller owns the behavior.",
		alternative: `// checkout.ts
const formatTotal = (cents: number) => \`$\${(cents / 100).toFixed(2)}\`
summary.textContent = formatTotal(total)`,
		limitations:
			"Keep a dedicated module for shared policy or a stable boundary. Direct construction in a Carbon Client's commands or listeners array is excluded."
	},
	"imports/no-redundant-reexport": {
		title: "Import from the defining module",
		language: "ts",
		why: "The internal `labels.ts` file only forwards a constant. A caller can go straight to the source.",
		example: `// labels.ts
export { currency } from "./settings"

// invoice.ts
import { currency } from "./labels"`,
		action: "Import from the defining module if the forwarding file serves no public API.",
		alternative: `// invoice.ts
import { currency } from "./settings"`,
		limitations:
			"Keep a package entry point or an intentional public façade. Remove the forwarding file only after every caller has a route to the original export."
	},
	"imports/prefer-project-alias": {
		title: "Use the import alias for this workspace",
		language: "ts",
		why: "In `src/bot/commands/close.ts`, counting parent directories obscures the destination. Here `~/*` maps to `src/*` and the file already imports a value through that alias.",
		example: `import { log } from "~/log"
import { env } from "../../env"`,
		action: "Use the configured alias that resolves to the same module.",
		alternative: `import { log } from "~/log"
import { env } from "~/env"`,
		limitations:
			"Preview the edit with `fix --dry-run`. For a value import, the file must already use that alias prefix for a value. Check that your runtime resolves the alias too."
	},
	"typescript/no-single-use-type": {
		title: "Keep a small type next to its parameter",
		language: "tsx",
		why: "A reader has to jump to `LabelProps` to find out that this component takes one string. An inline annotation keeps the whole signature in view.",
		example: `type LabelProps = { text: string }
const Label = ({ text }: LabelProps) => <span>{text}</span>`,
		action: "Inline a small private type or let TypeScript infer it.",
		alternative: "const Label = ({ text }: { text: string }) => <span>{text}</span>",
		limitations:
			"Keep a name for recursive types, domain concepts and contracts that deserve documentation. The check targets a simple private shape with one verified use."
	},
	"typescript/no-double-assertion": {
		title: "Construct the value the type promises",
		language: "ts",
		why: "The cast changes what TypeScript accepts, but `member` is still a number at runtime. A caller that reads `member.id` expects a string.",
		example: `type Member = { id: string }
declare const id: number
const member = id as unknown as Member`,
		action: "Convert the value or validate it before treating it as the target type.",
		alternative: `type Member = { id: string }
declare const id: number
const member: Member = { id: String(id) }`,
		limitations:
			"For data from a request, validate the shape at the boundary. This rule focuses on unrelated types bridged through `any` or `unknown`. Overlapping union members can make the comparison inconclusive."
	},
	"typescript/no-redundant-annotation": {
		title: "Let TypeScript infer a primitive",
		language: "ts",
		why: "TypeScript already infers `number` for the mutable counter. You can increment it in either version.",
		example: `let retries: number = 0
retries += 1`,
		action: "Remove a repeated primitive annotation when the inferred type stays the same.",
		alternative: `let retries = 0
retries += 1`,
		limitations:
			'The annotation in `const mode: string = "live"` deliberately widens the inferred literal. Keep it if callers rely on that wider type.'
	},
	"typescript/prefer-derived-type": {
		title: "Let the query define the result type",
		language: "ts",
		why: "If `loadUser` starts returning a different selection, the handwritten `User` type becomes a second place to edit. The call already describes the result.",
		example: `declare const loadUser: () => Promise<{ id: string; name: string }>

type User = { id: string; name: string }
const user: User = await loadUser()`,
		action: "Infer the value from the call. Derive a shared type from the return type if you need a name.",
		alternative: `declare const loadUser: () => Promise<{ id: string; name: string }>

const user = await loadUser()
type User = Awaited<ReturnType<typeof loadUser>>`,
		limitations:
			"Drop the last line if only the local value needs a type. Slopbasher compares the declared return and local shape in both directions. It can follow resolved Prisma and Drizzle selections, including arrays of rows."
	},
	"architecture/max-exports": {
		title: "Split a file along feature boundaries",
		language: "ts",
		why: "Suppose the team sets `architecture/max-exports` to 2 for `invoice.ts`. The first two exports below calculate an invoice. The third talks to the mail service, so it has a natural home of its own.",
		example: `// invoice.ts
export const net = (gross: number, tax: number) => gross - tax
export const tax = (gross: number, rate: number) => gross * rate
export const sendInvoice = (id: string) => mail.send({ invoiceId: id })`,
		action: "Group exports by the feature that changes them.",
		alternative: `// totals.ts
export const net = (gross: number, tax: number) => gross - tax
export const tax = (gross: number, rate: number) => gross * rate

// sendInvoice.ts
export const sendInvoice = (id: string) => mail.send({ invoiceId: id })`,
		limitations:
			"The default limit is 12 exported functions and classes, including callable constants. Slopbasher skips types, re-exports, index files and config files. Keep a cohesive module together if splitting it would make it harder to use."
	},
	"architecture/module-boundaries": {
		title: "Call another module through its entry point",
		language: "ts",
		why: "Billing needs the staff lookup. A direct import from `staff/functions` also ties billing to the staff team’s folder structure.",
		example: `// modules/billing/index.ts
import { findStaff } from "../staff/functions/findStaff"`,
		action: "Use the other module’s public entry point.",
		alternative: `// modules/staff/index.ts
export { findStaff } from "./functions/findStaff"

// modules/billing/index.ts
import { findStaff } from "../staff"`,
		limitations:
			"First check whether the other module already exposes the operation. A private handler may assume its caller has checked permissions. Expose a safe operation rather than re-exporting that handler."
	},
	"architecture/module-layout": {
		title: "Separate module logic from message builders",
		language: "text",
		why: "In a module with an `index.ts` entry, keep the calculation where a job or command can call it. Put the message builder in `premades/` so the preview and the live command can share it.",
		example: `modules/billing/
  index.ts
  calculateTotal.ts
  functions/
    paidMessage.ts`,
		action: "Move reusable logic to functions/ and message builders to premades/.",
		alternative: `modules/billing/
  index.ts
  functions/
    calculateTotal.ts
  premades/
    paidMessage.ts`,
		limitations:
			"Keep module configuration in config.ts and event or command handlers in their own folders. Check imports after moving files, especially paths used by dynamic loaders."
	},
	"architecture/no-duplicated-registry": {
		title: "Build choices from the registry",
		language: "ts",
		why: "Adding a currency to the registry should also make it available in the command. A second list can fall out of sync the next time you add a key.",
		example: `// currencies.ts
export const currencyRegistry = { usd: 2, jpy: 0 }

// command.ts
const choices = ["usd", "jpy"]`,
		action: "Read the choices from the registry when they represent the same set.",
		alternative: `// command.ts
import { currencyRegistry } from "./currencies"
const choices = Object.keys(currencyRegistry)`,
		limitations:
			"Slopbasher compares literal keys across files, ignoring order. Apply a deliberate sort or filter if the command has its own presentation order or permissions. List other sources under `registries` in your configuration."
	},
	"config/no-aliased-export": {
		title: "Read a setting from its owner",
		language: "ts",
		why: "Someone tracing the support channel has to follow a second exported constant to discover which setting controls it. Reading from `globalConfig` keeps that relationship visible.",
		example: `// channels.ts
import { globalConfig } from "./config"
export const support = globalConfig.supportChannel

// notify.ts
import { support } from "./channels"
await send(support, message)`,
		action: "Read the setting directly from its configuration object.",
		alternative: `// notify.ts
import { globalConfig } from "./config"
await send(globalConfig.supportChannel, message)`,
		limitations:
			"Use `configObjects` to name other configuration owners. An adapter that validates or transforms a setting has a separate responsibility."
	},
	"config/prefer-module-local": {
		title: "Keep a setting with the module that reads it",
		language: "ts",
		why: "Billing owns every read of `invoiceColor`. Moving the setting into the module makes it easier to find when editing invoice messages.",
		example: `// config.ts
export const globalConfig = { invoiceColor: "blue" }

// modules/billing/index.ts
import { globalConfig } from "../../config"
renderInvoice(globalConfig.invoiceColor)`,
		action: "Move the key to the owning module if all its readers belong there.",
		alternative: `// modules/billing/config.ts
export const invoiceColor = "blue"

// modules/billing/index.ts
import { invoiceColor } from "./config"
renderInvoice(invoiceColor)`,
		limitations:
			"Follow the related locations before moving the key. A framework that receives the entire configuration object can read it indirectly. Check deployment configuration as well."
	},
	"carbon/require-allowed-mentions": {
		title: "Set a mention policy on the reply",
		language: "ts",
		why: "A support bot repeats a ticket title supplied by a member. If the title contains `@everyone`, should the bot notify the channel? Put that decision on the outgoing message.",
		example: `import type { CommandInteraction } from "@buape/carbon"

const reply = (interaction: CommandInteraction, title: string) =>
  interaction.reply({ content: title })`,
		action: "Set allowedMentions on the message and list any intended recipients.",
		alternative: `import type { CommandInteraction } from "@buape/carbon"

const reply = (interaction: CommandInteraction, title: string) =>
  interaction.reply({
    content: title,
    allowedMentions: { parse: [] }
  })`,
		limitations:
			"Place the policy beside content or components. Slopbasher follows typed message payloads, paginator pages and resolved send methods. Check the coverage notes if an object spread supplies the policy."
	},
	"carbon/no-broad-mentions": {
		title: "Limit a notification to the intended person",
		language: "ts",
		why: "An assignment message should notify the owner. Allowing every user mention also lets IDs in a member’s note trigger notifications.",
		example: `import { AllowedMentionsTypes } from "@buape/carbon"

await interaction.reply({
  content: \`<@\${ownerId}> \${note}\`,
  allowedMentions: { parse: [AllowedMentionsTypes.Users] }
})`,
		action: "Disable broad parsing and allow only the intended user or role IDs.",
		alternative: `await interaction.reply({
  content: \`<@\${ownerId}> \${note}\`,
  allowedMentions: { parse: [], users: [ownerId] }
})`,
		limitations:
			"Choose IDs from the assignment or permission check. For a quiet receipt, leave the users list out. Review roles and everyone separately when building an announcement."
	},
	"carbon/no-malformed-mentions": {
		title: "Use the right Discord mention syntax",
		language: "ts",
		why: "A role reference uses `<@&ID>`. Adding the channel marker `#` inside the same brackets produces a string Discord can’t render as that role.",
		example: `await interaction.reply({
  content: \`<@&#\${roleId}>\`,
  allowedMentions: { parse: [] }
})`,
		action: "Correct the mention syntax and check who should receive a notification.",
		alternative: `await interaction.reply({
  content: \`<@&\${roleId}>\`,
  allowedMentions: { parse: [] }
})`,
		limitations:
			"The corrected message displays the role quietly. To teach the syntax, put the literal example in inline code. The rule also checks escaped mentions in `TextDisplay` content."
	},
	"carbon/use-contexts": {
		title: "Set where a command can run",
		language: "ts",
		why: "Carbon reads `contexts` when it builds a command’s registration data. A property named `interactionContextTypes` leaves the inherited settings in effect.",
		example: `import { Command, InteractionContextType } from "@buape/carbon"

abstract class ServerCommand extends Command {
  interactionContextTypes = [InteractionContextType.Guild]
}`,
		action: "Set contexts on the Carbon command and register the updated command.",
		alternative: `import { Command, InteractionContextType } from "@buape/carbon"

abstract class ServerCommand extends Command {
  contexts = [InteractionContextType.Guild]
}`,
		limitations:
			"Keep the contexts your command supports. The example uses Guild because the command needs a server. Check member permissions separately inside the handler."
	},
	"carbon/custom-id-params": {
		title: "Name each field in a component ID",
		language: "ts",
		why: "With two positional numbers in a button ID, a handler can easily mistake the page number for the case number. Named fields make the meaning visible at both ends.",
		example: `// Inside a Carbon Button subclass
customId = "close:123;2"`,
		action: "Use key:field=value and separate additional fields with semicolons.",
		alternative: `// Inside the same button
customId = "close:case=123;page=2"`,
		limitations:
			"Update the handler to read the named fields. Check buttons that users can still click on older messages before changing the format. Slopbasher can check literal segments and some positional reads."
	},
	"carbon/components-v2": {
		title: "Build the reply with Components V2",
		language: "ts",
		why: "The confirmation only needs one line of text. A `TextDisplay` can render that line directly, and a `Container` groups it with any actions you add later.",
		example: `await interaction.reply({
  embeds: [new Embed({ description: "Payment received" })],
  allowedMentions: { parse: [] }
})`,
		action: "Build the outgoing message with Components V2 and preserve its mention policy.",
		alternative: `import { Container, TextDisplay } from "@buape/carbon"

await interaction.reply({
  components: [new Container([new TextDisplay("Payment received")])],
  allowedMentions: { parse: [] }
})`,
		limitations:
			"Check the rendered result for links, images and actions. A message you receive can still contain embeds; this rule targets creation and outgoing payloads."
	},
	"carbon/prefer-client-method": {
		title: "Fetch a user through the Carbon client",
		language: "ts",
		why: "This command needs a user’s name. Carbon already knows the route and can return a cached user, so the command can work with a user object directly.",
		example: `const response = await client.rest.get(Routes.user(userId))
const user = response as APIUser
return user.username`,
		action: "Check the client method’s cache behavior and return type before switching.",
		alternative: `const user = await client.fetchUser(userId)
return user.username`,
		limitations:
			"Keep the REST request when a caller needs raw response fields or request options. Slopbasher checks the installed client for the method and skips calls passed directly into a response validator."
	},
	"carbon/no-direct-api-url": {
		title: "Send Discord requests through the client",
		language: "ts",
		why: "Hardcoding the API path in a command makes that command responsible for authentication and versioning. Here the application already has a Carbon client for the same bot.",
		example: `const response = await fetch(
  "https://discord.com/api/v10/users/123456789012345678",
  { headers: botHeaders }
)
const user = await response.json()
return user.username`,
		action: "Use a client method or the project’s shared transport with the same credentials.",
		alternative: `const user = await client.fetchUser("123456789012345678", true)
return user.username`,
		limitations:
			"This lookup requests fresh data. For a user-authorized operation, keep the user’s credentials and permissions. Check the response shape before replacing a raw request with a model."
	},
	"carbon/prefer-premade": {
		title: "Send the same message the catalog previews",
		language: "ts",
		why: "Suppose the catalog calls `saved()` in its `payloads` array. The command below rebuilds that exact confirmation. Editing the preview would leave the live reply unchanged.",
		example: `// modules/billing/commands/save.ts
await interaction.reply({
  components: [new TextDisplay("Saved")],
  allowedMentions: { parse: [] }
})`,
		action: "Call the registered message builder identified in the finding.",
		alternative: `// modules/billing/commands/save.ts
import { saved } from "../premades/saved"

await interaction.reply(saved())`,
		limitations:
			"Follow the related locations to the builder and its registration in `message-catalog.ts`. The check compares the static fields, component order, constructors and mention policy of zero-argument premades."
	},
	"carbon/no-catalog-builders": {
		title: "Render live messages in the preview catalog",
		language: "ts",
		why: "If the catalog constructs its own confirmation, a reviewer can approve a preview that users never see. Import the function the command calls.",
		example: `// scripts/message-catalog.ts
import { TextDisplay } from "@buape/carbon"

const preview = {
  components: [new TextDisplay("Saved")],
  allowedMentions: { parse: [] }
}
export const catalog = [{ title: "Saved", payloads: [preview] }]`,
		action: "Call the live premade from the catalog’s payload list.",
		alternative: `// scripts/message-catalog.ts
import { saved } from "../modules/billing/premades/saved"

export const catalog = [{ title: "Saved", payloads: [saved()] }]`,
		limitations:
			"Keep sample data in the catalog and rendering logic in the premade. The rule checks Carbon constructors in message-catalog files when the modules pack is active."
	},
	"react/no-pass-through-component": {
		title: "Render the component that owns the UI",
		language: "tsx",
		why: "Opening `ProfilePanel` takes you straight to `Card`. Every prop goes through untouched, so callers can use the same props on `Card`.",
		example: `const ProfilePanel = (props: CardProps) => <Card {...props} />

const Profile = () => <ProfilePanel title="Profile" />`,
		action: "Render the child directly if the wrapper adds no behavior.",
		alternative: 'const Profile = () => <Card title="Profile" />',
		limitations:
			"Keep components that supply defaults, handle permissions or serve as framework entry points. Check routes before replacing a component that a router loads by name."
	},
	"react/no-pass-through-hook": {
		title: "Call the hook that supplies the data",
		language: "tsx",
		why: "The `useProfile` name suggests that the hook selects profile fields. It returns the full `useUser` result and forwards the only argument unchanged.",
		example: `const useProfile = (id: string) => useUser(id)

const Profile = ({ id }: Props) => {
  const user = useProfile(id)
  return <h1>{user.name}</h1>
}`,
		action: "Use the underlying hook directly when both hooks have the same contract.",
		alternative: `const Profile = ({ id }: Props) => {
  const user = useUser(id)
  return <h1>{user.name}</h1>
}`,
		limitations:
			"A hook that selects fields, combines state or hides a provider behind a public API can deserve its own name. Keep the hook call at the top level of the component."
	},
	"react/no-redundant-prop-forwarding": {
		title: "Shorten a chain of forwarded props",
		language: "jsx",
		why: "`Body` forwards `theme` to `Footer` without reading it. If the middle component only relays that prop, `Page` can render `Footer` directly.",
		example: `const Footer = ({ theme }) => <footer className={theme} />
const Body = ({ theme }) => <Footer theme={theme} />
const Page = ({ theme }) => <Body theme={theme} />`,
		action: "Follow the prop through the reported components and pass the child directly where practical.",
		alternative: `const Footer = ({ theme }) => <footer className={theme} />
const Page = ({ theme }) => <Footer theme={theme} />`,
		limitations:
			"If `Body` owns a layout, keep the layout and pass a rendered footer through its children. Keep the prop when the layout itself uses the theme."
	},
	"ui/prefer-shared-control": {
		title: "Use the project’s button",
		language: "tsx",
		why: "Suppose `Button` forwards native button props and applies the project’s focus styles. The form can use it while keeping the browser’s submit behavior.",
		example: `const Save = () => (
  <form onSubmit={save}>
    <button type="submit" disabled={pending}>Save</button>
  </form>
)`,
		action: "Use the shared control if it preserves the required browser behavior.",
		alternative: `import { Button } from "./components/ui/button"

const Save = () => (
  <form onSubmit={save}>
    <Button type="submit" disabled={pending}>Save</Button>
  </form>
)`,
		limitations:
			"Check the related implementation for props, children and required fields. Try submitting with the keyboard and check the disabled state. Specialized inputs and compound selects may need a different control."
	},
	"ui/prefer-shared-layout": {
		title: "Give the page header its title and action",
		language: "tsx",
		why: "This page duplicates the layout that `PageHeader` uses for a heading and a button. Pass the button as the action so the layout can position it consistently on narrow screens.",
		example: `const Members = () => (
  <header>
    <h1>Members</h1>
    <Button onClick={invite}>Invite</Button>
  </header>
)`,
		action: "Use the matching header and pass the existing action through its slot.",
		alternative: `const Members = () => (
  <PageHeader
    title="Members"
    actions={<Button onClick={invite}>Invite</Button>}
  />
)`,
		limitations:
			"Check whether the shared component calls the slot `action` or `actions`. Slopbasher compares the heading level and accepted props of `PageHeader` and `SectionHeader`."
	},
	"ui/prefer-variant": {
		title: "Select the button variant by name",
		language: "tsx",
		why: "The button’s `link` variant already supplies these classes. Selecting it by name lets the design system update the link style in one place.",
		example: `import { Button } from "./components/ui/button"

<Button className="text-primary underline-offset-4 hover:underline">
  Details
</Button>`,
		action: "Replace the matching class list with the component’s variant prop.",
		alternative: `import { Button } from "./components/ui/button"

<Button variant="link">Details</Button>`,
		limitations:
			"The match comes from the component’s `class-variance-authority` definition. Slopbasher compares static class lists and checks that the button accepts the variant. A link-styled button still behaves like a button."
	},
	"ui/prefer-design-token": {
		title: "Choose a color by its role",
		language: "tsx",
		why: "The imported theme defines `--success: #157060` on `:root`. A paid invoice should follow that token when the team adjusts its success color.",
		example: `import "./theme.css"

const Status = () => <span style={{ color: "#157060" }}>Paid</span>`,
		action: "Choose the matching token if it represents the same UI state.",
		alternative: `import "./theme.css"

const Status = () => <span style={{ color: "var(--success)" }}>Paid</span>`,
		limitations:
			"Two tokens can share a color today and diverge later. Check the related stylesheet for the intended role. Slopbasher looks for global values imported by the component or its app entry and skips conflicting theme values."
	},
	"ui/prefer-icon-asset": {
		title: "Reuse a matching SVG icon",
		language: "tsx",
		why: "The navigation button repeats the `viewBox` and path from `ChevronIcon`. Importing the icon keeps the stroke and geometry consistent across menus.",
		example: `<button aria-label="Expand">
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M1 4L8 11L15 4" fill="none" stroke="currentColor" />
  </svg>
</button>`,
		action: "Import the shared icon and preserve the control’s accessible name.",
		alternative: `import { ChevronIcon } from "./components/icons/ChevronIcon"

<button aria-label="Expand">
  <ChevronIcon />
</button>`,
		limitations:
			"This example assumes `ChevronIcon` renders the same decorative SVG. Check transforms, stroke and fill. A different `viewBox` can change how the icon fits even if the path data looks identical."
	},
	"ui/no-external-spacing": {
		title: "Let the parent space its children",
		language: "jsx",
		why: "Putting a top margin on every card leaves a gap above the first one, even when a page renders a single card. A parent grid can add space only between siblings.",
		example: `// components/ui/Card.tsx
export const Card = ({ children }) => (
  <section className="mt-6 p-4">{children}</section>
)`,
		action: "Move outer spacing to the parent layout and keep internal padding on the component.",
		alternative: `// components/ui/Card.tsx
export const Card = ({ children }) => (
  <section className="p-4">{children}</section>
)

// Overview.tsx
export const Overview = () => (
  <div className="grid gap-6">
    <Card>Balance</Card>
    <Card>Invoices</Card>
  </div>
)`,
		limitations:
			"This check looks for Tailwind margin utilities on shared component roots. Review each caller when changing a shared component’s outer spacing."
	},
	"ui/no-instruction-leaks": {
		title: "Replace drafting instructions in the UI",
		language: "tsx",
		why: "An instruction in an `aria-label` reaches screen reader users even when the icon looks finished. Give the control a name that describes the action.",
		example: `<button aria-label="Insert description here" onClick={archive}>
  <ArchiveIcon />
</button>`,
		action: "Replace the placeholder with the text a user should see or hear.",
		alternative: `<button aria-label="Archive invoice" onClick={archive}>
  <ArchiveIcon />
</button>`,
		limitations:
			"Check visible JSX text, alt text, titles, placeholders and accessible labels. If your app translates the label, verify the rendered value in each supported locale."
	},
	"comments/no-banner": {
		title: "Explain why the order matters",
		language: "ts",
		why: "A row of dashes tells you where the settings start. The detail worth preserving is which setting wins when both objects contain the same key.",
		example: `// ---------- Settings ----------
const settings = { ...defaults, ...userSettings }`,
		action: "Replace a divider with a useful name or a comment that explains a constraint.",
		alternative: `// A user preference takes priority over the workspace default.
const settings = { ...defaults, ...userSettings }`,
		limitations:
			"If the code already makes the grouping clear, delete the divider. Keep license headers and tool directives intact."
	},
	"comments/no-implementation-diary": {
		title: "Keep the reason for a change in the code",
		language: "ts",
		why: "Someone maintaining a retry loop needs to know why the timeout is short. A sign-off records who reviewed the change, which belongs in the review thread.",
		example: `// Verified by the assistant on 2026-01-12.
const timeoutMs = 45_000`,
		action: "Keep the technical constraint and put review notes in the pull request.",
		alternative: `// Leave 15 seconds of the 60-second lease for cleanup.
const timeoutMs = 45_000`,
		limitations:
			"A date can matter when a protocol expires or a scheduled change takes effect. The rule looks for handoffs and verification language."
	},
	"comments/no-redundant-remarks": {
		title: "Give JSDoc remarks a separate job",
		language: "ts",
		why: "Editors can display the summary and remarks together. Repeating the summary pushes useful details about the return value farther down the tooltip.",
		example: `/**
 * Returns the active workspace.
 * @remarks Returns the active workspace.
 */`,
		action: "Delete an empty or repeated remarks block, or document a real edge case.",
		alternative: `/**
 * Returns the active workspace.
 * @remarks Throws if the user has left the workspace since signing in.
 */`,
		limitations:
			"Only mention the exception if the function actually throws. A one-line summary is enough for most simple functions."
	},
	"docs/no-em-dash": {
		title: "Give each instruction its own sentence",
		language: "text",
		why: "Buape uses sentence breaks for separate steps in guides. Here the second sentence tells readers what to do with the output of the first.",
		example: "Run the check — open the first file in the report.",
		action: "Use a period for a new step or a comma for a short aside.",
		alternative: "Run the check. Open the first file in the report.",
		limitations:
			"This is a team style preference. The Markdown check skips inline code, fenced examples and quoted passages."
	},
	"docs/no-agent-meta": {
		title: "Write the instruction for the next reader",
		language: "text",
		why: "The person setting up the webhook needs the callback path. The exchange that produced the guide gives them no extra setup information.",
		example: "Per your instructions, I set the webhook path to /events.",
		action: "State the instruction directly and keep prompt or approval details in the review.",
		alternative: "Set the webhook path to /events.",
		limitations:
			"In a guide about prompts, put a literal prompt in a fenced example so readers can distinguish it from the steps to follow."
	},
	"docs/no-local-paths": {
		title: "Make a command work from any checkout",
		language: "text",
		why: "A path under one developer’s home directory fails for everyone who cloned the project elsewhere. Name a shared starting point instead.",
		example: "Run bun /Users/alex/shop/scripts/seed.ts to load sample products.",
		action: "Start from the repository root or use a documented environment variable.",
		alternative: "From the repository root, run `bun scripts/seed.ts` to load sample products.",
		limitations:
			"Check copied shell examples separately. This Markdown rule scans prose outside code blocks and inline code."
	},
	"docs/no-implementation-history": {
		title: "Organize a guide around the task",
		language: "md",
		why: "Readers looking for the webhook URL will scan for a heading about webhooks. A section organized around the work log hides the instruction they need.",
		example: `## Implementation timeline

We added the events endpoint during the second rollout.`,
		action: "Name the task in the heading and give the steps readers can follow today.",
		alternative: `## Configure the webhook

Set the callback URL to https://example.com/events.`,
		limitations:
			"Keep rollout details in a changelog, release note or decision record. The check looks for history headings in current guides."
	},
	"docs/prefer-terminology": {
		title: "Use the agreed spelling in prose",
		language: "md",
		why: "Keep product names and technical terms consistent in headings, body text, and link labels.",
		example: "Install MessageKit to register commands.",
		action: "Use the configured spelling for the reader-facing text.",
		alternative: "Install Message Kit to register commands.",
		limitations:
			"Configure the spelling with the terminology setting. Code, quotes, and URLs are outside this rule’s scope."
	},
	"docs/no-stock-filler": {
		title: "Start with the first useful step",
		language: "text",
		why: "The reader has already chosen a setup guide. A first sentence that names the command and its working directory gets them to a running server sooner.",
		example: "In this comprehensive guide, we’ll walk through local setup.",
		action: "Lead with the command, prerequisite or decision the reader needs.",
		alternative: "From the repository root, run `bun run dev`.",
		limitations:
			"Set `stockPhrases` to replace the default phrase list for this rule. The `ai-writing` pack also checks stock introductions in other text and has its own settings."
	},
	"ai-writing/no-absence-narration": {
		title: "Describe what the reader can do now",
		language: "text",
		why: "Suppose you ask for the project switcher to move into the dashboard menu. A new user has never seen the sidebar. A paragraph about its removal still leaves them looking for the switcher.",
		example:
			"The dashboard no longer shows the old sidebar. There is no separate project picker.",
		action: "Describe the current behavior. Cut a sentence if it only records a removal.",
		alternative: "Open the dashboard menu and select a project.",
		limitations:
			"Keep a limitation that changes a decision, such as which data an export excludes. Changelogs and migration guides are useful places to explain what changed."
	},
	"ai-writing/no-absence-tests": {
		title: "Test the behavior people rely on",
		language: "ts",
		why: "Three checks for discarded labels can all pass on a blank page. If the requirement is that members can switch projects, exercise that interaction and check the result.",
		example: `await expect(page.getByText("Old sidebar")).not.toBeVisible()
await expect(page.getByText("Quick switch")).not.toBeVisible()
await expect(page.getByText("Project picker")).not.toBeVisible()`,
		action: "Test the current behavior directly. Keep negative checks that protect a real contract.",
		alternative: `await page.getByRole("button", { name: "Projects" }).click()
await page.getByRole("menuitem", { name: "Atlas" }).click()
await expect(page.getByRole("heading", { name: "Atlas" })).toBeVisible()`,
		limitations:
			"One warning groups three consecutive negative test names within 40 lines or three absence assertions within 12 lines. Keep checks for private fields in public responses or controls that a restricted role must never see."
	},
	"ai-writing/no-chatbot-replies": {
		title: "Keep the answer in a troubleshooting entry",
		language: "text",
		why: "A support agent can offer to follow up. Someone reading a static troubleshooting page needs the next step if the first suggestion fails.",
		example: "Great question! Restart the worker. Let me know if you need more help.",
		action: "Cut the chat sign-off and give the next useful step.",
		alternative:
			"Restart the worker. If the queue stays paused, check the worker log for an expired token.",
		limitations:
			"Conversational language can belong in a live support reply or a dialogue sample. Check where the string appears before editing it."
	},
	"ai-writing/no-model-disclaimers": {
		title: "Give the reader a version they can check",
		language: "text",
		why: "A model’s training date says little about which client supports YAML. Check the client you document and tie the statement to that release.",
		example: "As of my last knowledge update, the client supports JSON and YAML.",
		action: "Verify the claim and name the relevant version or source.",
		alternative: "Client 2.1 reads JSON and YAML.",
		limitations:
			"The version here is illustrative. Keep a model disclosure when the model’s training or access is the subject of the page."
	},
	"ai-writing/no-stock-intros": {
		title: "Open with the task",
		language: "text",
		why: "Someone restoring a backup is looking for a safe starting point. Put the first decision where they can see it before they run a command.",
		example: "Let’s delve into the details of restoring a backup.",
		action: "Start with the task or the first decision the reader needs to make.",
		alternative: "Choose a snapshot taken before the first failed import.",
		limitations:
			"An introduction can still help if it explains a prerequisite or a risk. The rule matches common lead-ins, including ones in UI copy and comments."
	},
	"ai-writing/no-inflated-significance": {
		title: "Show the effect of a change",
		language: "text",
		why: "A maintainer reading the release notes wants to know which part of publishing changed. Give the concrete outcome so they can judge its importance.",
		example: "The update marks a pivotal moment in our release process.",
		action: "Replace the claim about importance with a specific outcome.",
		alternative:
			"Maintainers can publish a release from CI after approving the staged package.",
		limitations:
			"Keep an assessment of historical significance when the surrounding evidence supports it. The warning points to wording for a reviewer to check."
	},
	"ai-writing/no-vague-attribution": {
		title: "Name the source of a claim",
		language: "text",
		why: "If a benchmark backs a performance claim, tell readers what it measured. In this example the team compared the same workload with caching off and on.",
		example: "Industry experts agree that the new cache is much faster.",
		action: "Name the source or report the observation directly.",
		alternative:
			"In our 500-request benchmark, caching cut the median response time from 90 ms to 35 ms.",
		limitations:
			"Use your own measurements. If the source appears in the preceding sentence, check whether the attribution is already clear. Drop claims you cannot verify."
	},
	"ai-writing/no-negative-parallelism": {
		title: "Name both capabilities directly",
		language: "text",
		why: "A comparison works when it helps someone choose. Here a reader only needs to know which operations the tool supports.",
		example: "The tool is not just a parser, but also a formatter.",
		action: "State the capabilities directly unless the contrast corrects a likely mistake.",
		alternative: "The tool parses and formats JSON.",
		limitations:
			"Keep a distinction that affects the outcome. For example, a preview prints a patch while an apply command writes it. Slopbasher looks for short, repeated contrast patterns."
	},
	"ai-writing/no-vocabulary-clusters": {
		title: "Replace a cluster of abstract words with a concrete example",
		language: "text",
		why: "A routing guide is easier to follow when it names a request and the handler that receives it. Three stock terms in one phrase can obscure that path.",
		example: "Delve into the intricate tapestry of our routing system.",
		action: "Name the operation, object or result the passage describes.",
		alternative: "Follow a GET request for /orders from the router to listOrders.",
		limitations:
			"The warning needs three distinct terms within 160 characters on one line. A technical term may be exactly right for the subject. Keep it when it carries specific meaning."
	},
	"ai-writing/no-citation-artifacts": {
		title: "Give readers a source they can open",
		language: "md",
		why: "A chat citation marker is meaningful inside the tool that created it. A reader on the docs site needs a link to the underlying release notes.",
		example: "See the release notes. :contentReference[oaicite:3]{index=3}",
		action: "Verify the source and replace the marker with a direct link.",
		alternative: "See the [release notes](./CHANGELOG.md).",
		limitations:
			"Check the destination before dropping a referral parameter. A referral identifies where traffic came from and says little about who wrote the page."
	},
	"policy/no-weakened-rules": {
		title: "Preserve the agreed warning budget",
		language: "json",
		why: "The base branch requires a clean run. A pull request that changes the warning budget to six could hide its own warnings. The Git check compares both snapshots against the base policy.",
		example: '{ "maxWarnings": 6 }',
		action: "Restore the agreed setting or request a separate policy review.",
		alternative: '{ "maxWarnings": 0 }',
		limitations:
			"Compare rule levels, numeric thresholds and the actual commands behind required scripts. The same budget can appear as a CLI flag in a nested package script."
	},
	"policy/no-expanded-ignores": {
		title: "Keep the affected files in scope",
		language: "json",
		why: "An import warning in a billing handler can disappear if the pull request excludes the entire billing folder. That would also hide findings in the next handler someone adds.",
		example: '{ "ignore": ["coverage/**", "src/billing/**"] }',
		action: "Keep the files in scope and address the finding, or request a narrow exception.",
		alternative: '{ "ignore": ["coverage/**"] }',
		limitations:
			"Check ignore files, project exclusions and file overrides. If a generator owns one output directory, ask for a rule scoped to that directory and include the generator path in the review."
	},
	"policy/no-new-suppressions": {
		title: "Check what a new suppression would hide",
		language: "json",
		why: "A baseline entry can hide a finding on every future run. Here the proposed baseline suppresses an unused export called `timeout`. Only the mailer reads it, so the setting can stay private.",
		example: `{
  "version": 1,
  "suppressions": {
    "src/mail.ts": { "exports": { "timeout": {} } }
  }
}`,
		action: "Fix the underlying issue or explain why a targeted suppression is necessary.",
		alternative: `// src/mail.ts
const timeout = 5000
export const send = (body: string) => post(body, { timeout })`,
		alternativeLanguage: "ts",
		limitations:
			"Leave the baseline entry out of this change. Git checks compare the entries themselves, so reformatting a baseline is safe. New inline disable directives and generated-file markers also require review."
	},
	"policy/protect-checks": {
		title: "Review changes to the checks themselves",
		language: "yaml",
		why: "Moving a required command behind a package script can be reasonable. A reviewer now needs to read that script as well as the workflow to see which checks run.",
		example: `# Proposed workflow step
- run: bun run validate`,
		action: "Show what the checks will run. For an action update, review the diff between the pinned commits.",
		alternative: `{
  "scripts": { "validate": "bun run typecheck && bun run lint" }
}`,
		limitations:
			"This notice does not consume the warning budget. Use CODEOWNERS and required code owner approval if these edits need sign-off before merge.",
		alternativeLanguage: "json"
	}
} satisfies Record<
	Exclude<RuleId, BundledRule>,
	{
		title: string
		language: string
		why: string
		example: string
		action: string
		alternative: string
		alternativeLanguage?: string
		limitations: string
	}
>
