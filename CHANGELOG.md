# slopbasher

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
