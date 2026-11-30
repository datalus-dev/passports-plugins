// Strict validator for optional `glyph.svg` files in passport plugin folders.
// Keep in step with src/lib/passport-stamp/glyph-svg.ts in the app.

import { LIMITS } from './spec.mjs';

export const MAX_GLYPH_BYTES = LIMITS.glyphBytes;

const ALLOWED_CHILD_TAGS = new Set([
	'g',
	'path',
	'circle',
	'ellipse',
	'rect',
	'polygon',
	'polyline',
	'line',
	'mask'
]);

const FORBIDDEN_TAGS = new Set([
	'script',
	'style',
	'foreignobject',
	'image',
	'use',
	'iframe',
	'object',
	'embed',
	'animate',
	'animatetransform',
	'set',
	'a',
	'filter',
	'pattern',
	'lineargradient',
	'radialgradient',
	'clippath',
	'text',
	'tspan'
]);

const ALLOWED_ATTRS = new Set([
	'xmlns',
	'viewBox',
	'd',
	'x',
	'y',
	'x1',
	'y1',
	'x2',
	'y2',
	'cx',
	'cy',
	'r',
	'rx',
	'ry',
	'width',
	'height',
	'points',
	'transform',
	'fill',
	'stroke',
	'stroke-width',
	'stroke-linecap',
	'stroke-linejoin',
	'stroke-dasharray',
	'fill-rule',
	'clip-rule',
	'opacity',
	'id',
	'mask',
	'maskUnits'
]);

const TRANSFORM_ARITY = {
	translate: [1, 2],
	scale: [1, 2],
	rotate: [1, 3],
	skewX: [1],
	skewY: [1],
	matrix: [6]
};

// Masks are the one reference a glyph may make: at most this many, each a flat list of geometry, named and used only inside the file.
const MAX_MASKS = 4;
const MASK_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const MASK_REF_RE = /^url\(#([A-Za-z][A-Za-z0-9_-]{0,31})\)$/;

const SVG_NS = 'http://www.w3.org/2000/svg';
const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const DANGEROUS_SCHEME_RE = /(?:javascript:|data:|url\s*\()/i;
const EXTERNAL_SCHEME_RE = /https?:/i;
const ENTITY_RE = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi;

function parseViewBox(value) {
	const parts = value.trim().split(/[\s,]+/);
	if (parts.length !== 4) return null;
	const nums = parts.map((p) => (NUM_RE.test(p) ? Number(p) : NaN));
	if (nums.some((n) => !Number.isFinite(n))) return null;
	const [minX, minY, width, height] = nums;
	if (width <= 0 || height <= 0) return null;
	return [minX, minY, width, height];
}

function checkTransform(value) {
	const trimmed = value.trim();
	if (!trimmed) return 'transform attribute cannot be empty';
	let pos = 0;
	while (pos < trimmed.length) {
		while (pos < trimmed.length && /[\s,]/.test(trimmed[pos])) pos++;
		if (pos >= trimmed.length) break;
		const rest = trimmed.slice(pos);
		const m = /^([a-zA-Z]+)\s*\(\s*([^)]*)\s*\)/.exec(rest);
		if (!m) return `invalid transform syntax near "${rest.slice(0, 24)}"`;
		const [, fn, rawArgs] = m;
		const arities = Object.hasOwn(TRANSFORM_ARITY, fn) ? TRANSFORM_ARITY[fn] : null;
		if (!arities) return `transform function "${fn}" is not allowed`;
		const args = rawArgs.trim() ? rawArgs.trim().split(/[\s,]+/) : [];
		if (!arities.includes(args.length)) {
			return `transform ${fn}() expects ${arities.join(' or ')} numeric argument(s), got ${args.length}`;
		}
		for (const arg of args) {
			if (!NUM_RE.test(arg) || !Number.isFinite(Number(arg))) {
				return `transform ${fn}() has non-numeric argument "${arg}"`;
			}
		}
		pos += m[0].length;
	}
	return null;
}

function normalizePaint(value, inMask = false) {
	const t = value.trim();
	if (t === 'paper') return 'paper';
	if (inMask && ['#fff', '#ffffff', 'white', '#000', '#000000', 'black'].includes(t.toLowerCase())) return 'mask-paint';
	if (t === 'currentColor' || t === 'currentcolor') return 'currentColor';
	if (t === 'none') return 'none';
	return null;
}

function isForbiddenTagName(name) {
	const lower = name.toLowerCase();
	return FORBIDDEN_TAGS.has(lower) || lower.startsWith('fe');
}

/**
 * Validates a plugin `glyph.svg` string. Returns a list of human-readable problems (empty when safe).
 * @param {string} raw
 * @returns {string[]}
 */
export function checkGlyphSvg(raw) {
	if (typeof raw !== 'string' || !raw.trim()) {
		return ['glyph.svg is empty'];
	}
	if (new TextEncoder().encode(raw).length > MAX_GLYPH_BYTES) {
		return [`glyph.svg exceeds ${MAX_GLYPH_BYTES} bytes`];
	}
	if (raw.includes('\0')) {
		return ['glyph.svg contains a NUL byte'];
	}

	const problems = [];
	const stack = [];
	let sawRoot = false;
	let rootClosed = false;
	let viewBox = null;
	const maskIds = new Set();
	const maskRefs = [];
	let pos = 0;

	const pushProblem = (msg) => {
		if (!problems.includes(msg)) problems.push(msg);
	};

	const validateAttr = (tagName, isRoot, attrName, attrValue, inMask) => {
		const lowerName = attrName.toLowerCase();
		if (/^on[a-z]/i.test(attrName)) {
			pushProblem(`event handler attribute "${attrName}" is not allowed`);
			return;
		}
		if (attrName === 'id' && tagName === 'mask') {
			if (!MASK_ID_RE.test(attrValue)) pushProblem(`mask id "${attrValue}" must be a short plain name (letters, digits, - and _)`);
			else if (maskIds.has(attrValue)) pushProblem(`duplicate mask id "${attrValue}"`);
			else maskIds.add(attrValue);
			return;
		}
		if (attrName === 'mask') {
			const ref = MASK_REF_RE.exec(attrValue.trim());
			if (!ref || inMask || tagName === 'mask') pushProblem(inMask || tagName === 'mask' ? 'a mask cannot use a mask' : `mask must be "url(#name)" for a mask in this file, got "${attrValue}"`);
			else maskRefs.push(ref[1]);
			return;
		}
		if (attrName === 'maskUnits') {
			if (tagName !== 'mask' || attrValue !== 'userSpaceOnUse') pushProblem('maskUnits is only allowed on <mask>, as "userSpaceOnUse"');
			return;
		}
		if (lowerName === 'style' || lowerName === 'href' || lowerName === 'xlink:href' || lowerName === 'id' || lowerName === 'class') {
			pushProblem(`attribute "${attrName}" is not allowed`);
			return;
		}
		if (!ALLOWED_ATTRS.has(attrName)) {
			pushProblem(`attribute "${attrName}" is not allowed`);
			return;
		}
		if ((attrName === 'xmlns' || attrName === 'viewBox') && !isRoot) {
			pushProblem(`attribute "${attrName}" is only allowed on <svg>`);
			return;
		}
		if (ENTITY_RE.test(attrValue)) {
			ENTITY_RE.lastIndex = 0;
			pushProblem(`XML/character entity reference in "${attrName}" is not allowed`);
			return;
		}
		ENTITY_RE.lastIndex = 0;

		if (DANGEROUS_SCHEME_RE.test(attrValue)) {
			pushProblem(`unsafe value in "${attrName}"`);
			return;
		}
		if (attrName === 'xmlns') {
			if (attrValue !== SVG_NS) {
				pushProblem(`xmlns must be "${SVG_NS}", got "${attrValue}"`);
			}
			return;
		}
		if (EXTERNAL_SCHEME_RE.test(attrValue)) {
			pushProblem(`external URL scheme in "${attrName}" is not allowed`);
			return;
		}
		if (attrName === 'viewBox') {
			const parsed = parseViewBox(attrValue);
			if (!parsed) {
				pushProblem(`invalid viewBox "${attrValue}"; expected "minX minY width height" with positive width and height`);
				return;
			}
			viewBox = parsed;
			return;
		}
		if (attrName === 'fill' || attrName === 'stroke') {
			if (!normalizePaint(attrValue, inMask)) {
				pushProblem(`${attrName} on <${tagName}> must be "currentColor", "paper" or "none"${inMask ? ' (or white or black, inside a mask)' : ''}, got "${attrValue}"`);
			}
			return;
		}
		if (attrName === 'transform') {
			const err = checkTransform(attrValue);
			if (err) pushProblem(err);
		}
	};

	while (pos < raw.length) {
		if (raw.startsWith('<!--', pos)) {
			const end = raw.indexOf('-->', pos + 4);
			if (end === -1) {
				pushProblem('unclosed XML comment');
				break;
			}
			pos = end + 3;
			continue;
		}

		if (raw[pos] === '<') {
			if (raw.startsWith('<?', pos)) {
				pushProblem('processing instructions (<?...?>) are not allowed');
				const end = raw.indexOf('?>', pos + 2);
				if (end === -1) break;
				pos = end + 2;
				continue;
			}
			if (raw.startsWith('<!', pos)) {
				pushProblem('DOCTYPE, ENTITY, and CDATA declarations are not allowed');
				const end = raw.indexOf('>', pos + 2);
				if (end === -1) break;
				pos = end + 1;
				continue;
			}

			if (raw[pos + 1] === '/') {
				const closeMatch = /^<\/([A-Za-z_][A-Za-z0-9:_-]*)\s*>/.exec(raw.slice(pos));
				if (!closeMatch) {
					pushProblem('malformed closing tag');
					break;
				}
				const name = closeMatch[1];
				if (stack.length === 0) {
					pushProblem(`unexpected closing tag </${name}>`);
					break;
				}
				const expected = stack.pop();
				if (expected !== name) {
					pushProblem(`mismatched closing tag </${name}> (expected </${expected}>)`);
					break;
				}
				if (stack.length === 0) {
					rootClosed = true;
				}
				pos += closeMatch[0].length;
				continue;
			}

			const nameMatch = /^<([A-Za-z_][A-Za-z0-9:_-]*)/.exec(raw.slice(pos));
			if (!nameMatch) {
				pushProblem('malformed opening tag');
				break;
			}
			const tagName = nameMatch[1];
			let isRoot = false;
			if (!sawRoot) {
				sawRoot = true;
				isRoot = true;
				if (tagName !== 'svg') {
					pushProblem(`root element must be <svg>, got <${tagName}>`);
				}
			} else if (rootClosed) {
				pushProblem('multiple root elements are not allowed; glyph.svg must have a single <svg> root');
				break;
			} else if (tagName.toLowerCase() === 'svg') {
				pushProblem('nested <svg> elements are not allowed');
			} else if (tagName === 'mask' && stack.includes('mask')) {
				pushProblem('masks cannot be nested');
			} else if (!ALLOWED_CHILD_TAGS.has(tagName)) {
				if (isForbiddenTagName(tagName)) {
					pushProblem(`forbidden element <${tagName}>`);
				} else {
					pushProblem(`element <${tagName}> is not allowed; only basic SVG geometry is permitted`);
				}
			}

			pos += nameMatch[0].length;
			const seenAttrs = new Set();
			let selfClosing = false;
			let tagClosed = false;
			let needSpace = true;

			while (pos < raw.length) {
				const wsMatch = /^\s+/.exec(raw.slice(pos));
				const hadSpace = !!wsMatch;
				if (wsMatch) pos += wsMatch[0].length;

				if (raw.startsWith('/>', pos)) {
					selfClosing = true;
					tagClosed = true;
					pos += 2;
					break;
				}
				if (raw[pos] === '>') {
					tagClosed = true;
					pos += 1;
					break;
				}
				if (needSpace && !hadSpace) {
					pushProblem(`expected whitespace before attribute in <${tagName}>`);
					break;
				}

				const attrMatch = /^([A-Za-z_:][A-Za-z0-9:._-]*)\s*=\s*/.exec(raw.slice(pos));
				if (!attrMatch) {
					pushProblem(`malformed attribute in <${tagName}>`);
					break;
				}
				const attrName = attrMatch[1];
				pos += attrMatch[0].length;
				const quote = raw[pos];
				if (quote !== '"' && quote !== "'") {
					pushProblem(`attribute "${attrName}" on <${tagName}> must be quoted`);
					break;
				}
				pos += 1;
				const closeQuote = raw.indexOf(quote, pos);
				if (closeQuote === -1) {
					pushProblem(`unclosed attribute "${attrName}" on <${tagName}>`);
					break;
				}
				const rawVal = raw.slice(pos, closeQuote);
				if (rawVal.includes('<')) {
					pushProblem(`invalid "<" inside attribute "${attrName}" on <${tagName}>`);
					break;
				}
				pos = closeQuote + 1;
				needSpace = true;

				if (seenAttrs.has(attrName)) {
					pushProblem(`duplicate attribute "${attrName}" on <${tagName}>`);
					continue;
				}
				seenAttrs.add(attrName);

				validateAttr(tagName, isRoot, attrName, rawVal, stack.includes('mask'));
			}

			if (tagName === 'mask') {
				if (!seenAttrs.has('id') || !seenAttrs.has('maskUnits')) pushProblem('<mask> needs an id and maskUnits="userSpaceOnUse"');
				if (maskIds.size > MAX_MASKS) pushProblem(`at most ${MAX_MASKS} masks are allowed`);
			}

			if (!tagClosed) {
				pushProblem(`unclosed <${tagName}> tag`);
				break;
			}

			if (!selfClosing) {
				stack.push(tagName);
			} else if (isRoot) {
				rootClosed = true;
			}
			continue;
		}

		const nextTag = raw.indexOf('<', pos);
		const text = nextTag === -1 ? raw.slice(pos) : raw.slice(pos, nextTag);
		if (text.trim()) {
			if (!sawRoot || rootClosed) {
				pushProblem('unexpected text outside <svg> root');
			} else {
				pushProblem('text content is not allowed inside glyph.svg');
			}
		}
		pos = nextTag === -1 ? raw.length : nextTag;
	}

	if (!sawRoot) {
		pushProblem('missing <svg> root element');
	} else {
		if (stack.length > 0) {
			pushProblem(`unclosed <${stack[stack.length - 1]}> element`);
		}
		if (!viewBox && !problems.some((p) => p.includes('viewBox'))) {
			pushProblem('missing viewBox attribute on <svg>');
		}
	}

	for (const ref of maskRefs) if (!maskIds.has(ref)) pushProblem(`mask "${ref}" is not defined in this file`);

	return problems;
}
