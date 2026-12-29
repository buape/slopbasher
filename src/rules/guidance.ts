import { examples } from "./examples.ts"
import { catalog } from "./registry.ts"
import { bundledDocs, isBundledRule } from "./bundled.ts"

export const guidance = catalog.map(([id, preset, severity, description]) => {
	const pack = id.split("/")[0]!
	if (isBundledRule(id))
		return {
			id,
			preset,
			severity,
			description,
			pack,
			source: "oxlint",
			title: description,
			why: "Bundled JavaScript and TypeScript rule.",
			language: "ts",
			example: "",
			alternative: "",
			limitations: "",
			action: `See [rule details and options](${bundledDocs(id)}).`,
			fixable: false,
			configuration: { rules: { [id]: severity } }
		}
	return {
		source: id.startsWith("project/") ? "project" : "slopbasher",
		id,
		preset,
		severity,
		description,
		...examples[id],
		pack,
		fixable: id === "imports/prefer-project-alias",
		configuration: {
			rules: { [id]: id === "architecture/max-exports" ? [severity, { max: 2 }] : severity }
		}
	}
})
