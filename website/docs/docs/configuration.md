# Configure a project

Create `slopbasher.jsonc` at the repository root to change the defaults. Use one config file: `slopbasher.json` works too. This example treats discarded promise rejections as errors in the API and keeps the default warning elsewhere. To preview starter configuration, run `bun x slopbasher init`.

```json
{
  "$schema": "./node_modules/slopbasher/schema.json",
  "extends": ["buape"],
  "overrides": [
    {
      "files": ["apps/api/**/*.ts"],
      "rules": {
        "core/no-swallowed-error": "error"
      }
    }
  ]
}
```

Run `bun x slopbasher check apps/api` to see the level on matching files. The `rules` command shows workspace defaults, so a file override can differ from its output.

## Choose a starting point

Use `extends` to change the base preset. Leave it out to keep `buape`.

| Preset | Use it for |
| --- | --- |
| `recommended` | General checks such as broken imports and discarded failures. |
| `strict` | Recommended checks plus closer review of exports, cycles and type assertions. |
| `buape` | Strict checks plus team conventions such as arrow functions and import aliases. This is the default. |

The preset does not replace [pack detection](./detection.md). For example, `extends: ["recommended"]` keeps a detected React pack active.

## Check promise handling

Add `async-safety` to enable `typescript/no-floating-promises` and `typescript/no-misused-promises` as warnings:

```jsonc title="slopbasher.jsonc"
{ "extends": ["buape", "async-safety"] }
```

Run `bun x slopbasher check src` to see unhandled promise expressions and promises used in incompatible callbacks or conditions. The preset omits JSX attribute checks. To include them, set `"typescript/no-misused-promises": ["warn", { "checksVoidReturn": true }]` under `rules`. The separate `core/no-swallowed-error` rule checks rejection handlers that discard failures.

## Tune a pack or a rule

Use `packs` to change a whole group of checks and `rules` to change one check by ID. This example keeps the default preset, disables the docs pack, sets an export limit of 18 and turns off one AI-writing rule in sample conversations:

```json
{
  "packs": { "docs": "off" },
  "rules": {
    "architecture/max-exports": ["warn", { "max": 18 }]
  },
  "overrides": [
    {
      "files": ["examples/chat/**"],
      "rules": { "ai-writing/no-chatbot-replies": "off" }
    }
  ]
}
```

- **Pack modes:** `auto` follows detection. `on` enables the pack without detection and opts its base-preset rules in. `off` disables the pack. A rule may still need other packs or particular code or types to report a finding.
- **Rule levels:** `off`, `notice`, `warn` or `error`. Notices do not count toward `maxWarnings`. An explicit level takes precedence over preset and pack settings. Use an options tuple for [max-exports](/rules/architecture/max-exports) or a bundled JS/TS rule. The export limit must be a positive integer.

Turning off `docs` leaves `ai-writing` alone, so Markdown can still get AI-writing findings. The file override affects only `ai-writing/no-chatbot-replies`.

You can also list a pack in `extends`. Include a base preset too if you want to keep its general rules. Use `packs` to change pack settings without changing the base preset.

For `project/*`, existing project analysis settings can supply a level or exclusion. An explicit rule level takes precedence over the inherited level. Check the report notes for separate suppressions.

## Explain an inline exception

Use `slopbasher-disable-next-line` on the preceding line or `slopbasher-disable-line` on the same line. Name the rule and give a reason after `--`:

```ts
// slopbasher-disable-next-line typescript/no-explicit-any -- Matches the upstream callback type.
export type Callback = (...args: any[]) => void
```

Use a comma-separated list for multiple rules. Exceptions apply to findings on that line only, and Git comparisons still review added or retargeted exceptions. Oxlint and ESLint disable directives do not suppress Slopbasher findings.

## Limit a change to certain files

Use `overrides` with repository-relative globs, as in the sample conversation example. Matching overrides apply in order after the root settings. The last value for a key wins. If an override selects a base preset, it replaces the inherited base preset.

Root `ignore` patterns exclude findings even for explicitly enabled rules. Use an override instead when only one rule needs an exception.

## Register a shared control

If the dashboard’s button lives in a design package, point Slopbasher to its named value export:

```json
{
  "components": {
    "Button": "packages/design/src/Button.tsx"
  }
}
```

Use the path from the repository root. The file must export `Button`. Check the consuming workspace’s imports, then run `bun x slopbasher rules --why ui`.

## Other root settings

| Key | Example | Effect |
| --- | --- | --- |
| `registries` | `["currencies"]` | Add names to the [registry check](/rules/architecture/no-duplicated-registry). Exported names ending in `Registry` already qualify. |
| `configObjects` | `["globalConfig", "appConfig"]` | Set the list of configuration owners. The default is `["globalConfig"]`. |
| `stockPhrases` | `["welcome to this tutorial"]` | Replace the phrase list for [docs/no-stock-filler](/rules/docs/no-stock-filler). |
| `protectedFiles` | `["tools/verify/**"]` | Flag changes to additional paths for review in [Git comparisons](./ci.md). |
| `ignore` | `["fixtures/output/**"]` | Exclude findings by repository-relative path. |
| `maxWarnings` | `3` | Fail above this many warnings. Use a nonnegative integer. |

## Keep terminology consistent

Add `terminology` entries to check spelling in Markdown and MDX. For example, this entry checks headings and link labels for the product name:

```json
{
  "terminology": [
    { "term": "MessageKit", "replacement": "Message Kit", "scopes": ["heading", "link"] }
  ]
}
```

Omit `scopes` to check body text too. Set `matchCase: false` to match other capitalizations. Code, quotes, and URLs are outside these scopes.

Put formatter options and file exclusions under [`format`](./formatting.md#set-the-style-for-a-project) in the same file.

## Check a configuration

```sh
bun x slopbasher rules --all --config slopbasher.json
bun x slopbasher check --config slopbasher.json
```

Unknown keys, invalid levels and conflicting settings stop the run with exit code 2. If you use `--config` with a Git comparison, the file must be tracked in both snapshots.
