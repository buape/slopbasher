import {
	Visitor,
	type Expression,
	type ObjectExpression,
	type Class,
	type Function as Fn,
	type ArrowFunctionExpression
} from "oxc-parser"
import { messageSink, messageBuilders as builders } from "../project/contracts.ts"
import type { Emit } from "../check.ts"
import type { Project } from "../project/discover.ts"
import type { Binding } from "../project/references.ts"
import type { Location } from "../project/source.ts"
import { propertyName } from "./architecture.ts"

const messageKeys = new Set([
	"content",
	"components",
	"embeds",
	"attachments",
	"files",
	"allowedMentions"
])
const premade = /(?:^|\/)(?:premades|premadeMessages)\//
const catalog = /(?:^|\/)message-catalog\.[cm]?[jt]s$/
const display = (node: Expression) =>
	node.type === "Literal" && typeof node.value === "string"
		? node.value
		: node.type === "TemplateLiteral"
			? node.quasis.map((q) => q.value.raw).join("${…}")
			: undefined
const method = (node: Expression) =>
	node.type === "MemberExpression" && !node.computed
		? node.property.name
		: node.type === "Identifier"
			? node.name
			: undefined

export const carbonRules = (
	project: Project,
	emit: Emit,
	notes: Set<string>,
	bindings: Binding[]
) => {
	for (const ws of project.workspaces) {
		const layouts = new Map<string, { builder: Binding; registration: Location }>()
		const registrations = new Map<string, Location>()
		const keyOf = (at: Location) => `${at.file}:${at.line}:${at.column}`
		// A directory name is not a registration. Require a resolved call in
		// the catalog's payload list, not just an import or a source label.
		for (const s of ws.sources) {
			if (!catalog.test(s.file) || !bindings.length || project.scope(s.file).ignored) continue
			new Visitor({
				ObjectExpression(obj) {
					for (const p of obj.properties) {
						if (
							p.type !== "Property" ||
							p.computed ||
							propertyName(p.key) !== "payloads" ||
							p.value.type !== "ArrayExpression"
						)
							continue
						for (const call of p.value.elements) {
							if (
								call?.type !== "CallExpression" ||
								call.arguments.length ||
								call.callee.type !== "Identifier"
							)
								continue
							const at = s.at(call.callee.start)
							registrations.set(keyOf(at), at)
						}
					}
				}
			}).visit(s.parsed.program)
		}
		const registered = new Map<string, { builder: Binding; registration: Location }>()
		for (const builder of bindings) {
			if (
				!builder.exported ||
				!premade.test(builder.file) ||
				project.owner(builder.file) !== ws
			)
				continue
			const registration = builder.uses
				.map((at) => registrations.get(keyOf(at)))
				.find(Boolean)
			if (registration) registered.set(keyOf(builder), { builder, registration })
		}
		const uses: { shape: string; at: Location }[] = []
		for (const source of ws.sources) {
			const { file, parsed, text, at } = source
			const scope = project.scope(file)
			if (
				!scope.active.has("carbon") &&
				![...scope.explicit.keys()].some((key) => key.startsWith("carbon/"))
			)
				continue
			const slice = (node: { start: number; end: number }) => text.slice(node.start, node.end)
			const vars = new Map<string, Expression | null>()
			const params = new Set<string>()
			const parameters = (fn: Fn | ArrowFunctionExpression) => {
				for (const param of fn.params)
					if (param.type === "Identifier") params.add(param.name)
			}
			// Repeated names and reassignment make file-wide lookup ambiguous.
			new Visitor({
				FunctionDeclaration: parameters,
				FunctionExpression: parameters,
				ArrowFunctionExpression: parameters,
				VariableDeclaration(node) {
					for (const { id, init } of node.declarations)
						if (id.type === "Identifier")
							vars.set(
								id.name,
								node.kind === "const" && !vars.has(id.name) ? init : null
							)
				},
				AssignmentExpression(node) {
					if (node.left.type === "Identifier") vars.set(node.left.name, null)
					if (
						node.left.type === "MemberExpression" &&
						node.left.object.type === "Identifier"
					)
						vars.set(node.left.object.name, null)
				}
			}).visit(parsed.program)
			const resolve = (value: Expression, seen = new Set<string>()): Expression => {
				if (
					value.type === "TSAsExpression" ||
					value.type === "TSSatisfiesExpression" ||
					value.type === "ParenthesizedExpression" ||
					value.type === "TSNonNullExpression"
				)
					return resolve(value.expression, seen)
				if (value.type !== "Identifier" || seen.has(value.name)) return value
				seen.add(value.name)
				const target = vars.get(value.name)
				return target && !params.has(value.name) ? resolve(target, seen) : value
			}
			const fields = (
				object: ObjectExpression,
				seen = new Set<ObjectExpression>()
			): { values: Map<string, Expression>; unknown: boolean } => {
				const values = new Map<string, Expression>()
				if (seen.has(object)) return { values, unknown: true }
				seen.add(object)
				let unknown = false
				for (const part of object.properties) {
					if (part.type === "SpreadElement") {
						const spread = resolve(part.argument)
						if (spread.type !== "ObjectExpression") {
							unknown = true
							continue
						}
						const nested = fields(spread, seen)
						unknown ||= nested.unknown
						for (const [key, value] of nested.values) values.set(key, value)
					} else {
						const key = propertyName(part.key)
						if (!key || (part.computed && part.key.type !== "Literal")) {
							unknown = true
							continue
						}
						if (!part.method) values.set(key, resolve(part.value))
					}
				}
				return { values, unknown }
			}
			const checkId = (value: Expression) => {
				const raw = display(resolve(value))
				if (!raw || !raw.includes(":")) return
				const params = raw.slice(raw.indexOf(":") + 1).split(";")
				const positional = classes.at(-1)?.positional
				if (!positional && params.includes("${…}"))
					notes.add(
						`${file}:${at(value.start).line}: custom ID has a computed parameter; verify key=value at runtime.`
					)
				if (
					params.some(
						(x) =>
							x &&
							(x !== "${…}" || positional) &&
							(!x.includes("=") || !x.split("=")[0]?.trim())
					)
				)
					emit(
						"carbon/custom-id-params",
						at(value.start),
						positional && params.includes("${…}")
							? "Custom ID uses a positional field read with split instead of a named parameter."
							: "Custom ID has a parameter without a key.",
						{
							action: "Use key:field=value, separating additional fields with semicolons."
						}
					)
			}
			const malformed = (value: Expression) => {
				const resolved = resolve(value)
				if (resolved.type !== "Literal" && resolved.type !== "TemplateLiteral") return false
				const raw = slice(resolved).slice(1, -1)
				return /(?:<@&#|\\+<@)/.test(raw.replace(/\\?`[^`\n]*?\\?`/g, ""))
			}
			const factories = new Map<number, { builder: Binding; registration: Location }>()
			if (registered.size && premade.test(file)) {
				for (const stmt of parsed.program.body) {
					if (stmt.type !== "ExportNamedDeclaration") continue
					const decl = stmt.declaration
					if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") continue
					for (const item of decl.declarations) {
						const entry = registered.get(keyOf(at(item.id.start)))
						const fn = item.init
						if (
							!entry ||
							fn?.type !== "ArrowFunctionExpression" ||
							fn.async ||
							fn.params.length ||
							fn.body.type === "BlockStatement"
						)
							continue
						let result = fn.body
						while (result.type === "ParenthesizedExpression") result = result.expression
						if (result.type === "ObjectExpression") factories.set(result.start, entry)
					}
				}
			}
			// Closed values only. Preserve field order and include every payload
			// field, constructor declaration, argument, nested value and array slot.
			const signature = (node: Expression): unknown[] | undefined => {
				if (
					node.type === "Literal" &&
					(node.value === null ||
						typeof node.value === "string" ||
						typeof node.value === "boolean" ||
						(typeof node.value === "number" && Number.isFinite(node.value)))
				)
					return ["literal", node.value]
				if (node.type === "ObjectExpression") {
					const entries: unknown[][] = []
					for (const p of node.properties) {
						if (p.type !== "Property" || p.computed || p.method || p.kind !== "init")
							return
						const key = propertyName(p.key)
						const value = signature(p.value)
						if (!key || key === "__proto__" || !value) return
						entries.push([key, value])
					}
					return ["object", entries]
				}
				if (node.type !== "NewExpression" && node.type !== "ArrayExpression") return
				const ctor = source.constructors.get(node.start)
				if (node.type === "NewExpression" && (!ctor || !builders.has(ctor.name))) return
				const children: unknown[][] = []
				for (const item of node.type === "NewExpression" ? node.arguments : node.elements) {
					if (!item || item.type === "SpreadElement") return
					const value = signature(item)
					if (!value) return
					children.push(value)
				}
				return [ctor?.identity ?? "array", children]
			}
			const checked = new Set<number>()
			const visiting = new Set<number>()
			const payload = (expr: Expression, verified = true) => {
				const obj = resolve(expr)
				if (!verified) {
					if (
						obj.type === "ObjectExpression" &&
						obj.properties.some(
							(p) =>
								p.type === "Property" && messageKeys.has(propertyName(p.key) ?? "")
						)
					)
						notes.add(
							`${file}:${at(expr.start).line}: message-like object without a verified Carbon or Discord payload parameter; policy not checked.`
						)
					return
				}
				if (obj.type === "ConditionalExpression") {
					if (visiting.has(obj.start)) return
					visiting.add(obj.start)
					payload(obj.consequent, verified)
					payload(obj.alternate, verified)
					return
				}
				if (
					obj.type === "Identifier" &&
					vars.has(obj.name) &&
					(!vars.get(obj.name) || params.has(obj.name))
				)
					notes.add(
						`${file}:${at(obj.start).line}: cannot verify mutable or ambiguous message binding ${obj.name}.`
					)
				if (obj.type !== "ObjectExpression" || checked.has(obj.start)) return
				checked.add(obj.start)
				const { values, unknown } = fields(obj)
				if (![...values.keys()].some((k) => messageKeys.has(k)) && !unknown) return
				const mentions = values.get("allowedMentions")
				if (unknown)
					notes.add(
						`${file}:${at(obj.start).line}: message policy could come from an unresolved spread.`
					)
				if (
					!unknown &&
					(!mentions ||
						(mentions.type === "Identifier" && mentions.name === "undefined") ||
						(mentions.type === "Literal" && mentions.value === null))
				)
					emit(
						"carbon/require-allowed-mentions",
						at(obj.start),
						"Outgoing message has no explicit allowedMentions policy.",
						{
							action: "Set allowedMentions: { parse: [] } and specify any intended recipients."
						}
					)
				if (
					!unknown &&
					mentions &&
					mentions.type !== "ObjectExpression" &&
					mentions.type !== "Literal" &&
					!(mentions.type === "Identifier" && mentions.name === "undefined")
				)
					notes.add(
						`${file}:${at(mentions.start).line}: cannot verify computed allowedMentions policy.`
					)
				if (!unknown && mentions?.type === "ObjectExpression") {
					const policy = fields(mentions)
					const parse = policy.values.get("parse")
					if (
						policy.unknown ||
						(parse &&
							(parse.type !== "ArrayExpression" ||
								parse.elements.some((e) => e?.type === "SpreadElement")))
					)
						notes.add(
							`${file}:${at(mentions.start).line}: computed allowedMentions.parse; cannot verify the complete recipient list.`
						)
					if (
						!policy.unknown &&
						parse?.type === "ArrayExpression" &&
						parse.elements.some(
							(item) =>
								item &&
								item.type !== "SpreadElement" &&
								(/^(?:everyone|roles|users)$/.test(display(resolve(item)) ?? "") ||
									/AllowedMentionsTypes?\.(?:Everyone|Roles|Users)/i.test(
										slice(item)
									))
						)
					)
						emit(
							"carbon/no-broad-mentions",
							at(parse.start),
							"This message can parse mentions broadly."
						)
				}
				const content = values.get("content")
				if (!unknown && content && malformed(content))
					emit(
						"carbon/no-malformed-mentions",
						at(content.start),
						"Message contains an invalid or escaped mention."
					)
				const embeds = values.get("embeds")
				if (
					!unknown &&
					embeds &&
					!(embeds.type === "ArrayExpression" && embeds.elements.length === 0)
				) {
					const constructed =
						embeds.type === "ArrayExpression" &&
						embeds.elements.length > 0 &&
						embeds.elements.every((e) => {
							if (!e || e.type === "SpreadElement") return false
							const item = resolve(e)
							return (
								item.type === "NewExpression" &&
								source.constructors.get(item.start)?.name === "Embed"
							)
						})
					if (!constructed)
						emit(
							"carbon/components-v2",
							at(
								obj.properties.find(
									(p) => p.type === "Property" && propertyName(p.key) === "embeds"
								)?.start ?? obj.start
							),
							"Outgoing message uses embeds."
						)
				}
				const components = values.get("components")
				if (
					registered.size &&
					components?.type === "ArrayExpression" &&
					components.elements.some(
						(e) => e?.type === "NewExpression" && source.constructors.has(e.start)
					) &&
					!unknown
				) {
					const tree = signature(obj)
					if (!tree) return
					const shape = JSON.stringify(tree)
					const entry = factories.get(obj.start)
					if (entry && !scope.ignored) layouts.set(shape, entry)
					else if (!premade.test(file) && !catalog.test(file))
						uses.push({ shape, at: at(components.start) })
				}
			}
			const functions: boolean[] = []
			const classes: { command: boolean; component: boolean; positional: boolean }[] = []
			const enterFn = (fn: Fn | ArrowFunctionExpression) => {
				const builder =
					!!fn.returnType && source.payloads.has(fn.returnType.typeAnnotation.start)
				functions.push(builder)
				if (builder && fn.body && fn.body.type !== "BlockStatement") payload(fn.body)
			}
			const exitFn = () => {
				functions.pop()
			}
			const enterClass = (node: Class) => {
				const parent = node.superClass
				const kind = parent && source.carbonClasses.get(parent.start)
				classes.push({
					command: kind === "command",
					component: kind === "component",
					positional: /\bthis\.customId\.split\(\s*["']:["']\s*\)\s*\[\s*1\s*\]/.test(
						slice(node.body)
					)
				})
			}
			const exitClass = () => {
				classes.pop()
			}
			const field = (key: string | undefined, value: Expression) => {
				if (key === "customId" && classes.at(-1)?.component) checkId(value)
				if (key === "interactionContextTypes" && classes.at(-1)?.command)
					emit("carbon/use-contexts", at(value.start), "Use contexts on Carbon commands.")
			}
			new Visitor({
				VariableDeclarator(node) {
					if (node.id.type !== "Identifier" || !node.init) return
					if (
						node.id.typeAnnotation &&
						source.payloads.has(node.id.typeAnnotation.typeAnnotation.start)
					)
						payload(node.init)
				},
				FunctionDeclaration: enterFn,
				FunctionExpression: enterFn,
				ArrowFunctionExpression: enterFn,
				"FunctionDeclaration:exit": exitFn,
				"FunctionExpression:exit": exitFn,
				"ArrowFunctionExpression:exit": exitFn,
				ClassDeclaration: enterClass,
				ClassExpression: enterClass,
				"ClassDeclaration:exit": exitClass,
				"ClassExpression:exit": exitClass,
				ReturnStatement(node) {
					if (node.argument && functions.at(-1)) payload(node.argument)
				},
				PropertyDefinition(node) {
					if (node.value && classes.at(-1)) field(propertyName(node.key), node.value)
				},
				AssignmentExpression(node) {
					if (
						node.left.type === "MemberExpression" &&
						!node.left.computed &&
						node.left.object.type === "ThisExpression" &&
						classes.at(-1)
					)
						field(node.left.property.name, node.right)
				},
				NewExpression(node) {
					const name = source.constructors.get(node.start)?.name
					if (!name) return
					if (catalog.test(file) && builders.has(name))
						emit(
							"carbon/no-catalog-builders",
							at(node.start),
							`The catalog constructs ${name} directly.`
						)
					if (name === "Embed")
						emit(
							"carbon/components-v2",
							at(node.start),
							"Legacy Carbon Embed constructor."
						)
					if (name === "TextDisplay") {
						const value = node.arguments[0]
						if (value && value.type !== "SpreadElement" && malformed(value))
							emit(
								"carbon/no-malformed-mentions",
								at(value.start),
								"TextDisplay contains a malformed mention."
							)
					}
					if (name === "Paginator" && source.payloads.has(node.start))
						for (const input of node.arguments) {
							if (input.type === "SpreadElement") continue
							const arg = resolve(input)
							if (arg.type === "ObjectExpression" || arg.type === "ArrayExpression") {
								const pages =
									arg.type === "ArrayExpression"
										? arg
										: fields(arg).values.get("pages")
								if (pages?.type === "ArrayExpression")
									for (const page of pages.elements)
										if (page && page.type !== "SpreadElement") payload(page)
							}
						}
				},
				CallExpression(node) {
					const callee = node.callee
					const action = method(callee)
					const arg = node.arguments[0]
					if (!arg || arg.type === "SpreadElement" || !action) return
					const endpoint = display(resolve(arg)) ?? ""
					if (messageSink.test(action)) {
						for (const input of node.arguments)
							if (input.type !== "SpreadElement")
								payload(input, source.payloads.has(input.start))
					}
					if (
						source.httpCalls.has(node.start) &&
						/^https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/api(?:\/|$)/i.test(endpoint) &&
						!/\/api\/(?:v\d+\/?)?\$\{…\}$/.test(endpoint) &&
						!/\/oauth2\/token(?:\/|$)/.test(endpoint) &&
						!(/\/users\/@me(?:$|[/?])/.test(endpoint) && /Bearer\s/.test(slice(node)))
					)
						emit(
							"carbon/no-direct-api-url",
							at(arg.start),
							"Request uses a literal Discord API URL."
						)
				}
			}).visit(parsed.program)
		}
		for (const use of uses) {
			const entry = layouts.get(use.shape)
			const module = entry?.builder.file.match(/^(.*?\bmodules\/[^/]+)\//)?.[1]
			if (entry && (!module || use.at.file.startsWith(module + "/")))
				emit(
					"carbon/prefer-premade",
					use.at,
					`Message repeats the registered ${entry.builder.name}() payload from ${entry.builder.file}.`,
					{
						action: `Use ${entry.builder.name}() from ${entry.builder.file}.`,
						related: [
							{
								file: entry.builder.file,
								line: entry.builder.line,
								column: entry.builder.column
							},
							entry.registration
						]
					}
				)
		}
	}
}
