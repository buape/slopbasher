import {
	Visitor,
	type JSXElement,
	type ArrowFunctionExpression,
	type Function as Fn
} from "oxc-parser"
import type { Project } from "../project/discover.ts"
import type { Emit } from "../check.ts"
import type { Location } from "../project/source.ts"

const nameOf = (node: JSXElement) =>
	node.openingElement.name.type === "JSXIdentifier" ? node.openingElement.name.name : undefined
const attr = (node: JSXElement, key: string) =>
	node.openingElement.attributes.find(
		(a) => a.type === "JSXAttribute" && a.name.type === "JSXIdentifier" && a.name.name === key
	)
const literal = (node: JSXElement, key: string) => {
	const a = attr(node, key)
	if (a?.type !== "JSXAttribute") return
	if (a.value?.type === "Literal") return String(a.value.value)
	if (a.value?.type === "JSXExpressionContainer" && a.value.expression.type === "Literal")
		return String(a.value.expression.value)
}
const iconKey = (svg: JSXElement) => {
	const parts = [svg]
	for (const node of svg.children) {
		if (node.type === "JSXText" && !node.value.trim()) continue
		if (
			node.type !== "JSXElement" ||
			nameOf(node) !== "path" ||
			!literal(node, "d") ||
			node.children.length
		)
			return
		parts.push(node)
	}
	if (parts.length < 2) return
	const key = []
	for (const part of parts) {
		const attrs = new Map<string, string | number | boolean>()
		for (const attr of part.openingElement.attributes) {
			if (
				attr.type !== "JSXAttribute" ||
				attr.name.type !== "JSXIdentifier" ||
				!attr.value ||
				attrs.has(attr.name.name)
			)
				return
			const value =
				attr.value.type === "JSXExpressionContainer" ? attr.value.expression : attr.value
			if (
				value.type !== "Literal" ||
				!(
					typeof value.value === "string" ||
					typeof value.value === "number" ||
					typeof value.value === "boolean"
				)
			)
				return
			attrs.set(attr.name.name, value.value)
		}
		key.push([...attrs].sort(([a], [b]) => a.localeCompare(b)))
	}
	return JSON.stringify(key)
}
const instruction =
	/\b(?:insert (?:title|description|text|headline) here|replace (?:this|me) with|lorem ipsum|as an ai language model|according to (?:the|your) prompt)\b|\[TODO: [^\]]+\]/i

export const reactRules = (project: Project, emit: Emit) => {
	for (const ws of project.workspaces) {
		const shared = new Set(ws.controls.values())
		const icons = new Map<string, { name: string; at: Location }>()
		const sharedNames = new Map<string, string[]>()
		for (const [name, path] of ws.components)
			sharedNames.set(path, [...(sharedNames.get(path) ?? []), name])
		for (const [file, names] of sharedNames) {
			const source = project.sourcesByFile.get(file)
			if (!source) continue
			const implementations = new Map<string, { start: number; end: number }>()
			for (const statement of source.parsed.program.body) {
				const decl =
					statement.type === "ExportNamedDeclaration" ? statement.declaration : statement
				if (decl?.type === "FunctionDeclaration" && decl.id && names.includes(decl.id.name))
					implementations.set(decl.id.name, decl)
				if (decl?.type === "VariableDeclaration")
					for (const { id, init } of decl.declarations)
						if (id.type === "Identifier" && init && names.includes(id.name))
							implementations.set(id.name, init)
			}
			new Visitor({
				JSXElement(node) {
					if (nameOf(node) !== "svg" || !/(?:icon|icons\/)/i.test(file)) return
					const owner = [...implementations].find(
						([, span]) => span.start <= node.start && span.end >= node.end
					)
					const key = iconKey(node)
					if (key && owner) icons.set(key, { name: owner[0], at: source.at(node.start) })
				}
			}).visit(source.parsed.program)
		}
		for (const { file, parsed, at, text } of ws.sources) {
			const scope = project.scope(file)
			if (
				!scope.active.has("react") &&
				!scope.active.has("ui") &&
				![...scope.explicit.keys()].some((key) => /^(react|ui)\//.test(key))
			)
				continue
			const styles = [...(ws.themeFiles.get(file) ?? [])]
			const route =
				/(?:^|\/)(?:page|layout|root|route)\.[jt]sx$/.test(file) ||
				(/(?:^|\/)(?:routes|pages)\//.test(file) &&
					(parsed.module.staticExports.some((group) =>
						group.entries.some(
							(e) => e.exportName.name === "default" || e.exportName.name === "Route"
						)
					) ||
						project.publicFiles.has(file)))
			const instructions = (value: string, start: number) => {
				const match = instruction.exec(value)
				if (match)
					emit(
						"ui/no-instruction-leaks",
						at(start),
						`Visible UI contains placeholder or prompt text: “${match[0]}”.`
					)
			}
			const analyze = (name: string, fn: Fn | ArrowFunctionExpression) => {
				const body = fn.body
				if (!body) return
				const result =
					body.type === "BlockStatement"
						? body.body.length === 1 && body.body[0]?.type === "ReturnStatement"
							? body.body[0].argument
							: null
						: body
				const value =
					result?.type === "ParenthesizedExpression" ? result.expression : result
				if (
					/^use[A-Z]/.test(name) &&
					value?.type === "CallExpression" &&
					value.callee.type === "Identifier" &&
					/^use[A-Z]/.test(value.callee.name) &&
					value.callee.name !== name &&
					value.arguments.length === fn.params.length &&
					value.arguments.every((a, i) => {
						const p = fn.params[i]
						return (
							a.type === "Identifier" && p?.type === "Identifier" && a.name === p.name
						)
					}) &&
					!value.typeArguments &&
					!fn.returnType
				)
					emit(
						"react/no-pass-through-hook",
						at(fn.start),
						`${name} only calls ${value.callee.name}.`,
						{ action: `Use ${value.callee.name} directly if no boundary is needed.` }
					)
				if (!/^[A-Z]/.test(name) || !value || value.type !== "JSXElement") return
				const child = nameOf(value)
				if (!child) return
				const params = fn.params[0]
				const attrs = value.openingElement.attributes
				if (
					!route &&
					!project.routeContracts.has(`${file}:${name}`) &&
					!(
						project.routeContracts.has(`${file}:default`) &&
						parsed.module.staticExports.some((group) =>
							group.entries.some(
								(e) => e.exportName.kind === "Default" && e.localName.name === name
							)
						)
					) &&
					!shared.has(file) &&
					((!fn.params.length && !attrs.length) ||
						(params?.type === "Identifier" &&
							fn.params.length === 1 &&
							attrs.length === 1 &&
							attrs[0]?.type === "JSXSpreadAttribute" &&
							attrs[0].argument.type === "Identifier" &&
							attrs[0].argument.name === params.name)) &&
					child !== name &&
					value.children.length === 0 &&
					/^[A-Z]/.test(child)
				)
					emit(
						"react/no-pass-through-component",
						at(fn.start),
						`${name} only renders ${child}${params ? " with unchanged props" : ""}.`,
						{ action: `Consider rendering ${child} directly.` }
					)
			}
			const stack: JSXElement[] = []
			new Visitor({
				VariableDeclarator(node) {
					if (
						node.id.type === "Identifier" &&
						node.init &&
						(node.init.type === "ArrowFunctionExpression" ||
							node.init.type === "FunctionExpression")
					)
						analyze(node.id.name, node.init)
				},
				FunctionDeclaration(node) {
					if (node.id) analyze(node.id.name, node)
				},
				JSXText(node) {
					instructions(node.value, node.start)
				},
				JSXExpressionContainer(node) {
					if (
						stack.at(-1)?.children.includes(node) &&
						node.expression.type === "Literal" &&
						typeof node.expression.value === "string"
					)
						instructions(node.expression.value, node.start)
				},
				JSXElement(node) {
					const parent = stack.at(-1)
					const root = !parent
					stack.push(node)
					const tag = nameOf(node)
					if (!tag) return
					if (tag === "svg") {
						const key = iconKey(node),
							match = key && icons.get(key)
						if (match && match.at.file !== file)
							emit(
								"ui/prefer-icon-asset",
								at(node.start),
								`SVG attributes and paths match ${match.name}.`,
								{ related: [match.at] }
							)
					}
					const classes = literal(node, "className")
					if (classes) {
						if (
							root &&
							!["ul", "ol", "li"].includes(tag) &&
							shared.has(file) &&
							/(?:^|\s)(?:\w+:)*-?m[trblxyse]?-(?:\d|\[)/.test(classes)
						)
							emit(
								"ui/no-external-spacing",
								at(node.start),
								"Shared component root sets an outer margin."
							)
					}
					for (const a of node.openingElement.attributes) {
						if (
							a.type !== "JSXAttribute" ||
							a.name.type !== "JSXIdentifier" ||
							!a.value
						)
							continue
						const key = a.name.name
						if (["placeholder", "title", "aria-label", "alt"].includes(key))
							instructions(literal(node, key) ?? "", a.value.start)
						if (
							!["style", "className", "color", "fill", "stroke"].includes(key) ||
							(key === "className" && !scope.active.has("tailwind")) ||
							stack.some((item) => nameOf(item) === "svg") ||
							(a.value.type === "JSXExpressionContainer" &&
								a.value.expression.type === "ObjectExpression" &&
								a.value.expression.properties.some(
									(p) => p.type !== "Property" || p.value.type !== "Literal"
								)) ||
							(a.value.type === "JSXExpressionContainer" &&
								a.value.expression.type !== "ObjectExpression")
						)
							continue
						for (const match of text
							.slice(a.value.start, a.value.end)
							.matchAll(/#[\da-f]{3,8}\b|(?:oklch|rgb|hsl)a?\([^()]*\)/gi)) {
							const tokens = new Map<string, Location>()
							for (const sheet of styles)
								for (const [name, { value, line, column }] of ws.tokens.get(
									sheet
								) ?? [])
									if (
										value === match[0].toLowerCase() &&
										styles.every(
											(path) =>
												(ws.styleValues.get(path)?.get(name) ?? value) ===
												value
										)
									)
										tokens.set(name, { file: sheet, line, column })
							if (tokens.size)
								emit(
									"ui/prefer-design-token",
									at(a.value.start + match.index),
									`${match[0]} matches ${[...tokens.keys()].map((name) => `var(${name})`).join(" or ")}.`,
									{ related: [...tokens.values()] }
								)
						}
					}
				},
				"JSXElement:exit"() {
					stack.pop()
				}
			}).visit(parsed.program)
		}
	}
}
