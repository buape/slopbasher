# Contribute to Slopbasher

Install the checkout's dependencies and build the CLI:

```sh
bun install --frozen-lockfile
bun run build
```

From the root of a project you want to inspect, run the built CLI with Node:

```sh
node /path/to/slopbasher/dist/index.js check
```

To try the packaged CLI, run `bun pm pack` in the Slopbasher checkout, then install the tarball in a disposable project with its package manager.

## Work on the docs

```sh
bun run docs:dev
```

Edit the guide and reference under `website/docs/docs/`. Rule pages are generated from `src/rules/` and `scripts/docs.ts`.

Before submitting, run `bun run typecheck`, `bun run format:check`, and `bun run docs:build`. The docs build checks internal links and anchors.
