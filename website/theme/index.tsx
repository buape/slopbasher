import { useHead, usePage, useSite } from "@rspress/core/runtime"
import { Layout as BaseLayout, HomeLayout as BaseHomeLayout } from "@rspress/core/theme-original"
import Example from "./example.mdx"
import "./index.css"

export * from "@rspress/core/theme-original"

export const Layout = () => {
	const { page } = usePage()
	const { site } = useSite()
	const href = new URL(page.routePath, site.siteOrigin).href
	useHead({ link: [{ rel: "canonical", href }], meta: [{ property: "og:url", content: href }] })
	return <BaseLayout />
}

export const HomeLayout = () => (
	<BaseHomeLayout
		afterHero={
			<section className="rp-doc sb-example">
				<Example />
			</section>
		}
	/>
)
