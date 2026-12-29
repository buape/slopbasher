---
description: Format a file, verify formatting without writing, or check the Git index in a hook.
---

# Format code

Run these commands from the repository root:

| Command | Input | Result |
| --- | --- | --- |
| `bun x slopbasher format src/index.ts` | The working-tree file | Rewrites the file if formatting changes. |
| `bun x slopbasher format --check` | Eligible files across the checkout | Lists files that need formatting without writing. |
| `bun x slopbasher format --check --staged` | Files staged for the next commit | Checks the index without writing to the index or working tree. |

`format` without a path rewrites eligible files across the checkout. To review a smaller change, pass a file or directory and inspect `git diff` afterward.

:::note[Formatting and lint fixes]
`format` changes layout and style. Use [`fix --dry-run`](./diagnostics.md#preview-and-apply-a-fix) to preview a lint fix, such as replacing a relative import with a project alias.
:::

## Set the style for a project

The defaults are tabs, a width of 100 columns, no semicolons, and no trailing commas. Put shared formatting options under `format` in `slopbasher.jsonc`:

```jsonc title="slopbasher.jsonc"
{
  "format": {
    "tabWidth": 2,
    "printWidth": 80,
    "ignore": ["packages/create-carbon/template/"],
    "overrides": [
      { "files": ["fixtures/*.ts"], "options": { "semi": true } }
    ]
  }
}
```

Run `bun x slopbasher format --check fixtures` to check the result. Slopbasher respects `.gitignore`; use `format.ignore` for formatter-only exclusions. Lint ignores and inline lint suppressions do not change formatting.

A check returns `0` when files match, `1` when files need formatting, and `2` when formatting could not complete. To format an editor buffer over stdin, see the [CLI reference](./cli.md#formatting).
