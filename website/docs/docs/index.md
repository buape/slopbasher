# Getting started

Run Slopbasher from the root of a checkout you trust. It checks JavaScript and TypeScript, follows references across workspaces and reviews Markdown. A docs-only checkout needs no package manifest.

## Install the beta

```sh
bun add -d slopbasher@beta
bun x slopbasher check
```

## Install a local build

In the Slopbasher checkout, use Bun to produce a tarball:

```sh
bun install --frozen-lockfile
bun pm pack
```

In the project you want to check, install the tarball as a development dependency. Replace the example path with the file Bun printed.

```sh
bun add -d ../slopbasher/slopbasher-VERSION.tgz
bun x slopbasher rules
bun x slopbasher check
```

The first command after installation lists the active rules in each workspace. The second runs a read-only check with the Buape preset. You don't need to run `init`.

If you're working directly from source, run `bun /path/to/slopbasher/index.ts check` from the target project. Examples below use `slopbasher` on your PATH. Use `bun x slopbasher` for a local installation.

## Investigate a finding

```sh
slopbasher stats
slopbasher explain imports/no-single-use-export
```

If an export has one verified reference, open the reported consumer. A formatter used only by checkout might belong there. A permission check can deserve its own module even with one caller. Neither finding authorizes deleting the code.

Read [diagnostics](./diagnostics.md) for reference counts and exit codes, or [check a pull request](./ci.md) without failing on every existing finding.
