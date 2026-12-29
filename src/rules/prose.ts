import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Project } from "../project/discover.ts"
import type { Emit } from "../check.ts"
import { markdownProse } from "../project/prose.ts"
import { locations } from "../project/source.ts"

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export const historyPath = /(?:^|\/)(?:changelog|adr|decisions|history|release-notes)(?:[./-]|$)/i

export const proseRules = (
	project: Project,
	emit: Emit,
	include: (file: string) => boolean,
	notes: Set<string>
) => {
	for (const { parsed, at } of project.sources)
		for (const comment of parsed.comments) {
			const body = comment.value
				.trim()
				.replace(/^(?:eslint|oxlint)-(?:disable|enable)(?:-next-line|-line)?\b\s*/i, "")
			if (
				/^(?:\*\s*)?(?:@(?:license|preserve|copyright|generated)\b|copyright\b|SPDX-License-Identifier:)/i.test(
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
				const cleaned = body
					.replace(/^\s*\*\s?/gm, "")
					.replace(/^[\t ]*(?:eslint|oxlint)-(?:disable|enable)\S*[^\r\n]*$/gim, "")
					.trim()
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
	const terms = (project.config.terminology ?? []).map(
		({ term, replacement, scopes, matchCase }) => ({
			pattern: new RegExp(
				"(?<![\\p{L}\\p{N}_])" + escapeRegex(term) + "(?![\\p{L}\\p{N}_])",
				matchCase === false ? "giu" : "gu"
			),
			replacement,
			scopes
		})
	)
	for (const file of project.docs) {
		if (!include(file)) continue
		const text = readFileSync(join(project.root, file), "utf8")
		const history = historyPath.test(file)
		const at = locations(file, text)
		let ranges: ReturnType<typeof markdownProse>
		try {
			ranges = markdownProse(file, text)
		} catch {
			notes.add(file + ": unable to parse prose; scoped Markdown rules skipped.")
			continue
		}
		for (const { text: prose, offset, scope } of ranges) {
			for (const match of prose.matchAll(/—/g))
				emit("docs/no-em-dash", at(offset + match.index), "Em dash in authored prose.")
			const agent =
				/\b(?:as an ai (?:language model|assistant)|(?:the )?user (?:asked me|prompted me|approved (?:this|the change))|(?:system|developer) prompt|per your (?:prompt|instructions))\b/i.exec(
					prose
				)
			if (agent)
				emit(
					"docs/no-agent-meta",
					at(offset + agent.index),
					"Agent context in reader-facing prose: “" + agent[0] + "”."
				)
			const local =
				/(?:^|[\s(])((?:[a-z]:[\\/]Users[\\/]|\/(?:Users|home)\/)[^\s<>/\\]+[\\/])/i.exec(
					prose
				)
			if (local && !/\$|\{|\*|<|\/home\/(?:user|runner)\//.test(local[1]!))
				emit(
					"docs/no-local-paths",
					at(offset + prose.indexOf(local[1]!, local.index)),
					"Author-specific home directory in instructions."
				)
			if (
				!history &&
				scope === "heading" &&
				/^\s*(?:implementation (?:history|diary|log|timeline)|verification log|agent handoff|execution (?:history|log)|owner approvals?)\s*$/i.test(
					prose
				)
			)
				emit(
					"docs/no-implementation-history",
					at(offset),
					"Implementation history in a current-state guide."
				)
			for (const phrase of stock) {
				const matches = new RegExp(escapeRegex(phrase), "gi")
				for (const match of prose.matchAll(matches))
					emit(
						"docs/no-stock-filler",
						at(offset + match.index),
						"Stock phrase: “" + match[0] + "”."
					)
			}
			for (const { pattern, replacement, scopes } of terms) {
				if (scopes && !scopes.includes(scope)) continue
				for (const match of prose.matchAll(pattern))
					if (match[0] !== replacement)
						emit(
							"docs/prefer-terminology",
							at(offset + match.index),
							"Use “" + replacement + "” instead of “" + match[0] + "”."
						)
			}
		}
	}
}
