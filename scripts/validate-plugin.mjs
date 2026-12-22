#!/usr/bin/env node
// Checks community passports before a human reviews them.
//
//   node scripts/validate-plugin.mjs                  every folder under passports/
//   node scripts/validate-plugin.mjs passports/foo    one folder
//
// Exit code 1 when any plugin has an error. Nothing from a plugin is executed: registry.ts is read as data,
// cards are parsed (not run), sample.json is JSON.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'svelte/compiler';
import { parseRegistry } from './lib/registry-literal.mjs';
import { parseCsv } from './lib/csv.mjs';
import { checkGlyphSvg } from './lib/glyph-svg.mjs';
import {
	ALLOWED_IMPORTS,
	AUTHOR_KEYS,
	CARD_SLUG_RE,
	COLUMN_RE,
	CREDIT_KEYS,
	DAISY_CLASSES,
	DATA_DIR,
	DATASET_FILE_RE,
	DATASET_KEYS,
	DATASET_SLUG_RE,
	DATE_RE,
	DID_RE,
	FIELD_KEYS,
	FIELD_TYPES,
	HTTPS_URL_RE,
	COLOR_LABEL_MAX,
	COLOR_VALUE_RE,
	LICENSES,
	FORBIDDEN_ELEMENTS,
	FORBIDDEN_IDENTIFIERS,
	FORBIDDEN_SVELTE_NODES,
	RESERVED_KEYS,
	CARD_GRIDS,
	CARD_OPTION_KEYS,
	CARD_OPTION_PROP_RE,
	CARD_WIDTH_RE,
	DERIVE_KEYS,
	DERIVER_RE,
	ENRICHER_RE,
	FEED_FORMATS,
	FEED_TYPES,
	FILTER_KEYS,
	FILTER_TYPES,
	ICAL_PROP_RE,
	LIMITS,
	MAX_ENRICHERS,
	MAX_FILTERS,
	NOUN_RE,
	NSID_RE,
	OPTIONAL_PLUGIN_FILES,
	PLACE_CATEGORY_RE,
	PLOT_KEYS,
	PLOT_KINDS,
	PLOT_SLUG_RE,
	PLUGIN_FILES,
	PROGRESS_LOOKS,
	RECORD_PATH_RE,
	REGISTRY_KEYS,
	REQUIRED_REGISTRY_KEYS,
	SLUG_RE,
	SOURCE_KEYS,
	SOURCE_KINDS,
	SOURCE_TYPES,
	SOURCE_VALUE_KEYS,
	SPLIT_KEYS,
	STANDARD_COLUMNS,
	TABLE_RE
} from './lib/spec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * reserved.json: the slugs of core passports and reserved names, which a contributor can't take. It is a map from slug
 * to details: {} for a plain reserved slug, or { table, feeds? } for a core passport that reads a table that already
 * exists (see RESERVED_KEYS in lib/spec.mjs). The older form, a plain list of slugs, still loads.
 * @returns {Record<string, { table?: string, feeds?: boolean }>}
 */
export function loadReserved(root = ROOT) {
	const file = path.join(root, 'reserved.json');
	return fs.existsSync(file) ? reservedMap(JSON.parse(fs.readFileSync(file, 'utf8'))) : {};
}

/** A reserved list in either form (a list of slugs, or the map) as the map. */
export function reservedMap(reserved) {
	return Array.isArray(reserved) ? Object.fromEntries(reserved.map((slug) => [slug, {}])) : (reserved ?? {});
}

/** The core passports that read an existing table: slug → { table, feeds? }. */
export function reservedTablesFrom(reserved) {
	return Object.fromEntries(Object.entries(reservedMap(reserved)).filter(([, entry]) => entry && typeof entry === 'object' && 'table' in entry));
}

/**
 * Problems with reserved.json itself. Each key is a safe slug; an entry is {} or { table, feeds? }, where `table` is
 * the existing table's name and `feeds: true` says the passport may have calendar feeds.
 * @returns {string[]}
 */
export function checkReserved(reserved) {
	const problems = [];
	if (!reserved || typeof reserved !== 'object') return ['reserved.json must be an object of slug: { table?, feeds? } (or a list of slugs)'];
	for (const [slug, entry] of Object.entries(reservedMap(reserved))) {
		const w = `reserved.json: ${slug}`;
		if (!SLUG_RE.test(slug)) problems.push(`${w}: not a safe slug`);
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			problems.push(`${w}: must be {} or { table }`);
			continue;
		}
		for (const k of Object.keys(entry)) if (!RESERVED_KEYS.includes(k)) problems.push(`${w}: unknown key "${k}" (allowed: ${RESERVED_KEYS.join(', ')})`);
		if ('feeds' in entry && !('table' in entry)) problems.push(`${w}: "feeds" needs a "table"`);
		if ('table' in entry && (typeof entry.table !== 'string' || !TABLE_RE.test(entry.table))) problems.push(`${w}: "table" must be the existing table's name`);
		if ('feeds' in entry && entry.feeds !== true) problems.push(`${w}: "feeds" is true or left out`);
	}
	return problems;
}

/** Visit every node (anything object-shaped with a `type`) under `node`. */
function walk(node, visit, parent = null, key = null) {
	if (!node || typeof node !== 'object') return;
	if (Array.isArray(node)) {
		for (const n of node) walk(n, visit, parent, key);
		return;
	}
	if (typeof node.type === 'string') visit(node, parent, key);
	for (const [k, v] of Object.entries(node)) {
		if (k === 'metadata' || k === 'loc') continue;
		if (v && typeof v === 'object') walk(v, visit, typeof node.type === 'string' ? node : parent, k);
	}
}

function checkCard(file, source, errors) {
	const rel = path.basename(file);
	const err = (msg) => errors.push(`cards/${rel}: ${msg}`);
	if (Buffer.byteLength(source) > LIMITS.cardBytes) err(`is larger than ${LIMITS.cardBytes / 1000} KB`);

	let ast;
	try {
		ast = parse(source, { modern: true });
	} catch (e) {
		err(`does not parse as a Svelte component: ${e.message}`);
		return;
	}

	let hasProps = false;
	const classNames = new Set();
	const seen = new Set();
	const note = (msg) => {
		if (!seen.has(msg)) {
			seen.add(msg);
			err(msg);
		}
	};

	walk(ast, (n, parent, key) => {
		switch (n.type) {
			case 'ImportDeclaration':
				if (!ALLOWED_IMPORTS.includes(n.source.value)) {
					note(`imports "${n.source.value}"; a card may import only ${ALLOWED_IMPORTS.map((s) => `"${s}"`).join(', ')}`);
				}
				break;
			case 'ImportExpression':
				note('dynamic import() is not allowed');
				break;
			case 'ExportNamedDeclaration':
			case 'ExportAllDeclaration':
				if (n.source) note(`re-exports from "${n.source.value}"`);
				break;
			case 'HtmlTag':
				note('{@html} is not allowed');
				break;
			case 'CallExpression':
				if (n.callee?.type === 'Identifier' && n.callee.name === '$props') hasProps = true;
				break;
			case 'Identifier': {
				const isPropName =
					(parent?.type === 'MemberExpression' && key === 'property' && !parent.computed) ||
					(parent?.type === 'Property' && key === 'key' && !parent.computed && !parent.shorthand);
				if (!isPropName && FORBIDDEN_IDENTIFIERS.includes(n.name)) note(`uses \`${n.name}\`; a card only draws its props`);
				break;
			}
			case 'RegularElement':
				if (FORBIDDEN_ELEMENTS.includes(n.name)) note(`<${n.name}> is not allowed`);
				break;
			case 'Attribute':
				if (n.name === 'class' && Array.isArray(n.value)) {
					for (const v of n.value) {
						if (v.type === 'Text') v.data.split(/\s+/).filter(Boolean).forEach((c) => classNames.add(c));
					}
				}
				if (n.name === 'href' && Array.isArray(n.value)) {
					for (const v of n.value) {
						if (v.type === 'Text' && /^\s*javascript:/i.test(v.data)) note('a javascript: link is not allowed');
					}
				}
				break;
			case 'ClassDirective':
				classNames.add(n.name);
				break;
			case 'ClassSelector':
				classNames.add(n.name);
				break;
			case 'PseudoClassSelector':
				if (n.name === 'global') note(':global styles are not allowed');
				break;
			case 'Atrule':
				if (n.name === 'import') note('@import is not allowed');
				break;
			case 'Declaration': {
				const bare = /var\(\s*(--color-[\w-]+)\s*\)/.exec(String(n.value ?? ''));
				if (bare) note(`uses var(${bare[1]}) with no fallback; give it one, such as var(${bare[1]}, #ffffff), so the card draws outside the app`);
				break;
			}
			default:
				if (FORBIDDEN_SVELTE_NODES.includes(n.type)) note(`<${n.name ?? n.type}> is not allowed`);
		}
	});

	if (!hasProps) err('must read its data from `$props()`');
	for (const c of classNames) {
		if (DAISY_CLASSES.includes(c)) note(`class "${c}" collides with a DaisyUI class; give it a prefix (for example "np-${c}")`);
	}
}

/**
 * @param {string} dir  a plugin folder (passports/<slug>)
 * @param {{ reserved?: string[] | Record<string, object> }} [opts]  the reserved list, as loadReserved() gives it or as a list of slugs
 * @returns {{ slug: string, errors: string[] }}
 */
export function validatePlugin(dir, { reserved: reservedList = [] } = {}) {
	const reserved = Object.keys(reservedMap(reservedList));
	const reservedTables = reservedTablesFrom(reservedList);
	const errors = [];
	const folder = path.basename(dir);
	const fail = (msg) => errors.push(msg);

	if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { slug: folder, errors: [`${dir} is not a folder`] };

	// Layout: registry.ts, sample.json, optional glyph.svg, cards/*.svelte and data/*.csv.
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	for (const e of entries) {
		if (e.isDirectory() && (e.name === 'cards' || e.name === DATA_DIR)) continue;
		if (e.isFile() && (PLUGIN_FILES.includes(e.name) || OPTIONAL_PLUGIN_FILES.includes(e.name))) continue;
		fail(`unexpected ${e.isDirectory() ? 'folder' : 'file'} "${e.name}" (a plugin has registry.ts, sample.json, cards/, optional glyph.svg and, if it has datasets, data/)`);
	}
	for (const f of PLUGIN_FILES) if (!fs.existsSync(path.join(dir, f))) fail(`missing ${f}`);
	const glyphPath = path.join(dir, 'glyph.svg');
	if (fs.existsSync(glyphPath) && fs.statSync(glyphPath).isFile()) {
		for (const msg of checkGlyphSvg(fs.readFileSync(glyphPath, 'utf8'))) fail(`glyph.svg: ${msg}`);
	}
	const cardsDir = path.join(dir, 'cards');
	const cardFiles = fs.existsSync(cardsDir) ? fs.readdirSync(cardsDir) : [];
	for (const f of cardFiles) if (!f.endsWith('.svelte')) fail(`cards/${f}: only .svelte files belong in cards/`);
	if (!fs.existsSync(path.join(dir, 'registry.ts'))) return { slug: folder, errors };

	// registry.ts as data
	const regSource = fs.readFileSync(path.join(dir, 'registry.ts'), 'utf8');
	if (Buffer.byteLength(regSource) > LIMITS.registryBytes) fail(`registry.ts is larger than ${LIMITS.registryBytes / 1000} KB`);
	const parsed = parseRegistry(regSource);
	if (!parsed.value) return { slug: folder, errors: [...errors, ...parsed.errors.map((m) => `registry.ts: ${m}`)] };
	const reg = parsed.value;
	const r = (msg) => fail(`registry.ts: ${msg}`);

	if (!reg || typeof reg !== 'object' || Array.isArray(reg)) {
		r('must export an object');
		return { slug: folder, errors };
	}
	for (const k of Object.keys(reg)) if (!REGISTRY_KEYS.includes(k)) r(`unknown key "${k}" (allowed: ${REGISTRY_KEYS.join(', ')})`);
	for (const k of REQUIRED_REGISTRY_KEYS) if (!(k in reg)) r(`missing "${k}"`);

	const slug = typeof reg.slug === 'string' ? reg.slug : folder;
	// A core passport reads a table that already exists. reserved.json (maintainer-owned) says so, never the registry.
	const reservedTable = Object.hasOwn(reservedTables, slug) ? reservedTables[slug] : undefined;
	if (typeof reg.slug !== 'string' || !SLUG_RE.test(reg.slug)) r('"slug" must be lowercase letters, digits and underscores, starting with a letter (2 to 32 characters)');
	else {
		if (reg.slug !== folder) r(`"slug" is "${reg.slug}" but the folder is "${folder}"; they must match`);
		if (reserved.includes(reg.slug) && !reservedTable) r(`"${reg.slug}" is the slug of a core passport or a reserved name`);
	}
	// Only a core passport may use what belongs to an existing table or to the app's own jobs.
	for (const k of ['dateView', 'enrich']) if (k in reg && !reservedTable) r(`"${k}" is only for a core passport with its own table (reserved.json); open an issue if yours needs it`);
	if ('dateView' in reg && reg.dateView !== false) r('"dateView" can only be false (an existing table with no masked date view)');
	for (const k of ['emoji', 'name', 'description', 'entryName', 'entriesTitle']) {
		if (k in reg && (typeof reg[k] !== 'string' || !reg[k].trim() || reg[k].length > 120)) r(`"${k}" must be a short non-empty string`);
	}
	if ('hasVisibility' in reg && (typeof reg.hasVisibility !== 'boolean' || (!reg.hasVisibility && !reservedTable))) {
		r('"hasVisibility" must be true (every community passport entry has a visibility)');
	}
	if ('entryColor' in reg && typeof reg.entryColor !== 'boolean') r('"entryColor" must be true or false');
	if ('publishes' in reg && typeof reg.publishes !== 'boolean') r('"publishes" must be true or false');
	if (reg.publishes === true && 'source' in reg) r('"publishes" cannot be combined with a "source": entries from a source already come from a PDS');
	if ('folioName' in reg && reg.folioName !== null) r('"folioName" must be null (folios are not supported yet)');

	if (typeof reg.entryTable !== 'string' || !TABLE_RE.test(reg.entryTable)) r('"entryTable" must be lowercase letters, digits and underscores');
	else if (reservedTable) {
		if (reg.entryTable !== reservedTable.table) r(`"entryTable" must be "${reservedTable.table}", the existing table reserved.json lists for "${slug}"`);
	} else if (typeof reg.slug === 'string' && !reg.entryTable.startsWith(`${reg.slug}_`)) r(`"entryTable" must start with "${reg.slug}_"`);

	// manifest: authors, license, repository
	if ('authors' in reg) {
		if (!Array.isArray(reg.authors) || reg.authors.length === 0 || reg.authors.length > LIMITS.authors) {
			r(`"authors" must be a list of 1 to ${LIMITS.authors} authors`);
		} else {
			reg.authors.forEach((a, i) => {
				const w = `authors[${i}]`;
				if (!a || typeof a !== 'object' || Array.isArray(a)) return r(`${w} must be an object with a "name"`);
				for (const k of Object.keys(a)) if (!AUTHOR_KEYS.includes(k)) r(`${w}: unknown key "${k}" (allowed: ${AUTHOR_KEYS.join(', ')})`);
				if (typeof a.name !== 'string' || !a.name.trim() || a.name.length > 80) r(`${w}: "name" must be a short non-empty string`);
				if ('url' in a && (typeof a.url !== 'string' || !HTTPS_URL_RE.test(a.url) || a.url.length > 200)) r(`${w}: "url" must be an https:// link`);
				if ('did' in a && (typeof a.did !== 'string' || !DID_RE.test(a.did))) r(`${w}: "did" must be a did:plc: or did:web: identifier`);
			});
		}
	}
	if ('license' in reg && !LICENSES.includes(reg.license)) r(`"license" must be one of ${LICENSES.join(', ')}`);
	if ('repository' in reg && (typeof reg.repository !== 'string' || !HTTPS_URL_RE.test(reg.repository) || reg.repository.length > 200)) {
		r('"repository" must be an https:// link');
	}

	// datasets: read-only lists the passport ships in its own data/ folder (a list of parks to pick from). Each one gets a
	// table named <slug>_<dataset>, filled by the migration, and a copy the app bundles so a picker works offline.
	const datasets = new Map();
	const dataDir = path.join(dir, DATA_DIR);
	const dataFiles = fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : [];
	for (const f of dataFiles) if (!f.endsWith('.csv')) fail(`data/${f}: only .csv files belong in data/`);
	const usedFiles = new Set();
	if ('datasets' in reg) {
		if (!Array.isArray(reg.datasets) || reg.datasets.length === 0 || reg.datasets.length > LIMITS.datasets) r(`"datasets" must be a list of 1 to ${LIMITS.datasets} datasets`);
		else {
			reg.datasets.forEach((d, i) => {
				const w = `datasets[${i}]`;
				if (!d || typeof d !== 'object' || Array.isArray(d)) return r(`${w} must be an object`);
				for (const k of Object.keys(d)) if (!DATASET_KEYS.includes(k)) r(`${w}: unknown key "${k}" (allowed: ${DATASET_KEYS.join(', ')})`);
				if (typeof d.slug !== 'string' || !DATASET_SLUG_RE.test(d.slug)) return r(`${w}: "slug" must be lowercase letters, digits and underscores`);
				if (datasets.has(d.slug)) return r(`${w}: slug "${d.slug}" is used twice`);
				const table = `${slug}_${d.slug}`;
				if (!TABLE_RE.test(table)) r(`${w}: the table name "${table}" is too long`);
				if (table === reg.entryTable) r(`${w}: the table name "${table}" is the entry table's; give the dataset another slug`);
				const entry = { def: d, columns: [], rows: null };
				datasets.set(d.slug, entry);

				if (!Array.isArray(d.columns) || d.columns.length === 0 || d.columns.length > LIMITS.datasetColumns) r(`${w}: "columns" must be a list of 1 to ${LIMITS.datasetColumns} columns`);
				else {
					d.columns.forEach((c, j) => {
						const cw = `${w}.columns[${j}]`;
						if (!c || typeof c !== 'object' || Array.isArray(c)) return r(`${cw} must be { column: 'name' }`);
						for (const k of Object.keys(c)) if (k !== 'column') r(`${cw}: unknown key "${k}" (every dataset column is text)`);
						if (typeof c.column !== 'string' || !COLUMN_RE.test(c.column)) return r(`${cw}: "column" must be lowercase letters, digits and underscores`);
						if (entry.columns.includes(c.column)) return r(`${cw}: column "${c.column}" is declared twice`);
						entry.columns.push(c.column);
					});
				}
				if (typeof d.key !== 'string' || !entry.columns.includes(d.key)) r(`${w}: "key" must be one of the dataset's columns`);

				const credit = d.credit;
				if (!credit || typeof credit !== 'object' || Array.isArray(credit)) r(`${w}: "credit" must be { name, url, note }, saying where the data comes from`);
				else {
					for (const k of Object.keys(credit)) if (!CREDIT_KEYS.includes(k)) r(`${w}.credit: unknown key "${k}" (allowed: ${CREDIT_KEYS.join(', ')})`);
					if (typeof credit.name !== 'string' || !credit.name.trim() || credit.name.length > 60) r(`${w}.credit: "name" must be a short non-empty string`);
					if (typeof credit.url !== 'string' || !HTTPS_URL_RE.test(credit.url) || credit.url.length > 200) r(`${w}.credit: "url" must be an https:// link to the source`);
					if ('note' in credit && (typeof credit.note !== 'string' || !credit.note.trim() || credit.note.length > 80)) r(`${w}.credit: "note" must be a short non-empty string`);
				}

				if (typeof d.file !== 'string' || !DATASET_FILE_RE.test(d.file)) return r(`${w}: "file" must be a path inside the passport's data/ folder, like data/${d.slug}.csv`);
				if (usedFiles.has(d.file)) return r(`${w}: "${d.file}" is used by two datasets`);
				usedFiles.add(d.file);
				const filePath = path.join(dir, d.file);
				if (!fs.existsSync(filePath)) return r(`${w}: ${d.file} does not exist`);
				const raw = fs.readFileSync(filePath, 'utf8');
				const c = (msg) => fail(`${d.file}: ${msg}`);
				if (Buffer.byteLength(raw) > LIMITS.datasetBytes) c(`is larger than ${LIMITS.datasetBytes / 1000} KB`);
				const csv = parseCsv(raw);
				for (const m of csv.errors) c(m);
				if (csv.errors.length) return;
				const [header, ...body] = csv.rows;
				if (!header || JSON.stringify(header) !== JSON.stringify(entry.columns)) return c(`the first line must be the columns, ${entry.columns.join(',')}`);
				if (body.length === 0 || body.length > LIMITS.datasetRows) return c(`must have 1 to ${LIMITS.datasetRows} rows`);
				if (!entry.columns.includes(d.key)) return; // already reported above
				const keyAt = entry.columns.indexOf(d.key);
				const seen = new Set();
				body.forEach((cells, n) => {
					const line = n + 2;
					if (cells.length !== entry.columns.length) return c(`line ${line} has ${cells.length} cells, not ${entry.columns.length}`);
					for (const v of cells) {
						if (v.length > LIMITS.datasetCell) c(`line ${line} has a cell longer than ${LIMITS.datasetCell} characters`);
						if (/[\u0000-\u001f\u007f<>]/.test(v)) c(`line ${line} has a control character or a < or >`);
					}
					const k = cells[keyAt];
					if (!k.trim()) c(`line ${line}: the key column "${d.key}" is empty`);
					else if (seen.has(k)) c(`line ${line}: "${k}" is already a ${d.key}; keys must be unique`);
					seen.add(k);
				});
				entry.rows = body.map((cells) => Object.fromEntries(entry.columns.map((col, j) => [col, cells[j]])));
			});
		}
	}
	for (const f of dataFiles) if (f.endsWith('.csv') && !usedFiles.has(`${DATA_DIR}/${f}`)) fail(`${DATA_DIR}/${f} is not used by any dataset in "datasets"`);

	// fields
	const columns = new Map();
	if (!Array.isArray(reg.fields) || reg.fields.length === 0) r('"fields" must be a non-empty list');
	else {
		if (reg.fields.length > LIMITS.fields) r(`at most ${LIMITS.fields} fields`);
		reg.fields.forEach((f, i) => {
			const w = `fields[${i}]`;
			if (!f || typeof f !== 'object' || Array.isArray(f)) return r(`${w} must be an object`);
			for (const k of Object.keys(f)) if (!FIELD_KEYS.includes(k)) r(`${w}: unknown key "${k}"`);
			if (typeof f.column !== 'string' || !COLUMN_RE.test(f.column)) return r(`${w}: "column" must be lowercase letters, digits and underscores`);
			// A table we generate has the standard columns; an existing one has whatever columns it has.
			if (!reservedTable && STANDARD_COLUMNS.includes(f.column)) r(`${w}: "${f.column}" is a standard column every passport already has`);
			if (columns.has(f.column)) r(`${w}: column "${f.column}" is declared twice`);
			columns.set(f.column, f);
			if (typeof f.label !== 'string' || !f.label.trim() || f.label.length > 40) r(`${w}: "label" must be a short non-empty string`);
			if (!FIELD_TYPES.includes(f.type)) r(`${w}: "type" must be one of ${FIELD_TYPES.join(', ')}`);
			if ('required' in f && typeof f.required !== 'boolean') r(`${w}: "required" must be true or false`);
			if (f.type === 'select') {
				if (!Array.isArray(f.options) || f.options.length === 0 || f.options.length > LIMITS.selectOptions || !f.options.every((o) => typeof o === 'string' && o.trim())) {
					r(`${w}: a "select" needs "options", a list of 1 to ${LIMITS.selectOptions} non-empty strings`);
				}
			} else if (f.type === 'color') {
				if ('options' in f) {
					const o = f.options;
					const shaped = Array.isArray(o) && o.length > 0 && o.length <= LIMITS.colorOptions && o.every((c) => c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).every((k) => k === 'value' || k === 'label'));
					if (!shaped || !o.every((c) => typeof c.value === 'string' && COLOR_VALUE_RE.test(c.value) && typeof c.label === 'string' && c.label.trim() && c.label.length <= COLOR_LABEL_MAX)) {
						r(`${w}: a "color" field's "options" is a list of 1 to ${LIMITS.colorOptions} { value, label } colors; a value is an oklch(40% 0.12 200) or #hex color, a label is a short name (at most ${COLOR_LABEL_MAX} characters)`);
					} else if (new Set(o.map((c) => c.value)).size !== o.length || new Set(o.map((c) => c.label)).size !== o.length) r(`${w}: the colors in "options" need unique values and unique labels`);
				}
			} else if ('options' in f) r(`${w}: "options" is only for "select" and "color" fields`);
			if ('card' in f && (typeof f.card !== 'string' || !COLUMN_RE.test(f.card))) r(`${w}: "card" must be a prop name (lowercase letters, digits, underscores)`);
			if ('search' in f && typeof f.search !== 'boolean') r(`${w}: "search" must be true or false`);
			if ('raw' in f && (typeof f.raw !== 'boolean' || f.type !== 'date')) r(`${w}: "raw" is true or false, and only for a date field`);
			if (f.type === 'lookup') {
				const ds = typeof f.dataset === 'string' ? datasets.get(f.dataset) : null;
				if (!ds) r(`${w}: a "lookup" needs "dataset", the slug of one of this passport's "datasets"`);
				else {
					const dcol = (prop, v) => {
						if (typeof v !== 'string' || !ds.columns.includes(v)) r(`${w}: "${prop}" names ${JSON.stringify(v)}, which is not a column of dataset "${f.dataset}"`);
					};
					if ('find' in f) {
						if (!Array.isArray(f.find) || f.find.length === 0) r(`${w}: "find" must be a list of dataset columns`);
						else for (const v of f.find) dcol('find', v);
					}
					for (const prop of ['show', 'sub']) if (prop in f) dcol(prop, f[prop]);
				}
			} else for (const k of ['dataset', 'find', 'show', 'sub', 'fill']) if (k in f) r(`${w}: "${k}" is only for "lookup" fields`);
		});
		// A lookup's `fill` copies columns of the picked row into other text fields of the entry; the form doesn't show those.
		const filled = new Set();
		reg.fields.forEach((f, i) => {
			if (!f || f.type !== 'lookup' || !('fill' in f)) return;
			const w = `fields[${i}]`;
			if (!f.fill || typeof f.fill !== 'object' || Array.isArray(f.fill) || Object.keys(f.fill).length === 0) return r(`${w}: "fill" must be { field: 'dataset column' }`);
			const ds = typeof f.dataset === 'string' ? datasets.get(f.dataset) : null;
			for (const [target, from] of Object.entries(f.fill)) {
				const t = columns.get(target);
				if (!t) r(`${w}: "fill" names ${JSON.stringify(target)}, which is not a field`);
				else if (t.type !== 'text') r(`${w}: "fill" can only set a text field, but "${target}" is ${t.type}`);
				else if (target === f.column) r(`${w}: "fill" can't set the lookup field itself`);
				else if (filled.has(target)) r(`${w}: "${target}" is filled by two lookups`);
				filled.add(target);
				if (ds && !ds.columns.includes(from)) r(`${w}: "fill" takes ${JSON.stringify(from)}, which is not a column of dataset "${f.dataset}"`);
			}
		});
		const props = reg.fields.map((f) => f?.card).filter(Boolean);
		if (new Set(props).size !== props.length) r('two fields feed the same card prop');
	}

	// plots: charts the app draws with its own chart kinds, from columns of this passport's fields
	if ('plots' in reg) {
		if (!Array.isArray(reg.plots) || reg.plots.length === 0 || reg.plots.length > LIMITS.plots) {
			r(`"plots" must be a list of 1 to ${LIMITS.plots} charts`);
		} else {
			const slugsSeen = new Set();
			reg.plots.forEach((p, i) => {
				const w = `plots[${i}]`;
				if (!p || typeof p !== 'object' || Array.isArray(p)) return r(`${w} must be an object`);
				for (const k of Object.keys(p)) if (!PLOT_KEYS.includes(k)) r(`${w}: unknown key "${k}" (allowed: ${PLOT_KEYS.join(', ')})`);
				if (typeof p.slug !== 'string' || !PLOT_SLUG_RE.test(p.slug)) r(`${w}: "slug" must be lowercase letters, digits and underscores`);
				else if (slugsSeen.has(p.slug)) r(`${w}: slug "${p.slug}" is used twice`);
				else slugsSeen.add(p.slug);
				if (!PLOT_KINDS.includes(p.kind)) r(`${w}: "kind" must be one of ${PLOT_KINDS.join(', ')}`);
				if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 40) r(`${w}: "name" must be a short non-empty string`);
				if ('title' in p && (typeof p.title !== 'string' || !p.title.trim() || p.title.length > 60)) r(`${w}: "title" must be a short non-empty string`);
				if ('pin' in p && (typeof p.pin !== 'string' || !p.pin.trim() || p.pin.length > 16)) r(`${w}: "pin" must be one emoji`);
				if ('size' in p && p.size !== 'full' && p.size !== 'half') r(`${w}: "size" must be "full" or "half"`);
				if (p.kind === 'progress') {
					// A progress chart counts the distinct values of a lookup field against the rows of its dataset.
					// `label` is the dataset column written in a filled slot, `sublabel` the one shown when you point at it.
					if (!PROGRESS_LOOKS.includes(p.look)) r(`${w}: "look" must be one of ${PROGRESS_LOOKS.join(', ')}`);
					const f = columns.get(p.count);
					if (!f) r(`${w}: "count" names ${JSON.stringify(p.count)}, which is not a field`);
					else if (f.type !== 'lookup') r(`${w}: "count" must be a lookup field, but "${p.count}" is ${f.type}`);
					else if (p.of !== f.dataset) r(`${w}: "of" must be "${f.dataset}", the dataset of "${p.count}"`);
					for (const prop of ['label', 'sublabel']) {
						if (!(prop in p)) continue;
						const ds = datasets.get(p.of);
						if (!ds || !ds.columns.includes(p[prop])) r(`${w}: "${prop}" must be a column of dataset ${JSON.stringify(p.of)}`);
					}
					for (const k of ['lat', 'lon', 'date', 'pin', 'noun']) if (k in p) r(`${w}: "${k}" is not for a progress chart`);
				} else {
					for (const k of ['look', 'count', 'of']) if (k in p) r(`${w}: "${k}" is only for a progress chart`);
					const column = (prop, types) => {
						if (!(prop in p)) return false;
						const f = columns.get(p[prop]);
						if (!f) r(`${w}: "${prop}" names ${JSON.stringify(p[prop])}, which is not a field`);
						else if (!types.includes(f.type)) r(`${w}: "${prop}" must be a ${types.join(' or ')} field, but "${p[prop]}" is ${f.type}`);
						return true;
					};
					if (p.kind === 'map' || p.kind === 'globe') {
						if (!column('lat', ['number'])) r(`${w}: needs "lat"`);
						if (!column('lon', ['number'])) r(`${w}: needs "lon"`);
						if ('noun' in p) r(`${w}: "noun" is only for a calendar`);
					} else if (p.kind === 'calendar') {
						if (!('date' in p)) r(`${w}: needs "date"`);
						for (const k of ['lat', 'lon', 'label', 'sublabel', 'pin']) if (k in p) r(`${w}: a calendar takes only a "date", not "${k}"`);
						if ('noun' in p && (typeof p.noun !== 'string' || !NOUN_RE.test(p.noun))) r(`${w}: "noun" must be one short lowercase word like event`);
					}
					if (p.kind !== 'calendar') {
						column('label', ['text', 'longtext', 'select']);
						column('sublabel', ['text', 'longtext', 'select']);
					}
					column('date', ['date']);
				}
			});
		}
	}

	// filters: columns the entries can be narrowed by; the app draws the dropdowns
	if ('filters' in reg) {
		if (!Array.isArray(reg.filters) || reg.filters.length === 0 || reg.filters.length > MAX_FILTERS) r(`"filters" must be a list of 1 to ${MAX_FILTERS} filters`);
		else {
			const filtered = new Set();
			reg.filters.forEach((f, i) => {
				const w = `filters[${i}]`;
				if (!f || typeof f !== 'object' || Array.isArray(f)) return r(`${w} must be an object`);
				for (const k of Object.keys(f)) if (!FILTER_KEYS.includes(k)) r(`${w}: unknown key "${k}" (allowed: ${FILTER_KEYS.join(', ')})`);
				const field = columns.get(f.column);
				if (!field) r(`${w}: "${f.column}" is not a field`);
				else if (!FILTER_TYPES.includes(field.type)) r(`${w}: "${f.column}" must be a ${FILTER_TYPES.join(', ')} field, but is ${field.type}`);
				else if (filtered.has(f.column)) r(`${w}: "${f.column}" is filtered twice`);
				filtered.add(f.column);
				if (typeof f.label !== 'string' || !f.label.trim() || f.label.length > 30) r(`${w}: "label" must be a short non-empty string`);
				if ('default' in f && (typeof f.default !== 'string' || !f.default.trim() || f.default.length > 60)) r(`${w}: "default" must be a short non-empty string`);
				if ('options' in f) {
					const entries = f.options && typeof f.options === 'object' && !Array.isArray(f.options) ? Object.entries(f.options) : null;
					if (!entries || entries.length === 0 || entries.length > 30 || !entries.every(([v, l]) => v.trim() && v.length <= 60 && typeof l === 'string' && l.trim() && l.length <= 40)) {
						r(`${w}: "options" must be 1 to 30 value: label pairs of short text`);
					}
				}
			});
		}
	}

	// source: where the entries come from when the owner doesn't type them in (the app reads, maps and mirrors them)
	if ('source' in reg) {
		const s = reg.source;
		const w = 'source';
		if (!s || typeof s !== 'object' || Array.isArray(s)) r('"source" must be an object');
		else {
			for (const k of Object.keys(s)) if (!SOURCE_KEYS.includes(k)) r(`${w}: unknown key "${k}" (allowed: ${SOURCE_KEYS.join(', ')})`);
			if (!SOURCE_KINDS.includes(s.kind)) r(`${w}: "kind" must be one of ${SOURCE_KINDS.join(', ')}`);
			const feed = s.kind === 'feed';
			const derivedSource = s.kind === 'derived';
			// The app has a feed source (calendar URLs), but it fetches addresses through the app's own proxy, so which
			// passports may have one is a maintainer decision (reserved.json), and which hosts they may use
			// is kept in the app, never in a registry.
			if (feed && !reservedTable?.feeds) r(`${w}: "feed" sources are not open to contributors yet: they fetch URLs through the app's proxy, so a maintainer sets up the hosts and the passport (open an issue)`);
			if (derivedSource && !reservedTable) r(`${w}: "derived" sources are only for a core passport with its own table (reserved.json); open an issue if yours needs it`);
			if (derivedSource) {
				if (typeof s.from !== 'string' || !DERIVER_RE.test(s.from)) r(`${w}: "from" must be a plain deriver name`);
				for (const k of ['collection', 'map', 'derive', 'place', 'format', 'key']) if (k in s) r(`${w}: a derived source takes no "${k}"`);
			} else {
				if ('from' in s) r(`${w}: "from" is only for a derived source`);
				if (feed) {
					if (!FEED_FORMATS.includes(s.format)) r(`${w}: "format" must be one of ${FEED_FORMATS.join(', ')}`);
					for (const k of ['collection', 'derive', 'place']) if (k in s) r(`${w}: a feed source takes no "${k}"`);
				} else {
					if (typeof s.collection !== 'string' || !NSID_RE.test(s.collection)) r(`${w}: "collection" must be an NSID like app.example.thing`);
					for (const k of ['format', 'key']) if (k in s) r(`${w}: "${k}" is only for a feed source`);
				}
				// A mapped column is one of the passport's own fields; the host sets id, user_id and the atproto columns.
				const column = (where, c) => {
					// An existing table has a visibility column every entry carries, which a source may fill; it isn't a field.
					if (!columns.has(c) && !(reservedTable && c === 'visibility')) r(`${where}: "${c}" is not a field`);
				};
				const mapped = s.map && typeof s.map === 'object' && !Array.isArray(s.map) ? Object.entries(s.map) : null;
				if (!mapped || mapped.length === 0 || mapped.length > LIMITS.sourceColumns) r(`${w}: "map" must list 1 to ${LIMITS.sourceColumns} columns`);
				else {
					for (const [c, v] of mapped) {
						const where = `${w}.map.${c}`;
						column(where, c);
						const entry = typeof v === 'string' ? { path: v } : v;
						if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
							r(`${where} must be ${feed ? 'an iCal property' : 'a record path'}, or { path, default, type }`);
							continue;
						}
						for (const k of Object.keys(entry)) if (!SOURCE_VALUE_KEYS.includes(k)) r(`${where}: unknown key "${k}"`);
						if (feed) {
							if (typeof entry.path !== 'string' || !ICAL_PROP_RE.test(entry.path)) r(`${where}: "path" must be an iCal property name like SUMMARY`);
							if ('type' in entry && !FEED_TYPES.includes(entry.type)) r(`${where}: "type" must be one of ${FEED_TYPES.join(', ')}`);
							if ('of' in entry) r(`${where}: "of" is only for blobs`);
						} else {
							if (typeof entry.path !== 'string' || !RECORD_PATH_RE.test(entry.path)) r(`${where}: "path" must be a dotted record path like location.latitude`);
							if ('type' in entry && !SOURCE_TYPES.includes(entry.type)) r(`${where}: "type" must be one of ${SOURCE_TYPES.join(', ')}`);
							if ('of' in entry && (entry.type !== 'blobs' || typeof entry.of !== 'string' || !RECORD_PATH_RE.test(entry.of))) r(`${where}: "of" is a dotted path inside each item, and only for type blobs`);
							// A blob column holds a link (or a JSON list of links) as text.
							if ((entry.type === 'blob' || entry.type === 'blobs') && columns.has(c) && !['text', 'longtext'].includes(columns.get(c).type)) r(`${where}: a ${entry.type} column must be a text field, but "${c}" is ${columns.get(c).type}`);
						}
						if ('default' in entry && entry.default !== null && typeof entry.default !== 'string' && typeof entry.default !== 'number') r(`${where}: "default" must be text or a number`);
						if ('lookup' in entry) {
							const pairs = entry.lookup && typeof entry.lookup === 'object' && !Array.isArray(entry.lookup) ? Object.entries(entry.lookup) : null;
							if (!pairs || pairs.length === 0 || pairs.length > 30 || !pairs.every(([from, to]) => from.length > 0 && from.length <= 60 && typeof to === 'string' && to.length <= 60)) r(`${where}: "lookup" must be 1 to 30 value: value pairs of short text`);
						}
						if ('trimSuffix' in entry && (typeof entry.trimSuffix !== 'string' || !entry.trimSuffix.trim() || entry.trimSuffix.length > 60)) r(`${where}: "trimSuffix" must be short non-empty text`);
					}
					if (feed && !(typeof s.key === 'string' && s.map && s.key in s.map)) r(`${w}: "key" must be a mapped column`);
				}
				const deriveIsObject = s.derive && typeof s.derive === 'object' && !Array.isArray(s.derive);
				if ('derive' in s && !feed && !deriveIsObject) r(`${w}: "derive" must be an object`);
				const derived = deriveIsObject && !feed ? Object.entries(s.derive) : [];
				for (const [c, rule] of derived) {
					const where = `${w}.derive.${c}`;
					column(where, c);
					if (s.map && c in s.map) r(`${where}: is also in "map"`);
					if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
						r(`${where} must be { when, equals, then, else }`);
						continue;
					}
					for (const k of Object.keys(rule)) if (!DERIVE_KEYS.includes(k)) r(`${where}: unknown key "${k}"`);
					if (typeof rule.when !== 'string' || !RECORD_PATH_RE.test(rule.when)) r(`${where}: "when" must be a dotted record path`);
					for (const k of ['equals', 'then', 'else']) if (typeof rule[k] !== 'string') r(`${where}: "${k}" must be text`);
				}
				if ('place' in s && !feed) {
					const p = s.place;
					const where = `${w}.place`;
					if (!p || typeof p !== 'object' || Array.isArray(p)) r(`${where} must be { column, from, category }`);
					else {
						for (const k of Object.keys(p)) if (!['column', 'from', 'category'].includes(k)) r(`${where}: unknown key "${k}"`);
						column(where, p.column);
						if (s.map && p.column in s.map) r(`${where}: "${p.column}" is also in "map"`);
						if (!((s.map && p.from in s.map) || (s.derive && p.from in s.derive))) r(`${where}: "from" must be a mapped column, but "${p.from}" is not`);
						if (typeof p.category !== 'string' || !PLACE_CATEGORY_RE.test(p.category)) r(`${where}: "category" must be a plain name like venue`);
					}
				}
			}
		}
	}

	// layout: the grid's column width, fluid sizing, display options, visibility strip, the owner's entry color, Upcoming and Past sections
	if ('cardWidth' in reg) {
		if (typeof reg.cardWidth === 'string') {
			if (!CARD_WIDTH_RE.test(reg.cardWidth)) r('"cardWidth" must be a size in rem, like 11rem');
		} else if (reg.cardWidth && typeof reg.cardWidth === 'object' && !Array.isArray(reg.cardWidth)) {
			const entries = Object.entries(reg.cardWidth);
			if (!entries.length) r('"cardWidth" map must not be empty');
			const knownSlugs = Array.isArray(reg.entrySlugs) ? reg.entrySlugs : [];
			for (const [slugKey, width] of entries) {
				if (!knownSlugs.includes(slugKey)) r(`cardWidth names "${slugKey}", which is not in "entrySlugs"`);
				if (typeof width !== 'string' || !CARD_WIDTH_RE.test(width)) r(`cardWidth.${slugKey} must be a size in rem, like 11rem`);
			}
		} else {
			r('"cardWidth" must be a size in rem, like 11rem, or a map of entry slug to size in rem');
		}
	}
	if ('cardGrid' in reg && !CARD_GRIDS.includes(reg.cardGrid)) r(`"cardGrid" must be ${CARD_GRIDS.map((g) => `"${g}"`).join(' or ')}`);
	if ('cardOptions' in reg) {
		if (!Array.isArray(reg.cardOptions) || reg.cardOptions.length === 0 || reg.cardOptions.length > LIMITS.cardOptions) {
			r(`"cardOptions" must be a list of 1 to ${LIMITS.cardOptions} options`);
		} else {
			const optProps = new Set();
			const usedCardProps = new Set([...[...columns.values()].map((f) => f.card).filter(Boolean), 'color', 'variant', 'controls', 'strip', 'font']);
			reg.cardOptions.forEach((opt, i) => {
				const w = `cardOptions[${i}]`;
				if (!opt || typeof opt !== 'object' || Array.isArray(opt)) return r(`${w} must be { prop, label, default }`);
				for (const k of Object.keys(opt)) if (!CARD_OPTION_KEYS.includes(k)) r(`${w}: unknown key "${k}" (allowed: ${CARD_OPTION_KEYS.join(', ')})`);
				if (typeof opt.prop !== 'string' || !CARD_OPTION_PROP_RE.test(opt.prop)) r(`${w}: invalid prop ${JSON.stringify(opt.prop)}`);
				else if (optProps.has(opt.prop)) r(`${w}: "${opt.prop}" is listed twice`);
				else if (usedCardProps.has(opt.prop)) r(`${w}: "${opt.prop}" collides with a card prop`);
				else optProps.add(opt.prop);
				if (typeof opt.label !== 'string' || !opt.label.trim() || opt.label.length > 40) r(`${w}: "label" must be a short non-empty string`);
				if (typeof opt.default !== 'boolean') r(`${w}: "default" must be true or false`);
			});
		}
	}
	if ('visibilityControls' in reg && typeof reg.visibilityControls !== 'boolean') r('"visibilityControls" must be true or false');
	if ('entryColor' in reg && typeof reg.entryColor !== 'boolean') r('"entryColor" must be true or false');
	if ('publishes' in reg && typeof reg.publishes !== 'boolean') r('"publishes" must be true or false');
	if ('split' in reg) {
		const sp = reg.split;
		if (!sp || typeof sp !== 'object' || Array.isArray(sp)) r('"split" must be { column, upcoming, past }');
		else {
			for (const k of Object.keys(sp)) if (!SPLIT_KEYS.includes(k)) r(`split: unknown key "${k}" (allowed: ${SPLIT_KEYS.join(', ')})`);
			if (columns.get(sp.column)?.type !== 'date') r('split: "column" must be a date field');
			for (const k of ['upcoming', 'past']) if (typeof sp[k] !== 'string' || !sp[k].trim() || sp[k].length > 24) r(`split: "${k}" must be a short label`);
		}
	}

	// enrich: names of the app's own jobs for an entry that comes into view. Only the names are checked here; the app
	// checks each is one it has for this passport.
	if ('enrich' in reg) {
		if (!Array.isArray(reg.enrich) || reg.enrich.length === 0 || reg.enrich.length > MAX_ENRICHERS) r(`"enrich" must be a list of 1 to ${MAX_ENRICHERS} names`);
		else {
			const seen = new Set();
			for (const n of reg.enrich) {
				if (typeof n !== 'string' || !ENRICHER_RE.test(n)) r(`enrich: ${JSON.stringify(n)} must be a plain name`);
				else if (seen.has(n)) r(`enrich: "${n}" is listed twice`);
				else seen.add(n);
			}
		}
	}

	// dateFields must be exactly the date columns
	if ('dateFields' in reg) {
		const dateCols = [...columns.values()].filter((f) => f.type === 'date').map((f) => f.column).sort();
		const listed = Array.isArray(reg.dateFields) ? [...reg.dateFields].sort() : null;
		if (!listed || JSON.stringify(listed) !== JSON.stringify(dateCols)) {
			r(`"dateFields" must list exactly the date fields: ${JSON.stringify(dateCols)}`);
		}
	} else if ([...columns.values()].some((f) => f.type === 'date')) r('"dateFields" must list the date fields');

	// entrySlugs <-> cards
	if (!Array.isArray(reg.entrySlugs) || reg.entrySlugs.length === 0) r('"entrySlugs" must list at least one card');
	else {
		for (const s of reg.entrySlugs) {
			if (typeof s !== 'string' || !CARD_SLUG_RE.test(s)) r(`entry slug ${JSON.stringify(s)} must be lowercase letters, digits and underscores`);
			else if (!cardFiles.includes(`${s}.svelte`)) r(`entry "${s}" has no cards/${s}.svelte`);
		}
		for (const f of cardFiles) {
			if (f.endsWith('.svelte') && !reg.entrySlugs.includes(f.replace(/\.svelte$/, ''))) fail(`cards/${f} is not listed in "entrySlugs"`);
		}
	}

	// cards
	for (const f of cardFiles.filter((x) => x.endsWith('.svelte'))) {
		checkCard(f, fs.readFileSync(path.join(cardsDir, f), 'utf8'), errors);
	}

	// sample.json
	const samplePath = path.join(dir, 'sample.json');
	if (fs.existsSync(samplePath)) {
		const raw = fs.readFileSync(samplePath, 'utf8');
		const s = (msg) => fail(`sample.json: ${msg}`);
		if (Buffer.byteLength(raw) > LIMITS.sampleBytes) s(`is larger than ${LIMITS.sampleBytes / 1000} KB`);
		let rows;
		try {
			rows = JSON.parse(raw);
		} catch (e) {
			s(`is not valid JSON: ${e.message}`);
		}
		if (rows !== undefined) {
			if (!Array.isArray(rows) || rows.length === 0 || rows.length > LIMITS.sample) s(`must be a list of 1 to ${LIMITS.sample} sample rows`);
			else {
				rows.forEach((row, i) => {
					if (!row || typeof row !== 'object' || Array.isArray(row)) return s(`row ${i} must be an object`);
					for (const [k, v] of Object.entries(row)) {
						if (k === 'note') {
							if (typeof v !== 'string') s(`row ${i}: "note" must be text`);
							continue;
						}
						const f = columns.get(k);
						if (!f) {
							s(`row ${i}: "${k}" is not a field`);
							continue;
						}
						const isTextArray = reservedTable && f.type === 'text' && Array.isArray(v) && v.every((x) => typeof x === 'string');
						if (f.type === 'number' ? typeof v !== 'number' : typeof v !== 'string' && !isTextArray) s(`row ${i}: "${k}" must be ${f.type === 'number' ? 'a number' : 'text'}`);
						else if (f.type === 'date' && !DATE_RE.test(v)) s(`row ${i}: "${k}" must be a date like 2025-07-15`);
						else if (f.type === 'color' && v !== '' && !(f.options ? f.options.map((c) => c.value).includes(v) : COLOR_VALUE_RE.test(v))) s(`row ${i}: "${k}" must be one of the field's colors`);
						else if (f.type === 'select' && !f.options?.includes(v)) s(`row ${i}: "${k}" must be one of ${JSON.stringify(f.options)}`);
						else if (f.type === 'lookup') {
							const ds = datasets.get(f.dataset);
							if (ds?.rows && !ds.rows.some((row) => row[ds.def.key] === v)) s(`row ${i}: "${k}" must be a ${ds.def.key} from ${ds.def.file}`);
						}
					}
					for (const f of columns.values()) if (f.required && !(f.column in row)) s(`row ${i}: missing required field "${f.column}"`);
				});
			}
		}
	}

	return { slug, errors };
}

function main() {
	const args = process.argv.slice(2);
	const reserved = loadReserved();
	const dirs = args.length
		? args.map((a) => path.resolve(a))
		: fs.existsSync(path.join(ROOT, 'passports'))
			? fs.readdirSync(path.join(ROOT, 'passports'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(ROOT, 'passports', e.name))
			: [];

	let bad = 0;
	const reservedProblems = checkReserved(reserved);
	if (reservedProblems.length) {
		bad++;
		console.error('✗ reserved.json');
		for (const e of reservedProblems) console.error(`    ${e}`);
	}
	const slugs = new Map();
	for (const dir of dirs) {
		const { slug, errors } = validatePlugin(dir, { reserved });
		if (slugs.has(slug)) errors.push(`slug "${slug}" is also used by ${slugs.get(slug)}`);
		slugs.set(slug, path.relative(ROOT, dir));
		if (errors.length) {
			bad++;
			console.error(`✗ ${path.relative(ROOT, dir)}`);
			for (const e of errors) console.error(`    ${e}`);
		} else console.log(`✓ ${path.relative(ROOT, dir)}`);
	}
	if (!dirs.length) console.log('No plugins found.');
	process.exit(bad ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
