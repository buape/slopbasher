import { getCommitInfo, getPullRequestInfo } from "@changesets/get-github-info"
import type { ChangelogFunctions } from "@changesets/types"

// "match what you skip, capture what you want": the left alternative
// consumes markdown links so the right alternative only matches bare refs
const linkifyIssueRefs = (
	line: string,
	{ serverUrl, repo }: { serverUrl: string; repo: string }
) => {
	return line.replace(/\[.*?\]\(.*?\)|\B#([1-9]\d*)\b/g, (match, issue) =>
		// PRs and issues are the same thing on GitHub (to some extent, of course)
		// this relies on GitHub redirecting from /issues/1234 to /pull/1234 when necessary
		issue ? `[#${issue}](${serverUrl}/${repo}/issues/${issue})` : match
	)
}

const GITHUB_SERVER_URL = process.env.GITHUB_SERVER_URL || "https://github.com"

const ignoredUsers = new Set(["4shadowed", "rubyrunsstuff", "kevinatbuape", "buapebot", "renovate"])

const changelogFunctions: ChangelogFunctions = {
	getDependencyReleaseLine: async (changesets, dependenciesUpdated, options) => {
		const repo = options?.repo
		if (typeof repo !== "string" || !repo)
			throw new Error("Set changelog.repo in .changeset/config.json.")
		if (dependenciesUpdated.length === 0) return ""

		const changesetLink = `- Updated dependencies [${(
			await Promise.all(
				changesets.map(async (cs) => {
					if (cs.commit && process.env.GITHUB_TOKEN) {
						const info = await getCommitInfo({ repo, commit: cs.commit })
						return info?.commit.markdownLink
					}
				})
			)
		)
			.filter((_) => _)
			.join(", ")}]:`

		const updatedDependenciesList = dependenciesUpdated.map(
			(dependency) => `  - ${dependency.name}@${dependency.newVersion}`
		)

		return [changesetLink, ...updatedDependenciesList].join("\n")
	},
	getReleaseLine: async (changeset, _type, options) => {
		const repo = options?.repo
		if (typeof repo !== "string" || !repo)
			throw new Error("Set changelog.repo in .changeset/config.json.")
		let prFromSummary: number | undefined
		let commitFromSummary: string | undefined
		const usersFromSummary: string[] = []

		const replacedChangelog = changeset.summary
			.replace(/^\s*(?:pr|pull|pull\s+request):\s*#?(\d+)/im, (_, pr) => {
				const num = Number(pr)
				if (!Number.isNaN(num)) prFromSummary = num
				return ""
			})
			.replace(/^\s*commit:\s*([^\s]+)/im, (_, commit) => {
				commitFromSummary = commit
				return ""
			})
			.replace(/^\s*(?:author|user):\s*@?([^\s]+)/gim, (_, user) => {
				if (!ignoredUsers.has(String(user).toLowerCase())) {
					usersFromSummary.push(user)
				}
				return ""
			})
			.trim()

		const [firstLine = "", ...futureLines] = replacedChangelog
			.split("\n")
			.map((l) => l.trimEnd())

		const pull = process.env.GITHUB_TOKEN ? prFromSummary : undefined
		const commit = process.env.GITHUB_TOKEN ? commitFromSummary || changeset.commit : undefined
		const info =
			pull !== undefined
				? await getPullRequestInfo({ repo, pull })
				: commit
					? await getCommitInfo({ repo, commit })
					: undefined
		const pullLink = info?.pull?.markdownLink
		const commitLink =
			pull !== undefined && commitFromSummary
				? `[\`${commitFromSummary.slice(0, 7)}\`](${GITHUB_SERVER_URL}/${repo}/commit/${commitFromSummary})`
				: info?.commit?.markdownLink

		const users = usersFromSummary.length
			? usersFromSummary
					.map(
						(userFromSummary) =>
							`[@${userFromSummary}](${GITHUB_SERVER_URL}/${userFromSummary})`
					)
					.join(", ")
			: info?.author?.login.toLowerCase() === "4shadowed"
				? undefined
				: info?.author?.markdownLink

		const prefix = `${pullLink ? ` ${pullLink}` : ""}${commitLink ? ` ${commitLink}` : ""}`

		const releaseLine = `\n\n-${prefix ? `${prefix} -` : ""} ${linkifyIssueRefs(firstLine, {
			serverUrl: GITHUB_SERVER_URL,
			repo
		})}`
		const futureReleaseLines = futureLines
			.map(
				(l) =>
					`  ${linkifyIssueRefs(l, {
						serverUrl: GITHUB_SERVER_URL,
						repo
					})}`
			)
			.join("\n")
		const thanks = users ? ` Thanks ${users}!` : ""

		return `${releaseLine}${futureReleaseLines ? `\n${futureReleaseLines}` : ""}${thanks}`
	}
}

export default changelogFunctions
