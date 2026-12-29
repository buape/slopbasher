import { isAbsolute, relative, resolve, sep } from "node:path"
import { Visitor } from "oxc-parser"
import type { Source } from "./source.ts"

// Rebase only module specifiers within the live workspace. Keep highlights
// anchored to the original buffer even when the new specifier is longer.
export const editorImports = (
	source: Pick<Source, "parsed" | "text">,
	liveRoot: string,
	engineRoot: string
) => {
	const edits = new Map<number, { start: number; end: number; text: string }>()
	const importPath = ({ value, start, end }: { value: unknown; start: number; end: number }) => {
		if (typeof value !== "string" || !isAbsolute(value)) return
		const file = relative(liveRoot, value)
		if (isAbsolute(file) || file === ".." || file.startsWith(`..${sep}`)) return
		edits.set(start, { start, end, text: JSON.stringify(resolve(engineRoot, file)) })
	}
	for (const { moduleRequest } of source.parsed.module.staticImports) importPath(moduleRequest)
	for (const { entries } of source.parsed.module.staticExports)
		for (const { moduleRequest } of entries) if (moduleRequest) importPath(moduleRequest)
	if (source.text.includes(liveRoot))
		new Visitor({
			ImportExpression(node) {
				if (node.source.type === "Literal") importPath(node.source)
			},
			TSImportType(node) {
				if (node.source.type === "Literal") importPath(node.source)
			},
			TSExternalModuleReference(node) {
				if (node.expression.type === "Literal") importPath(node.expression)
			},
			CallExpression(node) {
				const arg = node.arguments[0]
				if (
					node.callee.type === "Identifier" &&
					node.callee.name === "require" &&
					arg?.type === "Literal"
				)
					importPath(arg)
			}
		}).visit(source.parsed.program)
	return [...edits.values()].sort((a, b) => a.start - b.start)
}
