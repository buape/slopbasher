import { examples } from "./examples.ts"
import { catalog, type RuleId } from "./registry.ts"

const alternatives = {
	"project/unused-files":
		"The worker entry imports ./tasks/reset and registers it with the scheduler.",
	"project/unused-subpaths":
		"A CLI imports @app/lib/internal through its declared subpath. Keep the contract.",
	"project/unused-dependencies":
		"A supported runtime loads date-fns by name. Keep the dependency and verify the loader.",
	"project/unused-dev-dependencies":
		"The test runner loads the reporter from its checked-in configuration.",
	"project/referenced-optional-peers":
		"An optional integration loads its peer only after the caller selects that integration.",
	"project/unlisted-dependencies":
		"The importing workspace lists zod in dependencies, even when the root also uses it.",
	"project/unlisted-binaries": "The workspace that runs the script lists tsx in devDependencies.",
	"project/unresolved-imports": 'import { send } from "./mail" // mail.ts exports send',
	"project/unused-exports": "const timeout = 50; // still used in this file",
	"project/unused-types": "type Draft = { title: string } // used by a local editor",
	"project/unused-namespace-exports":
		"Keep divide private if only math.ts calls it and the namespace is internal.",
	"project/unused-namespace-types":
		"Keep Response local to the module if no public types depend on it.",
	"project/unused-enum-members": "Keep State.Archived if stored records can contain its value.",
	"project/unused-namespace-members":
		"Define an implementation-only helper outside the exported namespace.",
	"project/duplicate-exports": "export { load } // one supported name for a new internal API",
	"project/unused-catalog-entries":
		"The app declares a catalog dependency on the pinned package.",
	"project/unresolved-catalog-references":
		"Both the tools catalog and the referring manifest name the same package.",
	"project/cycles": "router.ts and auth.ts each import permissions.ts, which imports neither.",
	"core/no-redundant-alias": "render(original)",
	"core/no-pass-through-wrapper": "const user = await fetchUser(id)",
	"core/no-low-use-helper": "const price = amount * 100",
	"core/no-swallowed-error": "await save() // propagate failure to the caller",
	"core/arrow-functions": "const double = (n: number) => n * 2",
	"imports/no-single-use-export":
		"Define formatPrice in checkout.ts if it belongs to checkout alone.",
	"imports/no-redundant-reexport": 'import { size } from "./constants" // in the consumer',
	"imports/prefer-project-alias":
		'import { env } from "~/env" // when both paths resolve to src/env.ts',
	"typescript/no-single-use-type":
		"const Label = ({ label }: { label: string }) => <span>{label}</span>",
	"typescript/no-double-assertion":
		"type Member = { id: string }\ndeclare const value: number\nconst member: Member = { id: String(value) }",
	"typescript/no-redundant-annotation": "let retries = 3",
	"typescript/prefer-derived-type": "const user = await db.user.findFirstOrThrow()",
	"architecture/max-exports":
		"Keep a coherent module together. Move independent reporting functions to reports.ts.",
	"architecture/module-boundaries":
		'import { lookupStaff } from "../staff" // from billing/index.ts',
	"architecture/module-layout": "modules/billing/functions/calculate.ts",
	"architecture/no-duplicated-registry": "const currencies = Object.keys(currencyRegistry)",
	"config/no-aliased-export": "render(globalConfig.EMOJI)",
	"config/prefer-module-local": "The billing module reads invoiceColor from its own config.ts.",
	"carbon/require-allowed-mentions":
		"interaction.reply({ content: text, allowedMentions: { parse: [] } })",
	"carbon/no-broad-mentions": "allowedMentions: { parse: [], users: [recipientId] }",
	"carbon/no-malformed-mentions":
		"content: `<@&${roleId}>` // a role mention, subject to the message policy",
	"carbon/use-contexts": "contexts = [InteractionContextType.Guild]",
	"carbon/custom-id-params": 'customId = "close:case=123"',
	"carbon/components-v2":
		"Use the project’s Components V2 reply builder with the same content and mention policy.",
	"carbon/prefer-client-method":
		"await client.fetchUser(id) // when the method and response match",
	"carbon/no-direct-api-url":
		"// Ask the configured transport for live data using the same credentials.\nawait client.rest.get(Routes.user())",
	"carbon/prefer-premade": "interaction.reply(saved()) // use the registered builder",
	"carbon/no-catalog-builders":
		"The catalog imports the same successMessage builder as the command.",
	"react/no-pass-through-component": "<Card {...props} /> // at the call site",
	"react/no-pass-through-hook": "const user = useUser(id)",
	"react/no-redundant-prop-forwarding":
		"Page renders Footer with theme and passes the rendered footer to Body.",
	"ui/prefer-shared-control": '<Button type="submit">Save</Button>',
	"ui/prefer-shared-layout": '<PageHeader title="Members" actions={<Button>Invite</Button>} />',
	"ui/prefer-variant": '<Button variant="link">Details</Button>',
	"ui/prefer-design-token": "<span style={{ color: 'var(--primary)' }}>Active</span>",
	"ui/prefer-icon-asset": '<ChevronIcon aria-hidden="true" /> // decorative icon next to a label',
	"ui/no-external-spacing": '<section className="grid gap-6"><Card /><Card /></section>',
	"ui/no-instruction-leaks": "<h1>Account settings</h1>",
	"comments/no-banner": "// Apply organization defaults before user preferences.",
	"comments/no-implementation-diary": "// The server expires this token after 60 seconds.",
	"comments/no-redundant-remarks": "/** Returns the active workspace. */",
	"docs/no-em-dash": "Install the CLI, then run it.",
	"docs/no-agent-meta": "Run the check from the repository root.",
	"docs/no-local-paths": "Run bun scripts/build.ts from the repository root.",
	"docs/no-implementation-history": "## Configure the webhook",
	"docs/no-stock-filler": "Start the development server with bun run dev.",
	"policy/no-weakened-rules": '{"rules":{"max-lines":["warn",{"max":500}]}}',
	"policy/no-expanded-ignores":
		"The billing sources stay in scope and the reported import is corrected.",
	"policy/no-new-suppressions":
		"A type guard narrows the input instead of suppressing the error.",
	"policy/protect-checks":
		"Keep the required check intact. Submit intentional workflow changes for owner review."
} satisfies Record<RuleId, string>

export const guidance = catalog.map(([id, preset, severity, description]) => {
	const [example, action, limitations] = examples[id]
	const pack = id.split("/")[0]!
	return {
		id,
		preset,
		severity,
		description,
		example,
		action,
		alternative: alternatives[id],
		limitations,
		pack,
		fixable: id === "imports/prefer-project-alias",
		configuration: { rules: { [id]: severity } }
	}
})
