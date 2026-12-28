import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parse, printParseErrorCode, type ParseError } from "jsonc-parser"
import picomatch from "picomatch"
import { z } from "zod"
import { catalog, ruleIds, type RuleId } from "./rules/registry.ts"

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
	"policy"
] as const
export type Pack = (typeof packs)[number]
const presets = ["recommended", "strict", ...packs] as const
const nonempty = z.string().min(1)
const level = z.enum(["off", "notice", "warn", "error"])
const modes = z.enum(["auto", "on", "off"])
const maxSetting = z.tuple([level, z.strictObject({ max: z.number().int().positive() })])
const rules = z.strictObject(
	Object.fromEntries(
		ruleIds.map((id) => [
			id,
			(id === "architecture/max-exports" ? z.union([level, maxSetting]) : level).optional()
		])
	)
)
const settings = z.strictObject({
	extends: z.array(z.enum(presets)).optional(),
	packs: z.partialRecord(z.enum(packs), modes).optional(),
	rules: rules.optional()
})
export const configSchema = settings.extend({
	$schema: nonempty.optional(),
	ignore: z.array(nonempty).optional(),
	maxWarnings: z.number().int().nonnegative().optional(),
	overrides: z.array(settings.extend({ files: z.array(nonempty).min(1) })).optional(),
	components: z.record(nonempty, nonempty).optional(),
	registries: z.array(nonempty).optional(),
	configObjects: z.array(nonempty).optional(),
	stockPhrases: z.array(nonempty).optional(),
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
						maxExports = value[1].max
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
		return { active, detected, explicit, modes, severity, maxExports, ignored: ignored(file) }
	}
}
