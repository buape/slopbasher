import { closeSync, openSync, readSync } from "node:fs"
import { join } from "node:path"
import type { Emit } from "../check.ts"
import type { Project } from "../project/discover.ts"
import { locations } from "../project/source.ts"
import { historyPath } from "./prose.ts"

// https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing
// Describe the pattern, not the author. Don't copy arbitrary string contents into CI logs.
const patterns = [
	[
		"ai-writing/no-absence-narration",
		/\b(?:no\s+longer(?=\s+[a-z])|(?:(?:has|have|had)\s+been|was|were)\s+(?:removed|eliminated|deleted)|(?:we|i)\s+removed\s+(?:the|that|all)|(?:is|are)\s+(?:now\s+)?gone|(?:old|former|legacy|previous)\s+[\w-]+(?:\s+[\w-]+){0,2}\s+(?:is|are)\s+(?:absent|missing|removed|not\s+(?:included|shown|used|present))|(?:was|were)\s+(?:previously\s+)?missing\s+(?:from|in|the|a|an)|previously\s+(?:lacked|missing|absent|showed|displayed|included|rendered|supported|used|had|contained|required|exposed)|(?<!is )(?<!are )(?<!be )used\s+to\s+(?:show|display|include|render|support|use|have|contain|require|expose))\b/gi,
		"Change history in a description of current behavior."
	],
	[
		"ai-writing/no-absence-narration",
		/\b(?:(?:intentionally|deliberately|explicitly|specifically)\s+(?:omitted|absent|excluded|removed|left\s+out|not\s+(?:included|present|supported|shown|displayed|rendered)|does\s+not|doesn['’]t|do\s+not|don['’]t|avoids?|skips?|omits?|excludes?)|(?:is|are)\s+(?:absent|omitted|excluded|missing)\s+by\s+design)\b/gi,
		"Emphasis on an intentional omission."
	],
	[
		"ai-writing/no-absence-narration",
		/\b(?:(?:does\s+not|doesn['’]t|(?:we|they)\s+(?:do\s+not|don['’]t))\s+(?:include|show|display|render|contain|have|use|expose|mention|reference|provide|ship\s+with|(?:do|add|create|send|perform|run|generate|write|call)\s+(?:the|any|a|an|that|this|extra|additional))|there(?:['’]s|\s+(?:is|are))\s+(?:now\s+|intentionally\s+)?no\s+(?!such\b|need\b|way\b|match\b|longer\b)[\w-]+|there\s+(?:isn['’]t|aren['’]t)\s+(?:an?|any)|no\s+[\w-]+(?:\s+[\w-]+){0,3}[,.]\s+no\s+[\w-]+(?:\s+[\w-]+){0,3}[,.]\s+(?:and\s+)?no\s+[\w-]+)\b/gi,
		"Description focused on what is absent."
	],
	[
		"ai-writing/no-chatbot-replies",
		/\b(?:great\s+question!|(?:certainly|of\s+course|absolutely)!\s+here(?:['’]s|\s+is|\s+are)\b|you(?:['’]re|\s+are)\s+absolutely\s+right\b|hope\s+this\s+helps\b|let\s+me\s+know\s+if\s+you(?:['’]d|\s+would|\s+need|\s+want|\s+have)\b|would\s+you\s+like\s+me\s+to\b|is\s+there\s+anything\s+else\s+i\s+can\s+help\b)/gi,
		"Conversational reply or follow-up offer."
	],
	[
		"ai-writing/no-model-disclaimers",
		/\b(?:as\s+(?:an\s+ai(?:\s+(?:language\s+model|assistant)|(?=,))|a\s+large\s+language\s+model)|(?:as\s+of|up\s+to)\s+my\s+(?:last\s+)?(?:(?:knowledge|training)\s+)?(?:update|cut[ -]?off)|my\s+(?:training\s+data|knowledge)\s+(?:only\s+)?(?:goes|extends)\s+(?:up\s+)?to|i\s+(?:do\s+not|don['’]t)\s+have\s+(?:real[ -]time|live)\s+access\s+to)\b/gi,
		"Model self-reference or knowledge disclaimer."
	],
	[
		"ai-writing/no-stock-intros",
		/\b(?:let['’]s\s+(?:delve\s+(?:deeper\s+)?into|dive\s+(?:deep(?:er)?\s+)?(?:in|into)|take\s+a\s+deep\s+dive\s+into)|in\s+today['’]s\s+(?:fast[- ]paced|ever[- ](?:changing|evolving))\s+(?:digital\s+)?(?:world|landscape)|in\s+this\s+comprehensive\s+guide|without\s+further\s+ado|it(?:['’]s|\s+is)\s+(?:important|worth)\s+(?:to\s+note|noting)\s+that)\b/gi,
		"Stock introduction before the main point."
	],
	[
		"ai-writing/no-inflated-significance",
		/\b(?:(?:(?:stands?|serves?|standing|serving)\s+as|is)\s+(?:an?\s+)?(?:(?:lasting|powerful|enduring)\s+)?testament\s+to|(?:marks?|marking|represents?)\s+a\s+(?:pivotal|defining|watershed)\s+moment|play(?:s|ed|ing)?\s+a\s+(?:pivotal|crucial|vital)\s+role|(?:leaves?|left|leaving)\s+an\s+indelible\s+mark|(?:underscores|highlights|underscoring|highlighting)\s+(?:the|its)\s+(?:importance|significance)\s+of)\b/gi,
		"Stock claim about importance or legacy."
	],
	[
		"ai-writing/no-vague-attribution",
		/\b(?:(?:industry\s+)?experts|(?:some|many|several)\s+(?:critics|observers|analysts|researchers))\s+(?:generally\s+|widely\s+)?(?:agree|believe|argue|suggest|claim|have\s+(?:noted|argued|suggested))\b/gi,
		"Claim attributed to an unnamed group."
	],
	[
		"ai-writing/no-negative-parallelism",
		/\b(?:not\s+(?:just|merely|only)\s+(?=\S)[^.!?;"`\n]{1,100}?\s+but(?:\s+also)?|(?:it['’]s\s+not|it\s+is\s+not|it\s+isn['’]t)\s+(?=\S)[^.!?;,"`\n]{1,100}?,\s+it(?:['’]s|\s+is))\b/gi,
		"Formulaic negative contrast."
	],
	[
		"ai-writing/no-citation-artifacts",
		/(?:\bcontentReference\[oaicite:\d+\]|\[oaicite:\d+\]|\uE200cite\uE202turn\d+\w+|[?&](?:utm_source=(?:chatgpt\.com|openai|copilot\.com)|referrer=grok\.com)(?=[&#\s"'`)\]]|$))/gi,
		"Chatbot citation marker or referral parameter."
	],
	[
		"ai-writing/no-vocabulary-clusters",
		/\b(?:delve|intricate|tapestry|interplay|vibrant|pivotal|meticulously|seamlessly|multifaceted|transformative|groundbreaking|ever-evolving|landscape|showcasing|underscoring|fostering)\b/gi,
		"Cluster of stock vocabulary."
	]
] as const

const testPath = /(?:^|[./_-])(?:__tests__|tests?|specs?|e2e)(?:[./_-]|$)|(?:Test|Tests|Spec)\.\w+$/
const testDeclaration =
	/(?<![\w$.])(?:(?:Deno|Bun)\.)?(?:it|test|specify|scenario)(?:\.(?:only|skip|todo|concurrent))?\s*\(\s*["'`]|\b(?:def|fn|func|function|void)\s+[Tt]est|#\[test\]\s*(?:async\s+)?fn\s+|@Test\s+(?:(?:public|private|protected)\s+)?void\s+|(?<!\S)it\s+["']/g
const negativeName =
	/\b(?:does(?:n['’]t| not)|do(?:n['’]t| not)|should(?:n['’]t| not)|no longer|never|omits|excludes|is absent|has no|contains no|without (?:the |any )?(?:old|legacy|removed)|is\s+gone|was\s+removed|not present|not included|not shown|not rendered)\b|^\s*(?:no|without|removed)\s/i
const absenceAssertion =
	/\.not\.(?:to(?:HaveProperty|HaveBeenCalled|HaveTextContent|Contain|Include|Match|BeInTheDocument|BeVisible|BePresent|Exist|BeDefined)|include|contain|exist)|\bquery(?:All)?By\w+\([^\n;]{1,150}?\)\)\.toBeNull\(\)|\bassert(?:\.|_)?(?:not(?:In|Contains?|Present|Exists?|Called)|doesNotMatch|Absent)\s*\(|\bassert\s+[^\n;]{1,100}?\s+not\s+in\b|\bassert!?\s*\(\s*!\s*[\w.]+\.(?:contains|includes|has|exists)\b/gi

// Group titles separately so a test and its assertion never count as two cases.
const absenceTests = (text: string, at: ReturnType<typeof locations>, emit: Emit) => {
	for (const pattern of [testDeclaration, absenceAssertion]) {
		const nearby = []
		const names = pattern === testDeclaration
		const span = names ? 40 : 12
		for (const match of text.matchAll(pattern)) {
			if (names) {
				const title = text
					.slice(match.index + match[0].length, match.index + 200)
					.split(/["`\n(]|'\s*[,)]/, 1)[0]!
					.replaceAll("_", " ")
					.replace(/([a-z])([A-Z])/g, "$1 $2")
				if (!negativeName.test(title)) {
					nearby.length = 0
					continue
				}
			}
			const site = at(match.index)
			while (nearby.length && site.line - nearby[0]!.line > span) nearby.shift()
			nearby.push(site)
			if (nearby.length === 3) {
				const kind = names ? "test names" : "assertions"
				emit(
					"ai-writing/no-absence-tests",
					nearby[0]!,
					`Three nearby ${kind} focus on absence.`,
					{ related: nearby.slice(1) }
				)
				return
			}
		}
	}
}

// Stop at the first binary chunk rather than loading an entire asset into memory.
const readText = (path: string, buffer: Buffer) => {
	const fd = openSync(path, "r")
	try {
		let decoder: TextDecoder | undefined
		let text = ""
		for (;;) {
			const size = readSync(fd, buffer)
			if (!size) return text + (decoder?.decode() ?? "")
			const bytes = buffer.subarray(0, size)
			if (!decoder) {
				const bom = size >= 2 ? bytes.readUInt16BE() : 0
				decoder = new TextDecoder(
					bom === 0xfffe ? "utf-16le" : bom === 0xfeff ? "utf-16be" : "utf-8",
					{ fatal: true, ignoreBOM: true }
				)
			}
			const chunk = decoder.decode(bytes, { stream: true })
			if (chunk.includes("\0")) return
			text += chunk
		}
	} catch (error) {
		if (
			error instanceof TypeError &&
			"code" in error &&
			error.code === "ERR_ENCODING_INVALID_ENCODED_DATA"
		)
			return
		throw error
	} finally {
		closeSync(fd)
	}
}

export const aiWritingRules = (
	project: Project,
	emit: Emit,
	include: (file: string) => boolean
) => {
	const checked = new Set<string>()
	const skipped = new Set(project.skipped)
	const buffer = Buffer.allocUnsafe(64 * 1024)
	for (const file of project.files) {
		if (skipped.has(file) || !include(file)) continue
		const settings = project.scope(file)
		const enabled = patterns.filter(([id]) => settings.severity(id) !== "off")
		const checkTests = settings.severity("ai-writing/no-absence-tests") !== "off"
		if (!enabled.length && !checkTests) continue
		const source = project.sourcesByFile.get(file)
		const text = source?.text ?? readText(join(project.root, file), buffer)
		if (text === undefined || text.includes("\0")) {
			project.skipped.push(file)
			continue
		}
		checked.add(file)
		let at = source?.at
		const test = testPath.test(file) || text.search(testDeclaration) >= 0
		if (test && checkTests) {
			at ??= locations(file, text)
			absenceTests(text, at, emit)
		}
		const terms = new Map<string, number>()
		const history =
			historyPath.test(file) ||
			/(?:^|\/)(?:\.changeset|migrations?|migrating|upgrading|changes)(?:[./-]|$)/i.test(file)
		const omissions = new Set<number>()
		for (const [rule, pattern, message] of enabled) {
			if (rule === "ai-writing/no-absence-narration" && history) continue
			for (const match of text.matchAll(pattern)) {
				let start = match.index
				if (rule === "ai-writing/no-vocabulary-clusters") {
					const end = start + match[0].length
					for (const [word, offset] of terms)
						if (end - offset > 160 || /[.!?;"`|\n]/.test(text.slice(offset, start)))
							terms.delete(word)
					terms.set(match[0].toLowerCase(), start)
					if (terms.size < 3) continue
					start = Math.min(...terms.values())
					terms.clear()
				}
				at ??= locations(file, text)
				const site = at(start)
				if (rule === "ai-writing/no-absence-narration") {
					if (omissions.has(site.line)) continue
					// A single negative test title is not a cluster. Still check prose in test files.
					if (
						test &&
						text.slice(start - site.column + 1, start).search(testDeclaration) >= 0
					)
						continue
					omissions.add(site.line)
				}
				emit(rule, site, message)
			}
		}
	}
	return checked
}
