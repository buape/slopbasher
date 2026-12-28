# Companion checks

Configure these eight rules in Oxlint. They are separate from the Slopbasher rule count.

| Oxlint rule | Buape setting |
| --- | --- |
| `eslint/max-lines` | Warn over 500 lines in implementation files. Exclude declarations, generated files and designated registries. |
| `node/no-process-env` | Error outside the designated environment configuration. |
| `eslint/no-empty` | Error on empty blocks, including catches. |
| `eslint/no-empty-function` | Warn on unintentional empty callbacks. |
| `eslint/no-alert` | Error in the UI. Use shared dialogs for alerts, prompts and confirmations. |
| `eslint/no-restricted-imports` | Error on unconditionally prohibited packages and paths. |
| `typescript/no-unnecessary-type-assertion` | Warn with type awareness. |
| `typescript/no-unused-vars` | Error under the project's naming policy. |

When `.oxlintrc.json` enables `func-style`, Slopbasher leaves declarations to Oxlint and checks function expressions. With `no-empty-function` enabled there, Oxlint owns empty callbacks. Check for overlaps yourself when using extended or executable linter configuration. Run Oxfmt and the project's typechecker independently.

## Review decisions

A low reference count doesn't decide whether a permission boundary belongs in its own function. Check tenant isolation, recovery, data freshness and ordering before merging similar code. Don't create a second caller to silence a warning.

In the UI, check keyboard behavior and accessibility before substituting a shared control. Review spacing, wording and visual hierarchy in context. Documentation should tell readers what to do next. A phrase match cannot establish who wrote it.
