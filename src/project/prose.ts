import type { Nodes } from "mdast"
import { fromMarkdown } from "mdast-util-from-markdown"
import { frontmatterFromMarkdown } from "mdast-util-frontmatter"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { mdxFromMarkdown } from "mdast-util-mdx"
import { frontmatter } from "micromark-extension-frontmatter"
import { gfm } from "micromark-extension-gfm"
import { mdxjs } from "micromark-extension-mdxjs"

export const proseScopes = ["body", "heading", "link"] as const

const markdownTree = (file: string, text: string) => {
	const mdx = /\.mdx$/i.test(file)
	return fromMarkdown(text, {
		extensions: [frontmatter(["yaml", "toml"]), gfm(), ...(mdx ? [mdxjs()] : [])],
		mdastExtensions: [
			frontmatterFromMarkdown(["yaml", "toml"]),
			gfmFromMarkdown(),
			...(mdx ? [mdxFromMarkdown()] : [])
		]
	})
}

export const markdownCodeLines = (file: string, text: string) => {
	const lines = new Set<number>()
	let root: ReturnType<typeof markdownTree>
	try {
		root = markdownTree(file, text)
	} catch {
		return lines
	}
	const visit = (node: Nodes) => {
		if (node.type === "code" && node.position)
			for (let line = node.position.start.line; line <= node.position.end.line; line++)
				lines.add(line)
		if ("children" in node) for (const child of node.children) visit(child)
	}
	visit(root)
	return lines
}

export const markdownProse = (file: string, text: string) => {
	const mask = (value: string) => value.replace(/[^\r\n]/g, " ")
	const root = markdownTree(file, text)
	const ranges: Array<{ scope: (typeof proseScopes)[number]; offset: number; text: string }> = []
	let excludedHtml: string | undefined
	const visit = (node: Nodes, scope: (typeof proseScopes)[number]) => {
		if (node.type === "html") {
			for (const match of node.value.matchAll(
				/<(\/?)(pre|code|blockquote|script|style)\b[^>]*>/gi
			)) {
				const tag = match[2]!.toLowerCase()
				if (!match[1] && !match[0].endsWith("/>")) excludedHtml ??= tag
				if (match[1] && excludedHtml === tag) excludedHtml = undefined
			}
			return
		}
		if (
			node.type === "blockquote" ||
			node.type === "code" ||
			node.type === "inlineCode" ||
			((node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
				/^(?:pre|code|blockquote|script|style)$/.test(node.name ?? ""))
		)
			return
		if (node.type === "heading") scope = "heading"
		if (node.type === "link" || node.type === "linkReference") {
			if (
				node.type === "link" &&
				node.children.length === 1 &&
				node.children[0]?.type === "text" &&
				(node.children[0].value === node.url ||
					`mailto:${node.children[0].value}` === node.url)
			)
				return
			scope = "link"
		}
		if (node.type === "text" && !excludedHtml) {
			const offset = node.position?.start.offset
			const end = node.position?.end.offset
			if (offset !== undefined && end !== undefined)
				ranges.push({
					scope,
					offset,
					text: text
						.slice(offset, end)
						.replace(/https?:\/\/[^\s<>]+|“[^”\n]*”|"[^"\n]*"/g, mask)
				})
		}
		if ("children" in node) for (const child of node.children) visit(child, scope)
	}
	visit(root, "body")
	return ranges
}
