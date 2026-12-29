import type { Source } from "../project/source.ts"
import { ruleIds, type RuleId } from "./registry.ts"

const ids: ReadonlySet<string> = new Set(ruleIds)
const directive = /^\s*slopbasher-disable-(next-line|line)\s+([\w/-]+(?:\s*,\s*[\w/-]+)*)\s+--\s+\S/

export const suppressionTargets = (comments: Source["parsed"]["comments"], at: Source["at"]) =>
	comments.flatMap(({ value, start, end }) => {
		const match = directive.exec(value)
		if (!match) return []
		const rules = match[2]!.split(/\s*,\s*/)
		if (rules.some((id) => !ids.has(id) || id.startsWith("policy/"))) return []
		return [
			{
				start: at(start).line,
				end: at(end).line,
				target: at(end).line + Number(match[1] === "next-line"),
				rules
			}
		]
	})

export const inlineSuppressions = (comments: Source["parsed"]["comments"], at: Source["at"]) => {
	const lines = new Map<number, Set<string>>()
	for (const { target: line, rules } of suppressionTargets(comments, at)) {
		const disabled = lines.get(line) ?? new Set<string>()
		for (const id of rules) disabled.add(id)
		lines.set(line, disabled)
	}
	return (rule: RuleId, line: number) => lines.get(line)?.has(rule) ?? false
}
