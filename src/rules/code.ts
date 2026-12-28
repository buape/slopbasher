import { dirname, relative, resolve } from "node:path"
import { Visitor, type ArrowFunctionExpression, type Function as Fn } from "oxc-parser"
import type { Project } from "../project/discover.ts"
import type { Binding } from "../project/references.ts"
import type { Emit } from "../check.ts"
import type { Source } from "../project/source.ts"

export const codeRules = (
	project: Project,
	source: Source,
	bindings: Map<number, Binding>,
	entry: boolean,
	emit: Emit
) => {
	const { file, parsed, text, at } = source
	const ws = project.owner(file)
	const exported = new Set(
		parsed.module.staticExports.flatMap((e) => e.entries.map((e) => e.localName.name))
	)
	const publicFile = entry || /(?:^|\/)index\.[cm]?[jt]sx?$/.test(file)
	const route = /(?:^|\/)(?:routes|pages)\/|(?:^|\/)(?:layout|page|route|root)\.[jt]sx$/.test(
		file
	)
	const tsconfig = project.configFor(file)
	const aliases = tsconfig?.config.compilerOptions?.paths
	if (aliases && tsconfig)
		for (const item of parsed.module.staticImports) {
			const { value, start, end } = item.moduleRequest
			if (!value.startsWith("../")) continue
			const target = project.resolveImport(file, value)
			if (!target || project.owner(target) !== ws) continue
			for (const [alias, paths] of Object.entries(aliases)) {
				if (!alias.endsWith("/*") || paths.length !== 1 || !paths[0]!.endsWith("/*"))
					continue
				const matches = project.aliasPaths(file, alias)
				if (matches.length !== 1 || !matches[0]?.endsWith("/*")) continue
				const base = dirname(matches[0])
				const suffix = relative(base, resolve(project.root, dirname(file), value))
				if (!suffix || suffix.startsWith("..")) continue
				const after = alias.slice(0, -1) + suffix
				if (
					project.resolveImport(file, after) !== target ||
					[...ws.aliasConflicts].some(
						(pattern) =>
							after === pattern ||
							after.startsWith(pattern.endsWith("/") ? pattern : pattern + "/")
					)
				)
					continue
				const inUse = parsed.module.staticImports.some(
					(i) =>
						i.moduleRequest.value.startsWith(alias.slice(0, -1)) &&
						i.entries.some((e) => !e.isType) &&
						!!project.resolveImport(file, i.moduleRequest.value)
				)
				const safe =
					item.entries.length > 0 &&
					(inUse || item.entries.every((e) => e.isType)) &&
					!publicFile &&
					!ws.aliasConflicts.has(alias.slice(0, -2)) &&
					!project.routeContracts.has(`${file}:default`) &&
					!alias.startsWith(".")
				const raw = text.slice(start, end)
				const edit =
					safe &&
					raw.slice(1, -1) === value &&
					!/["'\\]/.test(after) &&
					!/\.[cm]?js$/.test(value)
						? { start: start + 1, end: end - 1, before: value, after }
						: undefined
				emit(
					"imports/prefer-project-alias",
					at(start),
					`${value} and ${after} resolve to ${target}.`,
					{ action: `Import from ${after}.`, edit }
				)
				break
			}
		}
	if (
		!publicFile &&
		parsed.program.body.length &&
		parsed.program.body.every(
			(stmt) =>
				(stmt.type === "ExportNamedDeclaration" && stmt.source) ||
				stmt.type === "ExportAllDeclaration"
		) &&
		!parsed.comments.some((c) => /@public|package entry|public api/i.test(c.value))
	) {
		emit(
			"imports/no-redundant-reexport",
			at(parsed.program.body[0]!.start),
			"This internal module only forwards other modules."
		)
	}
	const signatures = new Set<string>()
	const methods = new Set<number>()
	const constructors = new Set<string>()
	const functions: Fn[] = []
	const simple = (id: number, name: string, fn: ArrowFunctionExpression | Fn) => {
		const body = fn.body
		if (
			!body ||
			fn.generator ||
			fn.async ||
			fn.returnType ||
			fn.typeParameters ||
			fn.params.some((p) => p.type !== "Identifier")
		)
			return
		const expression =
			body.type === "BlockStatement"
				? body.body.length === 1 && body.body[0]?.type === "ReturnStatement"
					? body.body[0].argument
					: null
				: body
		if (
			!expression ||
			publicFile ||
			bindings.get(id)?.public ||
			/^(?:use[A-Z]|[A-Z])/.test(name)
		)
			return
		const params = fn.params.map((p) => (p.type === "Identifier" ? p.name : ""))
		const pass =
			expression.type === "CallExpression" &&
			!expression.optional &&
			!expression.typeArguments &&
			expression.callee.type === "Identifier" &&
			expression.callee.name !== name &&
			expression.arguments.length === params.length &&
			expression.arguments.every((a, i) => a.type === "Identifier" && a.name === params[i])
		const getter =
			expression.type === "MemberExpression" &&
			!expression.optional &&
			!expression.computed &&
			params.length === 1 &&
			expression.object.type === "Identifier" &&
			expression.object.name === params[0]
		if (pass || getter) {
			emit(
				"core/no-pass-through-wrapper",
				at(id),
				`${name} only returns ${text.slice(expression.start, expression.end)}.`,
				{
					action: "Consider using the underlying operation directly if the wrapper has no separate contract."
				}
			)
			return
		}
		const binding = bindings.get(id)
		if (
			!binding ||
			binding.exported ||
			binding.public ||
			binding.uses.length < 1 ||
			binding.uses.length > 2 ||
			expression.end - expression.start > 75
		)
			return
		if (
			![
				"BinaryExpression",
				"UnaryExpression",
				"LogicalExpression",
				"TemplateLiteral"
			].includes(expression.type)
		)
			return
		if (
			binding.uses.some((use) => use.line >= at(fn.start).line && use.line <= at(fn.end).line)
		)
			return
		emit(
			"core/no-low-use-helper",
			binding,
			`${name} is a short private expression with ${binding.uses.length} reference(s).`,
			{
				related: binding.uses,
				action: "Consider inlining only if the name adds no domain meaning."
			}
		)
	}
	const singleType = (offset: number, end: number, name: string) => {
		const binding = bindings.get(offset)
		if (
			!binding ||
			binding.exported ||
			binding.public ||
			binding.uses.length !== 1 ||
			end - offset > 140
		)
			return
		if (binding.uses[0]!.line <= at(end).line && binding.uses[0]!.line >= binding.line) return
		emit(
			"typescript/no-single-use-type",
			binding,
			`${name} names a simple private shape used once.`,
			{
				symbol: name,
				related: binding.uses,
				action: "Use an inferred or inline type if the name carries no additional meaning."
			}
		)
	}
	new Visitor({
		TSDeclareFunction(node) {
			if (node.id) signatures.add(node.id.name)
		},
		MethodDefinition(node) {
			methods.add(node.value.start)
		},
		Property(node) {
			if (
				"method" in node &&
				(node.method || node.kind === "get" || node.kind === "set") &&
				"value" in node
			)
				methods.add(node.value.start)
		},
		NewExpression(node) {
			if (node.callee.type === "Identifier") constructors.add(node.callee.name)
		},
		FunctionDeclaration(node) {
			functions.push(node)
			if (node.id) simple(node.id.start, node.id.name, node)
		},
		FunctionExpression(node) {
			if (!methods.has(node.start)) functions.push(node)
		},
		VariableDeclarator(node) {
			if (node.id.type !== "Identifier" || !node.init) return
			const { name, start, typeAnnotation } = node.id
			if (
				node.init.type === "Identifier" &&
				!typeAnnotation &&
				node.init.name !== name &&
				node.init.name !== "undefined" &&
				!bindings.get(start)?.public &&
				/^\s*(?:export\s+)?const\s*$/.test(
					text.slice(text.lastIndexOf("\n", start - 1) + 1, start)
				)
			) {
				emit(
					"core/no-redundant-alias",
					at(start),
					`${name} only aliases ${node.init.name}.`,
					{
						action: `Use ${node.init.name} directly unless this is an intentional contract.`
					}
				)
			}
			if (
				node.init.type === "ArrowFunctionExpression" ||
				node.init.type === "FunctionExpression"
			)
				simple(start, name, node.init)
		},
		TSTypeAliasDeclaration(node) {
			if (
				!node.declare &&
				!node.typeParameters &&
				(node.typeAnnotation.type !== "TSTypeLiteral" ||
					node.typeAnnotation.members.length <= 3)
			)
				singleType(node.id.start, node.end, node.id.name)
		},
		TSInterfaceDeclaration(node) {
			if (
				!node.declare &&
				!node.typeParameters &&
				!node.extends.length &&
				node.body.body.length <= 3
			)
				singleType(node.id.start, node.end, node.id.name)
		},
		CallExpression(node) {
			const callee = node.callee
			if (
				callee.type !== "MemberExpression" ||
				callee.computed ||
				callee.property.name !== "catch"
			)
				return
			const handler = node.arguments[0]
			if (
				!handler ||
				!(
					handler.type === "ArrowFunctionExpression" ||
					handler.type === "FunctionExpression"
				) ||
				!handler.body
			)
				return
			const body = handler.body
			const expr =
				body.type === "BlockStatement" &&
				body.body.length === 1 &&
				body.body[0]?.type === "ReturnStatement"
					? body.body[0].argument
					: body
			if (
				(!ws.callbacksLinted &&
					body.type === "BlockStatement" &&
					!body.body.length &&
					!parsed.comments.some((c) => c.start > body.start && c.end < body.end)) ||
				!expr ||
				(expr.type === "Identifier" && expr.name === "undefined") ||
				(expr.type === "UnaryExpression" &&
					expr.operator === "void" &&
					expr.argument.type === "Literal")
			)
				emit(
					"core/no-swallowed-error",
					at(handler.start),
					"Promise rejection is discarded without recovery."
				)
		}
	}).visit(parsed.program)
	for (const fn of functions) {
		if (
			!fn.body ||
			(fn.type === "FunctionDeclaration" && ws.declarationsLinted) ||
			fn.generator ||
			fn.declare ||
			fn.params.some((p) => p.type === "Identifier" && p.name === "this")
		)
			continue
		if (
			fn.id &&
			(signatures.has(fn.id.name) ||
				constructors.has(fn.id.name) ||
				project.routeContracts.has(`${file}:${fn.id.name}`) ||
				(route && exported.has(fn.id.name)))
		)
			continue
		if (
			!/^(?:async\s+)?function\b/.test(text.slice(fn.start, fn.body.start)) ||
			/\b(?:arguments|this|super)\b|new\.target/.test(text.slice(fn.body.start, fn.body.end))
		)
			continue
		if (
			fn.id &&
			bindings
				.get(fn.id.start)
				?.uses.some((use) => use.file === file && use.line < at(fn.start).line)
		)
			continue
		emit(
			"core/arrow-functions",
			at(fn.start),
			`Use an arrow function for ${fn.id?.name ?? "this function expression"}.`,
			{ action: "Check hoisting and function context before converting." }
		)
	}
}
