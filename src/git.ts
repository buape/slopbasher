import { execFileSync, spawnSync } from "node:child_process"
import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { Visitor } from "oxc-parser"
import { loadConfig, readJson } from "./config.ts"
import { check, statusOf, type Options } from "./check.ts"
import { comparePolicy } from "./git-policy.ts"
import { graphPolicy } from "./project/graph.ts"
import { codeFile, readSource } from "./project/source.ts"
import { summarize, type Finding } from "./report.ts"
import { formatFiles } from "./format.ts"
import { snapshotDependencies } from "./project/snapshot-dependencies.ts"

const git = (args: string[], input?: string) =>
	execFileSync("git", ["--no-optional-locks", ...args], {
		input,
		timeout: 30000,
		maxBuffer: 256 * 1024 * 1024,
		stdio: ["pipe", "pipe", "pipe"]
	})
const tracked = (ref?: string) => {
	const listing = git(ref ? ["ls-tree", "-rz", ref] : ["ls-files", "--stage", "-z"])
		.toString()
		.split("\0")
		.filter(Boolean)
	const records = new Map<string, string>()
	for (const row of listing) {
		const path = row.slice(row.indexOf("\t") + 1)
		const [mode, second, third] = row.slice(0, row.indexOf("\t")).split(" ")
		if (!ref && third !== "0")
			throw new Error(`Resolve merge conflicts before checking ${path}.`)
		if (!mode?.startsWith("100")) {
			if (
				mode === "120000" &&
				/(?:^|\/)(?:\.[\w-]*ignore|.*\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|mdx?|markdown|css))$/.test(
					path
				)
			)
				throw new Error(`Cannot verify symlinked source or policy: ${path}`)
			continue
		}

		if (
			path.split("/").some((part) => [".git", "..", "node_modules"].includes(part)) ||
			path.startsWith("/")
		)
			throw new Error(`Unsafe repository path: ${path}`)
		records.set(path, (ref ? third : second)!)
	}
	return records
}
const materialize = (
	dir: string,
	records: Map<string, string>,
	working = false,
	linkModules = true
) => {
	mkdirSync(dir)
	const files = [...records.keys()]
	if (working) {
		const directories = new Map([[".", true]])
		const checkDirectory = (directory: string): boolean => {
			const known = directories.get(directory)
			if (known !== undefined) return known
			const stat = checkDirectory(dirname(directory))
				? lstatSync(directory, { throwIfNoEntry: false })
				: undefined
			if (stat?.isSymbolicLink())
				throw new Error(`Cannot verify symlinked working directory: ${directory}`)
			const exists = stat?.isDirectory() ?? false
			directories.set(directory, exists)
			return exists
		}
		for (const file of files) {
			const stat = checkDirectory(dirname(file))
				? lstatSync(file, { throwIfNoEntry: false })
				: undefined
			if (stat?.isSymbolicLink())
				throw new Error(`Cannot verify symlinked working file: ${file}`)
			if (!stat?.isFile()) {
				records.delete(file)
				continue
			}
			mkdirSync(dirname(join(dir, file)), { recursive: true })
			copyFileSync(file, join(dir, file))
		}
	} else {
		for (let i = 0; i < files.length; i += 100) {
			const batch = files.slice(i, i + 100)
			const blobs = git(
				["cat-file", "--batch"],
				batch.map((path) => records.get(path)).join("\n") + "\n"
			)
			let offset = 0
			for (const file of batch) {
				const end = blobs.indexOf(10, offset)
				const [hash, type, size] = blobs.toString("utf8", offset, end).split(" ")
				if (hash !== records.get(file) || type !== "blob" || !size)
					throw new Error(`Cannot load ${file} from Git`)
				const bytes = blobs.subarray(end + 1, end + 1 + Number(size))
				mkdirSync(dirname(join(dir, file)), { recursive: true })
				writeFileSync(join(dir, file), bytes, { flag: "wx" })
				offset = end + 2 + bytes.length
			}
		}
	}
	if (linkModules) snapshotDependencies(realpathSync(process.cwd()), dir, records.keys())
}
// Zero-context ranges preserve identity across line shifts, but never credit a replaced line.
const changedRanges = (before: string, after: string) => {
	const result = spawnSync(
		"git",
		[
			"diff",
			"--no-index",
			"--no-color",
			"--no-ext-diff",
			"--no-textconv",
			"--text",
			"--inter-hunk-context=0",
			"--unified=0",
			"--",
			before,
			after
		],
		{ encoding: "utf8", timeout: 30000, maxBuffer: 256 * 1024 * 1024 }
	)
	if (result.error || (result.status !== 0 && result.status !== 1))
		throw new Error(
			"Cannot compare source locations: " + (result.error?.message ?? result.stderr)
		)
	return [...result.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(
		([, old, n, now, m]) => [Number(old), Number(n ?? 1), Number(now), Number(m ?? 1)] as const
	)
}

export const formatIndex = (path?: string) => {
	if (git(["rev-parse", "--show-prefix"]).toString().trim())
		throw new Error("Run staged format checks from the repository root.")
	const configPath = path && relative(process.cwd(), resolve(path))
	const records = tracked()
	if (path && (!configPath || !records.has(configPath)))
		throw new Error("Staged formatting requires a tracked configuration file.")
	const changed = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--"])
		.toString()
		.split("\0")
		.filter((file) => records.has(file))
	if (!changed.length) return { status: 0, output: "No staged files to format.\n" }
	const dir = mkdtempSync(join(tmpdir(), "slopbasher-format-index-"))
	try {
		const root = join(dir, "index")
		materialize(root, records, false, false)
		return formatFiles(root, loadConfig(root, configPath || undefined), changed, true)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

export const compareGit = async (
	staged: boolean,
	ref: string | undefined,
	path: string | undefined,
	options: Options
) => {
	if (git(["rev-parse", "--show-prefix"]).toString().trim())
		throw new Error("Run Git checks from the repository root.")
	const configPath = path ? relative(process.cwd(), resolve(path)) : undefined
	if (configPath === "" || configPath?.split("/").includes("node_modules"))
		throw new Error("Use a tracked configuration file.")
	if (configPath?.startsWith(".."))
		throw new Error("Git checks require a tracked config inside the project.")
	let ancestor = "HEAD"
	if (!staged) {
		if (!ref || ref.startsWith("-")) throw new Error("Expected a merge-base reference.")
		try {
			ancestor = git(["merge-base", ref, "HEAD"]).toString().trim()
		} catch {
			throw new Error(
				`Cannot find merge base with ${ref}. Fetch the base and sufficient history.`
			)
		}
	}
	const dir = mkdtempSync(join(tmpdir(), "slopbasher-"))
	try {
		const base = join(dir, "base"),
			current = join(dir, "current")
		let old: Map<string, string>
		try {
			old = tracked(ancestor)
		} catch (error) {
			if (!staged || git(["rev-list", "--all", "--max-count=1"]).length) throw error
			old = new Map()
		}
		const next = tracked()
		if (configPath && (!old.has(configPath) || !next.has(configPath)))
			throw new Error("Explicit Git configuration must exist in both snapshots.")
		materialize(base, old)
		materialize(current, next, !staged)
		const changes = new Set(
			[...new Set([...old.keys(), ...next.keys()])].filter(
				(f) =>
					!old.has(f) ||
					!next.has(f) ||
					(staged
						? old.get(f) !== next.get(f)
						: !readFileSync(join(base, f)).equals(readFileSync(join(current, f))))
			)
		)
		const trusted = loadConfig(base, configPath),
			proposed = loadConfig(current, configPath)
		const configFile =
			configPath ??
			["slopbasher.json", "slopbasher.jsonc"].find((f) => changes.has(f)) ??
			"slopbasher.json"
		const policy = await comparePolicy(
			base,
			current,
			trusted,
			proposed,
			[...next.keys()],
			changes,
			configFile,
			changedRanges
		)
		// Compare both trees with the same discovery filters and project analysis policy.
		for (const file of changes) {
			const a = join(base, file),
				b = join(current, file)
			if (graphPolicy.file.test(file) || /(?:^|\/)\.gitignore$/.test(file)) {
				if (old.has(file)) {
					mkdirSync(dirname(b), { recursive: true })
					copyFileSync(a, b)
				} else if (next.has(file)) rmSync(b)
			}
			if ((file === "package.json" || file.endsWith("/package.json")) && next.has(file)) {
				const before = old.has(file) ? readJson(a) : {},
					after = readJson(b)
				if (
					JSON.stringify(graphPolicy.manifest(before)) !==
					JSON.stringify(graphPolicy.manifest(after))
				) {
					graphPolicy.restore(after, before)
					writeFileSync(b, JSON.stringify(after, null, 2))
				}
			}
		}
		const previous = staged
			? undefined
			: await check(base, trusted, {
					...options,
					snapshotFiles: [...old.keys()],
					gitSnapshot: true
				})
		if (previous?.coverage.failures.length)
			throw new Error(`Base analysis incomplete: ${previous.coverage.failures.join("; ")}`)
		const report = await check(current, trusted, {
			...options,
			localOnly: staged,
			snapshotFiles: [...next.keys()],
			gitSnapshot: true
		})
		const counts = new Map<string, number>()
		const renamed = new Map<string, string>()
		const names = staged
			? []
			: git([
					"diff",
					"--no-ext-diff",
					"--name-status",
					"-z",
					"--find-renames",
					ancestor,
					"--"
				])
					.toString()
					.split("\0")
		for (let i = 0; i < names.length - 1;) {
			const kind = names[i++]!,
				from = names[i++]!
			if (kind.startsWith("R")) renamed.set(from, names[i++]!)
		}
		const diffs = new Map<string, ReturnType<typeof changedRanges>>()
		// A diff can align two identical statements in different functions.
		const owners = new Map<string, Array<{ start: number; end: number; name: string }>>()
		const ownerOf = (dir: string, f: Finding) => {
			if (!f.line || !codeFile.test(f.file)) return
			const path = join(dir, f.file)
			if (!existsSync(path)) return
			let spans = owners.get(path)
			if (!spans) {
				const source = readSource(dir, f.file)
				const ranges: NonNullable<ReturnType<typeof owners.get>> = []
				const add = (node: { start: number; end: number }, name?: string) => {
					if (name)
						ranges.push({
							start: source.at(node.start).line,
							end: source.at(node.end).line,
							name
						})
				}
				new Visitor({
					VariableDeclarator(n) {
						if (n.id.type === "Identifier") add(n, n.id.name)
					},
					FunctionDeclaration(n) {
						add(n, n.id?.name)
					},
					ClassDeclaration(n) {
						add(n, n.id?.name)
					},
					MethodDefinition(n) {
						add(n, source.text.slice(n.key.start, n.key.end))
					}
				}).visit(source.parsed.program)
				spans = ranges
				owners.set(path, spans)
			}
			return spans.filter((s) => s.start <= f.line! && s.end >= f.line!).map((s) => s.name)
		}
		const fingerprint = (f: Finding, prior = false) => {
			const file = prior ? (renamed.get(f.file) ?? f.file) : f.file
			const message =
				prior && file !== f.file ? f.message.replaceAll(f.file, file) : f.message
			let line = f.line
			if (prior && line && changes.has(file) && existsSync(join(current, file))) {
				let ranges = diffs.get(file)
				if (!ranges) {
					ranges = changedRanges(join(base, f.file), join(current, file))
					diffs.set(file, ranges)
				}
				let shift = 0
				for (const [start, removed, , added] of ranges) {
					if (line < start || (!removed && line === start)) break
					if (line < start + removed) return undefined
					shift += added - removed
				}
				line += shift
			}
			const symbol = prior && f.symbol === f.file ? file : f.symbol
			const owner = changes.has(file) ? ownerOf(prior ? base : current, f) : undefined
			return JSON.stringify([
				f.rule,
				file,
				f.severity,
				symbol,
				owner,
				line,
				f.column,
				message
			])
		}
		for (const f of previous?.findings ?? []) {
			const key = fingerprint(f, true)
			if (!key) continue
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
		report.findings = report.findings.filter((f) => {
			if (staged) return changes.has(f.file)
			const key = fingerprint(f)
			if (!key) return true
			const count = counts.get(key) ?? 0
			if (!count) return true
			counts.set(key, count - 1)
			return false
		})
		report.findings.push(...policy)
		report.findings.sort(
			(a, b) =>
				a.file.localeCompare(b.file) ||
				(a.line ?? 0) - (b.line ?? 0) ||
				a.rule.localeCompare(b.rule)
		)
		report.summary = summarize(report.findings)
		report.coverage.notes = report.coverage.notes.filter(
			(note) => !note.startsWith("Policy checks require ")
		)
		report.coverage.engines.push("policy")
		report.coverage.notes.push(
			staged
				? `Index snapshot: ${changes.size} changed paths; reporting staged files only.`
				: `Compared against ${ancestor} under base policy; included newly affected unchanged files.`
		)
		report.elapsedMs += previous?.elapsedMs ?? 0
		report.status = statusOf(
			report,
			Math.min(options.maxWarnings ?? Infinity, trusted.maxWarnings ?? Infinity)
		)
		return report
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}
