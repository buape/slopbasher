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
export const render = (report: Report, format: string, stats = false) => {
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
	const lines = [...(report.changes ?? [])]
	if (stats) {
		for (const [title, counts] of [
			["Rule", summary.byRule],
			["Workspace", summary.byWorkspace],
			["File", summary.byFile]
		] as const) {
			lines.push(title)
			for (const [key, count] of Object.entries(counts).sort(
				(a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
			))
				lines.push(`  ${count.toString().padStart(5)}  ${key}`)
		}
	} else
		for (const f of findings) {
			lines.push(`${where(f)}  ${f.severity}  ${f.rule}`, `  ${f.message}`, `  ${f.action}`)
			for (const r of f.related) lines.push(`  → ${where(r)}`)
		}
	for (const note of coverage.notes) lines.push(`note: ${note}`)
	for (const failure of coverage.failures) lines.push(`incomplete: ${failure}`)
	lines.push(
		`${summary.errors} errors, ${summary.warnings} warnings, ${summary.fixable} fixable · ${coverage.files} files checked, ${coverage.skipped.length} skipped · ${report.elapsedMs} ms`
	)
	return lines.join("\n")
}
