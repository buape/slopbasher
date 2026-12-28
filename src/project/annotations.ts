import * as ts from "typescript/ast"
import { IndexKind, TypeFlags, type Checker } from "typescript/async"
import type { Source } from "./source.ts"
import type { Emit } from "../check.ts"
import type { Pack } from "../config.ts"

export const checkAnnotations = async (
	source: Source,
	checker: Checker,
	nodes: ts.VariableDeclaration[],
	emit: Emit,
	active: ReadonlySet<Pack>
) => {
	if (!nodes.length) return
	const types = await checker.getTypeAtLocation(nodes.flatMap((n) => [n.type!, n.initializer!]))
	for (const [i, node] of nodes.entries()) {
		const annotation = node.type!,
			init = node.initializer!
		let expected = types[2 * i]!,
			actual = types[2 * i + 1]!
		if ((actual.flags | expected.flags) & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never))
			continue
		if (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) continue
		const at = source.at(annotation.getStart())
		if (
			[
				ts.SyntaxKind.NumberKeyword,
				ts.SyntaxKind.BooleanKeyword,
				ts.SyntaxKind.StringKeyword,
				ts.SyntaxKind.BigIntKeyword
			].includes(annotation.kind)
		) {
			const variable = !(node.parent.flags & ts.NodeFlags.Const)
			const widened = variable ? await checker.getBaseTypeOfLiteralType(actual) : actual
			if (expected.id === widened.id && (variable || ts.isIdentifier(init))) {
				emit(
					"typescript/no-redundant-annotation",
					at,
					`${node.name.getText()} already infers ${annotation.getText()}.`,
					{ action: "Remove the repeated primitive annotation if it is not a contract." }
				)
			}
			continue
		}
		const call = ts.isAwaitExpression(init) ? init.expression : init
		if (
			!ts.isCallExpression(call) ||
			call.typeArguments?.length ||
			!(ts.isPropertyAccessExpression(call.expression) || ts.isIdentifier(call.expression)) ||
			expected.id === actual.id
		)
			continue
		if (!(expected.flags & TypeFlags.Object) || !(actual.flags & TypeFlags.Object)) continue
		const path = call.expression.getText()
		// The declared result, not the variable's contextual type, must establish provenance.
		const signature = await checker.getResolvedSignature(call)
		if (!signature.declaration) continue
		const orm = /\/node_modules\/drizzle-orm\//.test(signature.declaration.path)
			? "drizzle"
			: /\/(?:@prisma|\.prisma)\/client\//.test(signature.declaration.path)
				? "prisma"
				: undefined
		if (orm && !active.has(orm)) continue
		// A typed database query can instantiate a generic. Its resolved row
		// still has to match every field of the handwritten shape.
		if (!orm && (signature.target || signature.typeParameters?.length)) continue
		const result = await signature.getReturnType()
		const returned = ts.isAwaitExpression(init) ? await checker.getAwaitedType(result) : result
		if (!returned || returned.id !== actual.id) continue
		if (
			orm &&
			ts.isAwaitExpression(init) &&
			(await checker.isArrayType(actual)) &&
			(await checker.isArrayType(expected))
		) {
			const row = await checker.getIndexTypeOfType(actual, IndexKind.Number)
			const shape = await checker.getIndexTypeOfType(expected, IndexKind.Number)
			if (
				!row ||
				!shape ||
				row.id === shape.id ||
				!(row.flags & TypeFlags.Object) ||
				!(shape.flags & TypeFlags.Object)
			)
				continue
			actual = row
			expected = shape
		}
		const typeSymbol = (await expected.getAliasSymbol()) ?? (await expected.getSymbol())
		const declaration = await typeSymbol?.declarations[0]?.resolve()
		if (!declaration || declaration.getSourceFile().fileName !== node.getSourceFile().fileName)
			continue
		if (!(
			ts.isInterfaceDeclaration(declaration) ||
			ts.isTypeLiteralNode(declaration) ||
			(ts.isTypeAliasDeclaration(declaration) && ts.isTypeLiteralNode(declaration.type))
		))
			continue
		const [a, b] = await Promise.all([expected.getProperties(), actual.getProperties()])
		if (
			!a.length ||
			a.some((p) => !p.declarations.length) ||
			a.length !== b.length ||
			!a.every((prop) => b.some((other) => other.name === prop.name))
		)
			continue
		let known = true
		for (const prop of a) {
			const left = await checker.getTypeOfPropertyOfType(expected, prop.name)
			const right = await checker.getTypeOfPropertyOfType(actual, prop.name)
			if (
				!left ||
				!right ||
				(left.flags | right.flags) &
					(TypeFlags.Any | TypeFlags.Unknown | TypeFlags.Never) ||
				!(await checker.isTypeAssignableTo(left, right)) ||
				!(await checker.isTypeAssignableTo(right, left))
			) {
				known = false
				break
			}
		}
		if (
			!known ||
			!(await checker.isTypeAssignableTo(actual, expected)) ||
			!(await checker.isTypeAssignableTo(expected, actual))
		)
			continue
		emit(
			"typescript/prefer-derived-type",
			at,
			`${annotation.getText()} duplicates the verified result of ${path}.`,
			{
				related: [source.at(declaration.getStart())],
				symbol: typeSymbol?.name,
				action: orm
					? "Let the query infer the selected fields. Derive the row type from the query result."
					: "Infer the value from the call or derive its shared type from the return type."
			}
		)
	}
}
