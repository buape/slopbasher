import { styleText, stripVTControlCharacters, type InspectColor } from "node:util"
import { examples } from "./examples.ts"
import type { RuleId } from "./registry.ts"
import type { Location } from "./source.ts"

export type Finding = {
	rule: RuleId
	severity: "warn" | "error"
	source: "project" | "slopbasher"
	file: string
	workspace: string
	symbol?: string
	line?: number
	column?: number
	message: string
	action: string
	related: Location[]
	fixable: boolean
	edit?: { start: number; end: number; before: string; after: string }
}

export const summarize = (findings: Finding[]) => {
	const byRule: Record<string, number> = Object.create(null)
	const byWorkspace: Record<string, number> = Object.create(null)
	const byFile: Record<string, number> = Object.create(null)
	let errors = 0,
		fixable = 0
	for (const finding of findings) {
		if (finding.severity === "error") errors++
		if (finding.fixable) fixable++
		for (const [counts, key] of [
			[byRule, finding.rule],
			[byWorkspace, finding.workspace],
			[byFile, finding.file]
		] as const)
			counts[key] = (counts[key] ?? 0) + 1
	}
	return { errors, warnings: findings.length - errors, fixable, byRule, byWorkspace, byFile }
}
export type Report = {
	schemaVersion: number
	findings: Finding[]
	summary: ReturnType<typeof summarize>
	coverage: {
		files: number
		sources: number
		docs: number
		skipped: string[]
		notes: string[]
		failures: string[]
		engines: string[]
	}
	elapsedMs: number
	peakMemoryKiB: number
	status: number
	changes?: string[]
}

const where = (issue: Pick<Finding, "file" | "line" | "column">) =>
	[issue.file, issue.line, issue.column].filter((x) => x !== undefined).join(":")
const escape = (text: string) =>
	text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")
const property = (text: string) => escape(text).replaceAll(":", "%3A").replaceAll(",", "%2C")
const location = ({ file, line, column }: Pick<Finding, "file" | "line" | "column">) => ({
	physicalLocation: {
		artifactLocation: { uri: file.split("/").map(encodeURIComponent).join("/") },
		region: line ? { startLine: line, startColumn: column } : undefined
	}
})
export const palette = (enabled: boolean) => {
	const paint = (color: InspectColor) => (text: string) =>
		enabled ? styleText(color, text) : text
	return {
		bold: paint("bold"),
		dim: paint("dim"),
		cyan: paint("cyan"),
		green: paint("green"),
		warn: paint("yellow"),
		error: paint("red"),
		off: paint("dim")
	}
}

export const render = (
	report: Report,
	format: string,
	{
		stats,
		colors,
		originals,
		dryRun
	}: {
		stats: boolean
		colors: ReturnType<typeof palette>
		originals?: Map<string, string>
		dryRun?: boolean
	}
) => {
	const { summary, coverage, findings } = report
	if (format === "json") return JSON.stringify(report, null, 2)
	if (format === "sarif")
		return JSON.stringify(
			{
				version: "2.1.0",
				$schema: "https://json.schemastore.org/sarif-2.1.0.json",
				runs: [
					{
						tool: {
							driver: {
								name: "slopbasher",
								rules: [...new Set(findings.map((f) => f.rule))].map((id) => ({
									id,
									help: { text: examples[id].action },
									helpUri: `https://slopbasher.buape.com/rules/${id}`
								}))
							}
						},
						invocations: [
							{
								executionSuccessful: report.status !== 2,
								toolExecutionNotifications: coverage.failures.map((text) => ({
									level: "error",
									message: { text }
								}))
							}
						],
						properties: { coverage, summary, changes: report.changes },
						results: findings.map((f) => ({
							ruleId: f.rule,
							level: f.severity === "error" ? "error" : "warning",
							message: { text: `${f.message} ${f.action}` },
							locations: [location(f)],
							relatedLocations: f.related.map((r, i) => ({
								id: i + 1,
								...location(r)
							}))
						}))
					}
				]
			},
			null,
			2
		)
	if (format === "github")
		return [
			...(report.changes ?? []).map((text) => `::notice::${escape(text)}`),
			...findings.map(
				(f) =>
					`::${f.severity === "error" ? "error" : "warning"} file=${property(f.file)}${f.line ? `,line=${f.line}` : ""}${f.column ? `,col=${f.column}` : ""},title=${property(f.rule)}::${escape(f.message + " " + f.action)}`
			),
			...coverage.failures.map((msg) => `::error::${escape(msg)}`),
			...coverage.notes.map((msg) => `::notice::${escape(msg)}`)
		].join("\n")
	const lines: string[] = []
	const { bold, dim, cyan, green, warn, error } = colors
	const width = process.stdout.columns || 100
	if (dryRun && summary.fixable && !coverage.failures.length)
		lines.push(bold("Preview · no files written"))
	else for (const change of report.changes ?? []) lines.push(green("✓ ") + change)
	if (lines.length) lines.push("")
	if (stats) {
		for (const [title, counts] of [
			["Rules", summary.byRule],
			["Workspaces", summary.byWorkspace],
			["Files", summary.byFile]
		] as const) {
			const rows = Object.entries(counts).sort(
				(a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
			)
			if (!rows.length) continue
			lines.push(bold(title))
			const max = rows[0]![1]
			for (const [key, count] of rows) {
				const bar =
					width >= 72
						? cyan("█".repeat(Math.ceil((12 * count) / max)).padEnd(12)) + "  "
						: ""
				lines.push(`  ${bar}${bold(String(count).padStart(String(max).length))}  ${key}`)
			}
			lines.push("")
		}
	} else {
		for (const [file, issues] of Map.groupBy(findings, (f) => f.file)) {
			lines.push(bold(file))
			const groups = Map.groupBy(issues, (f) =>
				f.severity === "warn" && f.line && !f.related.length && !f.edit
					? JSON.stringify([f.rule, f.message, f.action])
					: f
			)
			const code = originals?.get(file)?.split(/\r?\n/)
			for (const group of groups.values()) {
				const f = group[0]!
				const fail = f.severity === "error"
				const position = [f.line, f.column].filter((n) => n !== undefined).join(":")
				const severity = fail ? error : warn
				const label = (fail ? "✖" : "⚠") + (position ? " " + position : "")
				const repeat = group.length > 1 ? ` ×${group.length}` : ""
				const wrap =
					label.length + f.message.length + repeat.length + f.rule.length + 6 > width
				lines.push(
					`  ${severity(label)}  ${f.message}${repeat && warn(repeat)}${wrap ? "\n    " : "  "}${dim(f.rule)}`
				)
				if (group.length > 1)
					lines.push(
						dim("    also ") +
							group
								.slice(1)
								.map(({ line, column }) => (column ? `${line}:${column}` : line))
								.join(", ")
					)
				const row = f.line ? code?.[f.line - 1] : undefined
				if (f.edit) {
					const { before, after } = f.edit
					const offset = f.column ?? 0
					const full = row && row.slice(offset, offset + before.length) === before
					const next = full
						? row.slice(0, offset) + after + row.slice(offset + before.length)
						: after
					lines.push(
						error("    - " + stripVTControlCharacters(full ? row : before)),
						green("    + " + stripVTControlCharacters(next))
					)
				} else if (fail && row && f.column) {
					const expand = (s: string) => stripVTControlCharacters(s).replaceAll("\t", "  ")
					const text = expand(row)
					const column = expand(row.slice(0, f.column - 1)).length
					const span = Math.max(24, width - 10)
					const start =
						text.length <= span ? 0 : Math.max(0, column - Math.floor(span * 0.65))
					lines.push(
						dim("    │ ") +
							(start ? "…" : "") +
							text.slice(start, start + span) +
							(text.length > start + span ? "…" : ""),
						dim("    │ ") + " ".repeat(column - start + (start ? 1 : 0)) + error("^")
					)
				}
				for (const r of f.related) lines.push(dim("    ↳ ") + cyan(where(r)))
				if (!f.edit && (fail || f.action !== examples[f.rule].action))
					lines.push(cyan("    help: ") + f.action)
			}
			lines.push("")
		}
	}
	for (const note of coverage.notes) lines.push(dim("note: " + note))
	for (const failure of coverage.failures) lines.push(error("incomplete: ") + failure)
	if (coverage.notes.length || coverage.failures.length) lines.push("")
	const { errors, warnings, fixable } = summary
	const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`
	const totals = []
	if (report.status === 2) totals.push(error("✖ Incomplete"))
	else if (report.status === 1 && !errors) totals.push(error("✖ Warning budget exceeded"))
	else if (!findings.length) totals.push(green("✓ Clean"))
	if (errors) totals.push(error("✖ " + count(errors, "error")))
	if (warnings) totals.push(warn("⚠ " + count(warnings, "warning")))
	if (fixable) totals.push(green(`${fixable} fixable`))
	const elapsed =
		report.elapsedMs < 1000
			? `${report.elapsedMs}ms`
			: `${(report.elapsedMs / 1000).toFixed(2)}s`
	const skipped = coverage.skipped.length ? ` · ${coverage.skipped.length} skipped` : ""
	lines.push(
		totals.join("  ") +
			dim(` · ${count(coverage.files, "file")} checked${skipped} · ${elapsed}`)
	)
	if (fixable && report.status !== 2)
		lines.push(`Apply verified edits with ${green("slopbasher fix")}.`)
	return lines.join("\n")
}
