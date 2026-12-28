# Run Slopbasher alongside Oxlint

Use separate commands so a failed job tells you where to look. For a Bun project that already has Oxlint, Oxfmt and TypeScript installed, these scripts give each tool a clear job:

```json
{
  "scripts": {
    "lint": "oxlint .",
    "format:check": "oxfmt --check .",
    "typecheck": "tsc --noEmit",
    "review": "slopbasher check"
  }
}
```

Run `bun run review` to check project conventions and cross-file relationships. Run `bun run typecheck` to catch compiler errors. A successful review alone tells you little about whether the project compiles.

## Buape’s Oxlint settings

Configure these rules in Oxlint. They complement the [Slopbasher rules](/rules/).

| Oxlint rule | Team setting |
| --- | --- |
| `eslint/max-lines` | Warn above 500 lines in implementation files. Exclude declarations, generated files and designated registries. |
| `node/no-process-env` | Restrict environment reads to the environment configuration. |
| `eslint/no-empty` | Error on empty blocks, including catches. |
| `eslint/no-empty-function` | Error on unintentional empty callbacks. |
| `eslint/no-alert` | Use shared dialogs in the UI. |
| `eslint/no-restricted-imports` | Error on imports the project forbids everywhere. |
| `typescript/no-unnecessary-type-assertion` | Warn with type awareness. |
| `typescript/no-unused-vars` | Error according to the project’s naming policy. |

## Avoid duplicate reports

If `.oxlintrc.json` enables `func-style`, Slopbasher leaves function declarations to Oxlint and still checks [function expressions](/rules/core/arrow-functions). With `no-empty-function` enabled, Oxlint owns empty callbacks.

That distinction matters for this line:

```ts
await save().catch(() => undefined)
```

The callback has an expression. It also turns a rejected save into a fulfilled promise. [Discarded errors](/rules/core/no-swallowed-error) explains how to keep the failure visible to the caller.

Check the coverage notes to see which checks Slopbasher handed to Oxlint. If your Oxlint settings come from an extended or executable config, compare the two reports before deciding which tool should own a rule.
