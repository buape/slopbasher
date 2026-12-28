import { useFrontmatter, useHead, useNav, usePage, useSite } from "@rspress/core/runtime"
import {
	HomeLayout as BaseHomeLayout,
	Layout as BaseLayout,
	Link,
	Search
} from "@rspress/core/theme-original"
import { useState } from "react"
import "./index.css"

export * from "@rspress/core/theme-original"

export const Layout = () => {
	const { page } = usePage()
	const { site } = useSite()
	const href = new URL(page.routePath, site.siteOrigin).href
	useHead({ link: [{ rel: "canonical", href }], meta: [{ property: "og:url", content: href }] })
	return <BaseLayout />
}

export const Nav = () => {
	const { page } = usePage()
	const links = useNav()

	return (
		<header className="sb-header">
			<div className="sb-nav sb-frame">
				<Link href="/">
					<img src="/mark.svg" alt="Slopbasher" width="32" height="32" />
				</Link>
				<nav aria-label="Main navigation">
					{links.map((item) =>
						"link" in item && item.link ? (
							<Link
								key={item.link}
								href={item.link}
								aria-current={
									item.activeMatch &&
									new RegExp(item.activeMatch).test(page.routePath)
										? "location"
										: undefined
								}
							>
								{item.text}
							</Link>
						) : null
					)}
					<Search />
				</nav>
			</div>
		</header>
	)
}

const quickstart = "bun add -d slopbasher@beta\nbun x slopbasher check"

export const HomeLayout = () => {
	const { frontmatter } = useFrontmatter()
	const [opening, aside, closing] = (frontmatter.hero?.text ?? "").split(/(\([^)]*\))/)
	const [copyState, setCopyState] = useState("")

	if (import.meta.env.SSG_MD) return <BaseHomeLayout />

	return (
		<main className="sb-home">
			<section className="sb-cover sb-frame" aria-labelledby="sb-name">
				<img
					className="sb-cover__bug"
					src="/press-bug.svg"
					alt=""
					width="500"
					height="500"
				/>
				<h1 id="sb-name">
					<img
						src="/wordmark.svg"
						alt="Slopbasher"
						width="500"
						height="103"
						fetchPriority="high"
					/>
				</h1>
				<p className="sb-cover__line">
					{opening}
					<span>{aside}</span>
					{closing}
				</p>
			</section>
			<section className="sb-install" aria-labelledby="sb-install-heading">
				<div className="sb-install__content sb-frame">
					<h2 id="sb-install-heading">
						<Link href="/docs/">Run a check</Link>
					</h2>
					<pre>
						<code>{quickstart}</code>
					</pre>
					<button
						type="button"
						onClick={async () => {
							try {
								await navigator.clipboard.writeText(quickstart)
								setCopyState("Copied")
							} catch {
								setCopyState("Couldn’t copy. Select and copy the commands instead.")
							}
						}}
					>
						{copyState === "Copied" ? "Copied" : "Copy commands"}
					</button>
					<span
						className="sb-install__status"
						data-copied={copyState === "Copied"}
						role="status"
					>
						{copyState}
					</span>
				</div>
			</section>
		</main>
	)
}
