# Lint and typecheck

Run `bun x slopbasher check` to check both JavaScript and TypeScript correctness and project conventions. Run your TypeScript build or `tsc --noEmit` separately for compiler errors.

Configure lint rules in [Slopbasher](/docs/configuration). This configuration makes non-null assertions errors and permits an explicit `any` in one adapter:

```json
{
  "rules": { "typescript/no-non-null-assertion": "error" },
  "overrides": [
    {
      "files": ["src/adapters/legacy.ts"],
      "rules": { "typescript/no-explicit-any": "off" }
    }
  ]
}
```

## Check promise handling

To opt in to the type-aware promise rules while keeping the Buape defaults, add `async-safety`:

```json
{ "extends": ["buape", "async-safety"] }
```

`typescript/no-floating-promises` reports unhandled promise expressions. `typescript/no-misused-promises` reports promises passed to callbacks or conditions that don’t handle them. Both start at warning level when opted in. The preset skips JSX attributes so handlers that catch their own errors don’t dominate the report. To check those attributes too, set `"typescript/no-misused-promises": ["warn", { "checksVoidReturn": true }]`. Start with `check --changed` on an established project; it limits the report to new findings. `core/no-swallowed-error` separately catches rejection handlers that discard the error.

Use `slopbasher rules --all` for the available rule IDs and `slopbasher explain <rule>` to look up a finding. Oxlint and ESLint configuration and disable comments do not affect `slopbasher check`.
