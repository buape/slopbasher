import { readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import {
	parseSync,
	Visitor,
	type Expression,
	type ArrowFunctionExpression,
	type Function as Fn
} from "oxc-parser"

export const codeFile = /\.[cm]?[jt]sx?$/i
export const declarationFile = /\.d\.[cm]?ts$/i

export const locations = (file: string, text: string) => {
	const starts = [0]
	for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1)
	return (offset: number) => {
		let lo = 0,
			hi = starts.length
		while (hi - lo > 1) {
			const mid = (lo + hi) >> 1
			if (starts[mid]! <= offset) lo = mid
			else hi = mid
		}
		return { file, line: lo + 1, column: offset - starts[lo]! + 1 }
	}
}

export const readSource = (
	root: string,
	file: string,
	text = readFileSync(join(root, file), "utf8")
) => {
	const parsed = parseSync(file, text, { sourceType: "unambiguous" })
	return {
		file,
		text,
		parsed,
		at: locations(file, text),
		payloads: new Set<number>(),
		httpCalls: new Set<number>(),
		computations: new Set<number>(),
		carbonRegistrations: new Set<number>(),
		carbonClasses: new Map<number, "command" | "component">(),
		constructors: new Map<number, { name: string; identity: string }>()
	}
}

export type Source = ReturnType<typeof readSource>
export type Location = ReturnType<Source["at"]>

// A loader using new URL(`./jobs/${name}`, import.meta.url) may reach the entire directory.
// These are candidates, not confirmed calls to every export in every matching module.
export const findLoaders = (
	sources: Source[],
	resolveImport?: (file: string, spec: string) => string | undefined
) => {
	const loaders: (Location & { directory?: string })[] = []
	for (const { file, parsed, at, text } of sources) {
		if (!parsed.module.dynamicImports.length) continue
		const scans = new Map<string, { start: number; end: number }>()
		const inspect = (name: string, fn: Fn | ArrowFunctionExpression) => {
			const param = fn.params[0]
			if (!fn.body || param?.type !== "Identifier") return
			const body = text.slice(fn.body.start, fn.body.end)
			if (
				/\b(?:readdirSync|readdir)\s*\(/.test(body) &&
				body.includes(param.name) &&
				/\bimport\s*\(/.test(body)
			)
				scans.set(name, fn.body)
		}
		for (const statement of parsed.program.body) {
			if (statement.type !== "ExportNamedDeclaration") continue
			const decl = statement.declaration
			if (decl?.type === "FunctionDeclaration" && decl.id) inspect(decl.id.name, decl)
			if (decl?.type === "VariableDeclaration")
				for (const d of decl.declarations)
					if (d.id.type === "Identifier" && d.init?.type === "ArrowFunctionExpression")
						inspect(d.id.name, d.init)
		}
		new Visitor({
			ImportExpression(node) {
				let target: Expression | undefined = node.source
				if (target.type === "Literal") return
				if (
					target.type === "MemberExpression" &&
					!target.computed &&
					target.property.name === "href" &&
					target.object.type === "NewExpression" &&
					target.object.callee.type === "Identifier" &&
					target.object.callee.name === "URL"
				) {
					const arg = target.object.arguments[0]
					target = arg?.type === "SpreadElement" ? undefined : arg
				}
				if (target?.type === "TemplateLiteral" && !target.expressions.length) return
				const prefix =
					target?.type === "TemplateLiteral" ? target.quasis[0]?.value.cooked : undefined
				const directory =
					prefix?.startsWith(".") && prefix.includes("/")
						? relative(
								resolve("."),
								resolve(dirname(file), prefix.slice(0, prefix.lastIndexOf("/") + 1))
							) || "."
						: undefined
				if (!directory && scans.size && resolveImport) {
					const directories = new Set<string>()
					for (const caller of sources)
						for (const item of caller.parsed.module.staticImports) {
							if (resolveImport(caller.file, item.moduleRequest.value) !== file)
								continue
							const names = new Set(
								item.entries
									.filter((e) => {
										const scan =
											e.importName.name && scans.get(e.importName.name)
										return (
											scan && scan.start <= node.start && node.end <= scan.end
										)
									})
									.map((e) => e.localName.value)
							)
							if (!names.size) continue
							new Visitor({
								CallExpression(call) {
									if (
										call.callee.type !== "Identifier" ||
										!names.has(call.callee.name)
									)
										return
									const arg = call.arguments[0]
									if (arg?.type !== "CallExpression") return
									const [base, ...rest] = arg.arguments
									if (
										!base ||
										!/^(__dirname|import\.meta\.(?:dir|dirname))$/.test(
											caller.text.slice(base.start, base.end)
										)
									)
										return
									if (
										!/(?:^|\.)(?:join|resolve)$/.test(
											caller.text.slice(arg.callee.start, arg.callee.end)
										)
									)
										return
									const segments = rest.flatMap((s) =>
										s.type === "Literal" && typeof s.value === "string"
											? [s.value]
											: []
									)
									if (segments.length && segments.length === rest.length)
										directories.add(join(dirname(caller.file), ...segments))
								}
							}).visit(caller.parsed.program)
						}
					if (directories.size) {
						for (const dir of directories)
							loaders.push({ ...at(node.start), directory: dir })
						return
					}
				}
				loaders.push({ ...at(node.start), directory })
			}
		}).visit(parsed.program)
	}
	return loaders
}
