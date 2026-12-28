#!/usr/bin/env node
import { existsSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { createInterface } from "node:readline/promises"
import { version } from "../../package.json" with { type: "json" }
import { check, selectedWorkspaces } from "../check.ts"
import { loadConfig, packs } from "../config.ts"
import { compareGit } from "../git.ts"
import { discover } from "../project/discover.ts"
import { graphLevels } from "../project/graph.ts"
import type { Report } from "../report.ts"
import { guidance } from "../rules/guidance.ts"
import { fix, watch } from "./operations.ts"
import { palette, render } from "./render.ts"

const help = `slopbasher ${version}
Usage: slopbasher [check] [paths...] [options]
       slopbasher stats [paths...]
       slopbasher fix [paths...] [--dry-run]
       slopbasher watch [paths...]
       slopbasher rules [--all | --why <pack>]
       slopbasher explain <rule>
       slopbasher init [--yes]

  --staged               Inspect index content with fast local rules
  --changed <ref>        Report new findings since the merge base
  --workspace <name>     Limit output, not analysis, to one package
  --config <path>        Read a JSON or JSONC configuration
  --format <format>      text (default), json, sarif, github
  --output <path>        Write the report to a file
  --max-warnings <n>     Fail above the warning budget
  --no-color             Plain diagnostics
  -h, --help             Show this help
  -v, --version          Print the version`

const main = async () => {
	const { values, positionals } = parseArgs({
		args: process.argv.slice(2),
		allowPositionals: true,
		options: {
			help: { type: "boolean", short: "h" },
			version: { type: "boolean", short: "v" },
			"no-color": { type: "boolean" },
			workspace: { type: "string" },
			staged: { type: "boolean" },
			"dry-run": { type: "boolean" },
			changed: { type: "string" },
			config: { type: "string" },
			format: { type: "string", default: "text" },
			output: { type: "string" },
			"max-warnings": { type: "string" },
			all: { type: "boolean" },
			why: { type: "string" },
			yes: { type: "boolean" }
		}
	})
	const colors = palette(
		!!process.stdout.isTTY &&
			!values.output &&
			!values["no-color"] &&
			!process.env.NO_COLOR &&
			process.env.TERM !== "dumb"
	)
	const { bold, dim, cyan, green } = colors
	if (values.help || values.version) {
		console.log(
			values.help
				? help.replace(/^slopbasher .+$/m, bold).replace(/^  -.+?(?=  )/gm, cyan)
				: version
		)
		return 0
	}
	const command =
		positionals[0] &&
		["check", "stats", "rules", "explain", "init", "fix", "watch"].includes(positionals[0])
			? positionals.shift()!
			: "check"
	const format = values.format
	if (!["text", "json", "github", "sarif"].includes(format))
		throw new Error(`Unknown format: ${format}`)
	if (
		(["explain", "init"].includes(command) && values.workspace) ||
		(!["check", "stats", "fix", "watch"].includes(command) &&
			values["max-warnings"] !== undefined) ||
		(command === "explain" && values.config)
	)
		throw new Error("These options do not apply to this command.")
	if (command !== "rules" && (values.all || values.why))
		throw new Error("--all and --why require rules")
	if (command !== "init" && values.yes) throw new Error("--yes requires init")
	if (command !== "fix" && values["dry-run"]) throw new Error("--dry-run requires fix")
	if ((values.staged || values.changed !== undefined) && !["check", "stats"].includes(command))
		throw new Error("Git scopes only support check and stats")
	if (!["check", "stats", "fix", "watch"].includes(command) && !["text", "json"].includes(format))
		throw new Error("Use text or json for this command.")
	if (values["max-warnings"] !== undefined && !/^\d+$/.test(values["max-warnings"]))
		throw new Error("--max-warnings must be a nonnegative integer")
	const maxWarnings =
		values["max-warnings"] === undefined ? undefined : Number(values["max-warnings"])
	const output = (text: string) => {
		if (values.output) writeFileSync(values.output, text + "\n")
		else console.log(text)
	}
	if (command === "init") {
		if (positionals.length || values.config || values.output)
			throw new Error("Usage: slopbasher init [--yes]")
		if (["slopbasher.json", "slopbasher.jsonc"].some((path) => existsSync(path)))
			throw new Error("Configuration already exists.")
		const contents = JSON.stringify(
			{ $schema: "./node_modules/slopbasher/schema.json", extends: ["buape"] },
			null,
			2
		)
		output(contents)
		if (!values.yes) {
			if (!process.stdin.isTTY) return 0
			const prompt = createInterface({ input: process.stdin, output: process.stderr })
			try {
				if (!/^y(es)?$/i.test(await prompt.question("Write slopbasher.json? [y/N] ")))
					return 0
			} finally {
				prompt.close()
			}
		}
		writeFileSync("slopbasher.json", contents + "\n", { flag: "wx" })
		return 0
	}
	if (command === "explain") {
		const rule = guidance.find(({ id }) => id === positionals[0])
		if (!rule || positionals.length !== 1)
			throw new Error("Expected one known rule ID. Run slopbasher rules --all.")
		const {
			id,
			preset,
			severity,
			title,
			why,
			example,
			action,
			alternative,
			limitations,
			configuration,
			fixable
		} = rule
		output(
			format === "json"
				? JSON.stringify(rule, null, 2)
				: [
						bold(title),
						`${cyan(id)}  ${dim(preset)} · ${colors[severity](severity)}${fixable ? green(" · fix --dry-run") : ""}`,
						why.replaceAll("`", ""),
						`${bold("Example")}\n${example}`,
						`${green(action)}\n\n${alternative}`,
						limitations.replaceAll("`", ""),
						`${bold("Example config:")} ${JSON.stringify(configuration)}`
					].join("\n\n")
		)
		return 0
	}
	const root = process.cwd()
	const stats = command === "stats"
	const originals = format === "text" && !stats ? new Map<string, string>() : undefined
	const print = (report: Report) =>
		output(render(report, format, { stats, colors, originals, dryRun: values["dry-run"] }))
	const options = { workspace: values.workspace, maxWarnings, originals }
	if (values.staged || values.changed !== undefined) {
		if (
			!["check", "stats"].includes(command) ||
			(values.staged && values.changed !== undefined) ||
			positionals.length
		)
			throw new Error("Use --staged or --changed <ref> alone, without path filters.")
		const report = await compareGit(!!values.staged, values.changed, values.config, options)
		print(report)
		return report.status
	}
	const config = loadConfig(root, values.config)
	if (command === "rules") {
		if (positionals.length || (values.all && values.why))
			throw new Error("Usage: slopbasher rules [--all | --why <pack>]")
		if (values.why && !packs.some((pack) => pack === values.why))
			throw new Error(`Unknown pack: ${values.why}`)
		const project = discover(root, config)
		const levels =
			project.manifest &&
			!values.why &&
			project.workspaces.some((ws) =>
				project.settings(ws.dir, new Set(ws.reasons.keys())).active.has("project")
			)
				? await graphLevels(root)
				: undefined
		const result = selectedWorkspaces(project, values.workspace).map((ws) => {
			const settings = project.settings(ws.dir, new Set(ws.reasons.keys()))
			const detection = packs
				.filter((name) => !values.why || name === values.why)
				.map((name) => ({
					name,
					active: settings.active.has(name),
					mode: settings.modes.get(name) ?? "auto",
					evidence: [...(ws.reasons.get(name) ?? [])]
				}))
			const rules = guidance
				.map(({ id, preset, fixable }) => {
					const level = settings.severity(id)
					const inherited =
						level !== "off" && !settings.explicit.has(id) ? levels?.get(id) : undefined
					return {
						id,
						preset,
						severity: inherited ?? level,
						source: id.startsWith("project/") ? "project" : "slopbasher",
						fixable,
						origin: settings.explicit.has(id)
							? "config"
							: inherited
								? "project settings"
								: preset
					}
				})
				.filter((row) => values.all || row.severity !== "off")
			return { workspace: ws.name, detection, rules: values.why ? [] : rules }
		})
		output(
			format === "json"
				? JSON.stringify(result, null, 2)
				: result
						.map((ws) =>
							[
								bold(ws.workspace),
								...ws.detection
									.filter((d) => values.all || values.why || d.active)
									.map(
										(d) =>
											`  ${cyan(d.name)}: ${d.active ? green("enabled") : dim("disabled")} (${d.mode}) · ${d.evidence.join(", ") || "no matching evidence"}`
									),
								...ws.rules.map(
									(r) =>
										`  ${colors[r.severity](r.severity.padEnd(5))} ${r.id}  ${dim(`${r.source} · ${r.preset}${r.origin === r.preset ? "" : " · " + r.origin}`)}${r.fixable ? green(" · fixable") : ""}`
								)
							].join("\n")
						)
						.join("\n\n")
		)
		return 0
	}
	const scoped = { ...options, paths: positionals }
	if (command === "watch") return watch(root, values.config, scoped, print, values.output)
	const report =
		command === "fix"
			? await fix(root, config, scoped, !!values["dry-run"])
			: await check(root, config, scoped)
	print(report)
	return report.status
}

try {
	process.exitCode = await main()
} catch (error) {
	const message = error instanceof Error ? error.message : String(error)
	if (
		process.argv.includes("--format=json") ||
		process.argv[process.argv.indexOf("--format") + 1] === "json"
	)
		console.log(JSON.stringify({ schemaVersion: 1, status: 2, error: message }))
	else {
		const { error } = palette(!!process.stderr.isTTY && !process.argv.includes("--no-color"))
		console.error(`${error("slopbasher:")} ${message}`)
	}
	process.exitCode = 2
}
