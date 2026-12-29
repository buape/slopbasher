import { join } from "node:path"
import { SymbolFlags, TypeFlags, type Checker, type Type } from "typescript/async"
import * as ts from "typescript/ast"
import type { Project } from "./discover.ts"
import type { Source } from "./source.ts"
import type { Emit } from "../check.ts"

const discordPackage = /^(?:@buape\/carbon|discord\.js|@discordjs\/[^/]+)$/
const messageType =
	/\b(?:MessagePayload(?:Object)?|PaginatorPage|Message(?:Create|Edit|Reply)Options|Interaction(?:Reply|EditReply|Update)Options|WebhookMessage(?:Create|Edit)Options|REST(?:Post|Patch)API\w*MessageJSONBody)\b/
export const messageBuilders = new Set([
	"Container",
	"TextDisplay",
	"Section",
	"Separator",
	"Thumbnail",
	"Embed",
	"MediaGallery",
	"Row",
	"File"
])
export const messageSink =
	/^(?:reply|editReply|followUp|followup|send|edit|update|createMessage|sendMessage|createPost|serializePayload)$/
const routes = new Map([
	["user", "fetchUser"],
	["guild", "fetchGuild"],
	["channel", "fetchChannel"],
	["guildMember", "fetchMember"],
	["guildRole", "fetchRole"],
	["channelMessage", "fetchMessage"]
])
const primitives = new Map([
	["button", "Button"],
	["input", "Input"],
	["select", "Select"],
	["textarea", "Textarea"]
])
const uncertain = TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never | TypeFlags.TypeParameter
const children = (node: ts.JsxOpeningLikeElement) =>
	ts.isJsxElement(node.parent) && ts.isJsxOpeningElement(node)
		? node.parent.children.filter((c) => !ts.isJsxText(c) || c.text.trim())
		: []
const content = (node: ts.Node) => (ts.isJsxExpression(node) ? node.expression : node)
const unwrapped = (node: ts.Node): ts.Node =>
	ts.isParenthesizedExpression(node) ? unwrapped(node.expression) : node
const visit = (node: ts.Node, inspect: (node: ts.Node) => void) => {
	inspect(node)
	node.forEachChild((child) => visit(child, inspect))
}

// Keep checker objects inside their program. Only source offsets outlive the snapshot.
export const contracts = (
	checker: Checker,
	project: Project,
	cwd: string,
	emit: Emit,
	notes: Set<string>,
	gitSnapshot = false
) => {
	// Workspace links can resolve to declarations outside node_modules.
	const packages = project.workspaces
		.filter((ws) => discordPackage.test(ws.name))
		.map((ws) => ({ dir: ws.path + "/", name: ws.name }))
	const fromDiscord = (path: string, carbonOnly = false) => {
		const base = path.lastIndexOf("/node_modules/")
		if (base >= 0) {
			const installed = path.slice(base + "/node_modules/".length)
			return carbonOnly
				? installed.startsWith("@buape/carbon/")
				: /^(?:@buape\/carbon|discord\.js|@discordjs\/[^/]+)\//.test(installed)
		}
		return (
			/\.d\.[cm]?ts$/.test(path) &&
			packages.some(
				({ dir, name }) =>
					(!carbonOnly || name === "@buape/carbon") &&
					(path.startsWith(dir) ||
						((process.platform === "darwin" || process.platform === "win32") &&
							path.startsWith(dir.toLowerCase())))
			)
		)
	}
	const carbonClass = async (
		type: Type,
		seen = new Set<number>()
	): Promise<"command" | "component" | undefined> => {
		if (seen.has(type.id)) return
		seen.add(type.id)
		const symbol = await type.getSymbol()
		const declaration = symbol?.valueDeclaration
		if (
			symbol &&
			declaration?.kind === ts.SyntaxKind.ClassDeclaration &&
			fromDiscord(declaration.path, true)
		) {
			if (
				/^(?:BaseCommand|Command|CommandWithSubcommands|CommandWithSubcommandGroups|EntryPointCommand)$/.test(
					symbol.name
				)
			)
				return "command"
			if (
				/^(?:BaseMessageInteractiveComponent|BaseButton|Button|Modal|AnySelectMenu|BaseModalComponent)$/.test(
					symbol.name
				)
			)
				return "component"
		}
		for (const base of type.isIntersectionType()
			? await type.getTypes()
			: ((await type.getBaseTypes()) ?? [])) {
			const kind = await carbonClass(base, seen)
			if (kind) return kind
		}
	}
	const component = async (path: string, name: string) => {
		const module = await checker.getSymbolOfSourceFile(join(cwd, path))
		const symbol = module && (await checker.getMemberInModuleExports(module, name))
		if (!symbol) return
		const target =
			symbol.flags & SymbolFlags.Alias ? await checker.getAliasedSymbol(symbol) : symbol
		const signatures = await (await checker.getTypeOfSymbol(target)).getCallSignatures()
		const signature = signatures[0]
		if (
			signatures.length !== 1 ||
			!signature ||
			signature.typeParameters?.length ||
			!signature.parameters.length
		)
			return
		const fn = await signature.declaration?.resolve()
		if (
			!fn ||
			!ts.isFunctionLikeDeclaration(fn) ||
			!fn.body ||
			fn.getSourceFile().fileName !== join(cwd, path)
		)
			return
		if (!fn.parameters[0]) return
		const props = await checker.getParameterType(signature, 0)
		if (props.flags & (uncertain | TypeFlags.Union)) return
		const fields = await props.getProperties()
		if (!fields.length) return
		const required = fields.filter((p) => !(p.flags & SymbolFlags.Optional)).map((p) => p.name)
		const param = fn.parameters[0].name
		const locals = new Map<string, string>()
		let spread: string | undefined
		if (ts.isIdentifier(param)) spread = param.text
		if (ts.isObjectBindingPattern(param))
			for (const item of param.elements) {
				if (!item.name || !ts.isIdentifier(item.name)) return
				if (item.dotDotDotToken) spread = item.name.text
				else locals.set(item.propertyName?.getText() ?? item.name.text, item.name.text)
			}
		if (
			ts.isBlock(fn.body) &&
			fn.body.statements.some((s) => !ts.isVariableStatement(s) && !ts.isReturnStatement(s))
		)
			return
		const results = ts.isBlock(fn.body)
			? fn.body.statements.filter(ts.isReturnStatement).map((s) => s.expression)
			: [fn.body]
		if (results.length !== 1 || !results[0]) return
		const result = unwrapped(results[0])
		const root = ts.isJsxElement(result)
			? result.openingElement
			: ts.isJsxSelfClosingElement(result)
				? result
				: undefined
		if (!root) return
		const direct = (node: ts.Node, key: string) => {
			const value = content(node)
			return (
				!!value &&
				((ts.isIdentifier(value) && value.text === locals.get(key)) ||
					(ts.isIdentifier(param) &&
						ts.isPropertyAccessExpression(value) &&
						value.expression.getText() === param.text &&
						value.name.getText() === key))
			)
		}
		const reads = (node: ts.Node, key: string) => {
			let found = false
			visit(node, (n) => {
				if (
					ts.isIdentifier(n) &&
					n.text === locals.get(key) &&
					!ts.isJsxAttribute(n.parent)
				)
					found = true
				if (
					ts.isIdentifier(param) &&
					ts.isPropertyAccessExpression(n) &&
					n.expression.getText() === param.text &&
					n.name.getText() === key
				)
					found = true
			})
			return found
		}
		if (
			root.attributes.properties.some(
				(a) => ts.isJsxSpreadAttribute(a) && a.expression.getText() !== spread
			)
		)
			return
		const hasSpread = root.attributes.properties.some(
			(a) => ts.isJsxSpreadAttribute(a) && a.expression.getText() === spread
		)
		const forwards = (key: string) => {
			if (key === "children" && children(root).length)
				return children(root).some((c) => reads(c, key))
			const attr = root.attributes.properties.find(
				(a) => ts.isJsxAttribute(a) && a.name.getText() === key
			)
			if (attr && ts.isJsxAttribute(attr))
				return (
					!!attr.initializer &&
					(key === "className"
						? reads(attr.initializer, key)
						: direct(attr.initializer, key))
				)
			return hasSpread && !locals.has(key)
		}
		return {
			target,
			props,
			required,
			root,
			slotDefault:
				ts.isObjectBindingPattern(param) &&
				param.elements.some(
					(e) =>
						e.name?.getText() === "asChild" &&
						(!e.initializer || e.initializer.kind === ts.SyntaxKind.FalseKeyword)
				),
			direct,
			forwards,
			at: project.sourcesByFile.get(path)!.at(fn.getStart())
		}
	}
	const cache = new Map<string, ReturnType<typeof component>>()
	const resolve = (file: string, name: string) => {
		const key = `${file}:${name}`
		if (!cache.has(key)) cache.set(key, component(file, name))
		return cache.get(key)!
	}
	const valueType = async (node: ts.Node) => {
		if (ts.isJsxText(node) || ts.isStringLiteral(node))
			return checker.getStringLiteralType(node.text)
		return checker.getTypeAtLocation(node)
	}
	const compatible = async (props: Type, key: string, actual: Type) => {
		const expected = await checker.getTypeOfPropertyOfType(props, key)
		return (
			!!expected &&
			!((expected.flags | actual.flags) & uncertain) &&
			checker.isTypeAssignableTo(actual, expected)
		)
	}
	const native = async (root: ts.JsxOpeningLikeElement, tag: string, slotDefault: boolean) => {
		if (root.tagName.getText() === tag) return true
		const symbol = await checker.getSymbolAtLocation(root.tagName)
		const decl = await symbol?.declarations[0]?.resolve()
		if (!decl) return false
		if (
			ts.isVariableDeclaration(decl) &&
			decl.initializer &&
			ts.isConditionalExpression(decl.initializer)
		) {
			const { condition, whenFalse } = decl.initializer
			return (
				slotDefault &&
				condition.getText() === "asChild" &&
				ts.isStringLiteral(whenFalse) &&
				whenFalse.text === tag
			)
		}
		if (!ts.isImportSpecifier(decl) || tag === "select") return false
		const owner = decl.parent.parent.parent
		return (
			ts.isImportDeclaration(owner) &&
			ts.isStringLiteral(owner.moduleSpecifier) &&
			owner.moduleSpecifier.text === `@base-ui/react/${tag}` &&
			(decl.propertyName ?? decl.name).getText() === primitives.get(tag)
		)
	}
	const variant = async (
		root: ts.JsxOpeningLikeElement,
		classes: string,
		direct: (node: ts.Node, key: string) => boolean
	) => {
		const classAttr = root.attributes.properties.find(
			(a) => ts.isJsxAttribute(a) && a.name.getText() === "className"
		)
		if (!classAttr) return
		const calls: ts.CallExpression[] = []
		visit(classAttr, (n) => {
			if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) calls.push(n)
		})
		for (const call of calls) {
			const passed = call.arguments[0]
			if (
				!passed ||
				!ts.isObjectLiteralExpression(passed) ||
				passed.properties.some(
					(p) => !ts.isShorthandPropertyAssignment(p) && !ts.isPropertyAssignment(p)
				)
			)
				continue
			const def = await (
				await checker.getSymbolAtLocation(call.expression)
			)?.declarations[0]?.resolve()
			if (
				!def ||
				!ts.isVariableDeclaration(def) ||
				!def.initializer ||
				!ts.isCallExpression(def.initializer)
			)
				continue
			const factory = def.initializer
			const origin = (await checker.getResolvedSignature(factory)).declaration?.path
			if (!origin?.includes("/node_modules/class-variance-authority/")) continue
			const options = factory.arguments[1]
			if (
				!options ||
				!ts.isObjectLiteralExpression(options) ||
				options.properties.some(
					(p) => !ts.isPropertyAssignment(p) || p.name.getText() === "compoundVariants"
				)
			)
				continue
			const axes = options.properties.find(
				(p) => ts.isPropertyAssignment(p) && p.name.getText() === "variants"
			)
			if (
				!axes ||
				!ts.isPropertyAssignment(axes) ||
				!ts.isObjectLiteralExpression(axes.initializer)
			)
				continue
			for (const axis of axes.initializer.properties) {
				if (
					!ts.isPropertyAssignment(axis) ||
					!ts.isObjectLiteralExpression(axis.initializer)
				)
					continue
				const prop = axis.name.getText()
				if (
					!passed.properties.some(
						(p) =>
							(ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) &&
							p.name.getText() === prop &&
							direct(ts.isPropertyAssignment(p) ? p.initializer : p.name, prop)
					)
				)
					continue
				for (const item of axis.initializer.properties) {
					if (
						!ts.isPropertyAssignment(item) ||
						!ts.isStringLiteral(item.initializer) ||
						!(ts.isIdentifier(item.name) || ts.isStringLiteral(item.name))
					)
						continue
					if (item.initializer.text.trim().split(/\s+/).join(" ") === classes)
						return { prop, name: item.name.text, offset: item.name.getStart() }
				}
			}
		}
	}
	return async (source: Source, file: ts.SourceFile) => {
		const scope = project.scope(source.file),
			ws = project.owner(source.file)
		const carbon =
			scope.active.has("carbon") ||
			[...scope.explicit.keys()].some((id) => id.startsWith("carbon/"))
		const ui =
			/\.[jt]sx$/.test(source.file) &&
			(scope.active.has("ui") ||
				[...scope.explicit.keys()].some((id) => id.startsWith("ui/")))
		if (scope.severity("config/no-aliased-export") !== "off") {
			const owners = new Set(project.config.configObjects ?? ["globalConfig"])
			const exported = new Set(
				source.parsed.module.staticExports.flatMap((s) =>
					s.entries
						.filter((e) => !e.isType && !e.moduleRequest)
						.map((e) => e.localName.name)
				)
			)
			for (const stmt of file.statements) {
				if (!ts.isVariableStatement(stmt)) continue
				for (const decl of stmt.declarationList.declarations) {
					if (
						!ts.isIdentifier(decl.name) ||
						!exported.has(decl.name.text) ||
						!decl.initializer ||
						!ts.isAccessExpression(decl.initializer)
					)
						continue
					let root = decl.initializer.expression
					while (ts.isAccessExpression(root)) root = root.expression
					if (!ts.isIdentifier(root)) continue
					const symbol = await checker.getSymbolAtLocation(root)
					const target =
						symbol &&
						(symbol.flags & SymbolFlags.Alias
							? await checker.getAliasedSymbol(symbol)
							: symbol)
					if (
						!target ||
						!owners.has(target.name) ||
						target.valueDeclaration?.kind !== ts.SyntaxKind.VariableDeclaration
					)
						continue
					const prop = await checker.getSymbolAtLocation(
						ts.isPropertyAccessExpression(decl.initializer)
							? decl.initializer.name
							: decl.initializer.argumentExpression
					)
					if (!prop?.declarations.length) continue
					emit(
						"config/no-aliased-export",
						source.at(decl.name.getStart()),
						`${decl.name.text} aliases ${decl.initializer.getText()}.`
					)
				}
			}
		}
		const assertions =
			scope.severity("typescript/no-double-assertion") !== "off" &&
			/\b(?:any|unknown)\b/.test(source.text)
		const layout =
			scope.severity("architecture/module-layout") !== "off" &&
			/(?:^|\/)modules\//.test(source.file)
		if (!carbon && !ui && !assertions && !layout) return
		const endpoints: ts.CallExpression[] = []
		const computations: ts.FunctionLikeDeclaration[] = []
		const casts: ts.AssertionExpression[] = []
		const hasURL =
			carbon &&
			scope.severity("carbon/no-direct-api-url") !== "off" &&
			/discord(?:app)?\.com\/api/i.test(source.text)
		const candidates: ts.JsxOpeningLikeElement[] = []
		const calls: ts.CallExpression[] = []
		const typed: ts.TypeReferenceNode[] = []
		const requests: ts.CallExpression[] = []
		const constructors: ts.NewExpression[] = []
		const heritage: ts.ExpressionWithTypeArguments[] = []
		visit(file, (node) => {
			if (
				layout &&
				source.file.includes("/premades/") &&
				(ts.isFunctionDeclaration(node) ||
					ts.isFunctionExpression(node) ||
					ts.isArrowFunction(node)) &&
				node.body &&
				(ts.isSourceFile(node.parent) || ts.isVariableDeclaration(node.parent))
			)
				computations.push(node)
			if (assertions && ts.isAssertionExpression(node)) {
				const inner = unwrapped(node.expression)
				if (ts.isAssertionExpression(inner) || ts.isIdentifier(inner)) casts.push(node)
			}
			if (hasURL && ts.isCallExpression(node) && node.arguments.length) {
				const callee = node.expression
				const method = ts.isPropertyAccessExpression(callee)
					? callee.name.getText()
					: ts.isIdentifier(callee)
						? callee.text
						: ""
				if (/^(?:fetch|request|get|post|put|patch|delete)$/i.test(method))
					endpoints.push(node)
			}
			if (
				carbon &&
				ts.isCallExpression(node) &&
				node.arguments.length &&
				messageSink.test(
					ts.isPropertyAccessExpression(node.expression)
						? node.expression.name.getText()
						: ts.isIdentifier(node.expression)
							? node.expression.text
							: ""
				)
			)
				calls.push(node)
			if (
				carbon &&
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				node.expression.name.getText() === "get" &&
				node.arguments.length === 1 &&
				ts.isCallExpression(node.arguments[0]!)
			)
				requests.push(node)
			if ((carbon || layout) && ts.isNewExpression(node)) constructors.push(node)
			if (
				carbon &&
				ts.isClassLikeDeclaration(node) &&
				/\b(?:interactionContextTypes|customId)\b/.test(node.getText())
			) {
				const parent = node.heritageClauses?.find(
					(c) => c.token === ts.SyntaxKind.ExtendsKeyword
				)?.types[0]
				if (parent && ts.isExpressionWithTypeArguments(parent)) heritage.push(parent)
			}
			if (
				(carbon || layout) &&
				ts.isTypeReferenceNode(node) &&
				messageType.test(node.typeName.getText())
			)
				typed.push(node)
			if (ui && ts.isJsxOpeningLikeElement(node) && ts.isIdentifier(node.tagName)) {
				const tag = node.tagName.text
				if (
					primitives.has(tag) ||
					tag === "header" ||
					(/^[A-Z]/.test(tag) &&
						node.attributes.properties.some(
							(p) =>
								ts.isJsxAttribute(p) &&
								p.name.getText() === "className" &&
								p.initializer &&
								ts.isStringLiteral(p.initializer)
						))
				)
					candidates.push(node)
			}
		})
		for (const fn of computations) {
			const result = await (await checker.getSignatureFromDeclaration(fn)).getReturnType()
			const value = await checker.getAwaitedType(result)
			if (!value) continue
			const parts = value.isUnionType() ? await value.getTypes() : [value]
			if (
				parts.some(
					(p) =>
						p.flags &
						(TypeFlags.NumberLike | TypeFlags.BigIntLike | TypeFlags.BooleanLike)
				) &&
				parts.every(
					(p) =>
						p.flags &
						(TypeFlags.NumberLike |
							TypeFlags.BigIntLike |
							TypeFlags.BooleanLike |
							TypeFlags.Nullable)
				)
			)
				source.computations.add(
					ts.isFunctionDeclaration(fn) && fn.name ? fn.name.getStart() : fn.getStart()
				)
		}
		for (const outer of casts) {
			const inner = unwrapped(outer.expression)
			const topType = TypeFlags.Any | TypeFlags.Unknown
			let origin: ts.Expression | undefined
			let site = outer.type
			const local = ts.isIdentifier(inner)
			if (
				ts.isAssertionExpression(inner) &&
				(inner.type.kind === ts.SyntaxKind.UnknownKeyword ||
					inner.type.kind === ts.SyntaxKind.AnyKeyword)
			) {
				origin = inner.expression
				site = inner.type
			} else if (local) {
				// If control flow has narrowed the reference, it is not a widening bridge.
				if (!((await checker.getTypeAtLocation(inner)).flags & topType)) continue
				const symbol = await checker.getSymbolAtLocation(inner)
				const ref = symbol?.valueDeclaration
				if (!ref || ref.kind !== ts.SyntaxKind.VariableDeclaration) continue
				const decl = await ref.resolve()
				if (
					!decl ||
					!ts.isVariableDeclaration(decl) ||
					decl.getSourceFile().fileName !== file.fileName ||
					!decl.initializer ||
					!ts.isIdentifier(decl.name) ||
					!(decl.parent.flags & ts.NodeFlags.Const) ||
					decl.getStart() >= inner.getStart()
				)
					continue
				const init = unwrapped(decl.initializer)
				if (
					ts.isAssertionExpression(init) &&
					(init.type.kind === ts.SyntaxKind.UnknownKeyword ||
						init.type.kind === ts.SyntaxKind.AnyKeyword)
				)
					origin = init.expression
				else if (
					decl.type?.kind === ts.SyntaxKind.UnknownKeyword ||
					decl.type?.kind === ts.SyntaxKind.AnyKeyword
				)
					origin = decl.initializer
			}
			if (!origin) continue
			const actual = await checker.getTypeAtLocation(origin)
			const target = await checker.getTypeFromTypeNode(outer.type)
			const unresolved = actual.isErrorType() || target.isErrorType()
			if (unresolved && gitSnapshot)
				throw new Error(
					`${source.file}:${source.at(site.getStart()).line}: Cannot establish assertion types. Typed Git checks need snapshot-visible declarations.`
				)
			if (local && ((actual.flags | target.flags) & uncertain || unresolved)) continue
			if (
				(actual.flags | target.flags) & (uncertain | TypeFlags.InstantiableNonPrimitive) ||
				unresolved
			) {
				notes.add(
					`${source.file}:${source.at(site.getStart()).line}: cannot establish both types for the double assertion.`
				)
				continue
			}
			if (
				(await checker.isTypeAssignableTo(actual, target)) ||
				(await checker.isTypeAssignableTo(target, actual))
			)
				continue
			const widened = await checker.getBaseTypeOfLiteralType(
				await checker.getWidenedType(actual)
			)
			const from = widened.isUnionType() ? await widened.getTypes() : [widened]
			const to = target.isUnionType() ? await target.getTypes() : [target]
			let overlaps = false
			pairs: for (const a of from)
				for (const b of to) {
					if (
						(a.flags | b.flags) & (uncertain | TypeFlags.InstantiableNonPrimitive) ||
						(await checker.isTypeAssignableTo(a, b)) ||
						(await checker.isTypeAssignableTo(b, a))
					) {
						overlaps = true
						break pairs
					}
				}
			if (!overlaps)
				emit(
					"typescript/no-double-assertion",
					source.at(site.getStart()),
					local
						? "An intermediate const widens a known value before an assertion to an unrelated type."
						: "An intermediate assertion forces an unrelated target type.",
					{
						action: "Narrow the value or validate it against the target contract.",
						related: local ? [source.at(origin.getStart())] : undefined
					}
				)
		}
		for (const call of endpoints) {
			const sig = await checker.getResolvedSignature(call)
			const path = sig.declaration?.path
			if (!path) {
				if (/discord(?:app)?\.com\/api/i.test(call.arguments[0]!.getText()))
					notes.add(
						`${source.file}:${source.at(call.getStart()).line}: unresolved request signature; Discord URL not checked.`
					)
				continue
			}
			const callee = call.expression
			const method = ts.isPropertyAccessExpression(callee)
				? callee.name.getText()
				: callee.getText()
			const fetch =
				method === "fetch" &&
				(/(?:^|\/)lib\.(?:dom|webworker)\.d\.ts$/i.test(path) ||
					/\/node_modules\/(?:@types\/(?:node|bun)|bun-types|@cloudflare\/workers-types|undici-types)\//.test(
						path
					))
			const http =
				/\/node_modules\/(?:axios|undici|node-fetch|got|ky|superagent|@types\/node\/https?\.d\.ts)(?:\/|$)/.test(
					path
				)
			if (fetch) source.httpCalls.add(call.getStart())
			else if (http) {
				// A client package can also export collections, e.g. AxiosHeaders.get.
				const signature = await sig.declaration?.resolve()
				if (!signature || !ts.isSignatureDeclaration(signature)) continue
				const input = signature.parameters[0]?.name?.getText()
				if (
					input &&
					/^(?:url|uri|input|resource|urlOrOptions|urlOrConfig|configOrUrl|strOrOptions|options)$/i.test(
						input
					)
				)
					source.httpCalls.add(call.getStart())
			}
		}
		for (const request of requests) {
			const access = request.expression
			const arg = request.arguments[0]!
			if (
				!ts.isPropertyAccessExpression(access) ||
				!ts.isPropertyAccessExpression(access.expression) ||
				access.expression.name.getText() !== "rest" ||
				!ts.isCallExpression(arg) ||
				!ts.isPropertyAccessExpression(arg.expression)
			)
				continue
			// Raw response validators need wire-format keys, not client model instances.
			let result: ts.Node = request
			while (
				ts.isAwaitExpression(result.parent) ||
				ts.isParenthesizedExpression(result.parent)
			)
				result = result.parent
			const consumer = result.parent
			if (
				ts.isCallExpression(consumer) &&
				ts.isPropertyAccessExpression(consumer.expression) &&
				/^(?:parse|safeParse)(?:Async)?$/.test(consumer.expression.name.getText())
			)
				continue
			const route = arg.expression.name.getText()
			const replacement = routes.get(route)
			if (
				!replacement ||
				arg.arguments.length !==
					(/^(guildMember|guildRole|channelMessage)$/.test(route) ? 2 : 1)
			)
				continue
			const symbol = await checker.getSymbolAtLocation(arg.expression.expression)
			const owner =
				symbol &&
				(symbol.flags & SymbolFlags.Alias ? await checker.getAliasedSymbol(symbol) : symbol)
			if (
				owner?.name !== "Routes" ||
				!owner.valueDeclaration ||
				!(
					/\/node_modules\/discord-api-types\//.test(owner.valueDeclaration.path) ||
					fromDiscord(owner.valueDeclaration.path, true)
				)
			)
				continue
			const receiver = access.expression.expression
			const type = await checker.getTypeAtLocation(receiver)
			const at = source.at(request.getStart())
			if (type.flags & uncertain) {
				notes.add(
					`${source.file}:${at.line}: cannot verify the client for Routes.${route}.`
				)
				continue
			}
			const rest = await type.getProperty("rest")
			const method = await type.getProperty(replacement)
			if (
				!rest?.valueDeclaration ||
				!fromDiscord(rest.valueDeclaration.path, true) ||
				!method?.valueDeclaration ||
				!fromDiscord(method.valueDeclaration.path, true) ||
				method.valueDeclaration.kind !== ts.SyntaxKind.MethodDeclaration
			)
				continue
			emit("carbon/prefer-client-method", at, `Routes.${route} has a client method.`, {
				action: `Compare ${receiver.getText()}.${replacement} with the raw response fields and caching behavior this caller needs.`
			})
		}
		for (const parent of heritage) {
			const type = await checker.getTypeAtLocation(parent)
			const kind = await carbonClass(type)
			if (kind) source.carbonClasses.set(parent.expression.getStart(), kind)
			else if (type.flags & uncertain || type.isErrorType())
				notes.add(
					`${source.file}:${source.at(parent.getStart()).line}: cannot resolve superclass for Carbon field checks.`
				)
		}
		const symbols = await checker.getSymbolAtLocation(
			constructors.map((ctor) => ctor.expression)
		)
		for (const [index, ctor] of constructors.entries()) {
			const symbol = symbols[index]
			if (!symbol) continue
			const target =
				symbol.flags & SymbolFlags.Alias ? await checker.getAliasedSymbol(symbol) : symbol
			const decl = target.valueDeclaration
			if (
				!decl ||
				decl.kind !== ts.SyntaxKind.ClassDeclaration ||
				!fromDiscord(decl.path, true)
			)
				continue
			source.constructors.set(ctor.getStart(), {
				name: target.name,
				identity: `${decl.path}:${decl.index}`
			})
			if (target.name === "Paginator") source.payloads.add(ctor.getStart())
			if (target.name !== "Client") continue
			const registry = ctor.arguments?.[1]
			if (!registry || !ts.isObjectLiteralExpression(registry)) continue
			for (const prop of registry.properties) {
				if (
					!ts.isPropertyAssignment(prop) ||
					!(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ||
					!["commands", "listeners"].includes(prop.name.text) ||
					!ts.isArrayLiteralExpression(prop.initializer)
				)
					continue
				for (const item of prop.initializer.elements) {
					if (!ts.isNewExpression(item)) continue
					const name = ts.isPropertyAccessExpression(item.expression)
						? item.expression.name
						: item.expression
					if (ts.isIdentifier(name)) source.carbonRegistrations.add(name.getStart())
				}
			}
		}
		for (const call of calls) {
			const sig = await checker.getResolvedSignature(call)
			if (!sig.declaration || !fromDiscord(sig.declaration.path)) continue
			if (ts.isPropertyAccessExpression(call.expression)) {
				const method = await checker.getSymbolAtLocation(call.expression.name)
				if (
					!method?.declarations.length ||
					!method.declarations.every((d) => fromDiscord(d.path))
				)
					continue
			}
			const decl = await sig.declaration.resolve()
			if (!decl || !ts.isSignatureDeclaration(decl)) continue
			for (const [i, param] of decl.parameters.entries()) {
				const arg = call.arguments[i]
				if (arg && param.type && messageType.test(param.type.getText()))
					source.payloads.add(arg.getStart())
			}
		}
		for (const node of typed) {
			const symbol = await checker.getSymbolAtLocation(node.typeName)
			const target =
				symbol &&
				(symbol.flags & SymbolFlags.Alias ? await checker.getAliasedSymbol(symbol) : symbol)
			if (!target?.declarations.some((d) => fromDiscord(d.path))) continue
			const type =
				ts.isTypeReferenceNode(node.parent) && node.parent.typeName.getText() === "Promise"
					? node.parent
					: node
			if (
				(ts.isVariableDeclaration(type.parent) ||
					ts.isFunctionLikeDeclaration(type.parent)) &&
				type.parent.type === type
			)
				source.payloads.add(type.getStart())
		}
		const shared = new Set(ws.controls.values())
		for (const node of candidates) {
			const tag = node.tagName.getText(),
				attrs = node.attributes.properties,
				at = source.at(node.getStart())
			if (attrs.some(ts.isJsxSpreadAttribute)) continue
			const kids = children(node)
			if (tag === "header") {
				if (attrs.length || kids.length !== 2 || !ts.isJsxElement(kids[0]!)) continue
				const heading = kids[0].openingElement,
					action = kids[1]!
				const actionTag = ts.isJsxElement(action)
					? action.openingElement.tagName
					: ts.isJsxSelfClosingElement(action)
						? action.tagName
						: undefined
				if (
					!actionTag ||
					!/^(?:Button|button|\w+Actions)$/.test(actionTag.getText()) ||
					!/^h[12]$/.test(heading.tagName.getText()) ||
					heading.attributes.properties.length ||
					children(heading).length !== 1
				)
					continue
				const title = content(children(heading)[0]!)
				if (
					!title ||
					(actionTag.getText() !== "button" &&
						!(await checker.getSymbolAtLocation(actionTag))?.declarations.length)
				)
					continue
				for (const name of ["PageHeader", "SectionHeader"]) {
					const path = ws.components.get(name)
					if (!path || path === source.file) continue
					const c = await resolve(path, name)
					if (!c) {
						notes.add(
							`${path}: cannot verify ${name} props or rendering contract; substitutions skipped.`
						)
						continue
					}
					if (c.root.tagName.getText() !== "header") continue
					const slots = children(c.root)
					if (
						slots.length !== 2 ||
						!ts.isJsxElement(slots[0]!) ||
						slots[0].openingElement.tagName.getText() !== heading.tagName.getText()
					)
						continue
					const titleSlot = children(slots[0].openingElement)
					if (
						titleSlot.length !== 1 ||
						!ts.isJsxExpression(titleSlot[0]!) ||
						!c.direct(titleSlot[0], "title") ||
						!ts.isJsxExpression(slots[1]!)
					)
						continue
					const key = ["action", "actions"].find((k) => c.direct(slots[1]!, k))
					if (
						!key ||
						c.required.some((k) => k !== "title" && k !== key) ||
						!(await compatible(c.props, "title", await valueType(title))) ||
						!(await compatible(c.props, key, await valueType(action)))
					)
						continue
					emit(
						"ui/prefer-shared-layout",
						at,
						`This title and action match ${name} in ${path}.`,
						{ related: [c.at] }
					)
					break
				}
				continue
			}
			const mapped = primitives.get(tag)
			let name = mapped,
				path = mapped && ws.controls.get(mapped)
			let replacement: Awaited<ReturnType<typeof variant>>
			if (mapped) {
				const parent = ts.isJsxOpeningElement(node) ? node.parent.parent : node.parent
				if (
					!path ||
					shared.has(source.file) ||
					(ts.isJsxElement(parent) &&
						parent.openingElement.attributes.properties.some(
							(a) => ts.isJsxAttribute(a) && a.name.getText() === "asChild"
						))
				)
					continue
				const type = attrs.find((a) => ts.isJsxAttribute(a) && a.name.getText() === "type")
				if (
					tag === "input" &&
					type &&
					(!ts.isJsxAttribute(type) ||
						!type.initializer ||
						!ts.isStringLiteral(type.initializer) ||
						/^(?:hidden|file|checkbox|radio|range|color)$/.test(type.initializer.text))
				)
					continue
			} else {
				const imp = source.parsed.module.staticImports.find((i) =>
					i.entries.some((e) => e.localName.value === tag)
				)
				name =
					imp?.entries.find((e) => e.localName.value === tag)?.importName.name ??
					undefined
				path = name && ws.components.get(name)
				if (
					!imp ||
					!path ||
					project.resolveImport(source.file, imp.moduleRequest.value) !== path
				)
					continue
			}
			if (!name || !path || path === source.file) continue
			if (!mapped && !project.imports.get(path)?.has("class-variance-authority")) continue
			const c = await resolve(path, name)
			if (!c) {
				notes.add(
					`${path}: cannot verify ${name} props or rendering contract; substitutions skipped.`
				)
				continue
			}
			if (mapped) {
				if (!(await native(c.root, tag, c.slotDefault))) continue
			} else {
				const cl = attrs.find(
					(a) => ts.isJsxAttribute(a) && a.name.getText() === "className"
				)
				if (
					!cl ||
					!ts.isJsxAttribute(cl) ||
					!cl.initializer ||
					!ts.isStringLiteral(cl.initializer)
				)
					continue
				const local = await checker.getSymbolAtLocation(node.tagName)
				if (
					!local ||
					!(local.flags & SymbolFlags.Alias) ||
					(await checker.getAliasedSymbol(local)).id !== c.target.id
				)
					continue
				replacement = await variant(
					c.root,
					cl.initializer.text.trim().split(/\s+/).join(" "),
					c.direct
				)
				if (
					!replacement ||
					!c.forwards("className") ||
					!(await compatible(c.props, "className", await valueType(cl.initializer))) ||
					attrs.some(
						(a) => ts.isJsxAttribute(a) && a.name.getText() === replacement!.prop
					) ||
					!(await compatible(
						c.props,
						replacement.prop,
						await checker.getStringLiteralType(replacement.name)
					))
				)
					continue
			}
			const supplied = new Set<string>()
			if (replacement) supplied.add(replacement.prop)
			let valid = true
			for (const attr of attrs) {
				if (!ts.isJsxAttribute(attr)) {
					valid = false
					break
				}
				const key = attr.name.getText()
				if (key === "key" || (replacement && key === "className")) continue
				if (mapped && ["asChild", "render", "as", "nativeButton"].includes(key)) {
					valid = false
					break
				}
				if (mapped && /^on[A-Z]/.test(key)) {
					const expected = await checker.getTypeOfPropertyOfType(c.props, key)
					const intrinsic = await checker.getTypeAtLocation(attr.name)
					if (
						!expected ||
						!intrinsic ||
						intrinsic.flags & uncertain ||
						!(await checker.isTypeAssignableTo(intrinsic, expected)) ||
						!(await checker.isTypeAssignableTo(expected, intrinsic))
					) {
						valid = false
						break
					}
				}
				const value = attr.initializer && content(attr.initializer)
				if (
					(mapped && !c.forwards(key)) ||
					!(await compatible(
						c.props,
						key,
						value ? await valueType(value) : await checker.getTrueType()
					))
				) {
					valid = false
					break
				}
				supplied.add(key)
			}
			if (!valid) continue
			if (kids.length) {
				if (mapped && !c.forwards("children")) continue
				const expected = await checker.getTypeOfPropertyOfType(c.props, "children")
				if (!expected) continue
				if (kids.length > 1) {
					const members = expected.isUnionType() ? await expected.getTypes() : [expected]
					let multiple = false
					for (const member of members) {
						const alias = await member.getSymbol()
						if (
							!alias ||
							alias.name !== "Iterable" ||
							!alias.declarations.some((d) =>
								/\/lib\.es\w*\.iterable\.d\.ts$/.test(d.path)
							) ||
							!member.isTypeReference()
						)
							continue
						const [item] = await checker.getTypeArguments(member)
						if (
							item &&
							!(item.flags & uncertain) &&
							(await checker.isTypeAssignableTo(
								await expected.getNonNullableType(),
								item
							))
						)
							multiple = true
					}
					if (!multiple) continue
				}
				for (const child of kids) {
					const val = content(child)
					if (!val || !(await compatible(c.props, "children", await valueType(val)))) {
						valid = false
						break
					}
				}
				supplied.add("children")
			}
			if (!valid || c.required.some((k) => !supplied.has(k))) continue
			if (replacement)
				emit(
					"ui/prefer-variant",
					at,
					`These classes match ${name} ${replacement.prop}="${replacement.name}".`,
					{ related: [project.sourcesByFile.get(path)!.at(replacement.offset)] }
				)
			else
				emit("ui/prefer-shared-control", at, `<${tag}> has a shared ${name} in ${path}.`, {
					related: [c.at],
					action: `Use ${name} and confirm keyboard and focus behavior.`
				})
		}
	}
}
