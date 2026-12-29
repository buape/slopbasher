import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parse, printParseErrorCode, type ParseError } from "jsonc-parser"
import picomatch from "picomatch"
import { z } from "zod"
import { catalog, ruleIds, type RuleId } from "./rules/registry.ts"
import { bundledOptions, isBundledRule, type BundledRule } from "./rules/bundled.ts"
import { proseScopes } from "./project/prose.ts"

export const packs = [
	"core",
	"buape",
	"project",
	"imports",
	"typescript",
	"architecture",
	"config",
	"comments",
	"carbon",
	"web",
	"react",
	"ui",
	"tailwind",
	"docs",
	"ai-writing",
	"modules",
	"prisma",
	"drizzle",
	"saykit",
	"policy",
	"eslint",
	"oxc",
	"unicorn",
	"async-safety"
] as const
export type Pack = (typeof packs)[number]
const presets = ["recommended", "strict", ...packs] as const
const nonempty = z.string().min(1)
const level = z.enum(["off", "notice", "warn", "error"])
const modes = z.enum(["auto", "on", "off"])
const maxSetting = z.tuple([level, z.strictObject({ max: z.number().int().positive() })])
const bundledSetting = z.tuple([level], z.json()).refine((value) => value.length > 1, {
	message: "Provide at least one rule option."
})
const rules = z.strictObject(
	Object.fromEntries(
		ruleIds.map((id) => [
			id,
			(id === "architecture/max-exports"
				? z.union([level, maxSetting])
				: isBundledRule(id)
					? z.union([level, bundledSetting])
					: level
			).optional()
		])
	)
)
const settings = z.strictObject({
	extends: z.array(z.enum(presets)).optional(),
	packs: z.partialRecord(z.enum(packs), modes).optional(),
	rules: rules.optional()
})
const formatterOptions = z.strictObject({
	arrowParens: z.enum(["always", "avoid"]).optional(),
	bracketSameLine: z.boolean().optional(),
	bracketSpacing: z.boolean().optional(),
	embeddedLanguageFormatting: z.enum(["auto", "off"]).optional(),
	endOfLine: z.enum(["lf", "crlf", "cr"]).optional(),
	experimentalOperatorPosition: z.enum(["start", "end"]).optional(),
	htmlWhitespaceSensitivity: z.enum(["css", "strict", "ignore"]).optional(),
	insertFinalNewline: z.boolean().optional(),
	jsxSingleQuote: z.boolean().optional(),
	objectWrap: z.enum(["preserve", "collapse"]).optional(),
	printWidth: z.int().positive().optional(),
	proseWrap: z.enum(["always", "never", "preserve"]).optional(),
	quoteProps: z.enum(["as-needed", "consistent", "preserve"]).optional(),
	semi: z.boolean().optional(),
	singleAttributePerLine: z.boolean().optional(),
	singleQuote: z.boolean().optional(),
	sortImports: z.boolean().optional(),
	sortPackageJson: z.boolean().optional(),
	tabWidth: z.int().positive().optional(),
	trailingComma: z.enum(["all", "es5", "none"]).optional(),
	useTabs: z.boolean().optional(),
	vueIndentScriptAndStyle: z.boolean().optional()
})

export const configSchema = settings.extend({
	format: formatterOptions
		.extend({
			ignore: z.array(nonempty).optional(),
			overrides: z
				.array(
					z.strictObject({
						files: z.array(nonempty).min(1),
						excludeFiles: z.array(nonempty).optional(),
						options: formatterOptions
					})
				)
				.optional()
		})
		.optional(),
	$schema: nonempty.optional(),
	ignore: z.array(nonempty).optional(),
	maxWarnings: z.number().int().nonnegative().optional(),
	overrides: z.array(settings.extend({ files: z.array(nonempty).min(1) })).optional(),
	components: z.record(nonempty, nonempty).optional(),
	registries: z.array(nonempty).optional(),
	configObjects: z.array(nonempty).optional(),
	stockPhrases: z.array(nonempty).optional(),
	terminology: z
		.array(
			z.strictObject({
				term: nonempty,
				replacement: nonempty,
				scopes: z.array(z.enum(proseScopes)).min(1).optional(),
				matchCase: z.boolean().optional()
			})
		)
		.optional(),
	protectedFiles: z.array(nonempty).optional()
})
export type Config = z.infer<typeof configSchema>
export type Level = z.infer<typeof level>
export const readJson = (file: string) => {
	const errors: ParseError[] = []
	const result = parse(readFileSync(file, "utf8"), errors, { allowTrailingComma: true })
	if (errors.length)
		throw new Error(
			`${file}: ${printParseErrorCode(errors[0]!.error)} at offset ${errors[0]!.offset}`
		)
	return result
}
export const loadConfig = (root: string, path?: string) => {
	const candidates = path
		? [resolve(root, path)]
		: ["slopbasher.json", "slopbasher.jsonc"]
				.map((name) => join(root, name))
				.filter((file) => existsSync(file))
	if (candidates.length > 1)
		throw new Error(
			"Both slopbasher.json and slopbasher.jsonc exist. Select one with --config."
		)
	const file = candidates[0]
	const result = configSchema.safeParse(file ? readJson(file) : {})
	if (!result.success) throw new Error(`${file}: ${z.prettifyError(result.error)}`)
	for (const scope of [result.data, ...(result.data.overrides ?? [])])
		for (const name of scope.extends ?? [])
			if (name !== "recommended" && name !== "strict" && scope.packs?.[name] === "off")
				throw new Error(
					`${file}: ${name} cannot be both extended and disabled in the same scope.`
				)
	return result.data
}

const base = new Set(["recommended", "strict", "buape"])
const rows = new Map(catalog.map((row) => [row[0], row] as const))
export const configuration = (config: Config) => {
	const overrides =
		config.overrides?.map((item) => ({
			...item,
			match: picomatch(item.files, { dot: true })
		})) ?? []
	const ignored = config.ignore?.length ? picomatch(config.ignore, { dot: true }) : () => false
	return (file: string, detected: ReadonlySet<Pack>) => {
		const scopes = [config, ...overrides.filter((item) => item.match(file))]
		const active = new Set(detected)
		const selected = new Set<string>()
		const explicit = new Map<RuleId, Level>()
		const options = new Map(bundledOptions)
		const modes = new Map<Pack, string>()
		let maxExports = 12
		for (const scope of scopes) {
			if (scope !== config && scope.extends?.some((p) => base.has(p))) selected.clear()
			for (const preset of scope.extends ?? (scope === config ? (["buape"] as const) : [])) {
				if (base.has(preset)) {
					selected.add("recommended")
					if (preset !== "recommended") selected.add("strict")
					if (preset === "buape") selected.add("buape")
				} else if (preset !== "strict" && preset !== "recommended") active.add(preset)
			}
			for (const pack of packs) {
				const mode = scope.packs?.[pack]
				if (!mode) continue
				modes.set(pack, mode)
				if (mode === "on" || (mode === "auto" && detected.has(pack))) active.add(pack)
				else active.delete(pack)
			}
			if (scope.rules)
				for (const id of ruleIds) {
					const value = scope.rules[id]
					if (value === undefined) continue
					if (Array.isArray(value)) {
						explicit.set(id, value[0])
						if (isBundledRule(id)) options.set(id, value.slice(1))
						else if (id === "architecture/max-exports")
							maxExports = maxSetting.parse(value)[1].max
					} else explicit.set(id, value)
				}
		}
		if (modes.get("buape") === "off") selected.delete("buape")
		if (modes.get("buape") === "on") selected.add("buape")
		if (!selected.has("buape")) active.delete("buape")
		const severity = (id: RuleId): Level => {
			const [, preset, level] = rows.get(id)!
			const category = id.split("/")[0] as Pack
			const configured = explicit.get(id)
			if (configured !== undefined) return configured
			if (!active.has(category)) return "off"
			if (
				(id === "ui/prefer-shared-control" ||
					id === "ui/prefer-shared-layout" ||
					id === "ui/prefer-icon-asset" ||
					id === "ui/prefer-design-token") &&
				!active.has("web")
			)
				return "off"
			if (id === "ui/no-external-spacing" && !active.has("tailwind")) return "off"
			if (preset === "recommended" || preset === "strict" || preset === "buape")
				return selected.has(preset) || modes.get(category) === "on" ? level : "off"
			return active.has(preset) ? level : "off"
		}
		return {
			active,
			detected,
			explicit,
			modes,
			severity,
			maxExports,
			ignored: ignored(file),
			bundledOptions: (id: BundledRule) => options.get(id) ?? []
		}
	}
}
