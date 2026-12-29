import { bundledDefaults, bundledTitle, optionalTypedRules } from "./bundled.ts"

export const catalog = [
	["project/unused-files", "recommended", "warn", "Files unreachable from known entry points."],
	[
		"project/unused-subpaths",
		"strict",
		"warn",
		"Unused internal package export paths; protect public APIs."
	],
	["project/unused-dependencies", "recommended", "warn", "Unused runtime dependencies."],
	[
		"project/unused-dev-dependencies",
		"recommended",
		"warn",
		"Unused tooling or development dependencies."
	],
	[
		"project/referenced-optional-peers",
		"strict",
		"warn",
		"Optional peers eagerly imported by the package root."
	],
	[
		"project/unlisted-dependencies",
		"recommended",
		"error",
		"Imported packages missing from the owning manifest."
	],
	[
		"project/unlisted-binaries",
		"recommended",
		"warn",
		"Executables used by scripts but not declared."
	],
	["project/unresolved-imports", "recommended", "error", "Imports that cannot be resolved."],
	[
		"project/unused-exports",
		"recommended",
		"warn",
		"Unconsumed value exports; distinguish unnecessary export from unused code."
	],
	["project/unused-types", "recommended", "warn", "Unconsumed exported types and interfaces."],
	[
		"project/unused-namespace-exports",
		"strict",
		"warn",
		"Unused values behind a referenced namespace."
	],
	[
		"project/unused-namespace-types",
		"strict",
		"warn",
		"Unused types behind a referenced namespace."
	],
	[
		"project/unused-enum-members",
		"strict",
		"warn",
		"Unreferenced enum members; never renumber automatically."
	],
	[
		"project/unused-namespace-members",
		"strict",
		"warn",
		"Unused members declared in namespaces."
	],
	["project/duplicate-exports", "recommended", "warn", "Multiple exports of the same binding."],
	["project/unused-catalog-entries", "recommended", "warn", "Unused dependency catalog entries."],
	[
		"project/unresolved-catalog-references",
		"recommended",
		"error",
		"References to nonexistent catalog entries."
	],
	["project/cycles", "strict", "warn", "Runtime import cycles, with the path through the cycle."],
	[
		"core/no-redundant-alias",
		"recommended",
		"warn",
		"A second name for an existing binding or constant with no change in meaning. Exclude config aliases covered below."
	],
	[
		"core/no-pass-through-wrapper",
		"recommended",
		"warn",
		"A function forwards unchanged arguments or returns a trivial property with no policy, adaptation, validation or transformation."
	],
	[
		"core/no-low-use-helper",
		"buape",
		"warn",
		"Trivial private helper with one or two real uses. Complex parsing, transactions and meaningful domain boundaries are not failures just because they're called once."
	],
	[
		"core/no-swallowed-error",
		"recommended",
		"warn",
		"A promise rejection handler discards a failure with an empty callback or an undefined result."
	],
	[
		"core/arrow-functions",
		"buape",
		"error",
		"Ordinary function declarations or function expressions where an arrow is appropriate. Respect overloads, constructors, generators, methods, dynamic `this`, and framework-required declarations. No blind conversion."
	],
	[
		"imports/no-single-use-export",
		"strict",
		"warn",
		"Internal export with exactly one verified reference, excluding direct Carbon client registrations."
	],
	[
		"imports/no-redundant-reexport",
		"strict",
		"warn",
		"An internal file forwards constants or bindings without adding a boundary. Preserve deliberate package entry points and documented façades."
	],
	[
		"imports/prefer-project-alias",
		"buape",
		"error",
		"Parent-relative import when the configured alias resolves to the same target in the consuming project. Never guess that `~/` works."
	],
	[
		"typescript/no-single-use-type",
		"buape",
		"warn",
		"Simple private alias or interface used once. Prefer inference or a local shape; keep recursive, exported and genuinely complex contracts."
	],
	[
		"typescript/no-double-assertion",
		"strict",
		"error",
		"Assertions that force an unrelated target type through `unknown` or `any`, directly or via a local const."
	],
	[
		"typescript/no-redundant-annotation",
		"strict",
		"warn",
		"Explicit annotation repeats the inferred type with no widening, contextual typing or API contract."
	],
	[
		"typescript/prefer-derived-type",
		"strict",
		"warn",
		"A handwritten shape duplicates a known schema, database result, SDK response or function result with provable provenance. Prefer inference, indexed access or `Awaited<ReturnType<…>>`. Matching property names alone are insufficient."
	],
	[
		"architecture/max-exports",
		"buape",
		"warn",
		"More than 12 exported function/class implementations per implementation file, including callable constants. Do not count types, barrels or every constant."
	],
	[
		"architecture/module-boundaries",
		"modules",
		"error",
		"Imports into another module's declared private implementation instead of its supported API."
	],
	[
		"architecture/module-layout",
		"modules",
		"error",
		"In workspaces with module entry points, put module logic in `functions/`, message shapes in `premades/`, and only declared entry/config files at the module root. Not a global folder convention."
	],
	[
		"architecture/no-duplicated-registry",
		"modules",
		"warn",
		"Hardcoded list duplicates a named authoritative registry. Show both sources. No arbitrary array similarity checks."
	],
	[
		"config/no-aliased-export",
		"buape",
		"error",
		"Re-exporting `globalConfig.KEY` or another configured source under a second constant. Use the owner directly."
	],
	[
		"config/prefer-module-local",
		"modules",
		"warn",
		"A global config key has exactly one module owner and no framework consumers. Report the owning module and references."
	],
	[
		"carbon/require-allowed-mentions",
		"carbon",
		"error",
		"Known outgoing message payload lacks its own explicit top-level `allowedMentions` policy."
	],
	[
		"carbon/no-broad-mentions",
		"carbon",
		"error",
		"Broad parsing of users, roles or everyone. Prefer `parse: []` with explicit allowed IDs for intentional alerts."
	],
	[
		"carbon/no-malformed-mentions",
		"carbon",
		"error",
		"Broken or incorrectly escaped Discord syntax in intended mentions. Distinguish literal examples and intentionally displayed text."
	],
	[
		"carbon/use-contexts",
		"carbon",
		"error",
		"`interactionContextTypes` on a Carbon command instead of `contexts`."
	],
	[
		"carbon/custom-id-params",
		"carbon",
		"error",
		"Bare custom-ID parameters. Require `key:field=value;other=value` where parameters exist. Check static segments and explicit positional reads, not unknown runtime values."
	],
	[
		"carbon/components-v2",
		"carbon",
		"error",
		"Legacy embed constructors and outgoing `embeds` payloads. Prefer Components V2. Do not flag received embeds or SDK types."
	],
	[
		"carbon/prefer-client-method",
		"carbon",
		"warn",
		"A raw `client.rest` call has a known equivalent Carbon method. Name that method and account for the installed version."
	],
	[
		"carbon/no-direct-api-url",
		"carbon",
		"error",
		"Handwritten Discord API endpoint at a request site. Exclude documentation, links, asset URLs and the transport implementation itself."
	],
	[
		"carbon/prefer-premade",
		"modules",
		"warn",
		"Message construction repeats a registered premade. Point at the reusable builder, not just similar-looking text."
	],
	[
		"carbon/no-catalog-builders",
		"modules",
		"error",
		"Message catalogs constructing live components instead of importing the real premades."
	],
	[
		"react/no-pass-through-component",
		"react",
		"warn",
		"A wrapper renders a single child with no props or passes its props through unchanged. Excludes recognized route contracts and shared controls."
	],
	[
		"react/no-pass-through-hook",
		"react",
		"warn",
		"Custom hook only renames another hook and forwards its arguments/result unchanged."
	],
	[
		"react/no-redundant-prop-forwarding",
		"react",
		"warn",
		"A prop is relayed unchanged through multiple layers with no local use. Show the chain; don't prescribe context automatically."
	],
	[
		"ui/prefer-shared-control",
		"ui",
		"error",
		"Raw button, input, select or other mapped primitive outside the shared implementation when an equivalent exists."
	],
	[
		"ui/prefer-shared-layout",
		"ui",
		"warn",
		"Rebuilt page header or layout matching a configured shared pattern."
	],
	[
		"ui/prefer-variant",
		"ui",
		"warn",
		"One-off overrides duplicate an existing shared component variant. Show the matching variant."
	],
	[
		"ui/prefer-design-token",
		"ui",
		"warn",
		"Hardcoded color or theme value with a known token equivalent. Exclude token definitions, assets and data-driven colors."
	],
	[
		"ui/prefer-icon-asset",
		"ui",
		"warn",
		"Inline or copied icon matches a registered icon asset. No guessing from subjective visual resemblance."
	],
	[
		"ui/no-external-spacing",
		"ui",
		"warn",
		"A shared component imposes outer margins that a parent layout should own. Limit to configured component roots."
	],
	[
		"ui/no-instruction-leaks",
		"ui",
		"warn",
		"High-confidence prompt fragments, placeholder instructions or implementation notes appear in visible UI strings."
	],
	[
		"comments/no-banner",
		"buape",
		"error",
		"Decorative section dividers and file banners. Preserve licenses, generated markers and tool directives."
	],
	[
		"comments/no-implementation-diary",
		"buape",
		"warn",
		"Dated implementation logs, agent handoffs, approval records and verification chatter in source comments."
	],
	[
		"comments/no-redundant-remarks",
		"docs",
		"warn",
		"Empty `@remarks` blocks or ones repeating the summary verbatim."
	],
	[
		"docs/no-em-dash",
		"docs",
		"warn",
		"Em dashes in authored prose when the team style excludes them. Exclude quotes, code and generated references."
	],
	[
		"docs/no-agent-meta",
		"docs",
		"warn",
		"Prompts, approvals, execution notes or assistant self-reference leaking into user-facing docs."
	],
	[
		"docs/no-local-paths",
		"docs",
		"warn",
		"Author-specific absolute paths in portable setup instructions."
	],
	[
		"docs/no-implementation-history",
		"docs",
		"warn",
		"Status diaries or dated implementation sections in current-state guides. Exclude changelogs, ADRs and requested histories."
	],
	[
		"docs/no-stock-filler",
		"docs",
		"warn",
		"Configured stock introductions, closings or placeholder prose. Show the exact phrase; never claim to detect authorship."
	],
	[
		"docs/prefer-terminology",
		"docs",
		"warn",
		"Use configured terminology in reader-facing prose."
	],
	[
		"ai-writing/no-absence-narration",
		"ai-writing",
		"warn",
		"Descriptions of removed features or lists of things a product leaves out."
	],
	[
		"ai-writing/no-absence-tests",
		"ai-writing",
		"warn",
		"Clusters of test names or assertions focused on missing behavior."
	],
	[
		"ai-writing/no-chatbot-replies",
		"ai-writing",
		"warn",
		"Praise, sign-offs and offers to continue a chat in standalone text."
	],
	[
		"ai-writing/no-model-disclaimers",
		"ai-writing",
		"warn",
		"Assistant self-descriptions and disclaimers about a model’s training or access to information."
	],
	[
		"ai-writing/no-stock-intros",
		"ai-writing",
		"warn",
		"Formulaic introductions that delay the main point."
	],
	[
		"ai-writing/no-inflated-significance",
		"ai-writing",
		"warn",
		"Grand claims about importance or legacy without a specific outcome in the phrase."
	],
	[
		"ai-writing/no-vague-attribution",
		"ai-writing",
		"warn",
		"Claims credited to unnamed groups of experts, critics or observers."
	],
	[
		"ai-writing/no-negative-parallelism",
		"ai-writing",
		"warn",
		"A rhetorical contrast that introduces a claim by negating a weaker one."
	],
	[
		"ai-writing/no-vocabulary-clusters",
		"ai-writing",
		"warn",
		"Several stock terms close together in a passage."
	],
	[
		"ai-writing/no-citation-artifacts",
		"ai-writing",
		"warn",
		"Internal citation markers or chatbot referral parameters copied into text."
	],
	[
		"policy/no-weakened-rules",
		"policy",
		"error",
		"Required preset removed, severity lowered, threshold loosened, required analyzer disabled or warning budget raised. Compare effective policy."
	],
	[
		"policy/no-expanded-ignores",
		"policy",
		"error",
		"New excluded paths, bypass overrides, or narrowed project scope that drops protected files."
	],
	[
		"policy/no-new-suppressions",
		"policy",
		"error",
		"New lint or TypeScript disable directives, generated-file markers, project suppressions or baseline entries in protected scopes."
	],
	[
		"policy/protect-checks",
		"policy",
		"notice",
		"Flags changes to workflows, hooks, check scripts, analyzers or rules for owner review."
	],
	...bundledDefaults.map(
		([id, level]) =>
			[
				id,
				id === "typescript/no-non-null-assertion" ? "strict" : "recommended",
				level,
				bundledTitle(id)
			] as const
	),
	...optionalTypedRules.map((id) => [id, "async-safety", "warn", bundledTitle(id)] as const)
] as const

export type RuleId = (typeof catalog)[number][0]
export const ruleIds = catalog.map(([id]) => id)
