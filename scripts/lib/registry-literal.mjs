// Reads a plugin's registry.ts as DATA. The file must be `export default { … }` (optionally `as const`)
// made only of literals: nothing is executed, so a contributed registry can't run code in CI or in the app's build.
// The parser is Vite's. The app that pulls plugins in has its own copy of this rule (scripts/lib/registry-literal.ts there); change
// them together.

import { parseAst } from 'vite';

/** Keys that would reach into an object's prototype if used as a property name. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * @param {string} source
 * @returns {{ value?: any, errors: string[] }}
 */
export function parseRegistry(source) {
	let ast;
	try {
		ast = parseAst(source, { lang: 'ts' });
	} catch (err) {
		return { errors: [err instanceof Error ? err.message : String(err)] };
	}
	const errors = [];
	const at = (node) => `line ${source.slice(0, node.start).split('\n').length}`;

	if (ast.body.length !== 1 || ast.body[0].type !== 'ExportDefaultDeclaration') {
		return { errors: ['registry.ts must contain only `export default { … }` (no imports, no other statements)'] };
	}

	const lit = (node) => {
		if (node.type === 'ParenthesizedExpression' || node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression') {
			return lit(node.expression);
		}
		if (
			node.type === 'Literal' &&
			!('regex' in node) &&
			!('bigint' in node) &&
			(typeof node.value === 'string' || typeof node.value === 'number' || typeof node.value === 'boolean' || node.value === null)
		) {
			return node.value;
		}
		if (node.type === 'TemplateLiteral' && node.expressions.length === 0 && node.quasis.length === 1) {
			return node.quasis[0].value.cooked;
		}
		if (
			node.type === 'UnaryExpression' &&
			node.operator === '-' &&
			node.prefix &&
			node.argument.type === 'Literal' &&
			typeof node.argument.value === 'number'
		) {
			return -node.argument.value;
		}
		if (node.type === 'ArrayExpression') {
			return node.elements.map((e) => {
				if (e == null || e.type === 'SpreadElement') {
					errors.push(`${at(e ?? node)}: only literal values are allowed in registry.ts (found \`${(e ? source.slice(e.start, e.end) : ',').slice(0, 40)}\`)`);
					return undefined;
				}
				return lit(e);
			});
		}
		if (node.type === 'ObjectExpression') {
			const out = {};
			for (const p of node.properties) {
				if (p.type !== 'Property' || p.kind !== 'init' || p.method || p.shorthand) {
					errors.push(`${at(p)}: only \`key: value\` properties are allowed (no spread, methods or shorthand)`);
					continue;
				}
				if (p.computed) {
					errors.push(`${at(p)}: property names must be plain identifiers or strings`);
					continue;
				}
				const n = p.key;
				const key = n.type === 'Identifier' ? n.name : n.type === 'Literal' && typeof n.value === 'string' ? n.value : null;
				if (key == null) {
					errors.push(`${at(p)}: property names must be plain identifiers or strings`);
					continue;
				}
				if (UNSAFE_KEYS.has(key)) {
					errors.push(`${at(p)}: "${key}" can't be a property name`);
					continue;
				}
				out[key] = lit(p.value);
			}
			return out;
		}
		errors.push(`${at(node)}: only literal values are allowed in registry.ts (found \`${source.slice(node.start, node.end).slice(0, 40)}\`)`);
		return undefined;
	};

	const value = lit(ast.body[0].declaration);
	return errors.length ? { errors } : { value, errors };
}
