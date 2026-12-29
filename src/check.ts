import { existsSync, readFileSync } from "node:fs"
import { API } from "typescript/async"
import { dirname, join, relative, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { codeRules } from "./rules/code.ts"
import { architectureRules } from "./rules/architecture.ts"
import { carbonRules } from "./rules/carbon.ts"
import { aiWritingRules } from "./rules/ai-writing.ts"
import { proseRules } from "./rules/prose.ts"
import { reactRules } from "./rules/react.ts"
import { type Config, type Level } from "./config.ts"
import { discover, type Project } from "./project/discover.ts"
import {
	analyzeGraph,
	eagerPackageImports,
	projectRules,
	type GraphAnalysis
} from "./project/graph.ts"
import { collectReferences, type Binding } from "./project/references.ts"
import type { Location } from "./project/source.ts"
import { summarize, type Finding, type Report } from "./report.ts"
import { examples } from "./rules/examples.ts"
import { catalog, type RuleId } from "./rules/registry.ts"
import { bundledDocs, isBundledRule } from "./rules/bundled.ts"
import { inlineSuppressions } from "./rules/suppressions.ts"
import { bundledLint } from "./lint.ts"
import { validateSnapshotPaths } from "./project/snapshot-paths.ts"

export type Emit = (
	id: RuleId,
	at: { file: string; line?: number; column?: number },
	message: string,
	details?: {
		related?: Location[]
		action?: string
		edit?: Finding["edit"]
		level?: Level
		symbol?: string
	}
) => void
export type Options = {
	paths?: string[]
	workspace?: string
	maxWarnings?: number
	localOnly?: boolean
	snapshotFiles?: string[]
	editorRoot?: string
	gitSnapshot?: boolean
	originals?: Map<string, string>
}
export const selectedWorkspaces = (project: Project, name?: string) => {
	const workspaces = project.workspaces.filter(
		(ws) => !name || name === ws.name || name === ws.dir
	)
	if (!workspaces.length) throw new Error(`Unknown workspace: ${name}`)
	return workspaces
}
export const statusOf = (report: Report, maxWarnings?: number) =>
	report.coverage.failures.length
		? 2
		: report.summary.errors ||
			  (maxWarnings !== undefined && report.summary.warnings > maxWarnings)
			? 1
			: 0

export const check = async (
	root: string,
	config: Config,
	options: Options = {}
): Promise<Report> => {
	const start = performance.now()
	if (options.gitSnapshot && options.snapshotFiles)
		validateSnapshotPaths(root, options.snapshotFiles)
	const project = discover(root, config)
	const { sources, docs, scope, owner } = project
	const selected = selectedWorkspaces(project, options.workspace)
	const paths = options.paths?.map((p) => relative(project.root, resolve(project.root, p))) ?? []
	for (const path of paths)
		if (path && !project.files.some((file) => file === path || file.startsWith(path + "/")))
			throw new Error(`No project files at ${path}`)
	const include = (file: string) =>
		selected.includes(owner(file)) &&
		(!paths.length ||
			paths.some((path) => !path || path === file || file.startsWith(path + "/"))) &&
		!scope(file).ignored
	const notes = new Set<string>()
	const failures = [...project.problems]
	for (const ws of selected) {
		if (!ws.sources.length) continue
		for (const note of ws.styleNotes) notes.add(note)
		const profiles = ws.sources.map((s) => scope(s.file))
		if (
			ws.reasons.has("prisma") &&
			ws.sources.some((s) => project.imports.get(s.file)?.has("@prisma/client"))
		) {
			const dir = [ws.path, project.root].find((path) =>
				existsSync(join(path, "node_modules/@prisma/client/default.d.ts"))
			)
			if (
				dir &&
				readFileSync(
					join(dir, "node_modules/@prisma/client/default.d.ts"),
					"utf8"
				).includes(".prisma/client/default") &&
				!existsSync(join(dir, "node_modules/.prisma/client/default.d.ts"))
			)
				notes.add(
					`${ws.name}: generated Prisma client declarations missing. Generate the project's client before relying on inferred database types.`
				)
		}
		if (
			!ws.controls.size &&
			profiles.some(
				(p) =>
					p.severity("ui/prefer-shared-control") !== "off" &&
					(p.explicit.has("ui/prefer-shared-control") || p.modes.get("ui") === "on")
			)
		)
			notes.add(
				`${ws.name}: no shared control exports found. Configure components to check native controls.`
			)
		if (
			!ws.tokens.size &&
			profiles.some(
				(p) =>
					p.explicit.has("ui/prefer-design-token") &&
					p.severity("ui/prefer-design-token") !== "off"
			)
		)
			notes.add(
				`${ws.name}: no CSS token values found. Include the theme stylesheet to check design tokens.`
			)
	}
	const findings = new Map<string, Finding>()
	const proseMatches = new Set<string>()
	const duplicateExports = new Set<string>()
	const derivedTypes = new Set<string>()
	const suppressions = new Map(
		sources.map(({ file, parsed, at }) => [file, inlineSuppressions(parsed.comments, at)])
	)
	const emit: Emit = (rule, at, message, details = {}) => {
		if (!include(at.file) || (at.line && suppressions.get(at.file)?.(rule, at.line))) return
		const settings = scope(at.file)
		const severity =
			settings.explicit.get(rule) ??
			(settings.severity(rule) === "off" ? "off" : (details.level ?? settings.severity(rule)))
		if (severity === "off") return
		const { file, line, column } = at
		if (rule === "docs/no-stock-filler" || rule === "docs/no-agent-meta")
			proseMatches.add(`${file}:${line}:${column}`)
		if (rule.startsWith("ai-writing/") && proseMatches.has(`${file}:${line}:${column}`)) return
		if (rule === "project/duplicate-exports")
			for (const location of details.related ?? [])
				duplicateExports.add(`${location.file}:${location.line}:${location.column}`)
		if (rule === "core/no-redundant-alias" && duplicateExports.has(`${file}:${line}:${column}`))
			return
		if (rule === "typescript/prefer-derived-type")
			for (const location of details.related ?? [])
				derivedTypes.add(`${location.file}:${location.line}:${details.symbol}`)
		if (
			rule === "typescript/no-single-use-type" &&
			derivedTypes.has(`${file}:${line}:${details.symbol}`)
		)
			return
		const key = JSON.stringify([file, line, column, rule, message])
		const bundled = isBundledRule(rule)
		findings.set(key, {
			file,
			line,
			column,
			rule,
			severity,
			workspace: owner(file).name,
			symbol: details.symbol,
			source: bundled ? "oxlint" : rule.startsWith("project/") ? "project" : "slopbasher",
			message,
			action:
				details.action ?? (bundled ? `See ${bundledDocs(rule)}.` : examples[rule].action),
			related: details.related ?? [],
			fixable: !!details.edit,
			edit: details.edit
		})
	}
	const engines: string[] = []
	if (sources.length) engines.push("oxc")
	if (docs.length) engines.push("markdown")
	try {
		if (bundledLint(project, include, emit, options)) engines.push("oxlint")
	} catch (error) {
		failures.push(`Bundled lint: ${error instanceof Error ? error.message : String(error)}`)
	}
	const enabled = new Set<string>()
	const forced = new Set<string>()
	const projectIds = Object.values(projectRules)
	const profiles = project.workspaces.map((ws) =>
		project.settings(ws.dir, new Set(ws.reasons.keys()))
	)
	if (config.overrides?.length) for (const file of project.files) profiles.push(scope(file))
	for (const settings of profiles)
		for (const rule of projectIds) {
			if (settings.severity(rule) === "off") continue
			enabled.add(rule)
			if (settings.explicit.has(rule)) forced.add(rule)
		}
	if (
		!options.localOnly &&
		profiles.some(
			(p) =>
				p.active.has("policy") ||
				[...p.explicit].some(([id, level]) => id.startsWith("policy/") && level !== "off")
		)
	)
		notes.add(
			"Policy checks require --staged or --changed <ref>; not evaluated in a full scan."
		)
	const graphEnabled = enabled.size > 0
	let graph: GraphAnalysis | undefined
	if (options.localOnly)
		notes.add(
			"Local scan: project graph, reference counts and project-wide rules deferred to full check."
		)
	else if (graphEnabled && project.manifest) {
		engines.push("project")
		try {
			graph = await analyzeGraph(root, enabled, forced)
			for (const [key, rule] of Object.entries(projectRules))
				if (enabled.has(rule) && !graph.included[key as keyof typeof projectRules])
					notes.add(`${rule}: excluded by the target project's analysis settings.`)
			for (const message of graph.messages) notes.add(message)
			for (const ws of selected)
				if (ws.reasons.has("project") && !graph.workspaces.includes(ws.dir))
					notes.add(
						`${ws.name}: project analysis did not include workspace ${ws.dir}. Check workspace and entry configuration.`
					)
			if (graph.failed)
				failures.push(
					"Project analysis could not load project configuration. Check plugin configuration and installed dependencies."
				)
			for (const hint of graph.hints)
				notes.add(
					`Project analysis: ${hint.type} ${hint.identifier ?? ""} ${hint.filePath ? relative(project.root, hint.filePath) : ""}`.trim()
				)
			if (graph.suppressed) {
				notes.add(
					`Project analysis suppressed ${graph.suppressed} findings: ${graph.suppressedRules.join(", ")}.`
				)
				for (const id of graph.suppressedRules)
					if (forced.has(id))
						notes.add(
							`${id}: project suppressions conflict with an explicit rule level. Review the project's suppressions.`
						)
			}
		} catch (error) {
			failures.push(
				`Project analysis: ${error instanceof Error ? error.message : String(error)}`
			)
		}
	} else if (graphEnabled)
		failures.push("Project analysis requires a package.json in the project root.")
	let refs: Awaited<ReturnType<typeof collectReferences>> | undefined
	if (
		sources.some((s) =>
			[
				"typescript/no-double-assertion",
				"architecture/module-layout",
				"carbon/no-direct-api-url",
				"carbon/use-contexts",
				"carbon/custom-id-params",
				"carbon/no-catalog-builders",
				"carbon/prefer-client-method",
				"config/no-aliased-export",
				"carbon/require-allowed-mentions",
				"carbon/components-v2",
				"carbon/no-broad-mentions",
				"carbon/no-malformed-mentions",
				"carbon/prefer-premade",
				"ui/prefer-shared-control",
				"ui/prefer-shared-layout",
				"ui/prefer-variant",
				...(options.localOnly
					? []
					: [
							"react/no-redundant-prop-forwarding",
							"config/prefer-module-local",
							"imports/no-single-use-export",
							"core/no-low-use-helper",
							"typescript/no-single-use-type",
							"typescript/no-redundant-annotation",
							"typescript/prefer-derived-type",
							"project/unused-exports",
							"project/unused-files",
							"project/unused-types",
							"project/unused-namespace-types",
							"project/unused-namespace-exports",
							"core/no-redundant-alias",
							"core/no-pass-through-wrapper",
							"imports/no-redundant-reexport",
							"imports/prefer-project-alias",
							"core/arrow-functions"
						])
			].some((id) => scope(s.file).severity(id as RuleId) !== "off")
		)
	) {
		engines.push("typescript")
		try {
			refs = await collectReferences(
				root,
				sources,
				graph,
				project.publicFiles,
				emit,
				project.resolveImport,
				project,
				options
			)
			for (const note of refs.notes) notes.add(note)
			if (options.localOnly) refs = undefined
		} catch (error) {
			failures.push(`TypeScript: ${error instanceof Error ? error.message : String(error)}`)
		}
	}
	const declarations = new Map(
		refs?.bindings.filter((b) => b.exported).map((b) => [`${b.file}:${b.name}`, b])
	)
	const reachable = new Set(refs?.protectedFiles ?? project.publicFiles)
	const reachedPackages = new Map<string, Set<string>>()
	// A computed entry may import more implementation files than the graph can discover.
	for (const file of reachable) {
		const source = project.sourcesByFile.get(file)
		if (!source) continue
		const dependencies = new Set(project.imports.get(file))
		for (const spec of project.packageReads.get(file) ?? []) dependencies.add(spec)
		for (const exp of source.parsed.module.staticExports)
			for (const e of exp.entries)
				if (e.moduleRequest) dependencies.add(e.moduleRequest.value)
		for (const spec of dependencies) {
			const target = project.resolveImport(file, spec)
			if (target) reachable.add(target)
			else if (!spec.startsWith(".")) {
				const workspace = owner(file).dir
				const used = reachedPackages.get(workspace) ?? new Set<string>()
				used.add(
					spec
						.split("/")
						.slice(0, spec.startsWith("@") ? 2 : 1)
						.join("/")
				)
				reachedPackages.set(workspace, used)
			}
		}
	}
	const deadFiles = new Set<string>()
	const unused = new Set<string>()
	const descriptions = new Map(catalog.map(([id, , , desc]) => [id, desc]))
	const eagerImports = new Map<string, ReturnType<typeof eagerPackageImports>>()
	for (const issue of graph?.issues ?? []) {
		const { file, symbol, type, rule } = issue
		if (type === "optionalPeerDependencies") {
			const ws = owner(file)
			let imports = eagerImports.get(ws.dir)
			if (!imports) eagerImports.set(ws.dir, (imports = eagerPackageImports(project, ws)))
			const use = imports.get(symbol)
			if (use)
				emit(
					rule,
					{ file, line: issue.line, column: issue.col },
					`${symbol} is optional but imported when loading the package root.`,
					{
						level: graph?.inherited.get(rule),
						symbol,
						related: [use]
					}
				)
			continue
		}
		if (
			(type === "dependencies" || type === "devDependencies") &&
			(reachedPackages.get(owner(file).dir)?.has(symbol) ||
				owner(file).configuredTools.has(symbol))
		)
			continue
		if (
			project.skipped.includes(file) &&
			!["unresolved", "unlisted", "binaries", "dependencies", "devDependencies"].includes(
				type
			)
		)
			continue
		const key = `${file}:${symbol}`
		const binding = declarations.get(key)
		const exported = ["types", "exports", "nsTypes", "nsExports"].includes(type)
		if (type === "files" || exported) {
			if (
				refs?.protectedFiles.has(file) ||
				project.publicFiles.has(file) ||
				binding?.public ||
				(type === "files" && reachable.has(file))
			)
				continue
			if (exported && binding?.uncertain.length) {
				if (type !== "nsExports" && type !== "nsTypes") continue
				notes.add(`${file}:${binding.line} ${symbol}: ${binding.uncertain.join(", ")}`)
			}
			if (
				type === "files" &&
				scope(file).severity(rule) !== "off" &&
				(scope(file).explicit.has(rule) || graph?.inherited.get(rule) !== "off")
			)
				deadFiles.add(file)
			if (exported) {
				if (deadFiles.has(file) || binding?.uses.some((u) => u.file !== file)) continue
				unused.add(key)
			}
		}
		const opaque = (type === "nsExports" || type === "nsTypes") && binding?.uncertain.length
		const local = !opaque && exported && binding?.uses.length
		const related = issue.symbols?.flatMap((s) =>
			s.line && s.col
				? [{ file: type === "cycles" ? s.symbol : file, line: s.line, column: s.col }]
				: []
		)
		const message = opaque
			? `${issue.parentSymbol ?? "Namespace"}.${symbol}: no direct reference verified; namespace use is unresolved.`
			: local
				? `${symbol} is used internally, with no verified external consumer.`
				: `${issue.parentSymbol ? issue.parentSymbol + "." : ""}${symbol}: ${descriptions.get(rule)}`
		emit(
			rule,
			{
				file,
				line: issue.line ?? issue.symbols?.[0]?.line,
				column: issue.col ?? issue.symbols?.[0]?.col
			},
			message,
			{
				level: graph?.inherited.get(rule),
				symbol,
				related: local ? binding.uses : related,
				action: opaque
					? "Review indirect namespace consumers before changing this export."
					: local
						? "Consider making the binding private; keep its implementation."
						: type === "unlisted"
							? `Declare ${symbol} in the importing workspace's package.json.`
							: undefined
			}
		)
	}
	for (const binding of declarations.values()) {
		const { name, file, uses, uncertain } = binding
		if (
			binding.public ||
			refs?.protectedFiles.has(file) ||
			deadFiles.has(file) ||
			unused.has(`${file}:${name}`)
		)
			continue
		if (uncertain.length) {
			notes.add(`${file}:${binding.line} ${name}: ${uncertain.join(", ")}`)
			continue
		}
		const use = uses[0]
		if (uses.length === 1 && use && use.file !== file && !refs?.registeredUses.has(use))
			emit("imports/no-single-use-export", binding, `${name} has one verified reference.`, {
				related: uses,
				symbol: name
			})
	}
	const byFile = new Map<string, Map<number, Binding>>()
	for (const binding of refs?.bindings ?? []) {
		const bindings = byFile.get(binding.file) ?? new Map<number, Binding>()
		bindings.set(binding.offset, binding)
		byFile.set(binding.file, bindings)
	}
	for (const source of sources)
		if (include(source.file)) {
			codeRules(
				project,
				source,
				byFile.get(source.file) ?? new Map(),
				(refs?.protectedFiles ?? project.publicFiles).has(source.file),
				emit
			)
		}
	// Confirm every proposed edit against the compiler's own resolver, including module suffixes.
	const candidates = [...findings.entries()].filter(([, f]) => f.edit)
	if (candidates.length) {
		if (!engines.includes("typescript")) engines.push("typescript")
		const api = new API({ cwd: project.root })
		try {
			for (const [config, group] of Map.groupBy(
				candidates,
				([, f]) => project.configFor(f.file)?.path
			)) {
				if (!config)
					throw new Error("Cannot verify alias without a TypeScript configuration.")
				const parsed = await api.parseConfigFile(config)
				const resolver = await api.createModuleResolver(parsed.options)
				try {
					for (const [key, f] of group) {
						const edit = f.edit!
						const directory = dirname(join(project.root, f.file))
						const [before, after] = await Promise.all([
							resolver.resolveModuleName(edit.before, directory),
							resolver.resolveModuleName(edit.after, directory)
						])
						const target = project.resolveImport(f.file, edit.before)
						if (
							!target ||
							before.resolvedModule?.resolvedFileName !==
								join(project.root, target) ||
							after.resolvedModule?.resolvedFileName !==
								before.resolvedModule.resolvedFileName
						) {
							findings.delete(key)
							notes.add(
								`${f.file}:${f.line}: compiler resolution could not verify ${edit.before} → ${edit.after}.`
							)
						}
					}
				} finally {
					await resolver.dispose()
				}
			}
		} finally {
			await api.close()
		}
	}
	proseRules(project, emit, include, notes)
	const checked = aiWritingRules(project, emit, include)
	if (checked.size) engines.push("ai-writing")
	reactRules(project, emit)
	architectureRules(project, emit, refs?.bindings ?? [], notes, options.localOnly)
	carbonRules(project, emit, notes, refs?.bindings ?? [])
	const sorted = [...findings.values()].sort(
		(a, b) =>
			a.file.localeCompare(b.file) ||
			(a.line ?? 0) - (b.line ?? 0) ||
			(a.column ?? 0) - (b.column ?? 0) ||
			a.rule.localeCompare(b.rule) ||
			a.message.localeCompare(b.message)
	)
	if (options.originals) {
		options.originals.clear()
		for (const finding of sorted) {
			if (!finding.edit && finding.severity !== "error") continue
			const source = project.sourcesByFile.get(finding.file)
			if (source) options.originals.set(source.file, source.text)
		}
	}
	const codeFiles = sources.filter((s) => include(s.file))
	const docFiles = docs.filter(include)
	for (const source of codeFiles) checked.add(source.file)
	for (const file of docFiles) checked.add(file)
	const report: Report = {
		schemaVersion: 1,
		findings: sorted,
		summary: summarize(sorted),
		coverage: {
			files: checked.size,
			sources: codeFiles.length,
			docs: docFiles.length,
			skipped: project.skipped,
			notes: [...notes].sort(),
			failures,
			engines
		},
		elapsedMs: Math.round(performance.now() - start),
		peakMemoryKiB: process.resourceUsage().maxRSS,
		status: 0
	}
	report.status = statusOf(report, options.maxWarnings ?? config.maxWarnings)
	return report
}
