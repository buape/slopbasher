import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { parseSync } from "oxc-parser"
import { check, type Options } from "../check.ts"
import { loadConfig, type Config } from "../config.ts"
import { listFiles } from "../project/discover.ts"
import type { Finding, Report } from "../report.ts"

export const fix = async (root: string, config: Config, options: Options, dryRun: boolean) => {
	const originals = options.originals ?? new Map<string, string>()
	const before = await check(root, config, { ...options, originals })
	if (before.status === 2) {
		before.coverage.notes.push("No edits performed because analysis was incomplete.")
		return before
	}
	const grouped = new Map<string, NonNullable<Finding["edit"]>[]>()
	for (const finding of before.findings)
		if (finding.edit) {
			const edits = grouped.get(finding.file) ?? []
			edits.push(finding.edit)
			grouped.set(finding.file, edits)
		}
	const changes: string[] = []
	const pending = new Map<string, string>()
	for (const [file, edits] of grouped) {
		const path = resolve(root, file)
		const original = originals.get(file)
		if (
			original === undefined ||
			realpathSync(path) !== path ||
			readFileSync(path, "utf8") !== original
		)
			throw new Error(`Conflict: ${file} changed during analysis. No edits applied.`)
		let text = original,
			limit = original.length
		for (const edit of edits.sort((a, b) => b.start - a.start)) {
			if (
				edit.end > limit ||
				edit.start < 0 ||
				text.slice(edit.start, edit.end) !== edit.before
			)
				throw new Error(`Overlapping or stale edits in ${file}. No edits applied.`)
			text = text.slice(0, edit.start) + edit.after + text.slice(edit.end)
			limit = edit.start
			changes.push(
				`${dryRun ? "Would update" : "Updated"} ${file}:${original.slice(0, edit.start).split("\n").length} · ${edit.before} → ${edit.after}`
			)
		}
		if (parseSync(file, text, { sourceType: "unambiguous" }).errors.length)
			throw new Error(`Edits would invalidate ${file}. No edits applied.`)
		pending.set(path, text)
	}
	if (dryRun || !pending.size) return { ...before, changes }
	for (const [file] of grouped) {
		const path = resolve(root, file)
		if (realpathSync(path) !== path || readFileSync(path, "utf8") !== originals.get(file))
			throw new Error(`Conflict: ${file} changed before writing. Stopping edits.`)
		writeFileSync(path, pending.get(path)!)
	}
	const report = await check(root, config, options)
	report.elapsedMs += before.elapsedMs
	report.changes = changes
	return report
}

export const watch = async (
	root: string,
	configPath: string | undefined,
	options: Options,
	output: (report: Report) => void,
	outputFile?: string
) => {
	const fingerprint = () => {
		const paths = listFiles(root).map((file) => resolve(root, file))
		if (configPath) paths.push(resolve(root, configPath))
		return paths
			.filter((path) => !outputFile || path !== resolve(root, outputFile))
			.map((path) => {
				const stat = statSync(path, { throwIfNoEntry: false, bigint: true })
				return `${path}:${stat?.mtimeNs}:${stat?.size}`
			})
			.join("\n")
	}
	let previous: string | undefined
	const controller = new AbortController()
	const stop = () => controller.abort()
	process.once("SIGINT", stop)
	process.once("SIGTERM", stop)
	try {
		while (!controller.signal.aborted) {
			const current = fingerprint()
			if (current !== previous) {
				previous = current
				const report = await check(root, loadConfig(root, configPath), options)
				output(report)
			}
			await delay(500, undefined, { signal: controller.signal }).catch((error) => {
				if (!controller.signal.aborted) throw error
			})
		}
	} finally {
		process.off("SIGINT", stop)
		process.off("SIGTERM", stop)
	}
	return 0
}
