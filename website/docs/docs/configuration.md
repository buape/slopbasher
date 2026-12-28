# Configuration

Create **one** of `slopbasher.json` or `slopbasher.jsonc` in the root. Use `slopbasher init` for a preview. The schema ships with the CLI.

```json
{
  "$schema": "./node_modules/slopbasher/schema.json",
  "extends": ["buape"],
  "packs": { "carbon": "auto", "react": "auto" },
  "rules": {
    "architecture/max-exports": ["warn", { "max": 12 }]
  },
  "overrides": [
    {
      "files": ["apps/dashboard/**/*.tsx"],
      "packs": { "react": "on" },
      "rules": { "react/no-pass-through-component": "error" }
    }
  ]
}
```

Here a pass-through dashboard component is an error. The same rule elsewhere keeps its detected default. Run `slopbasher check apps/dashboard` to see file-level results; `rules` shows workspace defaults.

## Precedence

1. `recommended` selects general checks. `strict` adds stricter checks. The default `buape` includes both and adds team conventions. Technology packs follow their own detection. You can include pack names in `extends`.
2. Set individual packs to `auto` for detection, `on` to request a pack or `off` to disable it.
3. Use `off`, `warn` or `error` for individual rules. An explicit rule level takes precedence over a pack setting. Required analysis and source evidence still have to exist.
4. Matching overrides apply in order after root settings. Later values replace earlier values for the same key. Use repository-relative globs. Root `ignore` patterns exclude findings even if a rule is enabled.

Existing project analysis levels and exclusions apply to `project/*` unless you set an explicit level. Run `slopbasher rules --all` to see which levels come from project settings. Review coverage notes for exclusions and suppressed findings. An explicit severity does not undo a suppression.

Only `architecture/max-exports` accepts an options tuple. Its limit is a positive integer. Unknown keys, invalid levels and conflicting default config files stop analysis with exit 2. Select a single file with `--config` if necessary.

## Project-specific evidence

| Root option | Value |
| --- | --- |
| `components` | Map an exported control name to its source path, for example `{"Button":"src/ui/button.tsx"}`. The named value export must exist. |
| `registries` | Names of authoritative lists or objects in addition to exported names ending in `Registry`. |
| `configObjects` | Owner names for configuration checks. Defaults to `["globalConfig"]`. |
| `stockPhrases` | Replacement list of phrases for the [prose rule](/rules/docs/no-stock-filler). |
| `protectedFiles` | Additional globs requiring review in [Git comparisons](./ci.md). |
| `ignore` | Globs to omit from findings. New exclusions require policy review. |
| `maxWarnings` | Nonnegative warning budget. Without a budget, warnings alone pass. |

Use `rules --why` to check detection before adding overrides. Keep the policy that reviews a change on the trusted branch.
