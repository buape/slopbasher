import {
	constants,
	copyFileSync,
	lstatSync,
	mkdirSync,
	readlinkSync,
	readdirSync,
	realpathSync,
	statSync,
	symlinkSync
} from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

// Recreate the installation topology. A directory symlink to the entire live
// node_modules would let a relative workspace link resolve in the live checkout.
export const snapshotDependencies = (
	checkout: string,
	snapshot: string,
	manifests: Iterable<string>,
	allowExternal = false
) => {
	const copied = new Set<string>()
	const copy = (from: string, to: string) => {
		if (copied.has(from)) return
		copied.add(from)
		const stat = lstatSync(from, { throwIfNoEntry: false })
		if (!stat) return
		if (stat.isDirectory()) {
			mkdirSync(to, { recursive: true })
			for (const entry of readdirSync(from)) copy(join(from, entry), join(to, entry))
		} else if (stat.isSymbolicLink()) {
			const link = readlinkSync(from)
			const absoluteTarget = resolve(dirname(from), link)
			const target = relative(checkout, absoluteTarget)
			const external = isAbsolute(target) || target === ".." || target.startsWith(`..${sep}`)
			// Git comparisons must not read linked packages outside the checkout.
			if (external && !allowExternal) return
			const rebound = external
				? absoluteTarget
				: relative(dirname(to), join(snapshot, target))
			// Keep the immediate target, not realpath: pnpm's graph uses intermediate links.
			let directory = true
			try {
				directory = statSync(from).isDirectory()
			} catch (error) {
				if (!(
					error &&
					typeof error === "object" &&
					"code" in error &&
					["ENOENT", "ELOOP"].includes(String(error.code))
				))
					throw error
			}
			symlinkSync(rebound || ".", to, directory ? "dir" : "file")
		} else if (stat.isFile()) copyFileSync(from, to, constants.COPYFILE_FICLONE)
	}
	for (const file of manifests) {
		if (file !== "package.json" && !file.endsWith("/package.json")) continue
		const path = join(dirname(file), "node_modules")
		const from = join(checkout, path)
		if (!lstatSync(from, { throwIfNoEntry: false })) continue
		// Refuse to traverse a symlinked ancestor outside the checkout's install tree.
		if (realpathSync(dirname(from)) !== dirname(from)) continue
		copy(from, join(snapshot, path))
	}
}
