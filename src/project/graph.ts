import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import {
	createOptions,
	createSession,
	ISSUE_TYPES,
	KNIP_CONFIG_LOCATIONS,
	type IssueType
} from "knip/session"
import type { Expression } from "oxc-parser"
import picomatch from "picomatch"
import { readSource, type Location } from "./source.ts"
import type { Project } from "./discover.ts"
import { readJson } from "../config.ts"

export const projectRules = {
	files: "project/unused-files",
	subpaths: "project/unused-subpaths",
	dependencies: "project/unused-dependencies",
	devDependencies: "project/unused-dev-dependencies",
	optionalPeerDependencies: "project/referenced-optional-peers",
	unlisted: "project/unlisted-dependencies",
	binaries: "project/unlisted-binaries",
	unresolved: "project/unresolved-imports",
	exports: "project/unused-exports",
	types: "project/unused-types",
	nsExports: "project/unused-namespace-exports",
	nsTypes: "project/unused-namespace-types",
	enumMembers: "project/unused-enum-members",
	namespaceMembers: "project/unused-namespace-members",
	duplicates: "project/duplicate-exports",
	catalog: "project/unused-catalog-entries",
	catalogReferences: "project/unresolved-catalog-references",
	cycles: "project/cycles"
} as const satisfies Record<IssueType, string>

export const graphPolicy = {
	isAnalyzer: (command: string) => command === "knip" || command === "knip-bun",
	file: /^(?:\.?(?:knip)(?:\.config)?\.(?:jsonc?|[jt]s)|\.?knip[-.]suppressions(?:\.\w+)?\.json)$/,
	manifest: (pkg: Record<string, unknown>) => pkg.knip,
	version: (pkg: {
		dependencies?: Record<string, string>
		devDependencies?: Record<string, string>
	}) => pkg.dependencies?.knip ?? pkg.devDependencies?.knip,
	restore: (pkg: Record<string, unknown>, trusted: Record<string, unknown>) => {
		if (trusted.knip === undefined) delete pkg.knip
		else pkg.knip = trusted.knip
	}
}

// Project plugins resolve configuration from process.cwd(). Keep graph operations serial.
const withOptions = async <T>(
	directory: string,
	enabled: ReadonlySet<string> | undefined,
	forced: Set<string>,
	run: (
		options: Awaited<ReturnType<typeof createOptions>>,
		inherited: Map<string, "warn" | "error" | "off">,
		messages: Set<string>,
		friendly: (message: string) => string
	) => Promise<T>
) => {
	const cwd = realpathSync(directory)
	const original = process.cwd()
	const { warn, error, log } = console
	const messages = new Set<string>()
	const friendly = (message: string) =>
		message
			.replace(/https?:\/\/knip\.dev\S*/gi, "the project troubleshooting guide")
			.replace(/\bknip\b/gi, "project analysis")
	try {
		console.warn =
			console.error =
			console.log =
				(...args: unknown[]) => messages.add(friendly(args.map(String).join(" ")))
		process.chdir(cwd)
		const defaults = await createOptions({
			cwd,
			isSession: true,
			isUseTscFiles: false,
			isShowProgress: false,
			isCache: false,
			isFix: false
		})
		const optional = new Set(["nsTypes", "nsExports", "cycles"])
		const desired = ISSUE_TYPES.filter(
			(key) =>
				forced.has(projectRules[key]) ||
				(enabled?.has(projectRules[key]) &&
					optional.has(key) &&
					!defaults.parsedConfig.include?.length &&
					!defaults.parsedConfig.exclude?.includes(key) &&
					defaults.parsedConfig.rules?.[key] !== "off")
		)
		const inherited = new Map<string, "warn" | "error" | "off">()
		for (const key of ISSUE_TYPES) {
			const id = projectRules[key]
			const level = defaults.parsedConfig.rules?.[key]
			if (
				!defaults.includedIssueTypes[key] &&
				(!optional.has(key) ||
					defaults.parsedConfig.include?.length ||
					defaults.parsedConfig.exclude?.includes(key) ||
					level === "off")
			)
				inherited.set(id, "off")
			else if (level) inherited.set(id, level)
		}
		for (const key of desired) {
			const id = projectRules[key]
			if (forced.has(id) && inherited.get(id) === "off")
				messages.add(
					`${id}: explicit level overrides the project's exclusion. Other files retain inherited settings.`
				)
		}
		const options = desired.length
			? await createOptions({
					...defaults.createdFrom,
					includedIssueTypes: ISSUE_TYPES.filter(
						(key) => defaults.includedIssueTypes[key] || desired.includes(key)
					)
				})
			: defaults
		for (const key of desired) if (options.rules[key] === "off") options.rules[key] = "warn"
		// Slopbasher owns lint policy, including during workspace discovery.
		for (const config of [
			options.parsedConfig,
			...Object.values(options.parsedConfig.workspaces ?? {})
		]) {
			config.eslint = false
			config.oxlint = false
			config.oxfmt = false
		}
		options.parsedConfig.ignoreFiles = [
			...[options.parsedConfig.ignoreFiles ?? []].flat(),
			"**/{eslint,oxlint,oxfmt}.config.*",
			"**/.{eslint,oxlint,oxfmt}rc*"
		]
		return await run(options, inherited, messages, friendly)
	} catch (cause) {
		throw new Error(friendly(cause instanceof Error ? cause.message : String(cause)))
	} finally {
		Object.assign(console, { warn, error, log })
		process.chdir(original)
	}
}

export const graphLevels = (directory: string) =>
	withOptions(directory, undefined, new Set(), async (_, inherited) => inherited)

// Never import proposed executable configuration. Resolve literal exports only,
// then let the same options parser as a normal scan handle inclusion and severity.
export const projectPolicy = async (root: string, files: string[]) => {
	const origins = new Map<string, string>()
	const manifest = join(root, "package.json")
	const config = KNIP_CONFIG_LOCATIONS.find((name) => existsSync(join(root, name)))
	let settings = existsSync(manifest) ? graphPolicy.manifest(readJson(manifest)) : undefined
	if (config) {
		const path = join(root, config)
		let values: unknown
		if (config.endsWith(".json") || config.endsWith(".jsonc")) values = readJson(path)
		else {
			const { parsed } = readSource(root, config)
			const bindings = new Map<string, Expression>()
			const dynamic = () => {
				throw new Error(
					"Cannot compare dynamic project analysis settings safely. Use a literal configuration or request owner review."
				)
			}
			let budget = 50000
			const literal = (node: Expression, depth = 0): unknown => {
				if (depth > 40 || --budget < 0) return dynamic()
				const read = (expr: Expression) => literal(expr, depth + 1)
				if (node.type === "Literal")
					return "regex" in node
						? `/${node.regex.pattern}/${node.regex.flags}`
						: node.value
				if (node.type === "Identifier") {
					if (node.name === "undefined") return undefined
					const value = bindings.get(node.name)
					return value ? read(value) : dynamic()
				}
				if (
					node.type === "TSSatisfiesExpression" ||
					node.type === "TSAsExpression" ||
					node.type === "ParenthesizedExpression"
				)
					return read(node.expression)
				if (node.type === "ArrayExpression")
					return node.elements.map((e) =>
						e && e.type !== "SpreadElement" ? read(e) : dynamic()
					)
				if (node.type === "ObjectExpression") {
					const fields = new Map<string, unknown>()
					for (const p of node.properties) {
						if (p.type === "SpreadElement") {
							const props = read(p.argument)
							if (!props || typeof props !== "object") return dynamic()
							for (const [k, v] of Object.entries(props)) fields.set(k, v)
						} else if (!p.computed && p.key.type === "Identifier")
							fields.set(p.key.name, read(p.value))
						else if (p.key.type === "Literal")
							fields.set(String(p.key.value), read(p.value))
						else return dynamic()
					}
					return Object.fromEntries(fields)
				}
				return dynamic()
			}
			for (const stmt of parsed.program.body) {
				if (
					(stmt.type === "ImportDeclaration" && stmt.importKind === "type") ||
					stmt.type === "TSTypeAliasDeclaration" ||
					stmt.type === "TSInterfaceDeclaration" ||
					stmt.type === "EmptyStatement"
				)
					continue
				if (stmt.type === "VariableDeclaration" && stmt.kind === "const") {
					for (const d of stmt.declarations) {
						if (d.id.type !== "Identifier" || !d.init) return dynamic()
						bindings.set(d.id.name, d.init)
					}
					continue
				}
				if (
					stmt.type === "ExportDefaultDeclaration" &&
					stmt.declaration.type !== "TSInterfaceDeclaration"
				) {
					values = literal(stmt.declaration)
					continue
				}
				if (
					stmt.type === "ExpressionStatement" &&
					stmt.expression.type === "AssignmentExpression" &&
					stmt.expression.left.type === "MemberExpression"
				) {
					const receiver = stmt.expression.left
					if (
						receiver.object.type === "Identifier" &&
						receiver.object.name === "module" &&
						!receiver.computed &&
						receiver.property.name === "exports"
					) {
						values = literal(stmt.expression.right)
						continue
					}
				}
				// Mutating a previously declared object invalidates a literal snapshot.
				dynamic()
			}
			if (!values || typeof values !== "object" || parsed.errors.length) dynamic()
		}
		settings = { ...(settings ?? {}), ...(values ?? {}) }
		if (values && typeof values === "object")
			for (const key of Object.keys(values)) origins.set(key, config)
	}
	const exclusions = new Set<string>()
	const exceptions = new Set<string>()
	const temp = mkdtempSync(join(root, "..", "policy-"))
	try {
		writeFileSync(
			join(temp, "package.json"),
			JSON.stringify({ name: "policy", knip: settings })
		)
		return await withOptions(
			temp,
			undefined,
			new Set(),
			async ({ parsedConfig: input }, levels) => {
				for (const [name, scope] of [
					["", input],
					...Object.entries(input.workspaces ?? {})
				] as const) {
					const prefix = name ? `workspace ${name}: ` : ""
					for (const [key, value] of Object.entries(scope)) {
						if (!key.startsWith("ignore") || !value) continue
						if (key === "ignoreGlobalBinaries" || key === "ignoreExportsUsedInFile")
							continue
						if (typeof value === "object" && !Array.isArray(value)) {
							for (const [pattern, items] of Object.entries(value))
								for (const item of [items].flat())
									if (item)
										exclusions.add(
											prefix + key + ": " + pattern + " (" + item + ")"
										)
						} else
							for (const item of [value].flat()) {
								const target =
									(key === "ignore" ||
										key === "ignoreFiles" ||
										key === "ignoreWorkspaces") &&
									String(item).startsWith("!")
										? exceptions
										: exclusions
								target.add(prefix + key + ": " + item)
							}
					}
					if (
						scope.ignoreGlobalBinaries === true &&
						name &&
						input.ignoreGlobalBinaries === false
					)
						exclusions.add(prefix + "global binaries")
					const internal = scope.ignoreExportsUsedInFile
					if (internal === true) exclusions.add(prefix + "internally used exports")
					else if (internal)
						for (const [kind, enabled] of Object.entries(internal))
							if (enabled) exclusions.add(prefix + "internally used " + kind)
					for (const key of ["includeEntryExports", "includeSubpathExports"] as const)
						if (name && scope[key] === false && input[key])
							exclusions.add(prefix + key + " disabled")
				}
				if (input.ignoreGlobalBinaries !== false) exclusions.add("global binaries")
				for (const key of ["includeEntryExports", "includeSubpathExports"] as const)
					if (!input[key]) exclusions.add(key + " disabled")
				for (const cycle of input.cycles?.allow ?? [])
					exclusions.add("cycle: " + cycle.join(" → "))
				const excluded = new Set<string>()
				for (const [name, scope] of Object.entries(input.workspaces ?? { ".": input })) {
					if (!scope.project) continue
					const patterns = [scope.project]
						.flat()
						.map((p) => p.replace(/!$/, "").replace(/^\.\//, ""))
					const includes = patterns.filter((p) => !p.startsWith("!"))
					const excludes = patterns
						.filter((p) => p.startsWith("!"))
						.map((p) => p.slice(1))
					const match = picomatch(includes.length ? includes : ["**/*"], {
						dot: true,
						ignore: excludes
					})
					const workspaces = picomatch(name.replace(/^\.\//, ""))
					const dirs = files
						.filter((path) => path.endsWith("/package.json"))
						.map((path) => path.slice(0, -"/package.json".length))
						.filter((d) => workspaces(d))
					for (const file of files) {
						if (!/\.[cm]?[jt]sx?$/.test(file)) continue
						const dir = name === "." ? "." : dirs.find((d) => file.startsWith(d + "/"))
						if (dir && !match(relative(dir, file))) excluded.add(file)
					}
				}
				const owner = (rule: string) => {
					const issue = ISSUE_TYPES.find((key) => projectRules[key] === rule)
					if (!issue) return "package.json"
					const excluded =
						input.exclude?.includes(issue) ||
						(input.exclude?.includes("dependencies") &&
							(issue === "devDependencies" || issue === "optionalPeerDependencies"))
					const key = excluded
						? "exclude"
						: input.include?.length &&
							  levels.get(rule) === "off" &&
							  input.rules?.[issue] !== "off"
							? "include"
							: "rules"
					return origins.get(key) ?? "package.json"
				}
				return { levels, exclusions, exceptions, excluded, owner }
			}
		)
	} finally {
		rmSync(temp, { recursive: true, force: true })
	}
}

// A peer used only by a subpath, a test, or a lazy import isn't required to load the package.
export const eagerPackageImports = (project: Project, workspace: ReturnType<Project["owner"]>) => {
	const dependencies = new Map<string, Location>()
	const pending = new Set(workspace.runtimeEntries)
	for (const file of pending) {
		const source = project.sourcesByFile.get(file)
		if (!source || project.owner(file) !== workspace) continue
		const record = (specifier: string, offset: number) => {
			const target = project.resolveImport(file, specifier)
			if (target) pending.add(target)
			else if (!/^[.#/]/.test(specifier)) {
				const name = specifier
					.split("/")
					.slice(0, specifier.startsWith("@") ? 2 : 1)
					.join("/")
				if (!dependencies.has(name)) dependencies.set(name, source.at(offset))
			}
		}
		const requireCall = (expr: Expression | null | undefined) => {
			if (
				expr?.type === "CallExpression" &&
				!expr.optional &&
				expr.callee.type === "Identifier" &&
				expr.callee.name === "require" &&
				expr.arguments[0]?.type === "Literal" &&
				typeof expr.arguments[0].value === "string"
			)
				record(expr.arguments[0].value, expr.arguments[0].start)
		}
		for (const stmt of source.parsed.program.body) {
			if (
				stmt.type === "ImportDeclaration" &&
				stmt.importKind !== "type" &&
				(!stmt.specifiers.length ||
					stmt.specifiers.some(
						(s) => s.type !== "ImportSpecifier" || s.importKind !== "type"
					))
			)
				record(stmt.source.value, stmt.source.start)
			if (
				(stmt.type === "ExportAllDeclaration" || stmt.type === "ExportNamedDeclaration") &&
				stmt.source &&
				stmt.exportKind !== "type" &&
				(stmt.type === "ExportAllDeclaration" ||
					!stmt.specifiers.length ||
					stmt.specifiers.some((s) => s.exportKind !== "type"))
			)
				record(stmt.source.value, stmt.source.start)
			const declaration = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
			if (declaration?.type === "VariableDeclaration")
				for (const binding of declaration.declarations) requireCall(binding.init)
			if (stmt.type === "ExpressionStatement")
				requireCall(
					stmt.expression.type === "AssignmentExpression" &&
						stmt.expression.operator === "="
						? stmt.expression.right
						: stmt.expression
				)
		}
	}
	return dependencies
}

export const analyzeGraph = (
	directory: string,
	enabled?: ReadonlySet<string>,
	forced = new Set<string>()
) =>
	withOptions(directory, enabled, forced, async (options, inherited, messages, friendly) => {
		const cwd = options.cwd
		const session = await createSession(options)
		const results = session.getResults()
		const issues = ISSUE_TYPES.flatMap((type) =>
			Object.values(results.issues[type]).flatMap((group) =>
				Object.values(group).map((issue) => ({
					...issue,
					file: relative(cwd, issue.filePath),
					rule: projectRules[type]
				}))
			)
		)
		const descriptions = new Map<string, ReturnType<typeof session.describeFile>>()
		const describe = (file: string) => {
			if (!descriptions.has(file))
				descriptions.set(file, session.describeFile(file, { isShowContention: false }))
			return descriptions.get(file)
		}
		return {
			issues,
			describe,
			plugins: results.enabledPlugins,
			counts: results.counters,
			workspaces: results.includedWorkspaceDirs.map((path) => relative(cwd, path) || "."),
			hints: results.configurationHints.map((hint) => ({
				...hint,
				identifier: hint.identifier && friendly(String(hint.identifier))
			})),
			messages: [...messages],
			failed: results.hasConfigLoadErrors,
			suppressed: results.suppressedCount,
			suppressedRules: ISSUE_TYPES.filter(
				(key) => Object.keys(results.suppressedIssues?.[key] ?? {}).length
			).map((key) => projectRules[key]),
			inherited,
			included: options.includedIssueTypes
		}
	})

export type GraphAnalysis = Awaited<ReturnType<typeof analyzeGraph>>
