import { existsSync, readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, isAbsolute, relative, resolve, sep, win32 } from "node:path"
import { readJson } from "../config.ts"
import { codeFile, readSource } from "./source.ts"
import { Visitor } from "oxc-parser"

// Unresolved declarations and exports can replace a usable type with an error type.
export const missingSnapshotDeclarations = new Set([
	2304, 2305, 2306, 2307, 2459, 2614, 2688, 2724, 2792, 6053, 7016, 1192
])

const inside = (root: string, candidate: string) => {
	const path = relative(root, candidate)
	return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`)
}
const absolute = (path: string) =>
	isAbsolute(path) || win32.isAbsolute(path) || /^file:/i.test(path)

// The type-aware executable has no filesystem callback. Reject nonportable
// compiler inputs before passing the snapshot to either TypeScript engine.
export const validateSnapshotPaths = (directory: string, files: string[]) => {
	const root = realpathSync(directory)
	const checkPath = (file: string, key: string, from: string, value: unknown) => {
		if (typeof value !== "string") return
		const target = resolve(from, value.replace(/^\$\{configDir\}(?:[\\/]|$)/, ""))
		if (
			!absolute(value) &&
			inside(root, target) &&
			(!existsSync(target) || inside(root, realpathSync(target)))
		)
			return
		throw new Error(`${file}: ${key} must resolve inside the analysis snapshot (${value}).`)
	}
	// Include inherited project configs with nonstandard names and installed
	// configs referenced through a bare package name.
	const seen = new Set<string>()
	const manifestTargets = (path: string) => {
		const file = relative(root, path)
		const pkg = readJson(path)
		const targets = (value: unknown): void => {
			if (typeof value === "string" && /^(?:[./\\]|file:|[a-z]:[/\\])/i.test(value))
				checkPath(file, "package entry", dirname(path), value)
			else if (value && typeof value === "object")
				for (const child of Object.values(value)) targets(child)
		}
		for (const key of ["types", "typings", "main", "exports", "imports", "typesVersions"])
			targets(pkg?.[key])
		return pkg
	}
	const config = (path: string) => {
		if (!existsSync(path)) return
		const resolved = realpathSync(path)
		if (!inside(root, resolved))
			throw new Error(
				`${relative(root, path)}: TypeScript configuration resolves outside the analysis snapshot.`
			)
		path = resolved
		if (seen.has(path)) return
		seen.add(path)
		const file = relative(root, path)
		const from = dirname(path)
		const data = readJson(path)
		if (!data || typeof data !== "object" || Array.isArray(data)) return
		const options = data.compilerOptions ?? {}
		if (options.noCheck === true)
			throw new Error(
				`${file}: compilerOptions.noCheck disables TypeScript analysis required by Git checks.`
			)
		for (const key of [
			"baseUrl",
			"rootDir",
			"outDir",
			"outFile",
			"declarationDir",
			"mapRoot",
			"sourceRoot",
			"tsBuildInfoFile"
		])
			checkPath(file, `compilerOptions.${key}`, from, options[key])
		for (const key of ["typeRoots", "rootDirs"])
			for (const value of Array.isArray(options[key]) ? options[key] : [])
				checkPath(file, `compilerOptions.${key}`, from, value)
		const base =
			typeof options.baseUrl === "string"
				? resolve(from, options.baseUrl.replace(/^\$\{configDir\}(?:[\\/]|$)/, ""))
				: from
		for (const values of Object.values(options.paths ?? {}))
			for (const value of Array.isArray(values) ? values : [])
				checkPath(file, "compilerOptions.paths", base, value)
		for (const key of ["files", "include", "exclude"])
			for (const value of Array.isArray(data[key]) ? data[key] : [])
				checkPath(file, key, from, value)
		for (const ref of Array.isArray(data.references) ? data.references : []) {
			checkPath(file, "references.path", from, ref?.path)
			if (typeof ref?.path !== "string") continue
			const target = resolve(from, ref.path)
			config(/\.jsonc?$/i.test(target) ? target : resolve(target, "tsconfig.json"))
		}
		for (const value of [data.extends].flat()) {
			if (typeof value !== "string") continue
			checkPath(file, "extends", from, value)
			if (value.startsWith(".")) {
				const target = resolve(from, value)
				if (/\.jsonc?$/i.test(target)) config(target)
				else {
					config(`${target}.json`)
					config(resolve(target, "tsconfig.json"))
				}
				continue
			}
			// Package exports may map the requested config to a different file.
			const require = createRequire(path)
			for (const spec of [value, `${value}.json`]) {
				let resolved: string
				try {
					resolved = require.resolve(spec)
				} catch {
					continue
				}
				if (/\.jsonc?$/i.test(resolved)) config(resolved)
			}
			for (let folder = from; inside(root, folder); folder = dirname(folder)) {
				const target = resolve(folder, "node_modules", value)
				if (/\.jsonc?$/i.test(target)) config(target)
				else {
					config(`${target}.json`)
					config(resolve(target, "tsconfig.json"))
					const manifest = resolve(target, "package.json")
					if (existsSync(manifest)) {
						const pkg = manifestTargets(manifest)
						const custom = pkg?.tsconfig
						checkPath(relative(root, manifest), "tsconfig", target, custom)
						if (typeof custom === "string") config(resolve(target, custom))
					}
				}
				if (folder === root) break
			}
		}
	}
	for (const file of files) {
		const path = resolve(root, file)
		if (/(?:^|\/)(?:tsconfig|jsconfig)(?:\.[^/]+)?\.jsonc?$/i.test(file)) config(path)
		if (/(?:^|\/)package\.json$/.test(file) && existsSync(path)) manifestTargets(path)
		if (!codeFile.test(file) || !existsSync(path)) continue
		const text = readFileSync(path, "utf8")
		if (!/[/.\\\\:]/.test(text)) continue
		const { parsed } = readSource(root, file, text)
		const from = dirname(path)
		const importPath = (value: string) => {
			if (value.startsWith(".") || absolute(value)) checkPath(file, "import", from, value)
		}
		for (const item of parsed.module.staticImports) importPath(item.moduleRequest.value)
		for (const item of parsed.module.staticExports)
			for (const entry of item.entries)
				if (entry.moduleRequest) importPath(entry.moduleRequest.value)
		new Visitor({
			ImportExpression(node) {
				if (node.source.type === "Literal" && typeof node.source.value === "string")
					importPath(node.source.value)
			},
			TSImportType(node) {
				if (node.source.type === "Literal" && typeof node.source.value === "string")
					importPath(node.source.value)
			},
			TSExternalModuleReference(node) {
				if (node.expression.type === "Literal" && typeof node.expression.value === "string")
					importPath(node.expression.value)
			},
			CallExpression(node) {
				const arg = node.arguments[0]
				if (
					node.callee.type === "Identifier" &&
					node.callee.name === "require" &&
					arg?.type === "Literal" &&
					typeof arg.value === "string"
				)
					importPath(arg.value)
			}
		}).visit(parsed.program)
		for (const match of text.matchAll(
			/^\s*\/\/\/\s*<reference\b[^>]*?\b(?:path|types)\s*=\s*["']([^"']+)["']/gm
		))
			checkPath(file, "reference path", from, match[1])
	}
}
