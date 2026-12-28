import { basename, dirname, join } from "node:path"
import {
	Visitor,
	type Expression,
	type PropertyKey,
	type ArrowFunctionExpression,
	type Function as Fn
} from "oxc-parser"
import { messageBuilders } from "../project/contracts.ts"
import type { Emit } from "../check.ts"
import type { Project } from "../project/discover.ts"
import type { Binding } from "../project/references.ts"
import type { Location } from "../project/source.ts"

export const propertyName = (key: PropertyKey) =>
	key.type === "Identifier"
		? key.name
		: key.type === "Literal" && typeof key.value === "string"
			? key.value
			: undefined
const moduleOf = (file: string) => /^(.*?\bmodules\/([^/]+))\//.exec(file)?.[1]
const listKey = (expr: Expression) => {
	if (expr.type === "TSAsExpression" || expr.type === "TSSatisfiesExpression")
		expr = expr.expression
	if (
		expr.type === "ArrayExpression" &&
		expr.elements.length >= 2 &&
		expr.elements.every((item) => item?.type === "Literal" && typeof item.value === "string")
	)
		return JSON.stringify(
			expr.elements.map((item) => (item?.type === "Literal" ? item.value : null)).sort()
		)
	if (expr.type === "ObjectExpression" && expr.properties.length >= 2) {
		const keys = expr.properties.map((p) =>
			p.type === "Property" && !p.computed ? propertyName(p.key) : undefined
		)
		if (keys.every(Boolean)) return JSON.stringify(keys.sort())
	}
}

export const architectureRules = (
	project: Project,
	emit: Emit,
	bindings: Binding[],
	notes: Set<string>,
	localOnly = false
) => {
	const configNames = new Set(project.config.configObjects ?? ["globalConfig"])
	const registryNames = new Set(project.config.registries ?? [])
	// Match syntax to the reference locations of the exact declaration, including
	// aliases and barrel imports. An unclassified use can expose the entire object.
	const configs = bindings.filter(
		(b) =>
			configNames.has(b.name) &&
			!b.public &&
			project.scope(b.file).severity("config/prefer-module-local") !== "off"
	)
	const access = new Map<string, string[]>()
	const location = (at: Location) => `${at.file}:${at.line}:${at.column}`
	for (const ws of project.workspaces) {
		const registries = new Map<string, { name: string; at: Location }>()
		const lists: { key: string; at: Location }[] = []
		for (const source of ws.sources) {
			const { parsed, at, file } = source
			const scope = project.scope(file)
			const mod = moduleOf(file)
			const name = basename(file)
			const exports = new Set(
				parsed.module.staticExports.flatMap((d) =>
					d.entries
						.filter((e) => !e.moduleRequest && !e.isType)
						.map((e) => e.localName.name)
				)
			)
			if (
				mod &&
				project.all.has(join(mod, "index.ts")) &&
				dirname(file) === mod &&
				!/^(index|config)\.[cm]?[jt]sx?$/.test(name)
			)
				emit("architecture/module-layout", { file }, `${name} is at the root of ${mod}.`)
			for (const item of parsed.module.staticImports) {
				const target = project.resolveImport(file, item.moduleRequest.value)
				const other = target && moduleOf(target)
				if (
					!mod ||
					!other ||
					other === mod ||
					!target ||
					!project.all.has(join(other, "index.ts")) ||
					!target
						.slice(other.length)
						.match(/^\/(?:functions|private|internal|events|commands|premades)\//)
				)
					continue
				emit(
					"architecture/module-boundaries",
					at(item.moduleRequest.start),
					`${mod} imports private implementation ${target}.`,
					{
						action: `Use the public entry at ${other}/index.ts.`,
						related: [{ file: target, line: 1, column: 1 }]
					}
				)
			}
			const folder =
				mod && dirname(file) !== mod && project.all.has(join(mod, "index.ts"))
					? file.slice(mod.length + 1).split("/")[0]
					: undefined
			const placement = (fn: Fn | ArrowFunctionExpression | Expression, label: string) => {
				if (!folder || scope.severity("architecture/module-layout") === "off") return
				const callable =
					fn.type === "ArrowFunctionExpression" ||
					fn.type === "FunctionDeclaration" ||
					fn.type === "FunctionExpression"
				if (callable && !fn.body) return
				const output = !callable
					? [fn]
					: fn.body?.type === "BlockStatement"
						? fn.body.body.flatMap((s) =>
								s.type === "ReturnStatement" && s.argument ? [s.argument] : []
							)
						: [fn.body!]
				const shape = (expr: Expression): boolean => {
					if (
						expr.type === "ParenthesizedExpression" ||
						expr.type === "TSAsExpression" ||
						expr.type === "TSSatisfiesExpression"
					)
						return shape(expr.expression)
					if (expr.type === "ConditionalExpression")
						return shape(expr.consequent) && shape(expr.alternate)
					if (expr.type === "NewExpression")
						return messageBuilders.has(source.constructors.get(expr.start)?.name ?? "")
					if (expr.type === "ArrayExpression")
						return expr.elements.some(
							(e) => e && e.type !== "SpreadElement" && shape(e)
						)
					if (expr.type !== "ObjectExpression") return false
					const fields = new Map(
						expr.properties.flatMap((p) =>
							p.type === "Property" && !p.computed
								? [[propertyName(p.key), p.value] as const]
								: []
						)
					)
					if (
						fields.has("allowedMentions") &&
						["content", "components", "embeds", "attachments", "files"].some((key) =>
							fields.has(key)
						)
					)
						return true
					return ["components", "embeds"].some((key) => {
						const value = fields.get(key)
						return value && shape(value)
					})
				}
				const message =
					(callable &&
						fn.returnType &&
						source.payloads.has(fn.returnType.typeAnnotation.start)) ||
					output.some(shape)
				if (message && folder !== "premades") {
					emit(
						"architecture/module-layout",
						at(fn.start),
						`${label} constructs a message outside premades/.`,
						{
							action: `Put the message builder in ${mod}/premades/ and keep the handler at its entry point.`
						}
					)
					return
				}
				if (
					!callable ||
					message ||
					[
						"functions",
						"commands",
						"events",
						"listeners",
						"modals",
						"components",
						"handlers"
					].includes(folder)
				)
					return
				// A premade can use formatting helpers or return another builder.
				// Only classify standalone computation there when its result is clear.
				if (
					folder === "premades" &&
					!source.computations.has(fn.start) &&
					!(
						fn.type === "FunctionDeclaration" &&
						fn.id &&
						source.computations.has(fn.id.start)
					)
				)
					return
				emit(
					"architecture/module-layout",
					at(fn.start),
					`${label} defines module logic outside functions/.`,
					{ action: `Move reusable logic to ${mod}/functions/.` }
				)
			}
			const callables = new Set<string>()
			for (const statement of parsed.program.body) {
				const decl =
					statement.type === "ExportNamedDeclaration" ||
					statement.type === "ExportDefaultDeclaration"
						? statement.declaration
						: statement
				if (!decl) continue
				if (
					decl.type === "FunctionDeclaration" &&
					(statement.type === "ExportDefaultDeclaration" ||
						(decl.id && exports.has(decl.id.name)))
				)
					placement(decl, decl.id?.name ?? name)
				if (decl.type === "ArrowFunctionExpression" || decl.type === "FunctionExpression")
					placement(decl, name)
				if (decl.type === "FunctionDeclaration" || decl.type === "ClassDeclaration") {
					if (statement.type === "ExportDefaultDeclaration") callables.add("default")
					else if (decl.id && exports.has(decl.id.name)) callables.add(decl.id.name)
				}
				if (decl.type !== "VariableDeclaration") continue
				for (const { id, init } of decl.declarations) {
					if (id.type !== "Identifier" || !init) continue
					const exported = exports.has(id.name)
					if (exported && folder) placement(init, id.name)
					if (
						exported &&
						[
							"ArrowFunctionExpression",
							"FunctionExpression",
							"ClassExpression"
						].includes(init.type)
					)
						callables.add(id.name)
					if (registryNames.has(id.name) || (exported && /Registry$/.test(id.name))) {
						const key = listKey(init)
						if (key) registries.set(key, { name: id.name, at: at(id.start) })
					}
				}
			}
			if (callables.size > scope.maxExports && !/^(index|config)\./.test(name))
				emit(
					"architecture/max-exports",
					at(0),
					`${callables.size} callable exports exceed the configured maximum of ${scope.maxExports}.`
				)
			if (
				localOnly ||
				(!configs.length &&
					!ws.reasons.has("modules") &&
					!scope.active.has("modules") &&
					!registryNames.size &&
					!project.config.overrides?.length &&
					scope.severity("architecture/no-duplicated-registry") === "off")
			)
				continue
			new Visitor({
				VariableDeclarator(node) {
					if (!configs.length || node.id.type !== "ObjectPattern" || !node.init) return
					const names: string[] = []
					for (const p of node.id.properties) {
						if (p.type !== "Property" || (p.computed && p.key.type !== "Literal"))
							return
						const key = propertyName(p.key)
						if (!key) return
						names.push(key)
					}
					access.set(location(at(node.init.start)), names)
				},
				ArrayExpression(node) {
					const key = listKey(node)
					if (key) lists.push({ key, at: at(node.start) })
				},
				MemberExpression(node) {
					if (!configs.length || (node.computed && node.property.type !== "Literal"))
						return
					const key = propertyName(node.property)
					if (!key) return
					if (node.object.type === "Identifier")
						access.set(location(at(node.object.start)), [key])
					if (node.object.type === "MemberExpression" && !node.object.computed)
						access.set(location(at(node.object.property.start)), [key])
				}
			}).visit(parsed.program)
		}
		for (const { key, at } of lists) {
			const registry = registries.get(key)
			if (registry && registry.at.file !== at.file)
				emit(
					"architecture/no-duplicated-registry",
					at,
					`This list repeats ${registry.name} in ${registry.at.file}.`,
					{ related: [registry.at] }
				)
		}
	}
	for (const binding of configs) {
		const source = project.sourcesByFile.get(binding.file)!
		const owners = new Map<string, Location[]>()
		let uncertain = binding.uncertain.length > 0
		for (const use of binding.uses) {
			const keys = access.get(location(use))
			if (!keys) {
				uncertain = true
				break
			}
			for (const key of keys) {
				const refs = owners.get(key) ?? []
				refs.push(use)
				owners.set(key, refs)
			}
		}
		for (const stmt of source.parsed.program.body) {
			const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt
			if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") continue
			const item = decl.declarations.find((d) => d.id.start === binding.offset)
			if (!item?.init) continue
			let value = item.init
			while (value.type === "TSAsExpression" || value.type === "TSSatisfiesExpression")
				value = value.expression
			if (
				value.type !== "ObjectExpression" ||
				value.properties.some((p) => p.type !== "Property" || p.computed)
			)
				continue
			if (uncertain) {
				notes.add(
					`${binding.file}:${binding.line}: ${binding.name} has a whole-object or unverified use; module ownership is uncertain.`
				)
				continue
			}
			for (const prop of value.properties) {
				if (prop.type !== "Property") continue
				const name = propertyName(prop.key)
				if (!name) continue
				const references = owners.get(name)
				if (!references?.length) continue
				const mod = moduleOf(references[0]!.file)
				if (
					!mod ||
					references.some((r) => moduleOf(r.file) !== mod) ||
					!project.all.has(join(mod, "index.ts"))
				)
					continue
				const key = `${binding.name}.${name}`
				emit(
					"config/prefer-module-local",
					source.at(prop.key.start),
					`${key} is referenced only by ${mod}.`,
					{
						related: references,
						action: `Consider moving ${key} to ${mod}/config.ts.`
					}
				)
			}
		}
	}
}
