# slopbasher

## 0.2.0

### Minor Changes

- [`ec3bac7`](https://github.com/buape/slopbasher/commit/ec3bac762c8bbd07efadb048f6e66d0ff8e77307) - Bundle Oxlint and Oxfmt behind `slopbasher check` and `slopbasher format`. Configure both engines in Slopbasher, use one syntax for inline lint exceptions, and review staged or changed files against Git snapshots. Add opt-in promise checks and Markdown/MDX terminology checks.

- [`d11e2ad`](https://github.com/buape/slopbasher/commit/d11e2ad5895b7e28b93da6eed2b9b65cd1b0b419) - Add VS Code format-on-save and live lint diagnostics through the Oxc extension using the workspace’s Slopbasher install and configuration.

### Patch Changes

- [`fd160c3`](https://github.com/buape/slopbasher/commit/fd160c3eac858ff6cd79e7f42d697ab0217ffe48) - Detect unrelated type assertions hidden behind a local `const` that widens a known value to `unknown` or `any`.

## 0.1.1

### Patch Changes

- [`faf78b5`](https://github.com/buape/slopbasher/commit/faf78b56ef6dce77291871b9f2a9f0300a8d3ad8) - Keep Carbon commands and listeners in their own modules when the only reference is a direct client registration. Report optional peer dependencies only when the package root loads them eagerly, not when a separate integration uses them.

## 0.1.0

### Minor Changes

- [`a9c56d7`](https://github.com/buape/slopbasher/commit/a9c56d7dfff6c3e17f97b89ad07bfa8076b5895b) - feat: warn about AI writing patterns across repository text

- [`c1bae64`](https://github.com/buape/slopbasher/commit/c1bae649ec9e8443c672daf5ed53b11b6378935b) - feat: add the Slopbasher CLI with 68 rules and automatic workspace detection

### Patch Changes

- [`46f64bb`](https://github.com/buape/slopbasher/commit/46f64bb4ecaf317208a2486874bd93b33b62c8df) - Report `policy/protect-checks` findings as notices by default. Notices flag changes for review without failing CI or counting toward the warning budget. Proven policy regressions still fail by default.

- [`684dc16`](https://github.com/buape/slopbasher/commit/684dc1609f071536f68d915d6ea5b572a484bc44) - feat: group CLI findings by file and highlight errors, warnings and verified edits

- [`a9c56d7`](https://github.com/buape/slopbasher/commit/a9c56d7dfff6c3e17f97b89ad07bfa8076b5895b) - docs: explain each rule with a worked example in the CLI and guides
