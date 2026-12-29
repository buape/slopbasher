import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, isAbsolute, join, relative, sep } from "node:path"
import { serverFS } from "typescript/fs"
import { API, JsxEmit, ModuleKind, SymbolFlags, type Symbol as TsSymbol } from "typescript/async"
import * as ts from "typescript/ast"
import { findLoaders, type Location, type Source } from "./source.ts"
import type { GraphAnalysis } from "./graph.ts"
import { contracts } from "./contracts.ts"
import type { Project } from "./discover.ts"
import { checkAnnotations } from "./annotations.ts"
import type { Emit, Options } from "../check.ts"
import { missingSnapshotDeclarations } from "./snapshot-paths.ts"

export type Binding = Location & {
	name: string
	offset: number
	exported: boolean
	public: boolean
	uses: Location[]
	uncertain: string[]
}

const declaration = (node: ts.Node) =>
	ts.isVariableDeclaration(node) ||
	ts.isClassDeclaration(node) ||
	ts.isFunctionDeclaration(node) ||
	ts.isEnumDeclaration(node) ||
	ts.isTypeAliasDeclaration(node) ||
	ts.isInterfaceDeclaration(node)

const position = (source: Source, node: ts.Node) => source.at(node.getStart())

export const collectReferences = async (
	directory: string,
	sources: Source[],
	graph?: GraphAnalysis,
	publicFiles = new Set<string>(),
	emit?: Emit,
	resolveImport?: (file: string, spec: string) => string | undefined,
	project?: Project,
	{
		localOnly = false,
		editorRoot,
		gitSnapshot
	}: Pick<Options, "localOnly" | "editorRoot" | "gitSnapshot"> = {}
) => {
	const cwd = realpathSync(directory)
	const overlay =
		editorRoot &&
		((path: string) => {
			const file = relative(editorRoot, path)
			if (isAbsolute(file) || file === ".." || file.startsWith(`..${sep}`))
				return serverFS.useOS
			return join(cwd, file)
		})
	const api = new API({
		cwd,
		fs: overlay
			? {
					directoryExists: (path) => {
						const mapped = overlay(path)
						return typeof mapped === "string"
							? (statSync(mapped, { throwIfNoEntry: false })?.isDirectory() ?? false)
							: mapped
					},
					fileExists: (path) => {
						const mapped = overlay(path)
						return typeof mapped === "string"
							? (statSync(mapped, { throwIfNoEntry: false })?.isFile() ?? false)
							: mapped
					},
					getAccessibleEntries: (path) => {
						const mapped = overlay(path)
						if (typeof mapped !== "string") return mapped
						const entries = existsSync(mapped)
							? readdirSync(mapped, { withFileTypes: true })
							: []
						return {
							files: entries
								.filter(
									(entry) =>
										entry.isFile() ||
										(entry.isSymbolicLink() &&
											statSync(join(mapped, entry.name), {
												throwIfNoEntry: false
											})?.isFile())
								)
								.map((entry) => entry.name),
							directories: entries
								.filter(
									(entry) =>
										entry.isDirectory() ||
										(entry.isSymbolicLink() &&
											statSync(join(mapped, entry.name), {
												throwIfNoEntry: false
											})?.isDirectory())
								)
								.map((entry) => entry.name),
							symlinks: entries
								.filter((entry) => entry.isSymbolicLink())
								.map((entry) => entry.name)
						}
					},
					readFile: (path) => {
						const mapped = overlay(path)
						if (typeof mapped !== "string") return mapped
						return existsSync(mapped) ? readFileSync(mapped, "utf8") : undefined
					},
					realpath: overlay,
					stat: (path) => {
						const mapped = overlay(path)
						if (typeof mapped !== "string") return mapped
						const info = statSync(mapped, { throwIfNoEntry: false })
						return (
							info && {
								mode: info.mode,
								size: info.size,
								mtime: info.mtime
							}
						)
					},
					writeFile: serverFS.noop,
					removeFile: serverFS.noop
				}
			: undefined
	})
	// A symbol ID is valid only in one TS project. The same declaration can be
	// imported through a nested tsconfig with a different ID.
	const declarations = new Map<string, Binding>()
	const uses = new Map<string, Location[]>()
	const registeredUses = new Set<Location>()
	const edges: {
		parent: string
		child: string
		prop: string
		forwarded: boolean
		at: Location
	}[] = []
	const publicIds = new Set<string>()
	const exportedIds = new Set<string>()
	const localAliases = new Map<string, string>()
	const keyOf = (symbol: TsSymbol) => {
		const first = symbol.declarations[0]
		return first && `${first.path}:${first.index}`
	}
	const notes = new Set<string>()
	const loaders = findLoaders(sources, resolveImport)
	const protectedFiles = new Set(publicFiles)
	const byConfig = new Map<string, Source[]>()
	for (const loader of loaders) {
		notes.add(
			`${loader.file}:${loader.line}: computed import; ${loader.directory ? `protecting possible entries under ${loader.directory}` : "targets unknown; reachability is incomplete"}`
		)
		if (loader.directory) {
			for (const { file } of sources) {
				if (loader.directory === "." || file.startsWith(`${loader.directory}/`))
					protectedFiles.add(file)
			}
		}
	}
	const unresolved = new Set<string>()
	const configDirs = new Map<string, string>()
	const configFor = (dir: string): string => {
		const known = configDirs.get(dir)
		if (known !== undefined) return known
		const path = join(dir, "tsconfig.json")
		const config = existsSync(path)
			? path
			: dir === cwd || dirname(dir) === dir
				? ""
				: configFor(dirname(dir))
		configDirs.set(dir, config)
		return config
	}
	for (const source of sources) {
		const config = configFor(dirname(join(cwd, source.file)))
		const group = byConfig.get(config) ?? []
		group.push(source)
		byConfig.set(config, group)
	}
	try {
		for (const [config, group] of byConfig) {
			const parsed = config ? await api.parseConfigFile(config) : undefined
			for (const error of parsed?.errors ?? []) {
				if (error.code !== 18003 && error.code !== 18002)
					throw new Error(
						`${relative(cwd, config)}: TypeScript configuration error TS${error.code}`
					)
			}
			const rootFiles = new Set(
				parsed?.fileNames.filter((path) => /\.d\.[cm]?ts$/i.test(path))
			)
			const files = group.map((source) => join(cwd, source.file))
			const snapshot = await api.createSnapshot({
				createPrograms: [
					{
						rootFiles: [...rootFiles, ...files],
						compilerOptions: {
							module: ModuleKind.Preserve,
							jsx: JsxEmit.ReactJSX,
							...parsed?.options,
							allowJs: true,
							noEmit: true,
							...(gitSnapshot ? { noCheck: false } : {}),
							// Inspect declarations for missing inputs during Git comparisons.
							skipLibCheck: !gitSnapshot
						}
					}
				]
			})
			try {
				const { program, checker } = snapshot.getProjects()[0]!
				if (gitSnapshot) {
					const missing =
						(await program.getProgramDiagnostics()).find(({ code }) =>
							missingSnapshotDeclarations.has(code)
						) ??
						(await program.getSemanticDiagnostics()).find(({ code }) =>
							missingSnapshotDeclarations.has(code)
						)
					if (missing)
						throw new Error(
							`${missing.fileName ? `${relative(cwd, missing.fileName)}: ` : ""}${missing.text} Typed Git checks need snapshot-visible declarations.`
						)
				}
				const aliasCache = new Map<number, Promise<TsSymbol>>()
				const original = (symbol: TsSymbol) => {
					if (!(symbol.flags & SymbolFlags.Alias)) return symbol
					let value = aliasCache.get(symbol.id)
					if (!value) {
						value = checker.getAliasedSymbol(symbol)
						aliasCache.set(symbol.id, value)
					}
					return value
				}
				const inspect =
					project && emit && contracts(checker, project, cwd, emit, notes, gitSnapshot)
				const modules = localOnly ? [] : await checker.getSymbolOfSourceFile(files)
				for (const [index, source] of group.entries()) {
					const file = await program.getSourceFile(join(cwd, source.file))
					if (!file) throw new Error(`TypeScript could not load ${source.file}`)
					await inspect?.(source, file)
					if (localOnly) continue
					const ids: ts.Identifier[] = []
					const annotated: ts.VariableDeclaration[] = []
					const forwarding =
						/\.[jt]sx$/.test(source.file) &&
						project &&
						!project.scope(source.file).ignored &&
						project
							.scope(source.file)
							.severity("react/no-redundant-prop-forwarding") !== "off"
					const functions: (
						| ts.FunctionDeclaration
						| ts.FunctionExpression
						| ts.ArrowFunction
					)[] = []
					const collect = (node: ts.Node) => {
						if (
							ts.isImportDeclaration(node) ||
							ts.isExportDeclaration(node) ||
							ts.isJsxClosingElement(node)
						)
							return
						if (
							emit &&
							ts.isVariableDeclaration(node) &&
							node.type &&
							node.initializer &&
							ts.isIdentifier(node.name)
						)
							annotated.push(node)
						if (
							forwarding &&
							(ts.isFunctionDeclaration(node) ||
								ts.isFunctionExpression(node) ||
								ts.isArrowFunction(node))
						)
							functions.push(node)
						if (ts.isIdentifier(node)) {
							const parent = node.parent
							if (
								(ts.isPropertyAssignment(parent) ||
									ts.isPropertySignatureDeclaration(parent) ||
									ts.isMethodDeclaration(parent) ||
									(!forwarding && ts.isParameterDeclaration(parent)) ||
									ts.isJsxAttribute(parent)) &&
								parent.name === node
							)
								return
							ids.push(node)
						}
						node.forEachChild(collect)
					}
					collect(file)
					if (emit && project)
						await checkAnnotations(
							source,
							checker,
							annotated,
							emit,
							project.scope(source.file).active
						)
					const symbols = await checker.getSymbolAtLocation(ids)
					const entries = source.parsed.module.staticExports.length
						? graph?.describe(source.file)?.exports
						: undefined
					const entry =
						protectedFiles.has(source.file) ||
						entries?.some((item) => item.entryPaths.has(file.fileName))
					if (entry) protectedFiles.add(source.file)
					if (source.parsed.module.staticExports.length) {
						const module = modules[index]
						if (module) {
							const exported = await checker.getExportsOfModule(module)
							for (const symbol of await Promise.all(exported.map(original))) {
								const key = keyOf(symbol)
								if (!key) continue
								exportedIds.add(key)
								if (entry) publicIds.add(key)
							}
						}
					}
					const resolved = await Promise.all(
						symbols.map((symbol, i) => {
							const parent = ids[i]!.parent
							if (ts.isShorthandPropertyAssignment(parent))
								return checker.getShorthandAssignmentValueSymbol(parent)
							return symbol
						})
					)
					const targets = await Promise.all(
						resolved.map((symbol) => symbol && original(symbol))
					)
					if (functions.length) {
						const keys = new Map<ts.Identifier, string>()
						const reads = new Map<string, ts.Identifier[]>()
						for (const [i, id] of ids.entries()) {
							const symbol = targets[i]
							if (!symbol || symbol.declarations.length !== 1) continue
							const key = keyOf(symbol)
							if (!key) continue
							keys.set(id, key)
							if (
								(ts.isParameterDeclaration(id.parent) ||
									ts.isBindingElement(id.parent)) &&
								id.parent.name === id
							)
								continue
							const refs = reads.get(key) ?? []
							refs.push(id)
							reads.set(key, refs)
						}
						for (const fn of functions) {
							const name = ts.isFunctionDeclaration(fn)
								? fn.name
								: ts.isVariableDeclaration(fn.parent)
									? fn.parent.name
									: undefined
							if (
								!name ||
								!ts.isIdentifier(name) ||
								!/^[A-Z]/.test(name.text) ||
								!fn.body
							)
								continue
							const parent = keys.get(name)
							let result: ts.Node | undefined = fn.body
							if (ts.isBlock(result)) {
								const only =
									result.statements.length === 1
										? result.statements[0]
										: undefined
								result =
									only && ts.isReturnStatement(only) ? only.expression : undefined
							}
							while (result && ts.isParenthesizedExpression(result))
								result = result.expression
							if (result && ts.isJsxElement(result)) result = result.openingElement
							if (
								!parent ||
								!result ||
								!ts.isJsxOpeningLikeElement(result) ||
								!ts.isIdentifier(result.tagName) ||
								!/^[A-Z]/.test(result.tagName.text)
							)
								continue
							const child = keys.get(result.tagName)
							if (
								!child ||
								child === parent ||
								result.attributes.properties.some((a) => ts.isJsxSpreadAttribute(a))
							)
								continue
							const param = fn.parameters[0]?.name
							for (const attr of result.attributes.properties) {
								if (!ts.isJsxAttribute(attr) || !ts.isIdentifier(attr.name))
									continue
								const prop = attr.name.text
								const expr =
									attr.initializer && ts.isJsxExpression(attr.initializer)
										? attr.initializer.expression
										: undefined
								let forwarded = false
								if (
									expr &&
									param &&
									ts.isObjectBindingPattern(param) &&
									ts.isIdentifier(expr)
								) {
									const binding = param.elements.find(
										(b) =>
											b.name &&
											!b.initializer &&
											!b.dotDotDotToken &&
											(b.propertyName ?? b.name).getText() === prop
									)?.name
									const key =
										binding && ts.isIdentifier(binding) && keys.get(binding)
									forwarded =
										!!key &&
										keys.get(expr) === key &&
										reads.get(key)?.length === 1
								} else if (
									expr &&
									param &&
									ts.isIdentifier(param) &&
									ts.isPropertyAccessExpression(expr) &&
									ts.isIdentifier(expr.expression) &&
									expr.name.getText() === prop &&
									!expr.questionDotToken
								) {
									const key = keys.get(expr.expression)
									if (key && keys.get(param) === key) {
										forwarded =
											reads
												.get(key)
												?.every(
													(id) =>
														id === expr.expression ||
														(ts.isPropertyAccessExpression(id.parent) &&
															id.parent.expression === id &&
															id.parent.name.getText() !== prop)
												) ?? false
									}
								}
								edges.push({
									parent,
									child,
									prop,
									forwarded,
									at: position(source, attr)
								})
							}
						}
					}
					for (const [i, id] of ids.entries()) {
						const symbol = targets[i]
						if (!symbol) continue
						const key = keyOf(symbol)
						if (!key) {
							if (resolved[i] && resolved[i]!.flags & SymbolFlags.Alias)
								unresolved.add(`${source.file}:${id.text}`)
							continue
						}
						const parent = id.parent
						if (ts.isParameterDeclaration(parent) && parent.name === id) continue
						if (declaration(parent) && parent.name === id) {
							const offset = id.getStart()
							const binding = {
								...source.at(offset),
								name: id.text,
								offset,
								exported: false,
								public: false,
								uses: [],
								uncertain: []
							}
							if (symbol.declarations.length === 1) declarations.set(key, binding)
							continue
						}
						if (ts.isBindingElement(parent)) {
							// Destructuring an imported namespace creates a new local symbol.
							const pattern = parent.parent
							if (
								parent.name === id &&
								ts.isObjectBindingPattern(pattern) &&
								!parent.dotDotDotToken &&
								(ts.isVariableDeclaration(pattern.parent) ||
									ts.isParameterDeclaration(pattern.parent))
							) {
								const owner = pattern.parent
								const init = ts.isVariableDeclaration(owner)
									? owner.initializer
									: undefined
								const dynamic =
									init &&
									ts.isAwaitExpression(init) &&
									ts.isCallExpression(init.expression) &&
									ts.isImportExpression(init.expression.expression)
								const callback =
									ts.isParameterDeclaration(owner) &&
									ts.isArrowFunction(owner.parent) &&
									ts.isCallExpression(owner.parent.parent) &&
									owner.parent.parent.expression.getText().startsWith("import(")
								if (
									dynamic ||
									callback ||
									(init &&
										ts.isIdentifier(init) &&
										source.parsed.module.staticImports.some((item) =>
											item.entries.some(
												(e) =>
													e.localName.value === init.text &&
													e.importName.kind === "NamespaceObject"
											)
										))
								) {
									const type = await checker.getTypeAtLocation(init ?? pattern)
									const name = parent.propertyName ?? id
									if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
										const prop = await checker.getPropertyOfType(
											type,
											name.text
										)
										const target = prop && keyOf(await original(prop))
										if (target) localAliases.set(key, target)
									}
								}
							}
							continue
						}
						if (ts.isExportAssignment(parent) && parent.expression === id) continue
						if (key.includes("/node_modules/")) continue
						const locations = uses.get(key) ?? []
						const location = position(source, id)
						if (source.carbonRegistrations.has(id.getStart()))
							registeredUses.add(location)
						locations.push(location)
						uses.set(key, locations)
					}
				}
			} finally {
				await snapshot.dispose()
			}
		}
	} finally {
		await api.close()
	}
	if (emit && edges.length) {
		const incoming = new Map<string, typeof edges>()
		for (const edge of edges) {
			if (!declarations.has(edge.parent)) continue
			const key = edge.child + ":" + edge.prop
			const list = incoming.get(key) ?? []
			list.push(edge)
			incoming.set(key, list)
		}
		for (const edge of edges) {
			if (!edge.forwarded) continue
			const via = declarations.get(edge.parent)
			const last = declarations.get(edge.child)
			const first = incoming
				.get(edge.parent + ":" + edge.prop)
				?.find((e) => e.parent !== edge.child)
			if (!via || !last || !first) continue
			emit(
				"react/no-redundant-prop-forwarding",
				edge.at,
				`${edge.prop} passes through ${declarations.get(first.parent)!.name} → ${via.name} → ${last.name}.`,
				{ related: [first.at] }
			)
		}
	}
	const bindings = [...declarations.values()]
	for (const [alias, target] of localAliases) {
		if (alias === target) continue
		const locations = uses.get(alias)
		if (locations) uses.set(target, [...(uses.get(target) ?? []), ...locations])
	}
	for (const [id, binding] of declarations) {
		binding.exported = exportedIds.has(id)
		binding.public = publicIds.has(id)
		binding.uses = uses.get(id) ?? []
		if (binding.exported && binding.uses.length < 2 && graph) {
			const info = graph
				.describe(binding.file)
				?.exports.find((item) => item.identifier === binding.name)
			for (const location of info?.importLocations ?? []) {
				const consumer = relative(cwd, location.filePath)
				if (!binding.uses.some((use) => use.file === consumer))
					binding.uncertain.push(`unverified consumer ${consumer}`)
			}
		}
	}
	if (unresolved.size)
		notes.add(
			`${unresolved.size} unresolved import bindings; e.g. ${[...unresolved].slice(0, 3).join(", ")}`
		)
	return { bindings, notes: [...notes], protectedFiles, loaders, registeredUses }
}
