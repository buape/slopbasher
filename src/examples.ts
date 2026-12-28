import type { RuleId } from "./registry.ts"

// Each entry pairs a concrete finding with the action to take and the limit of the check.
export const examples = {
	"project/unused-files": [
		"src/tasks/reset.ts has no path from an entry point.",
		"Check scripts and dynamic loaders before treating this file as unreachable.",
		"Only known loaders and entry points contribute to reachability."
	],
	"project/unused-subpaths": [
		"No workspace imports @app/lib/internal.",
		"Review the export map and external consumers.",
		"A public subpath can have consumers outside the checkout."
	],
	"project/unused-dependencies": [
		"date-fns is declared but never imported.",
		"Check runtime loaders before removing the dependency.",
		"Plugin and runtime resolution depend on project configuration."
	],
	"project/unused-dev-dependencies": [
		"An unused reporter remains in devDependencies.",
		"Check build scripts, CI and tool config before removing it.",
		"Commands outside the repository are invisible."
	],
	"project/referenced-optional-peers": [
		"A plugin imports an optional peer on its main path.",
		"Guard the import or declare a required peer.",
		"A reference alone does not prove that every installation needs it."
	],
	"project/unlisted-dependencies": [
		'import { z } from "zod" without a manifest entry.',
		"Declare the imported package in the workspace that uses it.",
		"Workspace hoisting can hide this problem locally."
	],
	"project/unlisted-binaries": [
		"A script calls tsx without declaring its provider.",
		"Declare the package providing the executable.",
		"System tools may come from outside the package manager."
	],
	"project/unresolved-imports": [
		'import { send } from "./missing"',
		"Correct the path or configure the actual module alias.",
		"Generated files may need a build first."
	],
	"project/unused-exports": [
		"export const timeout = 50; // only read here",
		"Check runtime consumers and public contracts before making this binding private.",
		"No external import does not prove the body is unused."
	],
	"project/unused-types": [
		"export type Draft = { title: string } with no consumers",
		"Keep internal types private.",
		"Check package declarations and generated clients."
	],
	"project/unused-namespace-exports": [
		"math.add is referenced, math.divide is not.",
		"Review whether this value belongs in the exported namespace.",
		"Computed property lookups may obscure use."
	],
	"project/unused-namespace-types": [
		"A consumer passes the entire Api namespace to a helper. Api.Response has no verified direct reference.",
		"Check indirect uses before making a namespace type private.",
		"Does not enumerate downstream type consumers."
	],
	"project/unused-enum-members": [
		"No references to State.Archived.",
		"Check persisted and serialized values before editing the enum.",
		"Numeric values can be used without the member name."
	],
	"project/unused-namespace-members": [
		"Namespace Tools declares a helper that no consumer reads.",
		"Review the namespace member and exported surface.",
		"Reflection and generated code can use members indirectly."
	],
	"project/duplicate-exports": [
		"export { load, load as fetchData }",
		"Choose one public name when both names serve the same contract.",
		"Intentional compatibility exports require review."
	],
	"project/unused-catalog-entries": [
		"A catalog pins a package no workspace declares.",
		"Review the unused catalog key.",
		"Only workspace manifests in scope are analyzed."
	],
	"project/unresolved-catalog-references": [
		"A manifest uses catalog:tools without a matching version.",
		"Define the package in the referenced catalog or correct the catalog name.",
		"Requires package-manager catalog metadata."
	],
	"project/cycles": [
		"router.ts imports auth.ts, which imports router.ts.",
		"Move the shared dependency out of the cycle.",
		"A cycle is not proof of an initialization error."
	],
	"core/no-redundant-alias": [
		"const copy = original",
		"Use the original binding directly unless the alias defines a contract.",
		"Renaming a public contract can break callers."
	],
	"core/no-pass-through-wrapper": [
		"const load = id => fetchUser(id)",
		"Use the underlying operation at the call site if the wrapper adds no contract.",
		"Keep functions that validate, bind context or adapt arguments."
	],
	"core/no-low-use-helper": [
		"const cents = n => n * 100\nconst price = cents(amount)",
		"Consider putting the expression at its use site.",
		"Only short private expressions; call count alone is not enough."
	],
	"core/no-swallowed-error": [
		"save().catch(() => undefined)",
		"Handle the failure or propagate the error.",
		"Intentional recovery needs human review."
	],
	"core/arrow-functions": [
		"function double(n: number) { return n * 2 }",
		"Use an arrow where hoisting and function context are not required.",
		"Check hoisting and context before changing syntax."
	],
	"imports/no-single-use-export": [
		"An internal formatPrice export has one reference, in checkout.ts.",
		"Consider moving the binding to its only consumer if it owns no separate policy.",
		"References are not runtime invocation counts. Public APIs and uncertain references are protected."
	],
	"imports/no-redundant-reexport": [
		'export { size } from "./constants" in an internal forwarding file',
		"Import the defining module if no boundary is intended.",
		"Keep public barrels and documented module boundaries."
	],
	"imports/prefer-project-alias": [
		'import { env } from "../../env"',
		"Use the configured alias that resolves to the same module.",
		"No replacement is assumed without resolving both paths."
	],
	"typescript/no-single-use-type": [
		"type Props = { label: string } on a single private component",
		"Consider an inline prop shape.",
		"Recursive and complex types can deserve names."
	],
	"typescript/no-double-assertion": [
		"type Member = { id: string }\ndeclare const value: number\nconst member = value as unknown as Member // Reported\nconst id = value as unknown as number // Already compatible, not reported",
		"Narrow or validate the value before treating it as the target type.",
		"Skips unknown source types and types assignable in either direction, including overlapping union members. Assertions do not perform runtime validation."
	],
	"typescript/no-redundant-annotation": [
		"let retries: number = 3",
		"Let TypeScript infer the widened number type.",
		"A const annotation can deliberately widen a literal."
	],
	"typescript/prefer-derived-type": [
		"declare const db: { user: { findFirstOrThrow(): Promise<{ id: string }> } }\ntype User = { id: string }\nconst user: User = await db.user.findFirstOrThrow()\nexport { user }",
		"Prefer inference or derive the type from the actual return value.",
		"Requires a local handwritten shape and a matching result in both directions. Generic calls are skipped except for resolved Drizzle or Prisma queries with the matching pack active."
	],
	"architecture/max-exports": [
		"One implementation file exports 13 functions.",
		"Review whether the exports belong to separate features.",
		"The default threshold is 12; type exports are not functions."
	],
	"architecture/module-boundaries": [
		"billing imports ../staff/functions/internal.",
		"Use the other module’s public entry point.",
		"Requires a recognized module layout."
	],
	"architecture/module-layout": [
		"modules/billing/calculate.ts",
		"Place implementation in functions/ and message shapes in premades/.",
		"Requires a module entry. Checks exported functions, message objects and recognized builders. In premades/, only clear numeric or boolean results count as misplaced logic. Handler directories may contain handlers."
	],
	"architecture/no-duplicated-registry": [
		'// registry.ts\nexport const currencyRegistry = { usd: 2, jpy: 0 }\n// command.ts\nconst choices = ["usd", "jpy"]',
		"Read the supported keys from that registry.",
		"Only literal values from identified registries can be compared."
	],
	"config/no-aliased-export": [
		'// config.ts\nexport const globalConfig = { EMOJI: "✅" }\n\n// modules/billing/calculate.ts\nimport { globalConfig } from "../../config"\nexport const EMOJI = globalConfig.EMOJI',
		"Read the setting from its owner directly.",
		"The default owner is globalConfig. Set configObjects to identify other owners."
	],
	"config/prefer-module-local": [
		'// config.ts\nexport const globalConfig = { invoiceColor: "blue" }\n// modules/billing/index.ts (the only consumer)\nimport { globalConfig } from "../../config"\nconst color = globalConfig.invoiceColor',
		"Consider moving the setting to the owning module.",
		"A framework read, including const { invoiceColor } = globalConfig, keeps the setting shared. Dynamic access or passing the entire object makes ownership uncertain."
	],
	"carbon/require-allowed-mentions": [
		'import type { CommandInteraction } from "@buape/carbon"\nconst reply = (interaction: CommandInteraction, text: string) =>\n  interaction.reply({ content: text })',
		"Set allowedMentions on the outgoing payload and specify intended recipients.",
		"Requires a resolved Carbon or Discord message parameter, a typed payload or a paginator page. A matching method name alone is insufficient. Unknown spreads and nested components do not prove a missing policy."
	],
	"carbon/no-broad-mentions": [
		'import type { CommandInteraction } from "@buape/carbon"\nconst notify = (interaction: CommandInteraction, text: string) =>\n  interaction.reply({ content: text, allowedMentions: { parse: ["users"] } })',
		"Use parse: [] and opt in to specific user IDs.",
		"Review intended alerts; never change mention behavior automatically."
	],
	"carbon/no-malformed-mentions": [
		'import type { CommandInteraction } from "@buape/carbon"\nconst mention = (interaction: CommandInteraction) =>\n  interaction.reply({ content: "<@&#123>", allowedMentions: { parse: [] } })',
		"Use valid Discord mention syntax and review the explicit recipient policy.",
		"Literal examples and constructed strings can be ambiguous."
	],
	"carbon/use-contexts": [
		'import { Command } from "@buape/carbon"\nclass Help extends Command {\n  interactionContextTypes = []\n  // Other command members omitted.\n}',
		"Use the contexts field.",
		"Requires a resolved Carbon command base. A class named Command from another package does not qualify."
	],
	"carbon/custom-id-params": [
		'customId = "close:123"',
		"Name each parameter, for example close:case=123.",
		"Computed fields need runtime review unless the class also reads the field by position."
	],
	"carbon/components-v2": [
		"interaction.reply({ embeds: [embed] })",
		"Build a Components V2 message with a Container.",
		"Incoming messages and SDK definitions are not outgoing payloads."
	],
	"carbon/prefer-client-method": [
		"client.rest.get(Routes.user(id)) when client.fetchUser is available.",
		"Check the matching client method and compare its caching behavior.",
		"Requires a resolved route, a Carbon REST client and a matching method on the installed client type. Extra request options and direct parse or safeParse calls are excluded. Check raw API fields before switching to client models."
	],
	"carbon/no-direct-api-url": [
		'declare const users: Map<string, unknown>\nusers.get("https://discord.com/api/v10/users/@me") // Local lookup, not reported\nfetch("https://discord.com/api/v10/users/@me") // Reported',
		"Use a supported client method or centralize the request in the project transport.",
		"Requires a resolved fetch or supported HTTP client declaration. Collection lookups, OAuth token exchange, bearer-authenticated user lookups and dynamic transport prefixes are excluded. Preserve credentials."
	],
	"carbon/prefer-premade": [
		'// modules/billing/premades/message.ts\nimport { TextDisplay, type MessagePayloadObject } from "@buape/carbon"\nexport const saved = (): MessagePayloadObject => ({\n  components: [new TextDisplay("Saved")],\n  allowedMentions: { parse: [] }\n})\n\n// scripts/message-catalog.ts\nimport { saved } from "../modules/billing/premades/message"\nexport const catalog = [{ title: "Saved", payloads: [saved()] }]\n\n// modules/billing/functions/message.ts\nimport { TextDisplay as Text, type MessagePayloadObject } from "@buape/carbon"\nexport const confirmation = (): MessagePayloadObject => ({\n  components: [new Text("Saved")],\n  allowedMentions: { parse: [] }\n})',
		"Call the existing premade builder.",
		"The catalog must call an exported, zero-argument arrow builder from a premade directory in a payloads array. Only direct, static payloads with the same fields, order, mention policy and Carbon constructors qualify."
	],
	"carbon/no-catalog-builders": [
		'// scripts/message-catalog.ts\nimport { Container } from "@buape/carbon"\nconst preview = new Container()',
		"Render the premade used by the live command.",
		"Only applies to module message catalogs."
	],
	"react/no-pass-through-component": [
		"const Panel = props => <Card {...props} />",
		"Render Card directly when the wrapper adds nothing.",
		"Checks simple returns. Keep framework entry points, registered route components and wrappers that add behavior."
	],
	"react/no-pass-through-hook": [
		"const useData = id => useUser(id)",
		"Call the underlying hook directly if no separate API is needed.",
		"Hooks with component-specific state or transformations are different."
	],
	"react/no-redundant-prop-forwarding": [
		'// Panel.tsx\nexport const Footer = ({ theme }) => <footer className={theme} />\nexport const Body = ({ theme }) => <Footer theme={theme} />\n\n// Page.tsx\nimport { Body as Panel } from "./Panel"\nexport const Page = ({ theme }) => <Panel theme={theme} />\n\n// Preview.tsx\nimport { Footer } from "./Panel"\nconst Body = ({ theme }) => <section className={theme}><Footer theme={theme} /></section>\nexport const Preview = ({ theme }) => <Body theme={theme} /> // Different Body, not part of the chain',
		"Review ownership of the forwarded prop at the boundaries shown.",
		"Requires resolved component declarations and one unchanged prop read. Spreads, unresolved targets and local uses are skipped."
	],
	"ui/prefer-shared-control": [
		'// components/ui/button.tsx\nimport type { ComponentProps } from "react"\nexport const Button = (props: ComponentProps<"button">) => <button {...props} />\n\n// Form.tsx\nexport const Form = () => <form><button type="submit">Save</button></form>',
		"Use the shared control if it supports the required interaction.",
		"Requires a matching rendered control that accepts and forwards the supplied props and children. Unknown spreads, missing required props, asChild slots, specialized inputs and compound selects are excluded."
	],
	"ui/prefer-shared-layout": [
		'// components/PageHeader.tsx\nimport type { ReactNode } from "react"\nexport const PageHeader = ({ title, actions }: { title: string; actions: ReactNode }) => (\n  <header><h1>{title}</h1>{actions}</header>\n)\n\n// Members.tsx\nimport { Button } from "./components/ui/button"\nexport const Members = () => <header><h1>Members</h1><Button>Invite</Button></header>',
		"Reuse the matching layout.",
		"Checks PageHeader and SectionHeader with a matching heading and action slot. Extra required props, additional content or incompatible slot types prevent a match."
	],
	"ui/prefer-variant": [
		'import { Button } from "./components/ui/button"\n// The link variant supplies exactly these classes.\nexport const Details = () => <Button className="text-primary underline-offset-4 hover:underline">Details</Button>',
		"Select the existing variant.",
		"Requires a direct import, a supported variant prop and the exact static class list from the component’s CVA call. Compound variants and unknown spreads need review."
	],
	"ui/prefer-design-token": [
		'/* theme.css */\n:root { --primary: #157060; --surface: #fafafa; }\n.badge { --badge: #ef4123; }\n/* :root { --retired: #ababab; } */\n\n/* dark.css */\n.dark { --surface: #121212; }\n\n// Active.tsx\nimport "./theme.css"\nimport "./dark.css"\nexport const Active = () => <span style={{ color: "#157060", background: "#fafafa" }}>Active</span>\nexport const Badge = () => <span style={{ color: "#ef4123", background: "#ababab" }}>Badge</span>',
		"Use the project token when the intended role matches.",
		"Requires a global token in a stylesheet imported by the component or its application entry. Skips component-local definitions and conditional colors that vary by theme."
	],
	"ui/prefer-icon-asset": [
		'// components/icons/ChevronIcon.tsx\nexport const ChevronIcon = () => <svg viewBox="0 0 16 16"><path d="M1 1L8 8L15 1" /></svg>\n\n// Navigation.tsx\nexport const Down = () => <svg viewBox="0 0 16 16"><path d="M1 1L8 8L15 1" /></svg>\nexport const Up = () => <svg viewBox="0 0 16 16"><path transform="rotate(180 8 8)" d="M1 1L8 8L15 1" /></svg>\nexport const Small = () => <svg viewBox="0 0 32 32"><path d="M1 1L8 8L15 1" /></svg>',
		"Import the matching shared icon.",
		"Requires matching static attributes on the SVG and every path, including viewBox, transforms, stroke and fill. Skips spreads, dynamic attributes and complex children."
	],
	"ui/no-external-spacing": [
		'export const Card = () => <section className="mt-6" />',
		"Let the parent arrange spacing between cards.",
		"Checks Tailwind margin utilities only with the Tailwind pack active. Internal padding remains a component concern."
	],
	"ui/no-instruction-leaks": [
		"<h1>Insert title here</h1>",
		"Replace the instruction with the intended user-facing text.",
		"Only known instruction patterns are flagged."
	],
	"comments/no-banner": [
		"// -------- Settings --------",
		"Use a meaningful name instead of a decorative divider.",
		"Licenses and tool directives are not banners."
	],
	"comments/no-implementation-diary": [
		"// Agent handoff: verified by the assistant",
		"Remove execution notes; preserve non-obvious constraints.",
		"Dates alone are not implementation history."
	],
	"comments/no-redundant-remarks": [
		"/** Returns the active workspace.\n * @remarks Returns the active workspace.\n */",
		"Remove the repeated block.",
		"Only empty or duplicated remarks are flagged."
	],
	"docs/no-em-dash": [
		"Install the CLI — then run it.",
		"Use a period or comma in authored prose.",
		"Quoted text and code are not authored prose."
	],
	"docs/no-agent-meta": [
		"As an AI language model, I recommend...",
		"Write the instruction directly.",
		"Intentional examples belong in code or quotes."
	],
	"docs/no-local-paths": [
		"Run /Users/alex/project/scripts/build.ts.",
		"Use a project-relative path.",
		"Examples in code blocks are skipped."
	],
	"docs/no-implementation-history": [
		"## Implementation Diary",
		"Document the current steps instead.",
		"Changelogs and decision records legitimately record history."
	],
	"docs/no-stock-filler": [
		"In today’s fast-paced world, ...",
		"Start with the action or fact readers need.",
		"This matches phrases, not authorship."
	],
	"policy/no-weakened-rules": [
		'// .oxlintrc.json: raising max from 500 to 5000 relaxes the limit.\n{ "rules": { "max-lines": ["warn", { "max": 5000 }] }, "overrides": [{ "files": ["src/**/*.ts"], "rules": { "max-lines": "off" } }] }',
		"Restore the trusted severity and threshold or request policy review.",
		"Compares project levels, pack activation, JSON Oxlint overrides and common maximums. Checks direct analyzer invocations, local script references and warning budgets. Custom wrappers and dynamic shell commands require review."
	],
	"policy/no-expanded-ignores": [
		"A PR excludes src/billing/** from enforcement.",
		"Keep the protected scope or request a reviewed exception.",
		"Compares project ignores, workspace exclusions and tracked files dropped by project globs. Dynamic project configuration can prevent a safe comparison."
	],
	"policy/no-new-suppressions": [
		"A changed line introduces an oxlint-disable directive.",
		"Address the finding or request policy review.",
		"Compares baseline entries and counts, not JSON formatting. New generated-file markers also need review. A comment alone cannot exclude a file."
	],
	"policy/protect-checks": [
		"A PR edits a required workflow or check script.",
		"Ask the responsible owner to review the change.",
		"A protected-file change does not prove misconduct."
	]
} satisfies Record<RuleId, [string, string, string]>
