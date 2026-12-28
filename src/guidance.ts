import { examples } from "./examples.ts"
import { catalog } from "./registry.ts"

export const guidance = catalog.map(([id, preset, severity, description]) => {
	const pack = id.split("/")[0]!
	return {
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
