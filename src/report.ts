import type { RuleId } from "./rules/registry.ts"
import type { Location } from "./project/source.ts"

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
