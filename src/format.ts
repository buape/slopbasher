import { spawnSync } from "node:child_process"
import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import ignore from "ignore"
import type { Config } from "./config.ts"
import { excludedDirectories, listFiles } from "./project/discover.ts"

const require = createRequire(import.meta.url)
const defaults = {
	useTabs: true,
	tabWidth: 4,
	printWidth: 100,
	semi: false,
	trailingComma: "none",
	sortPackageJson: false
}

const legacyConfigs = [
	".oxfmtrc.json",
	".oxfmtrc.jsonc",
	"oxfmt.config.ts",
	"oxfmt.config.mts",
	"oxfmt.config.cts",
	"oxfmt.config.js",
	"oxfmt.config.mjs",
	"oxfmt.config.cjs"
]

const runFormatter = (
	config: Config,
	files: Map<string, Buffer>,
	check: boolean,
	stdin?: { file: string; input: Buffer }
) => {
	const { ignore: ignored, ...format } = config.format ?? {}
	const binary = join(dirname(require.resolve("oxfmt/package.json")), "bin/oxfmt")
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "slopbasher-format-")))
	try {
		const cwd = join(dir, "project")
		mkdirSync(cwd)
		// Keep the generated config at the virtual project root for relative globs.
		const generated = join(cwd, ".oxfmtrc.json")
		for (const [file, content] of files) {
			const path = join(cwd, file)
			mkdirSync(dirname(path), { recursive: true })
			writeFileSync(path, content)
		}
		writeFileSync(
			generated,
			JSON.stringify({
				...defaults,
				...format,
				ignorePatterns: [...(ignored ?? []), ...legacyConfigs.map((name) => `**/${name}`)]
			})
		)
		const args = stdin
			? ["--stdin-filepath", `./${stdin.file}`]
			: check
				? ["--check", "."]
				: ["--write", "."]
		const result = spawnSync(
			process.execPath,
			[
				binary,
				"--config",
				generated,
				"--disable-nested-config",
				"--no-ignore=cli,vcs",
				"--no-error-on-unmatched-pattern",
				...args
			],
			{
				cwd,
				input: stdin?.input,
				timeout: 45000,
				maxBuffer: 32 * 1024 * 1024,
				windowsHide: true
			}
		)
		if (
			result.error ||
			result.signal ||
			(result.status !== 0 && !(check && result.status === 1))
		) {
			const message = `${result.stdout?.toString() ?? ""}${result.stderr?.toString() ?? ""}`
				.trim()
				.replaceAll(cwd + "/", "")
			throw new Error(
				`Formatting incomplete: ${result.error?.message ?? (message || `exit ${result.status ?? result.signal}`)}`
			)
		}
		const changed = new Map<string, Buffer>()
		if (!check && !stdin)
			for (const [file, before] of files) {
				const after = readFileSync(join(cwd, file))
				if (!before.equals(after)) changed.set(file, after)
			}
		return { status: result.status ?? 2, output: result.stdout, changed }
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

export const formatBuffer = (root: string, config: Config, file: string, input: Buffer) => {
	const name = relative(root, resolve(root, file)).split("\\").join("/")
	if (!name || isAbsolute(name) || name === ".." || name.startsWith("../"))
		throw new Error("Format a file inside the project.")
	const parts = name.split("/")
	if (legacyConfigs.includes(parts.at(-1)!)) return input
	const filters: { dir: number; filter: ReturnType<typeof ignore> }[] = []
	for (let i = 0; i < parts.length; i++) {
		const dir = join(root, ...parts.slice(0, i))
		const entry = join(dir, parts[i]!)
		const directory = i < parts.length - 1
		if (
			lstatSync(entry, { throwIfNoEntry: false })?.isSymbolicLink() ||
			(directory && excludedDirectories.has(parts[i]!))
		)
			return input
		const gitignore = join(dir, ".gitignore")
		if (existsSync(gitignore))
			filters.push({ dir: i, filter: ignore().add(readFileSync(gitignore, "utf8")) })
		let ignored = false
		for (const { dir: parent, filter } of filters) {
			const state = filter.test(parts.slice(parent, i + 1).join("/") + (directory ? "/" : ""))
			if (state.ignored) ignored = true
			if (state.unignored) ignored = false
		}
		if (ignored) return input
	}
	return runFormatter(config, new Map(), false, { file: name, input }).output
}

export const formatFiles = (root: string, config: Config, paths: string[], check: boolean) => {
	root = realpathSync(root)
	const targets = paths.map((path) => relative(root, resolve(root, path)).split("\\").join("/"))
	if (targets.some((path) => isAbsolute(path) || path === ".." || path.startsWith("../")))
		throw new Error("Format paths inside the project.")
	const files = new Map(
		listFiles(root)
			.filter(
				(file) =>
					!legacyConfigs.includes(file.split("/").at(-1)!) &&
					(!targets.length ||
						targets.some((p) => !p || file === p || file.startsWith(p + "/")))
			)
			.map((file) => [file, readFileSync(join(root, file))])
	)
	const report = runFormatter(config, files, check)
	if (!check) {
		for (const [file] of report.changed) {
			const path = join(root, file)
			if (realpathSync(path) !== path || !files.get(file)!.equals(readFileSync(path)))
				throw new Error(`Conflict: ${file} changed before formatting. No writes applied.`)
		}
		for (const [file, after] of report.changed) writeFileSync(join(root, file), after)
	}
	return report
}
