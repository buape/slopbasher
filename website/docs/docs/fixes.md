# Safe fixes

```sh
slopbasher fix src --dry-run
slopbasher fix src
git diff -- src
```

Preview prints each proposed replacement and keeps the current findings. Apply writes eligible edits and rechecks the project. The exit code describes the remaining findings. Run the preview again to confirm no edits remain.

## Import aliases

[Prefer project alias](/rules/imports/prefer-project-alias) can replace a parent-relative path with a configured alias when both resolve to the same file in the same workspace. For example, a project mapping `~/*` to `src/*` may get this edit inside `src/bot/commands/close.ts`:

```diff
-import { message } from "../message"
+import { message } from "~/bot/message"
```

The TypeScript resolver must confirm both paths. For a value import, the same file must already use that alias prefix. Public entries stay unchanged. A suggestion without an edit needs review. Check that your runtime supports your TypeScript paths. Slopbasher leaves explicit JavaScript extensions and ambiguous replacements alone.

If the source changes during analysis, edits overlap or the result fails to parse, inspect the diff and rerun the preview. Keep your editor from rewriting files while fixes run. No files are staged.

## Manual decisions

Review public APIs, dependency use, helper ownership and Discord recipients yourself. Slopbasher won't remove code, inline functions, uninstall packages or change who receives a mention. Run your formatter and typechecker separately.
