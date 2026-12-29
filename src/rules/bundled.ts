// Explicit baseline from Carbon's Oxlint 1.100.0 syntax rules. Carbon promotes non-null assertions to errors.
export const bundledDefaults = [
	["eslint/constructor-super", "warn"],
	["eslint/for-direction", "warn"],
	["eslint/getter-return", "warn"],
	["eslint/no-async-promise-executor", "warn"],
	["eslint/no-caller", "warn"],
	["eslint/no-class-assign", "warn"],
	["eslint/no-compare-neg-zero", "warn"],
	["eslint/no-cond-assign", "warn"],
	["eslint/no-const-assign", "error"],
	["eslint/no-constant-binary-expression", "warn"],
	["eslint/no-constant-condition", "warn"],
	["eslint/no-control-regex", "warn"],
	["eslint/no-debugger", "warn"],
	["eslint/no-delete-var", "warn"],
	["eslint/no-dupe-class-members", "warn"],
	["eslint/no-dupe-else-if", "warn"],
	["eslint/no-dupe-keys", "warn"],
	["eslint/no-duplicate-case", "warn"],
	["eslint/no-empty-character-class", "warn"],
	["eslint/no-empty-pattern", "warn"],
	["eslint/no-empty-static-block", "warn"],
	["eslint/no-eval", "warn"],
	["eslint/no-ex-assign", "warn"],
	["eslint/no-extra-boolean-cast", "warn"],
	["eslint/no-func-assign", "warn"],
	["eslint/no-global-assign", "warn"],
	["eslint/no-import-assign", "warn"],
	["eslint/no-invalid-regexp", "warn"],
	["eslint/no-irregular-whitespace", "warn"],
	["eslint/no-iterator", "warn"],
	["eslint/no-loss-of-precision", "warn"],
	["eslint/no-misleading-character-class", "warn"],
	["eslint/no-new-native-nonconstructor", "warn"],
	["eslint/no-nonoctal-decimal-escape", "warn"],
	["eslint/no-obj-calls", "warn"],
	["eslint/no-self-assign", "warn"],
	["eslint/no-setter-return", "warn"],
	["eslint/no-shadow-restricted-names", "warn"],
	["eslint/no-sparse-arrays", "warn"],
	["eslint/no-this-before-super", "warn"],
	["eslint/no-unassigned-vars", "warn"],
	["eslint/no-undef", "error"],
	["eslint/no-unreachable", "warn"],
	["eslint/no-unsafe-finally", "warn"],
	["eslint/no-unsafe-negation", "warn"],
	["eslint/no-unsafe-optional-chaining", "warn"],
	["eslint/no-unused-expressions", "warn"],
	["eslint/no-unused-labels", "warn"],
	["eslint/no-unused-private-class-members", "warn"],
	["eslint/no-unused-vars", "error"],
	["eslint/no-useless-backreference", "warn"],
	["eslint/no-useless-catch", "warn"],
	["eslint/no-useless-escape", "warn"],
	["eslint/no-useless-rename", "warn"],
	["eslint/no-with", "warn"],
	["eslint/require-yield", "warn"],
	["eslint/use-isnan", "warn"],
	["eslint/valid-typeof", "warn"],
	["oxc/bad-array-method-on-arguments", "warn"],
	["oxc/bad-char-at-comparison", "warn"],
	["oxc/bad-comparison-sequence", "warn"],
	["oxc/bad-match-all-arg", "warn"],
	["oxc/bad-min-max-func", "warn"],
	["oxc/bad-object-literal-comparison", "warn"],
	["oxc/bad-replace-all-arg", "warn"],
	["oxc/const-comparisons", "warn"],
	["oxc/double-comparisons", "warn"],
	["oxc/erasing-op", "warn"],
	["oxc/missing-throw", "warn"],
	["oxc/number-arg-out-of-range", "warn"],
	["oxc/only-used-in-recursion", "warn"],
	["oxc/uninvoked-array-callback", "warn"],
	["typescript/no-duplicate-enum-values", "warn"],
	["typescript/no-explicit-any", "error"],
	["typescript/no-extra-non-null-assertion", "warn"],
	["typescript/no-misused-new", "warn"],
	["typescript/no-non-null-asserted-optional-chain", "warn"],
	["typescript/no-non-null-assertion", "warn"],
	["typescript/no-this-alias", "warn"],
	["typescript/no-unnecessary-parameter-property-assignment", "warn"],
	["typescript/no-unsafe-declaration-merging", "warn"],
	["typescript/no-useless-empty-export", "warn"],
	["typescript/no-wrapper-object-types", "warn"],
	["typescript/prefer-as-const", "warn"],
	["typescript/prefer-namespace-keyword", "warn"],
	["typescript/triple-slash-reference", "warn"],
	["unicorn/no-await-in-promise-methods", "warn"],
	["unicorn/no-empty-file", "warn"],
	["unicorn/no-invalid-fetch-options", "warn"],
	["unicorn/no-invalid-remove-event-listener", "warn"],
	["unicorn/no-new-array", "warn"],
	["unicorn/no-single-promise-in-promise-methods", "warn"],
	["unicorn/no-thenable", "warn"],
	["unicorn/no-unnecessary-await", "warn"],
	["unicorn/no-useless-fallback-in-spread", "warn"],
	["unicorn/no-useless-length-check", "warn"],
	["unicorn/no-useless-spread", "warn"],
	["unicorn/prefer-set-size", "warn"],
	["unicorn/prefer-string-starts-ends-with", "warn"]
] as const

export const optionalTypedRules = [
	"typescript/no-floating-promises",
	"typescript/no-misused-promises"
] as const
export type BundledRule = (typeof bundledDefaults)[number][0] | (typeof optionalTypedRules)[number]
export const bundledRules = new Set<BundledRule>([
	...bundledDefaults.map(([id]) => id),
	...optionalTypedRules
])
export const typedRules: ReadonlySet<string> = new Set(optionalTypedRules)
export const bundledOptions = new Map<BundledRule, unknown[]>([
	["typescript/no-misused-promises", [{ checksVoidReturn: { attributes: false } }]],
	[
		"eslint/no-unused-vars",
		[{ ignoreRestSiblings: true, argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }]
	]
])

export const bundledTitle = (id: BundledRule) =>
	id
		.split("/")[1]!
		.replaceAll("-", " ")
		.replace(/^\w/, (c) => c.toUpperCase())
export const isBundledRule = (id: string): id is BundledRule => bundledRules.has(id as BundledRule)
export const bundledDocs = (id: BundledRule) =>
	`https://oxc.rs/docs/guide/usage/linter/rules/${id}.html`
