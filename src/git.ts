import { execFileSync, spawnSync } from "node:child_process"
import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { parse as parseScript } from "unbash"
import { graphPolicy, projectPolicy } from "./graph.ts"
import { discover, listFiles } from "./discover.ts"
import { Visitor } from "oxc-parser"
import { codeFile, readSource } from "./source.ts"
import { dirname, join, relative, resolve } from "node:path"
import picomatch from "picomatch"
import { loadConfig, configuration, readJson, type Config, type Pack } from "./config.ts"
import { check, statusOf, type Options } from "./check.ts"
import { examples } from "./examples.ts"
import { ruleIds, type RuleId } from "./registry.ts"
import { summarize, type Finding } from "./report.ts"

const git = (args: string[], input?: string) =>
	execFileSync("git", ["--no-optional-locks", ...args], {
		input,
		timeout: 30000,
		maxBuffer: 256 * 1024 * 1024,
		stdio: ["pipe", "pipe", "pipe"]
	})
const tracked = (ref?: string) => {
	const listing = git(ref ? ["ls-tree", "-rz", ref] : ["ls-files", "--stage", "-z"])
		.toString()
		.split("\0")
		.filter(Boolean)
	const records = new Map<string, string>()
	for (const row of listing) {
		const path = row.slice(row.indexOf("\t") + 1)
		const [mode, second, third] = row.slice(0, row.indexOf("\t")).split(" ")
		if (!ref && third !== "0")
			throw new Error(`Resolve merge conflicts before checking ${path}.`)
		if (!mode?.startsWith("100")) {
			if (
				mode === "120000" &&
				/(?:^|\/)(?:\.[\w-]*ignore|.*\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|mdx?|markdown|css))$/.test(
					path
				)
			)
				throw new Error(`Cannot verify symlinked source or policy: ${path}`)
			continue
		}

		if (
			path.split("/").some((part) => [".git", "..", "node_modules"].includes(part)) ||
			path.startsWith("/")
		)
			throw new Error(`Unsafe repository path: ${path}`)
		records.set(path, (ref ? third : second)!)
	}
	return records
}
const materialize = (dir: string, records: Map<string, string>, working = false) => {
	mkdirSync(dir)
	const files = [...records.keys()]
	if (working) {
		for (const file of files) {
			const stat = lstatSync(file, { throwIfNoEntry: false })
			if (stat?.isSymbolicLink())
				throw new Error(`Cannot verify symlinked working file: ${file}`)
			if (!stat?.isFile()) {
				records.delete(file)
				continue
			}
			mkdirSync(dirname(join(dir, file)), { recursive: true })
			copyFileSync(file, join(dir, file))
		}
	} else {
		for (let i = 0; i < files.length; i += 100) {
			const batch = files.slice(i, i + 100)
			const blobs = git(
				["cat-file", "--batch"],
				batch.map((path) => records.get(path)).join("\n") + "\n"
			)
			let offset = 0
			for (const file of batch) {
				const end = blobs.indexOf(10, offset)
				const [hash, type, size] = blobs.toString("utf8", offset, end).split(" ")
				if (hash !== records.get(file) || type !== "blob" || !size)
					throw new Error(`Cannot load ${file} from Git`)
				const bytes = blobs.subarray(end + 1, end + 1 + Number(size))
				mkdirSync(dirname(join(dir, file)), { recursive: true })
				writeFileSync(join(dir, file), bytes, { flag: "wx" })
				offset = end + 2 + bytes.length
			}
		}
	}
	for (const file of files)
		if (file === "package.json" || file.endsWith("/package.json")) {
			const modules = join(dirname(file), "node_modules")
			if (existsSync(modules) && existsSync(join(dir, file)))
				symlinkSync(resolve(modules), join(dir, modules), "dir")
		}
}
// Zero-context ranges preserve identity across line shifts, but never credit a replaced line.
const changedRanges = (before: string, after: string) => {
	const result = spawnSync(
		"git",
		[
			"diff",
			"--no-index",
			"--no-color",
			"--no-ext-diff",
			"--no-textconv",
			"--text",
			"--inter-hunk-context=0",
			"--unified=0",
			"--",
			before,
			after
		],
		{ encoding: "utf8", timeout: 30000, maxBuffer: 256 * 1024 * 1024 }
	)
	if (result.error || (result.status !== 0 && result.status !== 1))
		throw new Error(
			"Cannot compare source locations: " + (result.error?.message ?? result.stderr)
		)
	return [...result.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(
		([, old, n, now, m]) => [Number(old), Number(n ?? 1), Number(now), Number(m ?? 1)] as const
	)
}
const severity = { off: 0, warn: 1, error: 2 }
const limits = new Map<string, number>([
	["max-lines", 300],
	["max-lines-per-function", 50],
	["max-depth", 4],
	["max-nested-callbacks", 10],
	["max-params", 3],
	["max-statements", 10],
	["max-classes-per-file", 1],
	["complexity", 20]
])
const oxPolicy = (config: {
	rules?: Record<string, unknown>
	overrides?: {
		files: string | string[]
		excludeFiles?: string | string[]
		rules?: Record<string, unknown>
	}[]
}) => {
	const layers = [
		{ rules: config.rules, match: () => true },
		...(config.overrides ?? []).map((scope) => {
			const matches = (patterns: string | string[]) => {
				const globs = [patterns].flat().map((p) => p.replace(/^\.\//, ""))
				return picomatch(
					globs.map((p) => (p.includes("/") ? p : "**/" + p)),
					{ dot: true }
				)
			}
			const include = matches(scope.files),
				exclude = scope.excludeFiles ? matches(scope.excludeFiles) : undefined
			return {
				rules: scope.rules,
				match: (file: string) => include(file) && !exclude?.(file)
			}
		})
	].map(({ match, rules }) => ({
		match,
		rules: Object.entries(rules ?? {}).map(([id, value]) => {
			const rule = id.replace(/^eslint\//, "")
			const [level, options] = Array.isArray(value) ? value : [value]
			const rank =
				level === "error" || level === "deny" || level === 2
					? 2
					: level === "warn" || level === 1
						? 1
						: 0
			const limit = limits.get(rule)
			const max =
				limit === undefined
					? undefined
					: typeof options === "number"
						? options
						: (options?.max ?? limit)
			const skips = [
				"skipBlankLines",
				"skipComments",
				"ignoreExpressions",
				"ignoreTopLevelFunctions"
			].filter((k) => options?.[k] === true)
			return [rule, { rank, max, skips }] as const
		})
	}))
	return (path: string) =>
		new Map(layers.flatMap((layer) => (layer.match(path) ? layer.rules : [])))
}

// Count logical entries, not lines. Project baselines key the suppression by
// file, issue category and symbol; the metadata inside that leaf is not an ID.
const baselineEntries = (data: unknown) => {
	const entries = new Map<string, number>()
	const canonical = (value: unknown): unknown =>
		Array.isArray(value)
			? value.map(canonical)
			: value && typeof value === "object"
				? Object.fromEntries(
						Object.entries(value)
							.sort(([a], [b]) => a.localeCompare(b))
							.map(([k, v]) => [k, canonical(v)])
					)
				: value
	const add = (path: string[], count = 1) => {
		const key = JSON.stringify(path)
		entries.set(key, (entries.get(key) ?? 0) + count)
	}
	const project =
		!!data &&
		typeof data === "object" &&
		"suppressions" in data &&
		"version" in data &&
		data.version === 1 &&
		!Array.isArray(data.suppressions)
	const visit = (value: unknown, path: string[]) => {
		if (project && path.length === 3) {
			add(path)
			return
		}
		if (Array.isArray(value)) {
			for (const item of value) add([...path, JSON.stringify(canonical(item))])
		} else if (value && typeof value === "object") {
			if ("count" in value && typeof value.count === "number") {
				add(path, value.count)
				return
			}
			if (!project && path.length >= 2 && !Object.keys(value).length) add(path)
			for (const [key, child] of Object.entries(value)) {
				if (
					!path.length &&
					["version", "$schema", "generatedAt", "timestamp"].includes(key)
				)
					continue
				visit(child, [...path, key])
			}
		} else if (!project && path.length && value != null && value !== false) {
			if (typeof value === "number") add(path, value)
			else add([...path, String(value)])
		}
	}
	visit(project ? data.suppressions : data, [])
	return entries
}
// Inspect shell commands without executing them. Follow local package-script
// references so changing a helper behind a required check is still visible.
const requiredScript =
	/^(?:test|check|lint|rules|typecheck|format|validate|verify|ci|slopbasher|oxlint|typescript|lefthook)(?::|$)/
const analyzerCalls = (scripts: Record<string, string>, name: string, budget?: number) => {
	const checks = new Map<string, number[]>()
	const stack = new Set<string>()
	let remaining = 1024
	const visit = (script: string, extra: string[] = []) => {
		if (stack.has(script) || !Object.hasOwn(scripts, script)) return
		if (--remaining < 0) throw new Error("Too many nested check scripts to verify.")
		stack.add(script)
		const parsed = parseScript(scripts[script]!)
		for (const [n, stmt] of parsed.commands.entries()) {
			if (stmt.background) continue
			const chain = stmt.command
			const commands = chain.type === "AndOr" ? chain.commands : [chain]
			if (chain.type === "AndOr" && chain.operators.includes("||")) continue
			for (const [index, cmd] of commands.entries()) {
				if (cmd.type !== "Command" || !cmd.name) continue
				const args = cmd.args.flatMap((arg) => (arg.type === "Word" ? [arg.value] : []))
				if (n === parsed.commands.length - 1 && index === commands.length - 1)
					args.push(...extra)
				let binary = cmd.name.value
				if (["env", "cross-env", "exec"].includes(binary)) {
					while (args.length && /^\w+=/.test(args[0]!)) args.shift()
					binary = args.shift() ?? ""
				}
				if (["bun", "npm", "pnpm", "yarn", "npx", "bunx", "node"].includes(binary)) {
					const mode = args[0]
					if (["run", "run-script", "x", "exec", "dlx"].includes(mode ?? "")) args.shift()
					while (args.length && /^(?:--silent|--no-install|--yes|-y|--)$/.test(args[0]!))
						args.shift()
					const target = args.shift()
					if (!target) continue
					if (
						!["npx", "bunx", "node"].includes(binary) &&
						!["exec", "x", "dlx"].includes(mode ?? "") &&
						Object.hasOwn(scripts, target)
					) {
						visit(target, args)
						continue
					}
					binary = target
				}
				const tool = binary
					.replace(/^.*\//, "")
					.replace(/@[^@]+$/, "")
					.replace(/\.(?:[cm]?js|ts)$/, "")
				const id = graphPolicy.isAnalyzer(tool)
					? "project analysis"
					: tool === "tsgo"
						? "tsc"
						: tool
				if (
					![
						"slopbasher",
						"oxlint",
						"oxfmt",
						"eslint",
						"tsc",
						"project analysis",
						"rules"
					].includes(id)
				)
					continue
				if (args.some((arg) => ["--help", "--version", "-h", "-v"].includes(arg))) continue
				if (
					id === "slopbasher" &&
					args.length &&
					!args[0]?.startsWith("-") &&
					["stats", "explain", "rules", "init", "fix", "watch"].includes(args[0]!)
				)
					continue
				let limit = id === "slopbasher" ? (budget ?? Infinity) : Infinity
				for (const [i, arg] of args.entries()) {
					if (arg === "--deny-warnings") limit = 0
					if (arg === "--max-warnings" || arg.startsWith("--max-warnings=")) {
						const value =
							arg === "--max-warnings"
								? args[i + 1]
								: arg.slice("--max-warnings=".length)
						limit = value && /^\d+$/.test(value) ? Number(value) : Infinity
					}
				}
				if (
					id === "slopbasher" &&
					(args.includes("--changed") || args.includes("--staged"))
				)
					limit = Math.min(limit, budget ?? Infinity)
				const key =
					id +
					(args.includes("--staged")
						? " --staged"
						: args.includes("--changed")
							? " --changed"
							: "")
				const values = checks.get(key) ?? []
				values.push(limit)
				checks.set(key, values)
			}
		}
		stack.delete(script)
	}
	visit(name)
	return checks
}
const comparePolicy = async (
	base: string,
	current: string,
	before: Config,
	after: Config,
	files: string[],
	changes: Set<string>,
	configPath: string
) => {
	const oldSettings = configuration(before),
		newSettings = configuration(after)
	const result = new Map<string, Finding>()
	// Index and merge-base snapshots have no .git directory. The invocation supplies this signal.
	const policyPacks = new Set<Pack>(["policy"])
	const report = (rule: RuleId, file: string, message: string, line?: number) => {
		const level = oldSettings(file, policyPacks).severity(rule)
		if (level === "off") return
		result.set(`${rule}:${file}:${message}:${line}`, {
			rule,
			file,
			message,
			line,
			severity: level,
			source: "slopbasher",
			workspace: ".",
			action: examples[rule].action,
			fixable: false,
			related: []
		})
	}
	if ((after.maxWarnings ?? Infinity) > (before.maxWarnings ?? Infinity))
		report("policy/no-weakened-rules", configPath, "Warning budget increased or removed.")
	for (const pattern of after.ignore ?? [])
		if (!before.ignore?.includes(pattern))
			report("policy/no-expanded-ignores", configPath, `New ignore pattern: ${pattern}`)
	const policyChanged = JSON.stringify(before) !== JSON.stringify(after)
	const manifestSettings = (dir: string) => {
		const path = join(dir, "package.json")
		return existsSync(path) ? JSON.stringify(graphPolicy.manifest(readJson(path))) : undefined
	}
	const graphChanged =
		[...changes].find((f) => graphPolicy.file.test(f) && !f.includes("suppressions")) ??
		(changes.has("package.json") && manifestSettings(base) !== manifestSettings(current)
			? "package.json"
			: undefined)
	if (policyChanged || graphChanged) {
		const previous = await projectPolicy(base, files)
		const proposed = graphChanged ? await projectPolicy(current, files) : previous
		const policyFile = graphChanged ?? configPath
		if (graphChanged) {
			for (const pattern of proposed.exclusions)
				if (!previous.exclusions.has(pattern))
					report(
						"policy/no-expanded-ignores",
						policyFile,
						`New project exclusion: ${pattern}.`
					)
			for (const pattern of previous.exceptions)
				if (!proposed.exceptions.has(pattern))
					report(
						"policy/no-expanded-ignores",
						policyFile,
						`Removed project inclusion: ${pattern}.`
					)
			const dropped = [...proposed.excluded].find((file) => !previous.excluded.has(file))
			if (dropped)
				report(
					"policy/no-expanded-ignores",
					policyFile,
					`Project scope dropped ${dropped}.`
				)
		}
		const effective = (
			settings: ReturnType<typeof oldSettings>,
			rule: RuleId,
			policy: typeof previous
		) => {
			const level = settings.severity(rule)
			if (level === "off" || settings.explicit.has(rule)) return level
			return policy.levels.get(rule) ?? level
		}
		const prior = discover(base, before)
		const candidate = discover(current, after)
		const comparisons = [...new Set([...files, configPath])].map((path) => {
			// Apply both policies to the same evidence. Keep trusted detection as
			// well as candidate detection so a manifest edit can't hide a downgrade.
			const oldSignals = new Set(prior.scope(path).detected).add("policy")
			const signals = new Set(candidate.scope(path).detected).add("policy")
			const profiles = [signals]
			if (
				prior.all.has(path) &&
				(oldSignals.size !== signals.size || [...oldSignals].some((p) => !signals.has(p)))
			)
				profiles.push(oldSignals)
			const source = candidate.sourcesByFile.has(path) || prior.sourcesByFile.has(path)
			const prose = /\.(?:mdx?|markdown)$/i.test(path)
			// Forced pack activation does not make a Markdown file a React input.
			const applicable = ruleIds.filter(
				(rule) =>
					rule.startsWith("policy/") ||
					rule.startsWith("ai-writing/") ||
					(rule.startsWith("docs/")
						? prose
						: rule.startsWith("project/")
							? source || /(?:^|\/)package\.json$/.test(path)
							: source)
			)
			return {
				path,
				applicable,
				pairs: profiles.map((p) => ({
					old: oldSettings(path, p),
					next: newSettings(path, p)
				}))
			}
		})
		for (const glob of before.protectedFiles ?? [])
			if (!after.protectedFiles?.includes(glob))
				report("policy/no-expanded-ignores", configPath, `Protected path removed: ${glob}`)
		for (const override of after.overrides ?? []) {
			if (before.overrides?.some((o) => JSON.stringify(o) === JSON.stringify(override)))
				continue
			const match = picomatch(override.files, { dot: true })
			const affected = comparisons.find(
				({ path, pairs, applicable }) =>
					match(path) &&
					pairs.some(({ old, next }) =>
						applicable.some(
							(rule) =>
								effective(old, rule, previous) !== "off" &&
								effective(next, rule, proposed) === "off"
						)
					)
			)?.path
			if (affected)
				report(
					"policy/no-expanded-ignores",
					configPath,
					`Override excludes checks on ${affected}.`
				)
		}
		const seen = new Set<string>()
		for (const { path, pairs, applicable } of comparisons)
			for (const { old, next } of pairs) {
				if (old.maxExports < next.maxExports)
					report(
						"policy/no-weakened-rules",
						configPath,
						`Export limit increased from ${old.maxExports} to ${next.maxExports}.`
					)
				for (const rule of applicable) {
					if (seen.has(rule)) continue
					const a = effective(old, rule, previous),
						b = effective(next, rule, proposed)
					if (severity[b] < severity[a]) {
						report(
							"policy/no-weakened-rules",
							previous.levels.get(rule) !== proposed.levels.get(rule)
								? ([proposed.owner(rule), previous.owner(rule)].find((path) =>
										changes.has(path)
									) ?? policyFile)
								: configPath,
							`${rule}: ${a} → ${b} (e.g. ${path}).`
						)
						seen.add(rule)
					}
				}
			}
	}
	const protectedFile = picomatch(
		[
			".github/workflows/**",
			"lefthook.{yml,yaml,json}",
			"**/.oxlintrc*",
			"**/oxlint.config.*",
			"scripts/rules.*",
			"src/rules/**",
			"slopbasher.json{,c}",
			configPath,
			...(before.protectedFiles ?? [])
		],
		{ dot: true }
	)
	const generatedMarker =
		/(?:^\s*(?:\/\/|\/\*+|\*|<!--).*?|\s(?:\/\/|\/\*+)\s*)(?:@generated\b|automatically generated\b|generated by\b)/i
	const directives =
		/(?:\/\/|\/\*+|^\s*\*|<!--|^\s*#)\s*(?:@ts-(?:nocheck|ignore|expect-error)|(?:eslint|oxlint|slopbasher)-disable|biome-ignore|@ignore\b|@internal\b)/
	for (const file of changes) {
		const a = join(base, file),
			b = join(current, file)
		const previous = existsSync(a),
			present = existsSync(b)
		if (protectedFile(file) || graphPolicy.file.test(file))
			report(
				"policy/protect-checks",
				file,
				"Protected enforcement file changed. Request maintainer review."
			)
		if (/(?:^|\/)(?:tsconfig(?:\.[^/]+)?|\.oxlintrc)\.jsonc?$/.test(file)) {
			const prior = previous ? readJson(a) : {},
				candidate = present ? readJson(b) : {}
			if (/\.oxlintrc\.jsonc?$/.test(file)) {
				const oldRules = oxPolicy(prior),
					newRules = oxPolicy(candidate)
				const reported = new Set<string>()
				const ignored = picomatch(prior.ignorePatterns ?? [], { dot: true })
				const targets = files.filter((f) => {
					const local = relative(dirname(file), f)
					return codeFile.test(f) && !local.startsWith("../") && !ignored(local)
				})
				if (!files.some((f) => codeFile.test(f))) targets.push(file)
				for (const target of targets) {
					const path = relative(dirname(file), target)
					const old = oldRules(path),
						next = newRules(path)
					for (const [rule, setting] of old) {
						if (!setting.rank) continue
						const proposed = next.get(rule)
						const because =
							!proposed || proposed.rank < setting.rank
								? "severity lowered or disabled"
								: setting.max !== undefined && proposed.max > setting.max
									? `maximum raised from ${setting.max} to ${proposed.max}`
									: proposed.skips.some((key) => !setting.skips.includes(key))
										? "more input excluded from the limit"
										: undefined
						if (!because || reported.has(rule + because)) continue
						reported.add(rule + because)
						report(
							"policy/no-weakened-rules",
							file,
							`Oxlint ${rule}: ${because} (e.g. ${target}).`
						)
					}
				}
			}
			for (const key of ["exclude", "ignorePatterns"])
				if (Array.isArray(candidate[key]))
					for (const value of candidate[key])
						if (typeof value === "string" && !prior[key]?.includes(value))
							report("policy/no-expanded-ignores", file, `Added ${key}: ${value}`)
			if (
				Array.isArray(candidate.include) &&
				JSON.stringify(prior.include) !== JSON.stringify(candidate.include)
			) {
				const affected = files.find(
					(f) =>
						/\.[cm]?[jt]sx?$/.test(f) &&
						(!prior.include || picomatch(prior.include)(relative(dirname(file), f))) &&
						!picomatch(candidate.include)(relative(dirname(file), f))
				)
				if (affected)
					report("policy/no-expanded-ignores", file, `Include scope dropped ${affected}.`)
			}
		}
		if (file === "package.json" || file.endsWith("/package.json")) {
			const prior = previous ? readJson(a) : {},
				candidate = present ? readJson(b) : {}
			if (
				JSON.stringify(graphPolicy.manifest(prior)) !==
				JSON.stringify(graphPolicy.manifest(candidate))
			)
				report(
					"policy/protect-checks",
					file,
					"Project analysis configuration changed. Request maintainer review."
				)
			for (const name of Object.keys(prior.scripts ?? {})) {
				if (!requiredScript.test(name)) continue
				const old = analyzerCalls(prior.scripts, name, before.maxWarnings)
				const next = analyzerCalls(candidate.scripts ?? {}, name, after.maxWarnings)
				for (const [tool, thresholds] of old) {
					const proposed = next.get(tool) ?? []
					if (thresholds.length > proposed.length) {
						report(
							"policy/no-weakened-rules",
							file,
							`Script ${name} no longer requires ${tool} for every check.`
						)
						continue
					}
					proposed.sort((a, b) => a - b)
					for (const [i, value] of thresholds.sort((a, b) => a - b).entries()) {
						const limit = proposed[i]!
						if (limit > value)
							report(
								"policy/no-weakened-rules",
								file,
								`Script ${name}: ${tool} warning budget increased from ${value} to ${limit === Infinity ? "unlimited" : limit}.`
							)
					}
				}
			}
			const protectedManifest = (file: string) => {
				const pkg = existsSync(file) ? readJson(file) : {}
				return ["scripts", "dependencies", "devDependencies"].map((section) =>
					Object.entries(pkg[section] ?? {})
						.filter(([key]) => requiredScript.test(key))
						.sort()
				)
			}
			if (
				JSON.stringify(protectedManifest(a)) !== JSON.stringify(protectedManifest(b)) ||
				graphPolicy.version(prior) !== graphPolicy.version(candidate)
			)
				report(
					"policy/protect-checks",
					file,
					"Required scripts or analyzer versions changed."
				)
		}
		if (
			!present ||
			!/(?:\.[cm]?[jt]sx?|\.jsonc?|\.ya?ml|\.(?:mdx?|markdown)|\.(?:git|eslint|oxlint|prettier)ignore)$/.test(
				file
			)
		)
			continue
		if (/(?:^|\/)[^/]*(?:suppressions|baseline)[^/]*\.jsonc?$/i.test(file)) {
			const old = baselineEntries(previous ? readJson(a) : {})
			const next = baselineEntries(readJson(b))
			let count = 0
			for (const [key, n] of next) count += Math.max(0, n - (old.get(key) ?? 0))
			if (count)
				report(
					"policy/no-new-suppressions",
					file,
					`Added ${count} suppression${count === 1 ? "" : "s"} to the baseline.`
				)
			continue
		}
		const currentLines = readFileSync(b, "utf8").split(/\r?\n/)
		const added = new Set<number>()
		if (previous) {
			for (const [, , start, size] of changedRanges(a, b))
				for (let i = start; i < start + size; i++) added.add(i)
		}
		for (const [index, line] of currentLines.entries()) {
			const text = line.trim()
			if (!text || (previous && !added.has(index + 1))) continue
			if (directives.test(line) || generatedMarker.test(line))
				report(
					"policy/no-new-suppressions",
					file,
					"New suppression or analysis bypass.",
					index + 1
				)
			if (/(?:^|\/)\.(?:git|eslint|oxlint|prettier)ignore$/.test(file) && !/^[#!]/.test(text))
				report(
					"policy/no-expanded-ignores",
					file,
					"Additional ignore pattern can narrow analysis.",
					index + 1
				)
		}
	}
	if ([...changes].some((file) => file.endsWith(".gitignore"))) {
		const visible = new Set(listFiles(current))
		const dropped = listFiles(base).filter((path) => files.includes(path) && !visible.has(path))
		if (
			dropped.length &&
			!Array.from(result.values()).some((f) => f.rule === "policy/no-expanded-ignores")
		)
			report(
				"policy/no-expanded-ignores",
				".gitignore",
				`Discovery no longer includes ${dropped.length} tracked paths, including ${dropped[0]}.`
			)
	}
	return [...result.values()]
}

export const compareGit = async (
	staged: boolean,
	ref: string | undefined,
	path: string | undefined,
	options: Options
) => {
	if (git(["rev-parse", "--show-prefix"]).toString().trim())
		throw new Error("Run Git checks from the repository root.")
	const configPath = path ? relative(process.cwd(), resolve(path)) : undefined
	if (configPath === "" || configPath?.split("/").includes("node_modules"))
		throw new Error("Use a tracked configuration file.")
	if (configPath?.startsWith(".."))
		throw new Error("Git checks require a tracked config inside the project.")
	let ancestor = "HEAD"
	if (!staged) {
		if (!ref || ref.startsWith("-")) throw new Error("Expected a merge-base reference.")
		try {
			ancestor = git(["merge-base", ref, "HEAD"]).toString().trim()
		} catch {
			throw new Error(
				`Cannot find merge base with ${ref}. Fetch the base and sufficient history.`
			)
		}
	}
	const dir = mkdtempSync(join(tmpdir(), "slopbasher-"))
	try {
		const base = join(dir, "base"),
			current = join(dir, "current")
		let old: Map<string, string>
		try {
			old = tracked(ancestor)
		} catch (error) {
			if (!staged || git(["rev-list", "--all", "--max-count=1"]).length) throw error
			old = new Map()
		}
		const next = tracked()
		if (configPath && (!old.has(configPath) || !next.has(configPath)))
			throw new Error("Explicit Git configuration must exist in both snapshots.")
		materialize(base, old)
		materialize(current, next, !staged)
		const changes = new Set(
			[...new Set([...old.keys(), ...next.keys()])].filter(
				(f) =>
					!old.has(f) ||
					!next.has(f) ||
					(staged
						? old.get(f) !== next.get(f)
						: !readFileSync(join(base, f)).equals(readFileSync(join(current, f))))
			)
		)
		const trusted = loadConfig(base, configPath),
			proposed = loadConfig(current, configPath)
		const configFile =
			configPath ??
			["slopbasher.json", "slopbasher.jsonc"].find((f) => changes.has(f)) ??
			"slopbasher.json"
		const policy = await comparePolicy(
			base,
			current,
			trusted,
			proposed,
			[...next.keys()],
			changes,
			configFile
		)
		// Compare both trees with the same discovery filters and project analysis policy.
		for (const file of changes) {
			const a = join(base, file),
				b = join(current, file)
			if (
				graphPolicy.file.test(file) ||
				/(?:^|\/)(?:\.gitignore|\.oxlintrc\.jsonc?)$/.test(file)
			) {
				if (old.has(file)) {
					mkdirSync(dirname(b), { recursive: true })
					copyFileSync(a, b)
				} else if (next.has(file)) rmSync(b)
			}
			if ((file === "package.json" || file.endsWith("/package.json")) && next.has(file)) {
				const before = old.has(file) ? readJson(a) : {},
					after = readJson(b)
				if (
					JSON.stringify(graphPolicy.manifest(before)) !==
					JSON.stringify(graphPolicy.manifest(after))
				) {
					graphPolicy.restore(after, before)
					writeFileSync(b, JSON.stringify(after, null, 2))
				}
			}
		}
		const previous = staged ? undefined : await check(base, trusted, options)
		if (previous?.coverage.failures.length)
			throw new Error(`Base analysis incomplete: ${previous.coverage.failures.join("; ")}`)
		const report = await check(current, trusted, { ...options, localOnly: staged })
		const counts = new Map<string, number>()
		const renamed = new Map<string, string>()
		const names = staged
			? []
			: git([
					"diff",
					"--no-ext-diff",
					"--name-status",
					"-z",
					"--find-renames",
					ancestor,
					"--"
				])
					.toString()
					.split("\0")
		for (let i = 0; i < names.length - 1;) {
			const kind = names[i++]!,
				from = names[i++]!
			if (kind.startsWith("R")) renamed.set(from, names[i++]!)
		}
		const diffs = new Map<string, ReturnType<typeof changedRanges>>()
		// A diff can align two identical statements in different functions.
		const owners = new Map<string, Array<{ start: number; end: number; name: string }>>()
		const ownerOf = (dir: string, f: Finding) => {
			if (!f.line || !codeFile.test(f.file)) return
			const path = join(dir, f.file)
			if (!existsSync(path)) return
			let spans = owners.get(path)
			if (!spans) {
				const source = readSource(dir, f.file)
				const ranges: NonNullable<ReturnType<typeof owners.get>> = []
				const add = (node: { start: number; end: number }, name?: string) => {
					if (name)
						ranges.push({
							start: source.at(node.start).line,
							end: source.at(node.end).line,
							name
						})
				}
				new Visitor({
					VariableDeclarator(n) {
						if (n.id.type === "Identifier") add(n, n.id.name)
					},
					FunctionDeclaration(n) {
						add(n, n.id?.name)
					},
					ClassDeclaration(n) {
						add(n, n.id?.name)
					},
					MethodDefinition(n) {
						add(n, source.text.slice(n.key.start, n.key.end))
					}
				}).visit(source.parsed.program)
				spans = ranges
				owners.set(path, spans)
			}
			return spans.filter((s) => s.start <= f.line! && s.end >= f.line!).map((s) => s.name)
		}
		const fingerprint = (f: Finding, prior = false) => {
			const file = prior ? (renamed.get(f.file) ?? f.file) : f.file
			const message =
				prior && file !== f.file ? f.message.replaceAll(f.file, file) : f.message
			let line = f.line
			if (prior && line && changes.has(file) && existsSync(join(current, file))) {
				let ranges = diffs.get(file)
				if (!ranges) {
					ranges = changedRanges(join(base, f.file), join(current, file))
					diffs.set(file, ranges)
				}
				let shift = 0
				for (const [start, removed, , added] of ranges) {
					if (line < start || (!removed && line === start)) break
					if (line < start + removed) return undefined
					shift += added - removed
				}
				line += shift
			}
			const symbol = prior && f.symbol === f.file ? file : f.symbol
			const owner = changes.has(file) ? ownerOf(prior ? base : current, f) : undefined
			return JSON.stringify([
				f.rule,
				file,
				f.severity,
				symbol,
				owner,
				line,
				f.column,
				message
			])
		}
		for (const f of previous?.findings ?? []) {
			const key = fingerprint(f, true)
			if (!key) continue
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
		report.findings = report.findings.filter((f) => {
			if (staged) return changes.has(f.file)
			const key = fingerprint(f)
			if (!key) return true
			const count = counts.get(key) ?? 0
			if (!count) return true
			counts.set(key, count - 1)
			return false
		})
		report.findings.push(...policy)
		report.findings.sort(
			(a, b) =>
				a.file.localeCompare(b.file) ||
				(a.line ?? 0) - (b.line ?? 0) ||
				a.rule.localeCompare(b.rule)
		)
		report.summary = summarize(report.findings)
		report.coverage.notes = report.coverage.notes.filter(
			(note) => !note.startsWith("Policy checks require ")
		)
		report.coverage.engines.push("policy")
		report.coverage.notes.push(
			staged
				? `Index snapshot: ${changes.size} changed paths; reporting staged files only.`
				: `Compared against ${ancestor} under base policy; included newly affected unchanged files.`
		)
		report.elapsedMs += previous?.elapsedMs ?? 0
		report.status = statusOf(
			report,
			Math.min(options.maxWarnings ?? Infinity, trusted.maxWarnings ?? Infinity)
		)
		return report
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}
