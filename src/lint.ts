import { spawnSync } from "node:child_process"
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { z } from "zod"
import type { Emit, Options } from "./check.ts"
import { listFiles, type Project } from "./project/discover.ts"
import { snapshotDependencies } from "./project/snapshot-dependencies.ts"
import { missingSnapshotDeclarations } from "./project/snapshot-paths.ts"
import { editorImports } from "./project/editor-imports.ts"
import { codeFile, readSource } from "./project/source.ts"
import { bundledRules, isBundledRule, typedRules } from "./rules/bundled.ts"

const require = createRequire(import.meta.url)
const output = z.object({
	diagnostics: z.array(
		z.object({
			code: z.string().optional(),
			message: z.string(),
			help: z.string().optional(),
			filename: z.string(),
			labels: z.array(z.object({ span: z.object({ offset: z.int().nonnegative() }) }))
		})
	),
	number_of_files: z.int().nonnegative(),
	number_of_rules: z.int().nonnegative()
})
// Replace only the legacy keyword in real comments, preserving bytes and positions.
const legacy = /^(\s*)(?:eslint|oxlint)(?=-(?:disable|enable))/

export const bundledLint = (
	project: Project,
	include: (file: string) => boolean,
	emit: Emit,
	{
		snapshotFiles,
		gitSnapshot,
		editorRoot
	}: Pick<Options, "snapshotFiles" | "gitSnapshot" | "editorRoot">
) => {
	const groups = new Map<string, string[]>()
	for (const { file } of project.sources) {
		if (!include(file)) continue
		const settings = project.scope(file)
		const rules = Object.fromEntries(
			[...bundledRules].flatMap((id) => {
				const level = settings.severity(id)
				if (level === "off") return []
				const options = settings.bundledOptions(id)
				const severity = level === "notice" ? "warn" : level
				return [[id, options.length ? [severity, ...options] : severity]]
			})
		)
		if (!Object.keys(rules).length) continue
		const key = JSON.stringify(rules)
		const files = groups.get(key) ?? []
		files.push(file)
		groups.set(key, files)
	}
	if (!groups.size) return false
	const engine = join(dirname(require.resolve("oxlint/package.json")), "bin/oxlint")
	const typeAware = [...groups.keys()].some((key) =>
		Object.keys(JSON.parse(key)).some((id) => typedRules.has(id))
	)
	const backend = typeAware
		? createRequire(require.resolve("oxlint-tsgolint/package.json")).resolve(
				`@oxlint-tsgolint/${process.platform}-${process.arch}/tsgolint${process.platform === "win32" ? ".exe" : ""}`
			)
		: undefined
	const root = mkdtempSync(join(tmpdir(), "slopbasher-lint-"))
	try {
		const config = join(root, "config.json")
		const cwd = join(root, "sources")
		const candidates = typeAware
			? (snapshotFiles ?? listFiles(project.root, true)).filter(
					(file) =>
						/\.(?:[cm]?[jt]sx?|jsonc?)$/i.test(file) &&
						existsSync(join(project.root, file))
				)
			: [...groups.values()].flat()
		const remapped = new Map<
			string,
			{ text: string; edits: ReturnType<typeof editorImports> }
		>()
		for (const file of candidates) {
			const path = join(cwd, file)
			mkdirSync(dirname(path), { recursive: true })
			const source =
				project.sourcesByFile.get(file) ??
				(typeAware && editorRoot && codeFile.test(file)
					? readSource(project.root, file)
					: undefined)
			if (!source) {
				copyFileSync(join(project.root, file), path)
				continue
			}
			let text = source.text
			for (const comment of source.parsed.comments) {
				const prefix = legacy.exec(comment.value)
				if (!prefix) continue
				const offset = comment.start + 2 + prefix[1]!.length
				text = text.slice(0, offset) + "------" + text.slice(offset + 6)
			}
			if (typeAware && editorRoot) {
				const edits = editorImports(source, editorRoot, cwd)
				if (edits.length) {
					for (const { start, end, text: replacement } of [...edits].reverse())
						text = text.slice(0, start) + replacement + text.slice(end)
					remapped.set(file, { text, edits })
				}
			}
			writeFileSync(path, text)
		}
		if (typeAware && snapshotFiles)
			snapshotDependencies(project.root, cwd, snapshotFiles, !!editorRoot && !gitSnapshot)
		else if (typeAware)
			for (const ws of project.workspaces) {
				const modules = join(ws.path, "node_modules")
				if (!existsSync(modules)) continue
				const target = join(cwd, ws.dir)
				mkdirSync(target, { recursive: true })
				symlinkSync(modules, join(target, "node_modules"), "junction")
			}
		for (const [key, files] of groups) {
			const rules = JSON.parse(key)
			writeFileSync(
				config,
				JSON.stringify({
					plugins: ["typescript", "oxc", "unicorn"],
					categories: { correctness: "off" },
					options: { respectEslintDisableDirectives: false },
					env: { browser: true, node: true },
					rules
				})
			)
			const typed = Object.keys(rules).some((id) => typedRules.has(id))
			// Bound command-line length.
			let index = 0
			while (index < files.length) {
				const args: string[] = []
				let bytes = 0
				do {
					const path = `./${files[index++]!}`
					args.push(path)
					bytes += Buffer.byteLength(path) + 1
				} while (index < files.length && bytes + Buffer.byteLength(files[index]!) < 24000)
				const result = spawnSync(
					process.execPath,
					[
						engine,
						...(typed
							? ["--type-aware", ...(gitSnapshot ? ["--type-check"] : [])]
							: []),
						"--config",
						config,
						"--disable-nested-config",
						"--no-ignore",
						"--format",
						"json",
						"--",
						...args
					],
					{
						cwd,
						env: typed
							? { ...process.env, OXLINT_TSGOLINT_PATH: backend }
							: process.env,
						encoding: "utf8",
						timeout: 30000,
						maxBuffer: 32 * 1024 * 1024,
						windowsHide: true
					}
				)
				if (
					result.error ||
					result.signal ||
					(result.status !== 0 && result.status !== 1) ||
					!result.stdout
				)
					throw new Error(
						result.error?.message ??
							(result.stderr?.trim() || `exit ${result.status ?? result.signal}`)
					)
				const parsed = output.parse(JSON.parse(result.stdout))
				if (
					parsed.number_of_files !== args.length ||
					parsed.number_of_rules !== Object.keys(rules).length
				)
					throw new Error(
						`Checked ${parsed.number_of_files}/${args.length} files and ${parsed.number_of_rules}/${Object.keys(rules).length} rules.`
					)
				for (const item of parsed.diagnostics) {
					const match = /^(\w[\w-]*)\(([\w-]+)\)$/.exec(item.code ?? "")
					const id = match && `${match[1]}/${match[2]}`
					const file = relative(cwd, resolve(cwd, item.filename)).split("\\").join("/")
					if (
						typed &&
						gitSnapshot &&
						match?.[1] === "typescript" &&
						/^TS\d+$/.test(match[2] ?? "")
					) {
						if (missingSnapshotDeclarations.has(Number(match[2]?.slice(2))))
							throw new Error(
								`${file}: ${item.message} Typed Git checks need snapshot-visible declarations.`
							)
						continue
					}
					const source = project.sourcesByFile.get(file)
					const span = item.labels[0]?.span
					if (!id || !isBundledRule(id) || !Object.hasOwn(rules, id) || !source || !span)
						throw new Error(
							`${file}: ${item.code ? `${item.code}: ` : ""}${item.message}`
						)
					const mapping = remapped.get(file)
					const offset = Buffer.from(mapping?.text ?? source.text)
						.subarray(0, span.offset)
						.toString().length
					let shift = 0
					let original = offset
					for (const edit of mapping?.edits ?? []) {
						if (offset < edit.start + shift) break
						if (offset < edit.start + shift + edit.text.length) {
							original = edit.start
							break
						}
						shift += edit.text.length - (edit.end - edit.start)
						original = offset - shift
					}
					const message =
						mapping && editorRoot
							? item.message.replaceAll(cwd, editorRoot)
							: item.message
					emit(id, source.at(original), message, { action: item.help })
				}
			}
		}
		return true
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}
