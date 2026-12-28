import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Project } from "../project/discover.ts"
import type { Emit } from "../check.ts"

export const historyPath = /(?:^|\/)(?:changelog|adr|decisions|history|release-notes)(?:[./-]|$)/i

export const proseRules = (project: Project, emit: Emit) => {
	for (const { parsed, at } of project.sources)
		for (const comment of parsed.comments) {
			const body = comment.value.trim()
			if (
				/@(?:license|preserve|copyright|generated|ts-)|copyright|SPDX-|eslint-|oxlint-|biome-ignore|prettier-ignore|istanbul|c8 ignore/i.test(
					body
				)
			)
				continue
			if (
				/^(?:[-=*_#]{3,}|[-=*_#]{3,}\s*[^\n]+\s*[-=*_#]{3,}|[-=]{3,}\s+[\p{L}\d][^\n]{0,80})$/u.test(
					body
				)
			)
				emit("comments/no-banner", at(comment.start), "Decorative comment divider.")
			if (
				/\b(?:agent handoff|verified by (?:the )?(?:agent|assistant)|implementation diary|(?:codex|claude|chatgpt) (?:verified|implemented|completed)|(?:implemented|verified|approved) (?:on )?\d{4}-\d{2}-\d{2})\b/i.test(
					body
				)
			)
				emit(
					"comments/no-implementation-diary",
					at(comment.start),
					"Comment records an implementation or handoff step."
				)
			if (comment.type === "Block" && body.startsWith("*") && body.includes("@remarks")) {
				const cleaned = body.replace(/^\s*\*\s?/gm, "").trim()
				const [summary, rest] = cleaned.split(/@remarks\b/)
				const remarks = rest?.split(/(?:^|\s)@\w+\b/)[0]?.trim()
				if (
					rest !== undefined &&
					(!remarks ||
						summary?.trim().replace(/\s+/g, " ") === remarks.replace(/\s+/g, " "))
				)
					emit(
						"comments/no-redundant-remarks",
						at(comment.start),
						"JSDoc remarks are empty or repeat the summary."
					)
			}
		}
	const stock = project.config.stockPhrases ?? [
		"in today’s fast-paced world",
		"in today's fast-paced world",
		"in this comprehensive guide",
		"without further ado",
		"hope this helps",
		"happy coding!",
		"let’s dive in",
		"let's dive in"
	]
	for (const file of project.docs) {
		const text = readFileSync(join(project.root, file), "utf8")
		const history = historyPath.test(file)
		let fence = "",
			front = false,
			html = false
		for (const [index, raw] of text.split(/\r?\n/).entries()) {
			if (index === 0 && raw === "---") {
				front = true
				continue
			}
			if (front) {
				if (/^(?:---|\.\.\.)\s*$/.test(raw)) front = false
				continue
			}
			const marker = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1]
			if (fence) {
				if (marker?.startsWith(fence) && !raw.trim().slice(marker.length)) fence = ""
				continue
			}
			if (marker) {
				fence = marker
				continue
			}
			if (/<(?:pre|code|blockquote)(?:\s|>)/i.test(raw) || raw.includes("<!--")) html = true
			if (html) {
				if (/<\/(?:pre|code|blockquote)>|-->/.test(raw)) html = false
				continue
			}
			if (/^\s*>|^(?:\t| {4})|^\s*(?:import|export)\s/.test(raw)) continue
			const line = raw.replace(
				/(`+).*?\1|https?:\/\/\S+|\]\([^)]*\)|<[^>]*>|“[^”]*”|"[^"]*"/g,
				(match) => " ".repeat(match.length)
			)
			const pos = (column: number) => ({ file, line: index + 1, column: column + 1 })
			for (const match of line.matchAll(/—/g))
				emit("docs/no-em-dash", pos(match.index), "Em dash in authored prose.")
			const agent =
				/\b(?:as an ai (?:language model|assistant)|(?:the )?user (?:asked me|prompted me|approved (?:this|the change))|(?:system|developer) prompt|per your (?:prompt|instructions))\b/i.exec(
					line
				)
			if (agent)
				emit(
					"docs/no-agent-meta",
					pos(agent.index),
					`Agent context in reader-facing prose: “${agent[0]}”.`
				)
			const local =
				/(?:^|[\s(])((?:[a-z]:[\\/]Users[\\/]|\/(?:Users|home)\/)[^\s<>/\\]+[\\/])/i.exec(
					line
				)
			if (local && !/\$|\{|\*|<|\/home\/(?:user|runner)\//.test(local[1]!))
				emit(
					"docs/no-local-paths",
					pos(line.indexOf(local[1]!)),
					"Author-specific home directory in instructions."
				)
			if (
				!history &&
				/^\s*#{1,6}\s+(?:implementation (?:history|diary|log|timeline)|verification log|agent handoff|execution (?:history|log)|owner approvals?)\s*#*\s*$/i.test(
					line
				)
			)
				emit(
					"docs/no-implementation-history",
					pos(0),
					"Implementation history in a current-state guide."
				)
			for (const phrase of stock) {
				const i = line.toLowerCase().indexOf(phrase.toLowerCase())
				if (i >= 0)
					emit(
						"docs/no-stock-filler",
						pos(i),
						`Stock phrase: “${line.slice(i, i + phrase.length)}”.`
					)
			}
		}
	}
}
