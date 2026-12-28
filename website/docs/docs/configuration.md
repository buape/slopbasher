# Configure a project

Start with a change you can check. Suppose you want to treat discarded promise rejections as errors in the API while keeping the default warning elsewhere.

Create `slopbasher.json` or `slopbasher.jsonc` at the repository root. Use one file. To preview a starter configuration, run `bun x slopbasher init`.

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

| Preset | Use it for |
| --- | --- |
| `recommended` | General checks such as broken imports and discarded failures. |
| `strict` | Recommended checks plus closer review of exports, cycles and type assertions. |
| `buape` | Both sets plus team conventions such as arrow functions and import aliases. This is the default. |

Technology packs follow [automatic detection](./detection.md). To request one explicitly, include its name in `extends` or set its mode under `packs`.

## Tune a pack or a rule

This configuration starts with general checks, sets a limit of 18 callable exports per file and makes an exception for sample conversations:

```json
{
  "extends": ["recommended"],
  "packs": { "react": "auto" },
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

- **Pack modes:** `auto` follows detection, `on` requests the pack and `off` disables it. Enabling a pack still requires the code or types the rule examines.
- **Rule levels:** `off`, `warn` or `error`. An explicit level wins over pack settings. Only [max-exports](/rules/architecture/max-exports) accepts an options tuple. Its limit must be a positive integer.
- **Overrides:** use repository-relative globs. Matching entries apply in order after root settings. The last value for a key wins. An override that selects a base preset replaces the inherited base selection.
- **Ignore:** root `ignore` patterns exclude findings even for explicitly enabled rules. Prefer an override when only one rule needs an exception.

For `project/*`, existing project analysis settings can supply a level or exclusion. An explicit rule level takes precedence over the inherited level. Check the report notes for separate suppressions.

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
| `protectedFiles` | `["tools/verify/**"]` | Require review for additional paths in [Git comparisons](./ci.md). |
| `ignore` | `["fixtures/output/**"]` | Exclude findings by repository-relative path. |
| `maxWarnings` | `3` | Fail above this many warnings. Use a nonnegative integer. |

## Check a configuration

```sh
bun x slopbasher rules --all --config slopbasher.json
bun x slopbasher check --config slopbasher.json
```

Unknown keys, invalid levels and conflicting settings stop the run with exit code 2. If you use `--config` with a Git comparison, the file must be tracked in both snapshots.
