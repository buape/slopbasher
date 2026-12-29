import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import {
	createConnection,
	DiagnosticSeverity,
	TextDocuments,
	TextDocumentSyncKind
} from "vscode-languageserver/node.js"
import { TextDocument } from "vscode-languageserver-textdocument"
import { check } from "./check.ts"
import { loadConfig } from "./config.ts"
import { formatBuffer } from "./format.ts"
import { listFiles } from "./project/discover.ts"
import { snapshotDependencies } from "./project/snapshot-dependencies.ts"

export const startEditor = (mode: "lint" | "format" | "both") => {
	const connection = createConnection(process.stdin, process.stdout)
	const documents = new TextDocuments(TextDocument)
	const roots = new Map<string, string>()
	const pending = new Map<string, ReturnType<typeof setTimeout>>()
	const generations = new Map<string, number>()
	let jobs = Promise.resolve()
	let stopped = false
	const location = (uri: string) => {
		if (!uri.startsWith("file:")) return
		const path = fileURLToPath(uri)
		const root = [...roots.values()]
			.filter((dir) => {
				const file = relative(dir, path)
				return !isAbsolute(file) && !/^\.\.(?:[/\\]|$)/.test(file)
			})
			.sort((a, b) => b.length - a.length)[0]
		if (root) return { root, file: relative(root, path) }
	}
	connection.onInitialize((params) => {
		for (const { uri } of params.workspaceFolders ?? [])
			if (uri.startsWith("file:")) roots.set(uri, fileURLToPath(uri))
		if (!roots.size && params.rootUri?.startsWith("file:"))
			roots.set(params.rootUri, fileURLToPath(params.rootUri))
		if (!roots.size && params.rootPath) roots.set(params.rootPath, params.rootPath)
		return {
			serverInfo: { name: "Slopbasher" },
			capabilities: {
				textDocumentSync: {
					openClose: true,
					change: TextDocumentSyncKind.Incremental,
					save: true
				},
				documentFormattingProvider: mode !== "lint",
				workspace: { workspaceFolders: { supported: true, changeNotifications: true } }
			}
		}
	})
	connection.onInitialized(() => {
		connection.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
			for (const { uri } of removed) roots.delete(uri)
			for (const { uri } of added)
				if (uri.startsWith("file:")) roots.set(uri, fileURLToPath(uri))
			for (const doc of documents.all()) {
				if (location(doc.uri)) refresh(doc.uri)
				else if (mode !== "format")
					void connection.sendDiagnostics({ uri: doc.uri, diagnostics: [] })
			}
		})
	})
	connection.onDocumentFormatting(({ textDocument }) => {
		if (mode === "lint") return []
		const doc = documents.get(textDocument.uri)
		const path = doc && location(doc.uri)
		if (!doc || !path) return []
		const text = doc.getText()
		const formatted = formatBuffer(
			path.root,
			loadConfig(path.root),
			path.file,
			Buffer.from(text)
		).toString()
		if (text === formatted) return []
		return [
			{
				range: { start: { line: 0, character: 0 }, end: doc.positionAt(text.length) },
				newText: formatted
			}
		]
	})
	const schedule = (root: string) => {
		if (mode === "format" || stopped) return
		const generation = (generations.get(root) ?? 0) + 1
		generations.set(root, generation)
		clearTimeout(pending.get(root))
		pending.set(
			root,
			setTimeout(() => {
				pending.delete(root)
				jobs = jobs
					.then(async () => {
						if (stopped || generations.get(root) !== generation) return
						const open = documents.all().flatMap((doc) => {
							const path = location(doc.uri)
							if (
								path?.root !== root ||
								path.file
									.split(/[/\\]/)
									.some((part) => ["node_modules", ".git", ".pi"].includes(part))
							)
								return []
							return [
								{ doc, file: path.file, text: doc.getText(), version: doc.version }
							]
						})
						if (!open.length) return
						const originals = [...listFiles(root), ...listFiles(root, true)]
						const buffers = new Map(open.map(({ file, text }) => [file, text]))
						const scratch = mkdtempSync(join(tmpdir(), "slopbasher-editor-"))
						try {
							const snapshotFiles = [...new Set([...originals, ...buffers.keys()])]
							for (const name of snapshotFiles) {
								const dest = join(scratch, name)
								mkdirSync(dirname(dest), { recursive: true })
								const buffer = buffers.get(name)
								if (buffer !== undefined) writeFileSync(dest, buffer)
								else copyFileSync(join(root, name), dest)
							}
							snapshotDependencies(realpathSync(root), scratch, snapshotFiles, true)
							const visible = new Set(listFiles(scratch))
							const paths = open
								.map(({ file }) => file)
								.filter((file) => visible.has(file))
							const report = paths.length
								? await check(scratch, loadConfig(scratch), {
										paths,
										snapshotFiles,
										editorRoot: root
									})
								: undefined
							if (stopped || generations.get(root) !== generation) return
							if (report?.coverage.failures.length)
								connection.console.warn(report.coverage.failures.join("\n"))
							for (const { doc, file, version } of open) {
								if (
									documents.get(doc.uri)?.version !== version ||
									location(doc.uri)?.root !== root
								)
									continue
								void connection.sendDiagnostics({
									uri: doc.uri,
									version,
									diagnostics: (report?.findings ?? [])
										.filter((finding) => finding.file === file)
										.map((finding) => {
											const start = {
												line: (finding.line ?? 1) - 1,
												character: (finding.column ?? 1) - 1
											}
											return {
												code: finding.rule,
												source: "Slopbasher",
												message: finding.message,
												severity:
													finding.severity === "error"
														? DiagnosticSeverity.Error
														: finding.severity === "warn"
															? DiagnosticSeverity.Warning
															: DiagnosticSeverity.Information,
												range: {
													start,
													end: doc.positionAt(doc.offsetAt(start) + 1)
												}
											}
										})
								})
							}
						} finally {
							rmSync(scratch, { recursive: true, force: true })
						}
					})
					.catch((error) =>
						connection.console.error(
							error instanceof Error ? error.message : String(error)
						)
					)
			}, 350)
		)
	}
	const refresh = (uri: string) => {
		const path = location(uri)
		if (path) schedule(path.root)
	}
	documents.onDidChangeContent(({ document }) => refresh(document.uri))
	documents.onDidSave(({ document }) => refresh(document.uri))
	documents.onDidClose(({ document }) => {
		refresh(document.uri)
		if (mode !== "format")
			void connection.sendDiagnostics({ uri: document.uri, diagnostics: [] })
	})
	connection.onDidChangeWatchedFiles(({ changes }) => {
		for (const { uri } of changes) refresh(uri)
	})
	connection.onShutdown(async () => {
		stopped = true
		for (const timer of pending.values()) clearTimeout(timer)
		await jobs
	})
	documents.listen(connection)
	connection.listen()
}
