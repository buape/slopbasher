import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { Visitor } from "oxc-parser"
import { createPathsMatcher, getTsconfig } from "get-tsconfig"
import ignore from "ignore"
import picomatch from "picomatch"
import { parse as parseCss } from "postcss"
import { parse as yaml } from "yaml"
import { configuration, readJson, type Config, type Pack } from "../config.ts"
import { codeFile, declarationFile, readSource, type Source } from "./source.ts"

const excluded = new Set([
	".git",
	".pi",
	"node_modules",
	"dist",
	"build",
	"vendor",
	"coverage",
	".cache",
	".next",
	".turbo",
	".rspress",
	"doc_build",
	"out"
])
const prose = /\.(md|mdx|markdown)$/i
const generated =
	/(?:^|\/)(?:generated|__generated__)(?:\/|$)|\.(?:gen|generated|d\.po)\.[cm]?[jt]sx?$/i
const uiPath = /(?:^|\/)components\/ui\//
const capital = /^[A-Z]/

export const listFiles = (root: string) => {
	const files: string[] = []
	const walk = (
		dir: string,
		parents: Array<{ dir: string; filter: ReturnType<typeof ignore> }>
	) => {
		const location = join(root, dir)
		const dot = join(location, ".gitignore")
		const filters = existsSync(dot)
			? [...parents, { dir, filter: ignore().add(readFileSync(dot, "utf8")) }]
			: parents
		for (const entry of readdirSync(location, { withFileTypes: true })) {
			if (entry.isSymbolicLink() || (entry.isDirectory() && excluded.has(entry.name)))
				continue
			const file = join(dir, entry.name)
			let skip = false
			for (const { dir: base, filter } of filters) {
				const state = filter.test(
					relative(base || ".", file) + (entry.isDirectory() ? "/" : "")
				)
				if (state.ignored) skip = true
				if (state.unignored) skip = false
			}
			if (skip) continue
			if (entry.isDirectory()) walk(file, filters)
			else if (entry.isFile()) files.push(file)
		}
	}
	walk("", [])
	return files.sort()
}

export const discover = (directory: string, config: Config = {}) => {
	const root = realpathSync(directory)
	const files = listFiles(root)
	const all = new Set(files)
	const manifest = all.has("package.json") ? readJson(join(root, "package.json")) : undefined
	const pnpm = all.has("pnpm-workspace.yaml")
		? yaml(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"))
		: undefined
	const patterns: string[] =
		pnpm?.packages ?? manifest?.workspaces?.packages ?? manifest?.workspaces ?? []
	const matches = picomatch(
		patterns
			.filter((p) => !p.startsWith("!"))
			.map((p) => p.replace(/^\.\//, "").replace(/\/$/, ""))
	)
	const omitted = picomatch(patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1)))
	const roots = [
		".",
		...files
			.filter((f) => f.endsWith("/package.json"))
			.map(dirname)
			.filter((d) => matches(d) && !omitted(d))
	].sort((a, b) => b.length - a.length)
	const cache = new Map()
	const configs = new Map<string, ReturnType<typeof getTsconfig>>()
	const matchers = new Map<string, ReturnType<typeof createPathsMatcher>>()
	const configFor = (file: string) => {
		const directory = dirname(join(root, file))
		if (!configs.has(directory)) {
			const result = getTsconfig(directory, "tsconfig.json", cache)
			const tsconfig = result?.path.startsWith(root + "/") ? result : null
			configs.set(directory, tsconfig)
			if (tsconfig && !matchers.has(tsconfig.path))
				matchers.set(tsconfig.path, createPathsMatcher(tsconfig))
		}
		return configs.get(directory)
	}
	const workspaces = roots.map((dir) => {
		const path = join(root, dir)
		const pkg = dir === "." ? manifest : readJson(join(path, "package.json"))
		const name: string = pkg?.name ?? dir
		const dependencies = new Set(
			Object.keys({
				...pkg?.dependencies,
				...pkg?.devDependencies,
				...pkg?.peerDependencies,
				...pkg?.optionalDependencies
			})
		)
		const has = (key: string) => all.has(join(dir, key))
		const reasons = new Map<Pack, Set<string>>()
		const enable = (pack: Pack, evidence: string) => {
			const reasonsForPack = reasons.get(pack) ?? new Set<string>()
			reasonsForPack.add(evidence)
			reasons.set(pack, reasonsForPack)
		}
		enable("buape", "default preset")
		if (pkg) enable("project", join(dir, "package.json"))
		if (dependencies.has("@buape/carbon")) enable("carbon", "direct @buape/carbon dependency")
		if (dependencies.has("react")) enable("react", "direct react dependency")
		if (dependencies.has("react-dom") || dependencies.has("next"))
			enable("web", "browser runtime dependency")
		if (has("saykit.config.ts") || dependencies.has("saykit"))
			enable("saykit", "SayKit package or configuration")
		if (has("drizzle.config.ts") || dependencies.has("drizzle-orm"))
			enable("drizzle", "Drizzle package or configuration")
		if (has("prisma/schema.prisma") || dependencies.has("@prisma/client"))
			enable("prisma", "Prisma schema or client")
		if (
			existsSync(join(root, ".git")) &&
			(has("lefthook.yml") ||
				has("lefthook.yaml") ||
				has("lefthook.json") ||
				has(".oxlintrc.json") ||
				has("scripts/rules.ts") ||
				has("slopbasher.json") ||
				has("slopbasher.jsonc") ||
				files.some((f) => f.startsWith(".github/workflows/")))
		)
			enable("policy", "Git checkout with enforcement configuration")
		const tsconfig = configFor(join(dir, "package.json"))
		const alias = tsconfig && matchers.get(tsconfig.path)
		const uiAlias: string | undefined = has("components.json")
			? readJson(join(path, "components.json")).aliases?.ui
			: undefined
		const uiDirs = uiAlias
			? [...(alias?.(uiAlias) ?? []), resolve(path, uiAlias)].map(
					(abs) => relative(root, abs) + "/"
				)
			: []
		const lintPath = [join(dir, ".oxlintrc.json"), ".oxlintrc.json"].find((path) =>
			all.has(path)
		)
		const lint = lintPath ? readJson(join(root, lintPath))?.rules : undefined
		const lintRule = (name: string) => {
			const value = lint?.[name] ?? lint?.["eslint/" + name]
			const level = Array.isArray(value) ? value[0] : value
			return level === "warn" || level === "error" || level === 1 || level === 2
		}
		const entries = new Set<string>()
		const runtimeEntries = new Set<string>()
		const mark = (target: unknown, into = entries) => {
			if (typeof target === "object" && target !== null)
				for (const [key, item] of Object.entries(target))
					if (into === entries || !/^types(?:@|$)/.test(key)) mark(item, into)
			if (typeof target !== "string" || (!target.startsWith(".") && !target.includes(".")))
				return
			if (into === runtimeEntries) {
				if (declarationFile.test(target)) return
				const exact = join(dir, target)
				if (all.has(exact)) {
					if (codeFile.test(exact)) into.add(exact)
					return
				}
			}
			const stem = target
				.replace(/^\.\//, "")
				.replace(/\.(?:d\.)?[cm]?[jt]sx?$/, "")
				.replace(/^(?:dist|build|lib)\//, "")
			for (const base of [stem, `src/${stem}`]) {
				const pattern = join(dir, base)
				for (const ext of [".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", ".cts", ".cjs"]) {
					if (pattern.includes("*")) {
						const match = picomatch(pattern + ext)
						for (const file of files) if (match(file)) into.add(file)
					} else if (all.has(pattern + ext)) into.add(pattern + ext)
				}
			}
		}
		for (const entry of [
			pkg?.main,
			pkg?.exports,
			pkg?.module,
			pkg?.bin,
			pkg?.source,
			pkg?.types,
			pkg?.typings
		])
			mark(entry)
		const exports = pkg?.exports
		if (pkg && exports === undefined)
			mark([pkg.main ?? "./index.js", pkg.module], runtimeEntries)
		else if (
			exports &&
			typeof exports === "object" &&
			Object.keys(exports).some((key) => key.startsWith("."))
		)
			mark(exports["."], runtimeEntries)
		else mark(exports, runtimeEntries)
		return {
			dir,
			path,
			name,
			dependencies,
			enable,
			reasons,
			entries,
			runtimeEntries,
			declarationsLinted: lintRule("func-style"),
			callbacksLinted: lintRule("no-empty-function"),
			uiAlias,
			uiDirs,
			scripts: Object.values(pkg?.scripts ?? {}).filter(
				(s): s is string => typeof s === "string"
			),
			aliasConflicts: new Set<string>(),
			configuredTools: new Set<string>(),
			controls: new Map<string, string>(),
			components: new Map<string, string>(),
			tokens: new Map<string, Map<string, { value: string; line: number; column: number }>>(),
			themeFiles: new Map<string, Set<string>>(),
			styleValues: new Map<string, Map<string, string>>(),
			styleImports: new Map<string, string[]>(),
			styleNotes: [] as string[],
			files: [] as string[],
			sources: [] as Source[],
			docs: [] as string[]
		}
	})
	const owner = (file: string) =>
		workspaces.find((ws) => ws.dir !== "." && file.startsWith(ws.dir + "/")) ??
		workspaces.find((ws) => ws.dir === ".")!
	const sources: Source[] = []
	const docs: string[] = []
	const skipped: string[] = []
	const problems: string[] = []
	const imports = new Map<string, Set<string>>()
	const packageReads = new Map<string, Set<string>>()
	const sourcesByFile = new Map<string, Source>()
	const publicFiles = new Set(workspaces.flatMap((ws) => [...ws.entries]))
	const routeContracts = new Set<string>()
	for (const file of files) {
		const ws = owner(file)
		ws.files.push(file)
		if (declarationFile.test(file) || generated.test(file)) {
			skipped.push(file)
			continue
		}
		ws.enable("ai-writing", "repository files of any extension")
		if (file.endsWith(".prisma")) ws.enable("prisma", file)
		if (file.endsWith(".css") && !file.endsWith(".module.css")) {
			try {
				const css = parseCss(readFileSync(join(root, file), "utf8"), { from: file })
				const tokens = new Map<string, { value: string; line: number; column: number }>()
				const ambiguous = new Set<string>()
				const definitions = new Map<string, string>()
				css.walkAtRules((at) => {
					if (at.name === "import") {
						const spec = /^(?:url\(\s*)?["']([^"']+\.css)["']/.exec(at.params)?.[1]
						if (spec)
							ws.styleImports.set(file, [...(ws.styleImports.get(file) ?? []), spec])
					}
					if (
						ws.dependencies.has("tailwindcss") &&
						(at.name === "theme" ||
							at.name === "tailwind" ||
							(at.name === "import" && /^["']tailwindcss/.test(at.params)))
					)
						ws.enable("tailwind", file)
				})
				css.walkDecls(/^--[\w-]+$/, (decl) => {
					const block = decl.parent
					if (!block) return
					const value = decl.value.trim().toLowerCase()
					if (definitions.has(decl.prop) && definitions.get(decl.prop) !== value)
						ambiguous.add(decl.prop)
					definitions.set(decl.prop, value)
					const global =
						block.type === "rule" &&
						block.selectors.every((selector) =>
							[":root", "html"].includes(selector.trim())
						)
					const theme =
						block.type === "atrule" &&
						block.name === "theme" &&
						block.params.split(/\s+/).includes("static")
					if (!global && !theme) return
					let parent = block.parent
					while (parent?.type === "atrule" && parent.name === "layer")
						parent = parent.parent
					if (
						parent?.type === "root" &&
						/^(?:#[\da-f]{3,4}|#[\da-f]{6}(?:[\da-f]{2})?|(?:oklch|rgb|hsl)a?\([^;()]+\))$/i.test(
							value
						)
					)
						tokens.set(decl.prop, {
							value,
							line: decl.source?.start?.line ?? 1,
							column: decl.source?.start?.column ?? 1
						})
				})
				for (const name of ambiguous) {
					tokens.delete(name)
					definitions.set(name, "")
				}
				if (definitions.size) ws.styleValues.set(file, definitions)
				if (tokens.size) ws.tokens.set(file, tokens)
			} catch {
				ws.styleNotes.push(
					`${file}: unable to parse stylesheet; design tokens not checked.`
				)
			}
		}
		if (prose.test(file)) {
			ws.docs.push(file)
			docs.push(file)
			ws.enable("docs", "Markdown or MDX content")
			continue
		}
		if (!codeFile.test(file)) continue
		const source = readSource(root, file)
		const only =
			source.parsed.program.body.length === 1 ? source.parsed.program.body[0] : undefined
		const dictionary = only?.type === "ExportDefaultDeclaration" ? only.declaration : undefined
		if (
			(/\.[cm]?js$/.test(file) &&
				all.has(file.replace(/\.[cm]?js$/, ".d.ts")) &&
				source.parsed.program.body.some(
					(s) =>
						s.type === "VariableDeclaration" &&
						s.declarations.some(
							(d) =>
								d.id.type === "Identifier" &&
								d.id.name === "__commonJS" &&
								d.init?.type === "ArrowFunctionExpression"
						)
				) &&
				source.parsed.program.body.some(
					(s) =>
						s.type === "VariableDeclaration" &&
						s.declarations.some(
							(d) =>
								d.init?.type === "CallExpression" &&
								d.init.callee.type === "Identifier" &&
								d.init.callee.name === "__commonJS" &&
								d.init.arguments[0]?.type === "ObjectExpression" &&
								d.init.arguments[0].properties.some(
									(p) =>
										p.type === "Property" &&
										p.key.type === "Literal" &&
										String(p.key.value).startsWith("node_modules/")
								)
						)
				)) ||
			(file.endsWith(".js") &&
				all.has(file.slice(0, -3) + ".po") &&
				all.has(file.slice(0, -3) + ".d.po.ts") &&
				ws.reasons.has("saykit") &&
				(dictionary?.type === "ObjectExpression" ||
					(dictionary?.type === "CallExpression" &&
						dictionary.callee.type === "MemberExpression" &&
						dictionary.callee.object.type === "Identifier" &&
						dictionary.callee.object.name === "JSON" &&
						!dictionary.callee.computed &&
						dictionary.callee.property.name === "parse" &&
						dictionary.arguments.length === 1 &&
						dictionary.arguments[0]?.type === "Literal" &&
						typeof dictionary.arguments[0].value === "string")))
		) {
			skipped.push(file)
			continue
		}
		if (source.parsed.errors.length) {
			for (const error of source.parsed.errors)
				problems.push(
					`${file}:${source.at(error.labels[0]?.start ?? 0).line}: ${error.message}`
				)
			continue
		}
		ws.sources.push(source)
		sources.push(source)
		sourcesByFile.set(file, source)
		const names = new Set(source.parsed.module.staticImports.map((i) => i.moduleRequest.value))
		for (const item of source.parsed.module.dynamicImports) {
			const spec = source.text.slice(item.moduleRequest.start, item.moduleRequest.end)
			if (/^(['"])[^'"\n]+\1$/.test(spec)) names.add(spec.slice(1, -1))
		}
		if (/^#![^\n]*\b(?:node|bun|deno|tsx)\b/.test(source.text)) publicFiles.add(file)
		if (source.text.includes("require(") || source.text.includes("node_modules/"))
			new Visitor({
				CallExpression(node) {
					const arg = node.arguments[0]
					if (
						node.callee.type === "Identifier" &&
						node.callee.name === "require" &&
						arg?.type === "Literal" &&
						typeof arg.value === "string"
					)
						names.add(arg.value)
					if (
						node.callee.type === "Identifier" &&
						["join", "resolve"].includes(node.callee.name)
					)
						for (const part of node.arguments)
							if (
								part.type === "Literal" &&
								typeof part.value === "string" &&
								part.value.startsWith("node_modules/")
							) {
								const reads = packageReads.get(file) ?? new Set<string>()
								reads.add(part.value.slice("node_modules/".length))
								packageReads.set(file, reads)
							}
				}
			}).visit(source.parsed.program)
		imports.set(file, names)
		if (/\.[cm]?tsx?$/.test(file)) ws.enable("typescript", "TypeScript source")
		if ([...names].some((n) => /^@buape\/carbon(?:\/|$)/.test(n)))
			ws.enable("carbon", "@buape/carbon imports")
		if (names.has("react") || names.has("react/jsx-runtime"))
			ws.enable("react", "React imports")
		if (
			/\.[jt]sx$/.test(file) &&
			/<(?:button|input|select|textarea|header|svg|section|main|div|span)\b/.test(source.text)
		)
			ws.enable("web", "DOM JSX elements")
		if (names.has("react-dom/client") || names.has("react-router/dom"))
			ws.enable("web", "browser entry point")
		if ([...names].some((n) => /^(@saykit\/|saykit\b)/.test(n)))
			ws.enable("saykit", "SayKit imports")
		if ([...names].some((n) => n.startsWith("drizzle-orm")))
			ws.enable("drizzle", "Drizzle imports")
		if (names.has("@prisma/client")) ws.enable("prisma", "Prisma imports")
		const moduleRoot = /^(.*?\bmodules\/[^/]+)\/(?:functions|premades|events|commands)\//.exec(
			file
		)?.[1]
		if (moduleRoot && all.has(join(moduleRoot, "index.ts")))
			ws.enable("modules", "module entry points with implementation folders")
		if (
			/\.[jt]sx$/.test(file) &&
			(uiPath.test(file) ||
				ws.uiDirs.some((dir) => file.startsWith(dir)) ||
				/\/(?:components|layouts|icons)\//.test("/" + file))
		) {
			for (const exp of source.parsed.module.staticExports.flatMap((e) => e.entries)) {
				const name = exp.exportName.name
				if (!name || exp.isType || exp.moduleRequest || !capital.test(name)) continue
				if (
					source.parsed.program.body.some((stmt) => {
						const decl =
							stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
						return (
							(decl?.type === "TSInterfaceDeclaration" ||
								decl?.type === "TSTypeAliasDeclaration") &&
							decl.id.name === exp.localName.name
						)
					})
				)
					continue
				ws.components.set(name, file)
				if (uiPath.test(file) || ws.uiDirs.some((dir) => file.startsWith(dir)))
					ws.controls.set(name, file)
			}
		}
	}
	for (const ws of workspaces) {
		if (ws.sources.some((s) => s.text.includes("@remarks"))) ws.enable("docs", "JSDoc remarks")
		if (ws.sources.length)
			for (const pack of ["core", "comments", "imports", "architecture", "config"] as const)
				ws.enable(pack, "JavaScript or TypeScript source")
		if (
			ws.reasons.has("react") &&
			(ws.tokens.size ||
				ws.components.has("PageHeader") ||
				ws.components.has("SectionHeader") ||
				[...ws.components.values()].some((file) => /(?:icon|icons\/)/i.test(file)))
		)
			ws.enable("ui", "shared layout, icon or theme definitions")
		if (ws.controls.size)
			ws.enable(
				"ui",
				`${ws.controls.size} verified UI exports${ws.uiAlias ? " (components.json: " + ws.uiAlias + ")" : ""}`
			)
		for (const [name, file] of Object.entries(config.components ?? {})) {
			const source = sourcesByFile.get(file)
			if (
				!source?.parsed.module.staticExports.some((e) =>
					e.entries.some((x) => !x.isType && x.exportName.name === name)
				)
			)
				throw new Error(`components.${name}: no matching export at ${file}`)
			if (
				owner(file) !== ws &&
				!ws.sources.some((s) =>
					s.parsed.module.staticImports.some(
						(i) =>
							i.entries.some((e) => e.importName.name === name) &&
							(i.moduleRequest.value === owner(file).name ||
								i.moduleRequest.value.startsWith(owner(file).name + "/"))
					)
				)
			)
				continue
			ws.controls.set(name, file)
			ws.components.set(name, file)
			ws.enable("ui", `configured ${name} at ${file}`)
		}
	}
	const aliasPaths = (file: string, spec: string) => {
		const tsconfig = configFor(file)
		return (tsconfig && matchers.get(tsconfig.path)?.(spec)) || []
	}
	const resolveImport = (file: string, spec: string) => {
		const candidates = spec.startsWith(".")
			? [resolve(root, dirname(file), spec)]
			: aliasPaths(file, spec)
		for (const path of candidates) {
			const base = relative(root, path)
			if (all.has(base)) return base
			for (const ext of [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]) {
				const stem = base.replace(/\.[cm]?jsx?$/, "")
				if (all.has(stem + ext)) return stem + ext
				if (all.has(join(base, "index" + ext))) return join(base, "index" + ext)
			}
		}
	}
	for (const ws of workspaces) {
		// A side-effect stylesheet import applies to the importing component,
		// or to its render tree when imported by an application entry point.
		if (ws.tokens.size) {
			for (const source of ws.sources) {
				const styles = new Set(
					source.parsed.module.staticImports.flatMap((item) => {
						if (item.entries.length || !item.moduleRequest.value.endsWith(".css"))
							return []
						const path = resolveImport(source.file, item.moduleRequest.value)
						return path && (ws.styleValues.has(path) || ws.styleImports.has(path))
							? [path]
							: []
					})
				)
				if (!styles.size) continue
				for (const path of styles)
					for (const spec of ws.styleImports.get(path) ?? []) {
						const next = resolveImport(path, spec) ?? join(dirname(path), spec)
						if (ws.styleValues.has(next) || ws.styleImports.has(next)) styles.add(next)
					}
				const entry =
					/(?:^|\/)(?:main|entry-client|client|root|_app)\.[cm]?[jt]sx?$/.test(
						source.file
					) || imports.get(source.file)?.has("react-dom/client")
				const consumers = new Set([source.file])
				for (const file of consumers) {
					const active = ws.themeFiles.get(file) ?? new Set<string>()
					for (const path of styles) active.add(path)
					ws.themeFiles.set(file, active)
					if (!entry) continue
					const consumer = sourcesByFile.get(file)
					if (!consumer) continue
					for (const spec of imports.get(file) ?? []) {
						const item = consumer.parsed.module.staticImports.find(
							(i) => i.moduleRequest.value === spec
						)
						if (item?.entries.length && item.entries.every((e) => e.isType)) continue
						const target = resolveImport(file, spec)
						if (target && owner(target) === ws && sourcesByFile.has(target))
							consumers.add(target)
					}
				}
			}
		}
		// Include standalone commands invoked by package scripts or documented for operators.
		const commands = [
			...ws.scripts,
			...ws.docs.map((file) => readFileSync(join(root, file), "utf8")),
			...ws.sources.filter((s) => /(?:^|\/)scripts\//.test(s.file)).map((s) => s.text)
		]
		for (const command of commands) {
			for (const [, spec] of command.matchAll(
				/\b(?:bun|node|deno|tsx|ts-node)\s+(?:(?:run|--[\w-]+(?:=[^\s]+)?)\s+)*["']?((?:\.\/)?[\w./-]+\.[cm]?[jt]sx?)\b/g
			)) {
				if (!spec) continue
				const file = join(ws.dir, spec)
				if (sourcesByFile.has(file) && owner(file) === ws) publicFiles.add(file)
			}
		}
		for (const f of ws.files) {
			const configName = relative(ws.dir, f)
			const configured =
				/^\.?([\w-]+)(?:\.config\.(?:ya?ml|toml|jsonc?)|\.(?:ya?ml|toml))$/.exec(
					configName
				)?.[1]
			if (configured && ws.dependencies.has(configured)) ws.configuredTools.add(configured)
			const tool = /^([\w-]+)\.config\.[cm]?[jt]s$/.exec(configName)?.[1]
			if (
				tool &&
				(ws.dependencies.has(tool) ||
					ws.scripts.some((script) => script.split(/\s+/).includes(tool)))
			)
				publicFiles.add(f)
		}
		const assets = ws.files.filter((f) => relative(ws.dir, f).startsWith("public/"))
		if (assets.length) {
			const documents = ws.files
				.filter((f) => /\.html?$/.test(f))
				.map((f) => readFileSync(join(root, f), "utf8"))
			for (const f of assets) {
				const path = relative(join(ws.dir, "public"), f)
				if (
					documents.some(
						(html) => html.includes("/" + path) || html.includes('"' + path + '"')
					) ||
					ws.sources.some((s) => s.text.includes("/" + path))
				)
					publicFiles.add(f)
			}
		}
		for (const source of ws.sources) {
			if (
				[...(imports.get(source.file) ?? [])].some((name) =>
					/^react-router(?:-dom)?$/.test(name)
				) &&
				/\b(?:Component|element)\s*:/.test(source.text)
			) {
				const contracts = new Set<string>()
				new Visitor({
					Property(node) {
						if (
							node.key.type === "Identifier" &&
							node.key.name === "Component" &&
							node.value.type === "Identifier"
						)
							contracts.add(node.value.name)
						if (
							node.key.type === "Identifier" &&
							node.key.name === "element" &&
							node.value.type === "JSXElement" &&
							node.value.openingElement.name.type === "JSXIdentifier"
						)
							contracts.add(node.value.openingElement.name.name)
					}
				}).visit(source.parsed.program)
				for (const name of contracts) routeContracts.add(`${source.file}:${name}`)
				for (const item of source.parsed.module.staticImports) {
					const target = resolveImport(source.file, item.moduleRequest.value)
					if (!target) continue
					for (const e of item.entries)
						if (contracts.has(e.localName.value))
							routeContracts.add(`${target}:${e.importName.name ?? "default"}`)
				}
			}
			if (
				[...(imports.get(source.file) ?? [])].some((n) =>
					["bun:test", "node:test", "vitest", "@jest/globals"].includes(n)
				)
			)
				publicFiles.add(source.file)
			if (source.text.includes("import.meta.url") && source.text.includes("new URL(")) {
				for (const [, spec] of source.text.matchAll(
					/["'](\.\.?\/[\w./-]+\.[cm]?[jt]sx?)["']/g
				)) {
					const target = spec && resolveImport(source.file, spec)
					if (target) publicFiles.add(target)
				}
			}
			if (/\b(?:spawn|execFile)(?:Sync)?\s*\(/.test(source.text))
				for (const [, script] of source.text.matchAll(/["']([.\w/-]+\.[cm]?[jt]sx?)["']/g))
					if (script && all.has(join(ws.dir, script)))
						publicFiles.add(join(ws.dir, script))
			if (!/(?:^|\/)(?:vite|rollup|webpack|rspack)\.config\.[cm]?[jt]s$/.test(source.file))
				continue
			const base = /\broot:\s*["']([^"']+)["']/.exec(source.text)?.[1] ?? "."
			for (const cmd of ws.scripts)
				for (const [, spec] of cmd.matchAll(/(?:^|\s)--ssr(?:\s+|=)["']?([^\s"']+)/g)) {
					if (spec) {
						const entry = join(ws.dir, base, spec)
						if (all.has(entry)) publicFiles.add(entry)
					}
				}
			for (const [, spec] of source.text.matchAll(
				/\b(?:entry|input|replacement):\s*(?:[\w.]+\(\s*(?:import\.meta\.(?:dir|dirname)|__dirname)\s*,\s*)?["']([^"']+)["']/g
			)) {
				if (spec) {
					const target = join(dirname(source.file), spec)
					if (all.has(target)) publicFiles.add(target)
				}
			}
			for (const [, block] of source.text.matchAll(/\balias:\s*\{([^{}]+)\}/g)) {
				for (const [, prefix, expr] of block!.matchAll(
					/(?:^|,|\n)\s*["']?([@~$\w.-]+)["']?\s*:\s*([^\n]+)/g
				)) {
					if (!prefix || !expr) continue
					const target = aliasPaths(source.file, prefix + "/*")[0]
					const replacement = expr.match(
						/(?:new URL\(|(?:resolve|join)\(\s*(?:import\.meta\.(?:dir|dirname)|__dirname)\s*,)\s*["']([^"']+)["']/
					)?.[1]
					if (
						!replacement ||
						!target ||
						resolve(dirname(join(root, source.file)), replacement) !== dirname(target)
					)
						ws.aliasConflicts.add(prefix)
				}
			}
			for (const match of source.text.matchAll(/\bfind:\s*["']([^"']+)["']/g)) {
				const literal = match[1]!
				const target = aliasPaths(source.file, literal + "/*")[0]
				const replacement = source.text
					.slice(match.index + match[0].length)
					.match(
						/^\s*,\s*replacement:\s*(?:[\w.]+\(\s*(?:import\.meta\.(?:dir|dirname)|__dirname)\s*,\s*)?["']([^"']+)["']/
					)?.[1]
				if (
					!replacement ||
					!target ||
					resolve(dirname(join(root, source.file)), replacement) !== dirname(target)
				)
					ws.aliasConflicts.add(literal)
			}
			for (const match of source.text.matchAll(/\bfind:\s*\/((?:\\.|[^\/\n])+)\//g)) {
				const pattern = match[1]!
				const prefix = pattern.replace(/^\^/, "").replace(/\$$/, "").replaceAll("\\/", "/")
				const target = prefix.endsWith("/") && aliasPaths(source.file, prefix + "*")[0]
				const replacement = source.text
					.slice(match.index + match[0].length)
					.match(
						/^\s*,\s*replacement:\s*`\$\{(?:path\.)?(?:resolve|join)\(\s*(?:import\.meta\.(?:dir|dirname)|__dirname)\s*,\s*["']([^"']+)["']\s*\)\}\/`/
					)?.[1]
				if (
					!target ||
					!replacement ||
					!pattern.startsWith("^") ||
					resolve(dirname(join(root, source.file)), replacement) !== dirname(target)
				)
					ws.aliasConflicts.add(prefix)
			}
		}
	}
	const settings = configuration(config)
	const scopes = new Map<string, ReturnType<typeof settings>>()
	const scope = (file: string) => {
		const cached = scopes.get(file)
		if (cached) return cached
		const ws = owner(file)
		const packs = new Set(ws.reasons.keys())
		const source = sourcesByFile.get(file)
		if (source) {
			const names = imports.get(file)!
			if (!/\.[cm]?tsx?$/.test(file)) packs.delete("typescript")
			if (
				!/\.[jt]sx$/.test(file) &&
				![...names].some((n) => n === "react" || n.startsWith("react/")) &&
				!(
					/\buse[A-Z]\w*\s*\(/.test(source.text) &&
					/\b(?:function|const|let)\s+use[A-Z]/.test(source.text)
				)
			)
				packs.delete("react")
			if (!packs.has("react") && !/\.[jt]sx$/.test(file)) {
				packs.delete("ui")
				packs.delete("web")
				packs.delete("tailwind")
			}
			for (const [pack, pattern] of [
				["saykit", /^(?:@saykit\/|saykit\b)/],
				["prisma", /prisma/i],
				["drizzle", /drizzle/i]
			] as const) {
				if (![...names].some((n) => pattern.test(n)) && !file.includes(`${pack}.config`))
					packs.delete(pack)
			}
			if (
				![...names].some((n) => /^@buape\/carbon(?:\/|$)/.test(n)) &&
				!/(?:\b(?:allowedMentions|customId|interactionContextTypes|discord(?:app)?\.com\/api)|\.(?:rest\b|(?:reply|editReply|send|sendMessage|createMessage|createPost|edit|update|followUp|followup)\s*\())/.test(
					source.text
				) &&
				!packs.has("modules")
			)
				packs.delete("carbon")
			if (!source.text.includes("@remarks")) packs.delete("docs")
		} else if (prose.test(file)) {
			for (const key of packs)
				if (!["docs", "ai-writing", "policy", "buape"].includes(key)) packs.delete(key)
		}
		const effective = settings(file, packs)
		scopes.set(file, effective)
		return effective
	}
	return {
		root,
		manifest,
		files,
		all,
		workspaces,
		owner,
		resolveImport,
		configFor,
		aliasPaths,
		publicFiles,
		routeContracts,
		imports,
		packageReads,
		scope,
		settings,
		config,
		sources,
		sourcesByFile,
		docs,
		skipped,
		problems
	}
}
export type Project = ReturnType<typeof discover>
