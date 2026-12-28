import { join } from "node:path"
import { defineConfig } from "@rspress/core"

export default defineConfig({
	root: join(__dirname, "docs"),
	title: "Slopbasher",
	description:
		"Use Slopbasher to review project dependencies, TypeScript, React, Discord messages and writing from the command line.",
	siteOrigin: "https://slopbasher.buape.com",
	route: { cleanUrls: true },
	search: { mode: "local", codeBlocks: true },
	themeConfig: { darkMode: "force-dark" },
	icon: "/mark.svg",
	logo: "/mark.svg",
	head: [
		["meta", { property: "og:site_name", content: "Slopbasher" }],
		["meta", { name: "theme-color", content: "#19231a" }],
		["meta", { name: "twitter:card", content: "summary" }],
		["meta", { property: "og:image", content: "https://slopbasher.buape.com/mark.svg" }]
	],
	markdown: {
		link: { checkDeadLinks: true, checkAnchors: true },
		image: { checkDeadImages: true }
	},
	builderConfig: {
		html: {
			tags: [
				{
					tag: "script",
					attrs: { id: "discord:component-embed", type: "application/json" },
					children: JSON.stringify({
						component: {
							type: 17,
							components: [
								{
									type: 12,
									items: [
										{
											media: { url: "https://slopbasher.buape.com/hero.png" },
											description: "No description"
										}
									]
								},
								{
									type: 1,
									components: [
										{
											type: 2,
											style: 5,
											url: "https://slopbasher.buape.com/docs",
											label: "Docs"
										},
										{
											type: 2,
											style: 5,
											url: "https://slopbasher.buape.com/rules",
											label: "Rules"
										},
										{
											type: 2,
											style: 5,
											url: "https://github.com/buapeops/slopbasher",
											label: "GitHub"
										}
									]
								}
							]
						}
					})
				}
			]
		},
		performance: { buildCache: false }
	}
})
