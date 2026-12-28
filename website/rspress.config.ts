import { join } from "node:path"
import { defineConfig } from "@rspress/core"

export default defineConfig({
	root: join(__dirname, "docs"),
	title: "Slopbasher",
	description:
		"Check TypeScript projects against Buape conventions, from unused exports to Discord message policies.",
	siteOrigin: "https://slopbasher.buape.com",
	route: { cleanUrls: true },
	search: { mode: "local", codeBlocks: true },
	icon: "/mark.svg",
	logo: "/mark.svg",
	head: [
		["meta", { property: "og:site_name", content: "Slopbasher" }],
		["meta", { name: "theme-color", content: "#096959" }],
		["meta", { name: "twitter:card", content: "summary" }],
		["meta", { property: "og:image", content: "https://slopbasher.buape.com/mark.svg" }]
	],
	markdown: {
		link: { checkDeadLinks: true, checkAnchors: true },
		image: { checkDeadImages: true }
	},
	builderConfig: { performance: { buildCache: false } }
})
