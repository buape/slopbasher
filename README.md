# Slopbasher

Static analysis for Buape projects. Install the beta in the project you want to check:

```sh
bun add -d slopbasher@beta
bun x slopbasher check
```

## Development

Run `bun install --frozen-lockfile` in this checkout. `bun run check` builds the CLI and runs it on Slopbasher itself.

- [Getting started](https://slopbasher.buape.com/docs/) · [CLI](https://slopbasher.buape.com/docs/cli) · [Rule reference](https://slopbasher.buape.com/rules/)
- `bun run typecheck` checks the CLI and website.
- `bun run docs:dev` starts Rspress. `bun run docs:build` generates the rule reference and builds `website/doc_build/`.
- `bun pm pack` creates a local CLI tarball.

## Releases

Run `bun run changeset` for a CLI change. Select `slopbasher`, choose a bump and use the commit title as the summary. Commit the generated Markdown file with the change.

On `main`, CLI changes with a pending changeset publish a timestamped build to `beta`. To publish another beta, run **Release** on `main`. For a stable release:

1. Merge **Pending Releases** to stage the version on npm.
2. Review the version and `latest` tag in npm’s **Staged Packages** tab. Approve with 2FA.
3. GitHub checks npm hourly and creates the tag and release from the published commit. Run **Finalize stable release** on `main` to check immediately.
