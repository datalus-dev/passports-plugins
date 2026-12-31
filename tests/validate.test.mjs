import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { reservedTablesFrom, checkReserved, loadReserved, reservedMap, validatePlugin } from '../scripts/validate-plugin.mjs';
import { writeSamplePlugin } from './helpers/sample-plugin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The tests mutate a made-up plugin written by test/helpers/sample-plugin.mjs, so they don't depend on which
// plugins are in passports/ and no real plugin's files are copied.
const reserved = loadReserved(ROOT);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugins-test-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

let n = 0;
/** Copy the good plugin to a temp folder named `slug`, let `edit` change files, validate it. */
function check(edit, slug = 'sample_club', opts = {}) {
	const dir = path.join(tmp, `case${n++}`, slug);
	writeSamplePlugin(dir);
	const file = (rel) => path.join(dir, rel);
	const read = (rel) => fs.readFileSync(file(rel), 'utf8');
	const write = (rel, s) => {
		fs.mkdirSync(path.dirname(file(rel)), { recursive: true });
		fs.writeFileSync(file(rel), s);
	};
	edit?.({ read, write, file, dir });
	return validatePlugin(dir, { reserved, ...opts }).errors;
}
const CARD = 'cards/sample_stamp.svelte';
const withCard = (fn) => check(({ read, write }) => write(CARD, fn(read(CARD))));
const withRegistry = (fn) => check(({ read, write }) => write('registry.ts', fn(read('registry.ts'))));
const hasError = (errors, text) => expect(errors.join('\n')).toContain(text);

describe('the Sample Club plugin', () => {
	it('passes', () => expect(check()).toEqual([]));
});

describe('cards', () => {
	it('may not import anything but svelte', () => hasError(withCard((s) => `<script>\nimport x from '$lib/secrets';\n${s.replace('<script>', '')}`), 'imports "$lib/secrets"'));
	it('may import svelte', () => expect(withCard((s) => s.replace('<script>', `<script>\n\timport { untrack } from 'svelte';`))).toEqual([]));
	it('may not import the card library (it imports cards from here)', () => hasError(withCard((s) => s.replace('<script>', `<script>\n\timport { StateStamp } from 'passports-cards';`)), 'imports "passports-cards"'));
	it('may not fetch', () => hasError(withCard((s) => s.replace('</script>', 'fetch("/x");\n</script>')), 'uses `fetch`'));
	it('may not touch window or document', () => hasError(withCard((s) => s.replace('</script>', 'const d = document.cookie;\n</script>')), 'uses `document`'));
	it('may not use dynamic import', () => hasError(withCard((s) => s.replace('</script>', 'import("x");\n</script>')), 'dynamic import()'));
	it('may not use {@html}', () => hasError(withCard((s) => s.replace('<p class="sc-name">{title}</p>', '{@html title}')), '{@html}'));
	it('may not use :global styles', () => hasError(withCard((s) => s.replace('</style>', ':global(body) { color: red; }\n</style>')), ':global'));
	it('needs a fallback on a theme color variable', () => hasError(withCard((s) => s.replace('</style>', '.x { color: var(--color-primary); }\n</style>')), 'no fallback'));
	it('may use a theme color variable that has a fallback', () => expect(withCard((s) => s.replace('</style>', '.x { color: var(--color-primary, #336699); }\n</style>'))).toEqual([]));
	it('may not @import', () => hasError(withCard((s) => s.replace('<style>', '<style>\n\t@import url("https://x.test/a.css");')), '@import'));
	it('may not use a DaisyUI class name', () => hasError(withCard((s) => s.replace('class="sc-card"', 'class="sc-card card"')), 'DaisyUI'));
	it('may not use a DaisyUI class name in a selector', () => hasError(withCard((s) => s.replace('</style>', '.badge { color: red; }\n</style>')), 'DaisyUI'));
	it('may not use iframe', () => hasError(withCard((s) => s.replace('</div>\n\n<style>', '<iframe src="https://x.test"></iframe></div>\n\n<style>')), '<iframe>'));
	it('may not use svelte:window', () => hasError(withCard((s) => s.replace('<div class="sc-wrap"', '<svelte:window onresize={() => {}} />\n<div class="sc-wrap"')), '<svelte:window>'));
	it('may not link to javascript:', () => hasError(withCard((s) => s.replace('<p class="sc-name">{title}</p>', '<a href="javascript:alert(1)">{title}</a>')), 'javascript:'));
	it('must read $props()', () => hasError(withCard((s) => s.replace(/let \{[^}]*\} = \$props\(\);/, 'let title = "";')), '$props()'));
	it('must parse', () => hasError(withCard(() => '<div>{#if}</div>'), 'does not parse'));
	it('must be listed in entrySlugs', () => hasError(check(({ write }) => write('cards/extra.svelte', '<script>let { title } = $props();</script>{title}')), 'not listed in "entrySlugs"'));
	it('must exist for each entry slug', () => hasError(withRegistry((s) => s.replace("['sample_stamp']", "['sample_stamp', 'missing_card']")), 'no cards/missing_card.svelte'));
});

describe('the manifest', () => {
	const without = (key) => withRegistry((s) => s.replace(new RegExp(`\\t${key}:[^\\n]*\\n`), ''));
	it('needs authors', () => hasError(without('authors'), 'missing "authors"'));
	it('needs a license', () => hasError(without('license'), 'missing "license"'));
	it('may list an author with a link and a DID', () => expect(check()).toEqual([])); // the fixture's author has all three
	it('may list several authors, one with only a name', () =>
		expect(withRegistry((s) => s.replace(/authors: \[[^\n]*\],/, "authors: [{ name: 'Teon', did: 'did:plc:abc123' }, { name: 'Ada' }],"))).toEqual([]));
	it('may use a did:web identifier', () =>
		expect(withRegistry((s) => s.replace(/did: 'did:plc:[a-z0-9]+'/, "did: 'did:web:example.com'"))).toEqual([]));
	it('may name a repository', () => expect(withRegistry((s) => s.replace("license: 'MIT',", "license: 'MIT',\n\trepository: 'https://tangled.org/x/y',"))).toEqual([]));
	it('needs at least one author', () => hasError(withRegistry((s) => s.replace(/authors: \[[^\n]*\],/, 'authors: [],')), '"authors" must be a list'));
	it('rejects an author without a name', () => hasError(withRegistry((s) => s.replace("name: 'Sample Author', ", '')), 'authors[0]: "name"'));
	it('rejects an unknown author key', () => hasError(withRegistry((s) => s.replace("{ name: 'Sample Author',", "{ email: 'a@b.c', name: 'Sample Author',")), 'unknown key "email"'));
	it('rejects an http author link', () => hasError(withRegistry((s) => s.replace('https://example.org', 'http://example.org')), '"url" must be an https://'));
	it('rejects a bad DID', () => hasError(withRegistry((s) => s.replace(/did: 'did:plc:[a-z0-9]+'/, "did: 'bob'")), '"did" must be'));
	it('rejects a DID method other than plc and web', () => hasError(withRegistry((s) => s.replace(/did: 'did:plc:[a-z0-9]+'/, "did: 'did:key:z6Mk'")), '"did" must be'));
	it('rejects a license that is not on the list', () => hasError(withRegistry((s) => s.replace("'MIT'", "'GPL-3.0-only'")), '"license" must be one of'));
	it('rejects a non-https repository', () => hasError(withRegistry((s) => s.replace("license: 'MIT',", "license: 'MIT',\n\trepository: 'git@x.test:y',")), '"repository" must be an https://'));
});

describe('plots', () => {
	const withPlots = (plot, { fields = true } = {}) =>
		withRegistry((s) => {
			const extra = fields
				? "\n\t\t{ column: 'latitude', label: 'Latitude', type: 'number' },\n\t\t{ column: 'longitude', label: 'Longitude', type: 'number' },\n\t\t{ column: 'visit_date'"
				: "\n\t\t{ column: 'visit_date'";
			return s.replace("\n\t\t{ column: 'visit_date'", extra).replace(/\n\} as const;/, `,\n\tplots: [${plot}]\n} as const;`);
		});
	const MAP = "{ slug: 'item_map', kind: 'map', name: 'Map', lat: 'latitude', lon: 'longitude', label: 'item_name', date: 'visit_date' }";
	it('may declare a map and a globe', () =>
		expect(withPlots(`${MAP}, ${MAP.replace('item_map', 'item_globe').replace("'map'", "'globe'")}`)).toEqual([]));
	it('rejects a kind the app does not draw', () => hasError(withPlots(MAP.replace("'map'", "'sparkline'")), '"kind" must be one of map, globe'));
	it('rejects a column that is not a field', () => hasError(withPlots(MAP.replace("'latitude'", "'lat'")), '"lat" names "lat", which is not a field'));
	it('rejects coordinates that are not numbers', () => hasError(withPlots(MAP.replace("lon: 'longitude'", "lon: 'item_name'")), '"lon" must be a number field'));
	it('rejects a date that is not a date field', () => hasError(withPlots(MAP.replace("date: 'visit_date'", "date: 'item_code'")), '"date" must be a date field'));
	it('needs a position', () => hasError(withPlots("{ slug: 'item_map', kind: 'map', name: 'Map' }"), 'needs "lat"'));
	it('rejects a repeated slug', () => hasError(withPlots(`${MAP}, ${MAP}`), 'used twice'));
	it('rejects an unknown key', () => hasError(withPlots(MAP.replace('}', ", css: 'x' }")), 'unknown key "css"'));
	it('rejects an empty list', () => hasError(withPlots('', { fields: false }), '"plots" must be a list'));
});

describe('filters', () => {
	const withFilters = (filters) => withRegistry((s) => s.replace(/\n\} as const;/, `,\n\tfilters: ${filters}\n} as const;`));
	it('may filter by a text field', () => expect(withFilters("[{ column: 'item_code', label: 'Code' }]")).toEqual([]));
	it('may give choices a label and a default', () =>
		expect(withFilters("[{ column: 'item_code', label: 'Code', options: { np: 'Thing', nm: 'Monument' }, default: 'np' }]")).toEqual([]));
	it('rejects a column that is not a field', () => hasError(withFilters("[{ column: 'venue', label: 'Venue' }]"), '"venue" is not a field'));
	it('rejects a date column', () => hasError(withFilters("[{ column: 'visit_date', label: 'When' }]"), 'must be a text, select, number field'));
	it('rejects a repeated column', () => hasError(withFilters("[{ column: 'item_code', label: 'A' }, { column: 'item_code', label: 'B' }]"), '"item_code" is filtered twice'));
	it('rejects a missing label', () => hasError(withFilters("[{ column: 'item_code' }]"), '"label" must be a short'));
	it('rejects an empty options map', () => hasError(withFilters("[{ column: 'item_code', label: 'Code', options: {} }]"), '"options" must be 1 to 30'));
	it('rejects an unknown key', () => hasError(withFilters("[{ column: 'item_code', label: 'Code', sql: 'x' }]"), 'unknown key "sql"'));
	it('rejects more than three filters', () =>
		hasError(withFilters("[{ column: 'item_code', label: 'A' }, { column: 'item_name', label: 'B' }, { column: 'item_code', label: 'C' }, { column: 'item_name', label: 'D' }]"), '"filters" must be a list of 1 to 3'));
	it('rejects an empty list', () => hasError(withFilters('[]'), '"filters" must be a list'));
});

describe('source', () => {
	const withSource = (source) => withRegistry((s) => s.replace(/\n\} as const;/, `,\n\tsource: ${source}\n} as const;`));
	const src = (extra = '', map = "item_name: 'name', visit_date: 'visitedOn'") =>
		`{ kind: 'pds', collection: 'app.example.item', map: { ${map} }${extra} }`;
	it('may read a collection from the PDS', () => expect(withSource(src())).toEqual([]));
	it('may default and type a mapped value', () =>
		expect(withSource(src('', "item_name: { path: 'name', default: '' }, item_code: { path: 'code', type: 'text' }, visit_date: 'visitedOn'"))).toEqual([]));
	it('may derive a column', () =>
		expect(withSource(src(", derive: { item_code: { when: 'a.b', equals: 'x', then: 'y', else: 'z' } }"))).toEqual([]));
	it('may give entries a place', () =>
		expect(withSource(src(", place: { column: 'item_code', from: 'item_name', category: 'venue' }"))).toEqual([]));
	it('rejects a kind the app does not read', () => hasError(withSource(src().replace("'pds'", "'ftp'")), '"kind" must be one of pds, feed, derived'));
	it('says why a feed source is not open to contributors', () =>
		hasError(withSource(src().replace("'pds'", "'feed'")), '"feed" sources are not open to contributors yet'));
	it('rejects a collection that is not an NSID', () => hasError(withSource(src().replace('app.example.item', 'items')), 'must be an NSID'));
	it('rejects a mapped column that is not a field', () => hasError(withSource(src('', "color: 'color'")), 'source.map.color: "color" is not a field'));
	it('rejects a path that is not dotted names', () => hasError(withSource(src('', "item_name: 'name[0]'")), 'must be a dotted record path'));
	it('rejects a map that is empty', () => hasError(withSource(src('', '')), '"map" must list'));
	it('rejects an unknown type', () => hasError(withSource(src('', "item_name: { path: 'name', type: 'float' }")), '"type" must be one of'));
	it('rejects an unknown key', () => hasError(withSource(src(', poll: 5')), 'unknown key "poll"'));
	it('may link a blob into a text field', () => expect(withSource(src('', "item_name: { path: 'photo', type: 'blob' }"))).toEqual([]));
	it('may link a list of blobs, looking inside each item', () => expect(withSource(src('', "item_name: { path: 'embed.images', type: 'blobs', of: 'image' }"))).toEqual([]));
	it('rejects `of` on anything but a list of blobs', () => hasError(withSource(src('', "item_name: { path: 'photo', type: 'blob', of: 'image' }")), '"of" is a dotted path inside each item, and only for type blobs'));
	it('rejects a blob column that is not a text field', () => hasError(withSource(src('', "visit_date: { path: 'photo', type: 'blob' }")), 'a blob column must be a text field, but "visit_date" is date'));
	it('rejects a derive that is also mapped', () =>
		hasError(withSource(src(", derive: { item_name: { when: 'a', equals: 'b', then: 'c', else: 'd' } }")), 'source.derive.item_name: is also in "map"'));
	it('rejects a derive rule with a missing branch', () =>
		hasError(withSource(src(", derive: { item_code: { when: 'a', equals: 'b', then: 'c' } }")), '"else" must be text'));
	it('rejects a place that reads a column that is not mapped', () =>
		hasError(withSource(src(", place: { column: 'item_code', from: 'item_code', category: 'venue' }")), 'source.place: "from" must be a mapped column, but "item_code" is not'));
	it('rejects a place column that is also mapped', () =>
		hasError(withSource(src(", place: { column: 'item_name', from: 'item_name', category: 'venue' }")), 'source.place: "item_name" is also in "map"'));
	it('rejects a place category that is not a plain name', () =>
		hasError(withSource(src(", place: { column: 'item_code', from: 'item_name', category: 'a b' }")), '"category" must be a plain name'));
});

describe('tables', () => {
	// A passport always gets a table generated from its fields. Reading a table that already exists is decided by the
	// app, which keeps that list itself (src/lib/reserved-passports.ts), so nothing here can claim it.
	it('cannot be made a core passport by a registry', () =>
		hasError(withRegistry((s) => s.replace('hasVisibility: true,', "hasVisibility: true,\n\treserved: { conflictKey: 'user_id,id' },")), 'unknown key "reserved"'));
	it('must be named after the passport', () => hasError(withRegistry((s) => s.replace('sample_club_visits', 'existing_table')), '"entryTable" must start with "sample_club_"'));
	it('may not declare a standard column as a field', () =>
		hasError(withRegistry((s) => s.replace("{ column: 'item_code'", "{ column: 'atproto_uri', label: 'Link', type: 'text' },\n\t\t{ column: 'item_code'")), 'standard column'));
	it('may not use a core passport\'s slug', () =>
		hasError(check(({ read, write }) => write('registry.ts', read('registry.ts').replace("slug: 'sample_club'", "slug: 'travel'").replace('sample_club_visits', 'travel_visits')), 'travel'), 'core passport or a reserved name'));
});

describe('registry.ts', () => {
	it('may not import', () => hasError(withRegistry((s) => `import x from './x';\n${s}`), 'only `export default'));
	it('may not be broken TypeScript', () => hasError(withRegistry((s) => s.slice(0, s.lastIndexOf('}'))), 'registry.ts'));
	it('may not name a property __proto__', () => hasError(withRegistry((s) => s.replace('export default {', 'export default { __proto__: {},')), '"__proto__" can\'t be a property name'));
	it('may not call functions', () => hasError(withRegistry((s) => s.replace("name: 'Sample Club'", "name: String('Sample Club')")), 'only literal values'));
	it('may not spread', () => hasError(withRegistry((s) => s.replace('hasVisibility: true,', 'hasVisibility: true,\n\t...other,')), 'only `key: value`'));
	it('may not set cache or atproto keys', () => hasError(withRegistry((s) => s.replace('hasVisibility: true,', "hasVisibility: true,\n\tcache: { columns: ['id'] },")), 'unknown key "cache"'));
	it('may set entryColor to true or false', () => expect(withRegistry((s) => s.replace('hasVisibility: true,', 'hasVisibility: true,\n\tentryColor: true,'))).toEqual([]));
	it('publishes cannot be combined with a source', () => hasError(withRegistry((s) => s.replace('hasVisibility: true,', "hasVisibility: true,\n\tpublishes: true,\n\tsource: { kind: 'pds' },")), '"publishes" cannot be combined'));
	it('entryColor must be true or false', () => hasError(withRegistry((s) => s.replace('hasVisibility: true,', "hasVisibility: true,\n\tentryColor: 'teal',")), '"entryColor" must be true or false'));
	it('slug must match the folder', () => hasError(check(null, 'other_name'), 'must match'));
	it('slug may not be a core passport', () => hasError(withRegistry((s) => s.replace("slug: 'sample_club'", "slug: 'travel'")), 'core passport'));
	it('entryTable must start with the slug', () => hasError(withRegistry((s) => s.replace("'sample_club_visits'", "'visits'")), 'must start with "sample_club_"'));
	it('entryTable must be a safe identifier', () => hasError(withRegistry((s) => s.replace("'sample_club_visits'", "'sample_club_x; drop table y'")), '"entryTable"'));
	it('a field may not be a standard column', () => hasError(withRegistry((s) => s.replace("column: 'item_code'", "column: 'visibility'")), 'standard column'));
	it('a field column must be a safe identifier', () => hasError(withRegistry((s) => s.replace("column: 'item_code'", "column: 'Park Code'")), '"column"'));
	it('a field column may not repeat', () => hasError(withRegistry((s) => s.replace("column: 'item_code'", "column: 'item_name'")), 'declared twice'));
	it('a field type must be known', () => hasError(withRegistry((s) => s.replace("type: 'date'", "type: 'sql'")), '"type" must be one of'));
	it('a select needs options', () => hasError(withRegistry((s) => s.replace("type: 'date'", "type: 'select'")), '"select" needs "options"'));
	it('a color field passes, with or without a palette', () => {
		expect(withRegistry((s) => s.replace("column: 'item_code'", "column: 'color', label: 'Color', type: 'color', card: 'color' }, { column: 'item_code'"))).toEqual([]);
		expect(withRegistry((s) => s.replace("column: 'item_code'", "column: 'color', label: 'Color', type: 'color' }, { column: 'item_code'"))).toEqual([]);
		expect(withRegistry((s) => s.replace("column: 'item_code'", "column: 'color', label: 'Color', type: 'color', card: 'color', options: [{ value: 'oklch(38% 0.15 275)', label: 'Indigo' }, { value: 'oklch(42% 0.09 150)', label: 'Forest' }, { value: 'oklch(46% 0.18 25)', label: 'Crimson' }] }, { column: 'item_code'"))).toEqual([]);
		expect(withRegistry((s) => s.replace("column: 'item_code'", "column: 'color', label: 'Color', type: 'color', card: 'color', options: [{ value: 'oklch(40% 0.12 200)', label: 'Teal' }, { value: '#fa0', label: 'Amber' }, { value: '#0b5a3c', label: 'Pine' }] }, { column: 'item_code'"))).toEqual([]);
	});
	const colorField = (options) => withRegistry((s) => s.replace("column: 'item_code'", `column: 'color', label: 'Color', type: 'color', options: ${options} }, { column: 'item_code'`));
	const T = "{ value: 'oklch(40% 0.12 200)', label: 'Teal' }";
	it('color options may not be empty or strings', () => {
		hasError(colorField('[]'), '"color" field');
		hasError(colorField("['red']"), '"color" field');
	});
	it('a color value must be oklch or hex', () => {
		hasError(colorField("[{ value: 'red', label: 'Red' }]"), '"color" field');
		hasError(colorField("[{ value: 'oklch(40% 0.12 200); x', label: 'Bad' }]"), '"color" field');
		hasError(colorField("[{ value: 'url(x)', label: 'Bad' }]"), '"color" field');
		hasError(colorField("[{ value: '#12345', label: 'Bad' }]"), '"color" field');
	});
	it('a color label must be short and non-empty', () => {
		hasError(colorField("[{ value: '#fff', label: '' }]"), '"color" field');
		hasError(colorField(`[{ value: '#fff', label: '${'x'.repeat(25)}' }]`), '"color" field');
	});
	it('color options may not repeat a value or label', () => {
		hasError(colorField(`[${T}, { value: 'oklch(40% 0.12 200)', label: 'Other' }]`), 'unique');
		hasError(colorField(`[${T}, { value: '#fff', label: 'Teal' }]`), 'unique');
	});
	it('a palette is at most 12 colors', () => {
		const many = Array.from({ length: 13 }, (_, i) => `{ value: '#00${(i + 16).toString(16)}', label: 'C${i}' }`).join(', ');
		hasError(colorField(`[${many}]`), '1 to 12');
	});
	it('color options may not carry other keys', () => hasError(colorField("[{ value: '#fff', label: 'White', css: 'x' }]"), '"color" field'));
	it('options are not for a text field', () => hasError(withRegistry((s) => s.replace("column: 'item_code', label: 'Item code', type: 'text'", "column: 'item_code', label: 'Item code', type: 'text', options: ['a']")), 'only for "select" and "color"'));
	it('dateFields must list exactly the date fields', () => hasError(withRegistry((s) => s.replace("dateFields: ['visit_date']", 'dateFields: []')), '"dateFields" must list exactly'));
	it('two fields may not feed one card prop', () => hasError(withRegistry((s) => s.replace("card: 'code'", "card: 'title'")), 'same card prop'));
});

describe('the folder', () => {
	it('may not hold other files', () => hasError(check(({ write }) => write('evil.js', 'process.exit(1)')), 'unexpected file "evil.js"'));
	it('may not hold other folders', () => hasError(check(({ write }) => write('scripts/run.sh', 'x')), 'unexpected folder "scripts"'));
	it('needs sample.json', () => hasError(check(({ dir }) => fs.rmSync(path.join(dir, 'sample.json'))), 'missing sample.json'));
	it('sample rows may only use declared fields', () => hasError(check(({ write }) => write('sample.json', '[{"item_name":"A","ghost":"x"}]')), '"ghost" is not a field'));
	it('sample rows need required fields', () => hasError(check(({ write }) => write('sample.json', '[{"item_code":"A"}]')), 'missing required field "item_name"'));
	const withColorSample = (palette, sample) =>
		check(({ read, write }) => {
			write('registry.ts', read('registry.ts').replace("column: 'item_code'", `column: 'color', label: 'Color', type: 'color', ${palette} }, { column: 'item_code'`));
			write('sample.json', sample);
		});
	it('a sample color may be empty or one of the palette', () => {
		const palette = "options: [{ value: '#fff', label: 'White' }]";
		expect(withColorSample(palette, '[{"item_name":"A","color":"#fff"},{"item_name":"B","color":""}]')).toEqual([]);
	});
	it('a sample color must be in the palette', () => hasError(withColorSample("options: [{ value: '#fff', label: 'White' }]", '[{"item_name":"A","color":"#000"}]'), "must be one of the field's colors"));
	it('a sample color without a palette must still be a color', () => hasError(withColorSample("card: 'color'", '[{"item_name":"A","color":"url(x)"}]'), "must be one of the field's colors"));
	it('sample dates must be dates', () => hasError(check(({ write }) => write('sample.json', '[{"item_name":"A","visit_date":"yesterday"}]')), 'must be a date'));
});

describe('glyph.svg', () => {
	const withGlyph = (svg) => check(({ write }) => write('glyph.svg', svg));
	const VALID_GLYPH = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 120 120"><path d="M0-40L30 40H-30Z" fill="currentColor" transform="translate(0 2)"/></svg>';

	it('is optional when missing', () => expect(check()).toEqual([]));
	it('accepts a valid monochrome SVG glyph', () => expect(withGlyph(VALID_GLYPH)).toEqual([]));
	it('accepts basic geometry tags, none fill/stroke, and allowed transforms', () =>
		expect(
			withGlyph(
				'<!-- pine --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="scale(0.9) rotate(45 50 50)"><circle cx="50" cy="50" r="20" fill="none" stroke="currentColor" stroke-width="4"/><rect x="10" y="10" width="5" height="5" fill="currentColor"/></g></svg>'
			)
		).toEqual([]));
	it('rejects files larger than 8192 bytes', () =>
		hasError(withGlyph(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0" fill="currentColor"/><!-- ${'a'.repeat(8200)} --></svg>`), 'exceeds 8192 bytes'));
	it('rejects DOCTYPE and XML processing instructions', () => {
		hasError(withGlyph(`<!DOCTYPE svg>${VALID_GLYPH}`), 'DOCTYPE');
		hasError(withGlyph(`<?xml version="1.0"?>${VALID_GLYPH}`), 'processing instructions');
	});
	it('rejects script and image elements', () => {
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script></svg>'), '<script>');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image width="10" height="10"/></svg>'), '<image>');
	});
	it('accepts the paper paint, and a mask used only inside the file', () => {
		expect(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 120 120"><rect x="-20" y="-20" width="40" height="40" fill="currentColor"/><circle cx="0" cy="0" r="6" fill="paper"/></svg>')).toEqual([]);
		expect(
			withGlyph(
				'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 120 120"><mask id="cut" maskUnits="userSpaceOnUse" x="-60" y="-60" width="120" height="120"><rect x="-60" y="-60" width="120" height="120" fill="#fff"/><path d="M0 0L10 10" stroke="#000" stroke-width="3"/></mask><g mask="url(#cut)"><circle cx="0" cy="0" r="30" fill="currentColor"/></g></svg>'
			)
		).toEqual([]);
	});
	it('rejects masks that reach outside the file, and other colors', () => {
		const mask = '<mask id="m" maskUnits="userSpaceOnUse"><rect x="0" y="0" width="5" height="5" fill="#fff"/></mask>';
		hasError(withGlyph(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${mask}<path d="M0 0" mask="url(https://evil.example/x.svg#m)"/></svg>`), 'mask must be "url(#name)"');
		hasError(withGlyph(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${mask}<path d="M0 0" mask="url(#missing)"/></svg>`), 'is not defined in this file');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0" id="m"/></svg>'), 'attribute "id" is not allowed');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0" fill="#fff"/></svg>'), 'must be "currentColor", "paper" or "none"');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><mask id="a" maskUnits="userSpaceOnUse"><mask id="b" maskUnits="userSpaceOnUse"/></mask></svg>'), 'masks cannot be nested');
	});
	it('rejects event handlers and href attributes', () => {
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><circle cx="5" cy="5" r="4" fill="currentColor"/></svg>'), 'event handler attribute "onload"');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0" href="#x" fill="currentColor"/></svg>'), 'attribute "href" is not allowed');
	});
	it('rejects non-currentColor fill and stroke', () => {
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="5" fill="#123456"/></svg>'), 'must be "currentColor", "paper" or "none"');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="5" stroke="red"/></svg>'), 'must be "currentColor", "paper" or "none"');
	});
	it('rejects invalid transforms', () => {
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0" transform="dropShadow(1 2)"/></svg>'), 'is not allowed');
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0" transform="translate(1 2 3)"/></svg>'), 'expects 1 or 2 numeric argument(s)');
	});
	it('rejects entity-encoded payloads in attributes', () =>
		hasError(withGlyph('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="&#x4d;0 0" fill="currentColor"/></svg>'), 'entity reference'));
});

// ── reserved.json, and the passports on it that read a table that already exists ─────────────────────────────

describe('reserved.json', () => {
	it('is valid', () => expect(checkReserved(reserved)).toEqual([]));
	it('lists the core passports, and says which of them read an existing table', () => {
		expect(Object.keys(reserved)).toContain('travel');
		expect(reservedTablesFrom(reserved)).toEqual({
			atmosphere: { table: 'atmosphere_apps' },
			beacon_bits: { table: 'beacon_bits' },
			partiful: { table: 'partiful_events', feeds: true }
		});
	});
	it('keeps a passport with an existing table on the list by construction', () => {
		for (const slug of Object.keys(reservedTablesFrom(reserved))) expect(Object.keys(reserved)).toContain(slug);
	});
	it('still loads as a plain list of slugs', () => {
		expect(reservedMap(['travel', 'tickets'])).toEqual({ travel: {}, tickets: {} });
		expect(reservedTablesFrom(['travel'])).toEqual({});
		expect(checkReserved(['travel', 'tickets'])).toEqual([]);
	});
	it('catches a bad entry', () => {
		const problems = checkReserved({
			'Bad Slug': {},
			travel: 'yes',
			tickets: { other: 1 },
			raver: { table: 'Raver Rows' },
			camino: { table: 'camino_rows', feeds: 'yes', extra: true },
			amtrak: { feeds: true }
		}).join('\n');
		expect(problems).toContain('reserved.json: Bad Slug: not a safe slug');
		expect(problems).toContain('travel: must be {} or { table }');
		expect(problems).toContain('tickets: unknown key "other"');
		expect(problems).toContain('raver: "table" must be the existing table\'s name');
		expect(problems).toContain('camino: "feeds" is true or left out');
		expect(problems).toContain('camino: unknown key "extra"');
		expect(problems).toContain('amtrak: "feeds" needs a "table"');
	});
});

describe('a core passport that reads an existing table', () => {
	const asReserved = (edit, entry = { table: 'legacy_visits' }) =>
		check(
			({ read, write, ...rest }) => {
				write('registry.ts', read('registry.ts').replace("slug: 'sample_club'", "slug: 'old_table'").replace('sample_club_visits', 'legacy_visits'));
				edit?.({ read, write, ...rest });
			},
			'old_table',
			{ reserved: { ...reserved, old_table: entry } }
		);
	it('may use a slug that is on the reserved list', () => expect(asReserved()).toEqual([]));
	it('is refused that slug when it has no table of its own', () => {
		hasError(check(({ read, write }) => write('registry.ts', read('registry.ts').replace("slug: 'sample_club'", "slug: 'old_table'").replace('sample_club_visits', 'old_table_visits')), 'old_table', { reserved: { ...reserved, old_table: {} } }), 'core passport or a reserved name');
	});
	it('must read the exact table reserved.json lists, not another one', () => {
		hasError(asReserved(undefined, { table: 'some_other_table' }), '"entryTable" must be "some_other_table", the existing table');
		hasError(asReserved(({ read, write }) => write('registry.ts', read('registry.ts').replace('legacy_visits', 'old_table_visits'))), '"entryTable" must be "legacy_visits"');
	});
	it('is not held to the prefix a generated table has', () => {
		expect(asReserved().join()).not.toContain('must start with');
		hasError(check(({ read, write }) => write('registry.ts', read('registry.ts').replace('sample_club_visits', 'legacy_visits'))), '"entryTable" must start with "sample_club_"');
	});
	it('may name a field after a standard column, which a generated table already has', () => {
		const add = ({ read, write }) => write('registry.ts', read('registry.ts').replace("fields: [", "fields: [\n\t\t{ column: 'note', label: 'Note', type: 'text' },"));
		expect(asReserved(add)).toEqual([]);
		hasError(withRegistry((t) => t.replace("fields: [", "fields: [\n\t\t{ column: 'note', label: 'Note', type: 'text' },")), '"note" is a standard column');
	});
	it('may fill the visibility column from its source, which a field list never names', () => {
		const fill = ({ read, write }) => write('registry.ts', read('registry.ts').replace('license:', "source: { kind: 'pds', collection: 'app.example.thing', map: { item_name: 'name', visibility: { path: 'visibility', default: 'public' } } },\n\tlicense:"));
		expect(asReserved(fill)).toEqual([]);
		hasError(withRegistry((t) => t.replace('license:', "source: { kind: 'pds', collection: 'app.example.thing', map: { item_name: 'name', visibility: 'visibility' } },\n\tlicense:")), 'source.map.visibility: "visibility" is not a field');
	});
	it('may say it has no masked date view and name the jobs the app runs for an entry', () => {
		const add = (extra) => ({ read, write }) => write('registry.ts', read('registry.ts').replace('license:', `${extra},\n\tlicense:`));
		expect(asReserved(add('dateView: false'))).toEqual([]);
		expect(asReserved(add("enrich: ['some_job', 'other_job']"))).toEqual([]);
		hasError(asReserved(add('dateView: true')), '"dateView" can only be false');
	});
	it('is the only kind of passport that may', () => {
		hasError(withRegistry((t) => t.replace('license:', 'dateView: false,\n\tlicense:')), '"dateView" is only for a core passport');
		hasError(withRegistry((t) => t.replace('license:', "enrich: ['some_job'],\n\tlicense:")), '"enrich" is only for a core passport');
	});
	it('can have its enrichers named only as plain, distinct names', () => {
		const add = (extra) => ({ read, write }) => write('registry.ts', read('registry.ts').replace('license:', `${extra},\n\tlicense:`));
		hasError(asReserved(add("enrich: ['Bad Name']")), 'enrich: "Bad Name" must be a plain name');
		hasError(asReserved(add("enrich: ['a_job', 'a_job']")), 'enrich: "a_job" is listed twice');
		hasError(asReserved(add('enrich: []')), '"enrich" must be a list of 1 to 8 names');
	});
});

// ── layout options and field options ────────────────────────────────────────────────────────────────────────

describe('layout options', () => {
	const add = (extra) => withRegistry((t) => t.replace('license:', `${extra},\n\tlicense:`));
	it('accept a card width, no visibility strip, an entry color and Upcoming and Past sections', () => {
		expect(add("cardWidth: '9rem'")).toEqual([]);
		expect(add('visibilityControls: false')).toEqual([]);
		expect(add('entryColor: true')).toEqual([]);
		expect(add('publishes: true')).toEqual([]);
		expect(add("split: { column: 'visit_date', upcoming: 'Upcoming', past: 'Past' }")).toEqual([]);
	});
	it('refuse a width that is not in rem, and flags that are not true or false', () => {
		hasError(add("cardWidth: '200px'"), '"cardWidth" must be a size in rem');
		hasError(add("visibilityControls: 'no'"), '"visibilityControls" must be true or false');
		hasError(add("entryColor: 'teal'"), '"entryColor" must be true or false');
		hasError(add("publishes: 'yes'"), '"publishes" must be true or false');
	});
	it('refuse a split that is not on a date field, has an unknown key or has no labels', () => {
		hasError(add("split: { column: 'item_name', upcoming: 'Up', past: 'Past' }"), 'split: "column" must be a date field');
		hasError(add("split: { column: 'visit_date', upcoming: '', past: 'Past', extra: 1 }"), 'split: unknown key "extra"');
		hasError(add("split: { column: 'visit_date', upcoming: '', past: 'Past' }"), 'split: "upcoming" must be a short label');
		hasError(add("split: 'visit_date'"), '"split" must be { column, upcoming, past }');
	});
});

describe('field options', () => {
	const field = (extra) => withRegistry((t) => t.replace("{ column: 'item_code', label: 'Item code', type: 'text', card: 'code' }", `{ column: 'item_code', label: 'Item code', type: 'text', card: 'code'${extra} }`));
	const date = (extra) => withRegistry((t) => t.replace("{ column: 'visit_date', label: 'Visited', type: 'date', card: 'date' }", `{ column: 'visit_date', label: 'Visited', type: 'date', card: 'date'${extra} }`));
	it('accept search: false, and raw: true on a date', () => {
		expect(field(', search: false')).toEqual([]);
		expect(date(', raw: true')).toEqual([]);
	});
	it('refuse a search that is not true or false, and raw on anything but a date', () => {
		hasError(field(", search: 'no'"), '"search" must be true or false');
		hasError(field(', raw: true'), '"raw" is true or false, and only for a date field');
	});
	it('ask for a lowercase card prop name', () => {
		hasError(withRegistry((t) => t.replace("card: 'code'", "card: 'parkCode'")), '"card" must be a prop name (lowercase letters, digits, underscores)');
	});
});

// ── the calendar chart ──────────────────────────────────────────────────────────────────────────────────────

describe('a calendar plot', () => {
	const plot = (body) => withRegistry((t) => t.replace('license:', `plots: [{ slug: 'activity', kind: 'calendar', name: 'Activity', ${body} }],\n\tlicense:`));
	it('counts days by a date column', () => {
		expect(plot("date: 'visit_date'")).toEqual([]);
		expect(plot("date: 'visit_date', noun: 'visit', title: 'Visits by day', size: 'half'")).toEqual([]);
	});
	it('needs the date, and the date must be a date field', () => {
		hasError(plot("noun: 'visit'"), 'needs "date"');
		hasError(plot("date: 'item_name'"), '"date" must be a date field');
	});
	it('takes no position, label or pin', () => {
		for (const extra of ["lat: 'item_name'", "lon: 'item_name'", "label: 'item_name'", "sublabel: 'item_name'", "pin: '📍'"]) {
			hasError(plot(`date: 'visit_date', ${extra}`), 'a calendar takes only a "date"');
		}
	});
	it('names an entry with one short lowercase word', () => {
		hasError(plot("date: 'visit_date', noun: 'Visit!'"), '"noun" must be one short lowercase word');
	});
	it('does not give a map a noun, and still asks a map for its position', () => {
		const map = (body) => withRegistry((t) => t.replace('license:', `plots: [{ slug: 'where', kind: 'map', name: 'Where', ${body} }],\n\tlicense:`));
		hasError(map("lat: 'item_code', lon: 'item_code', noun: 'visit'"), '"noun" is only for a calendar');
		hasError(map("noun: 'visit'"), 'needs "lat"');
	});
});

// ── a feed source, for the passports a maintainer has allowed it ────────────────────────────────────────────

describe('a feed source', () => {
	const REGISTRY = (extra = '', source) => `export default {
	slug: 'cal_events',
	emoji: '📅',
	name: 'Calendar events',
	description: 'Events from calendars.',
	entryName: 'event',
	entriesTitle: 'Events',
	entrySlugs: ['sample_stamp'],
	folioName: null,
	entryTable: 'cal_events_legacy',
	hasVisibility: true,
	dateFields: ['starts_at'],
	authors: [{ name: 'A' }],
	license: 'MIT',
	fields: [
		{ column: 'ical_uid', label: 'Calendar ID', type: 'text' },
		{ column: 'title', label: 'Title', type: 'text', card: 'title' },
		{ column: 'starts_at', label: 'Starts', type: 'date', card: 'date', raw: true }
	],
	source: ${source ?? `{
		kind: 'feed',
		format: 'ical',
		key: 'ical_uid',
		map: {
			ical_uid: 'UID',
			title: { path: 'SUMMARY', trimSuffix: '| X', default: 'Untitled' },
			starts_at: { path: 'DTSTART', type: 'datetime' }
		}
	}`}${extra}
} as const;
`;
	const SAMPLE = '[{ "ical_uid": "a", "title": "T", "starts_at": "2026-01-01" }]';
	const run = (source, entry = { table: 'cal_events_legacy', feeds: true }) =>
		check(({ write }) => { write('registry.ts', REGISTRY('', source)); write('sample.json', SAMPLE); }, 'cal_events', { reserved: { ...reserved, cal_events: entry ?? {} } });
	const withMap = (mapBody, rest = "kind: 'feed', format: 'ical', key: 'ical_uid'") => run(`{ ${rest}, map: { ical_uid: 'UID', ${mapBody} } }`);

	it('is accepted for a passport that reads an existing table with feeds', () => expect(run()).toEqual([]));
	it('is refused for a passport with no table of its own, or a table without feeds', () => {
		hasError(run(undefined, null), '"feed" sources are not open to contributors yet');
		hasError(run(undefined, { table: 'cal_events_legacy' }), '"feed" sources are not open to contributors yet');
	});
	it('is refused for a contributed passport, whatever its source says', () => {
		hasError(withRegistry((t) => t.replace('license:', "source: { kind: 'feed', format: 'ical', key: 'item_name', map: { item_name: 'SUMMARY' } },\n\tlicense:")), '"feed" sources are not open to contributors yet');
	});
	it('needs a known format and a key that is a mapped column', () => {
		hasError(run("{ kind: 'feed', format: 'csv', key: 'ical_uid', map: { ical_uid: 'UID' } }"), '"format" must be one of ical');
		hasError(run("{ kind: 'feed', format: 'ical', key: 'nope', map: { ical_uid: 'UID' } }"), '"key" must be a mapped column');
		hasError(run("{ kind: 'feed', format: 'ical', map: { ical_uid: 'UID' } }"), '"key" must be a mapped column');
	});
	it('maps iCal property names, not record paths', () => {
		hasError(withMap("title: 'summary'"), '"path" must be an iCal property name like SUMMARY');
		hasError(withMap("title: 'a.b'"), '"path" must be an iCal property name like SUMMARY');
	});
	it('allows text, number, integer and datetime values, and no blobs', () => {
		expect(withMap("title: { path: 'SUMMARY', type: 'text' }, starts_at: { path: 'DTSTART', type: 'datetime' }")).toEqual([]);
		hasError(withMap("title: { path: 'SUMMARY', type: 'blob' }"), '"type" must be one of text, number, integer, datetime');
		hasError(withMap("title: { path: 'SUMMARY', of: 'x' }"), '"of" is only for blobs');
	});
	it('takes a lookup and a suffix to trim, and checks them', () => {
		expect(withMap("title: { path: 'PARTSTAT', lookup: { ACCEPTED: 'accepted' }, trimSuffix: '| X' }")).toEqual([]);
		hasError(withMap("title: { path: 'PARTSTAT', lookup: {} }"), '"lookup" must be 1 to 30 value: value pairs');
		hasError(withMap("title: { path: 'SUMMARY', trimSuffix: '  ' }"), '"trimSuffix" must be short non-empty text');
	});
	it('takes no collection, derive or place', () => {
		hasError(run("{ kind: 'feed', format: 'ical', key: 'ical_uid', collection: 'app.example.thing', map: { ical_uid: 'UID' } }"), 'a feed source takes no "collection"');
		hasError(run("{ kind: 'feed', format: 'ical', key: 'ical_uid', derive: { title: { when: 'a', equals: 'b', then: 'c', else: 'd' } }, map: { ical_uid: 'UID' } }"), 'a feed source takes no "derive"');
		hasError(run("{ kind: 'feed', format: 'ical', key: 'ical_uid', place: { column: 'title', from: 'ical_uid', category: 'venue' }, map: { ical_uid: 'UID' } }"), 'a feed source takes no "place"');
	});
	it('does not put format or key on a source from the PDS', () => {
		hasError(withRegistry((t) => t.replace('license:', "source: { kind: 'pds', collection: 'app.example.thing', format: 'ical', map: { item_name: 'name' } },\n\tlicense:")), '"format" is only for a feed source');
	});
	it('lets a PDS source use a lookup and a suffix too', () => {
		expect(withRegistry((t) => t.replace('license:', "source: { kind: 'pds', collection: 'app.example.thing', map: { item_name: { path: 'name', lookup: { a: 'b' }, trimSuffix: '!' } } },\n\tlicense:"))).toEqual([]);
	});
	it('refuses a derived source for contributed passports', () => {
		hasError(withRegistry((t) => t.replace('license:', "source: { kind: 'derived', from: 'atproto_apps' },\n\tlicense:")), '"derived" sources are only for a core passport');
	});
});

describe('derived source, hasVisibility: false, and layout extensions', () => {
	const CORE_DERIVED_REGISTRY = (extra = '', source = "{ kind: 'derived', from: 'atproto_apps' }") => `export default {
	slug: 'atmo_test',
	emoji: '☁️',
	name: 'Atmosphere',
	description: 'Test derived passport.',
	entryName: 'app',
	entriesTitle: 'Apps',
	entrySlugs: ['sample_stamp'],
	folioName: null,
	entryTable: 'atmo_test_apps',
	hasVisibility: false,
	visibilityControls: false,
	entryColor: true,
	cardWidth: { sample_stamp: '8rem' },
	cardGrid: 'fluid',
	cardOptions: [{ prop: 'showCollections', label: 'Collections', default: true }],
	fields: [
		{ column: 'name', label: 'Name', type: 'text', card: 'name' },
		{ column: 'collections', label: 'Collections', type: 'text', card: 'collections' }
	],
	source: ${source},
	authors: [{ name: 'A' }],
	license: 'MIT'${extra}
} as const;
`;
	const SAMPLE = '[{ "name": "Bluesky", "collections": ["app.bsky.feed.post"] }]';
	const runDerived = (extra = '', source, sample = SAMPLE, entry = { table: 'atmo_test_apps' }) =>
		check(({ write }) => {
			write('registry.ts', CORE_DERIVED_REGISTRY(extra, source));
			write('sample.json', sample);
		}, 'atmo_test', { reserved: entry ? { ...reserved, atmo_test: entry } : reserved });

	it('accepts derived source, hasVisibility: false, cardWidth map, cardGrid, cardOptions, and text[] samples for a reserved core passport', () => {
		expect(runDerived()).toEqual([]);
	});

	it('validates derived source fields and refuses it on non-reserved or mixed sources', () => {
		hasError(runDerived('', "{ kind: 'derived', from: '' }"), '"from" must be a plain deriver name');
		hasError(runDerived('', "{ kind: 'derived', from: 'atproto_apps', collection: 'app.bsky.feed.post' }"), 'a derived source takes no "collection"');
		hasError(runDerived('', "{ kind: 'derived', from: 'atproto_apps', map: { name: 'name' } }"), 'a derived source takes no "map"');
		hasError(runDerived('', "{ kind: 'derived', from: 'atproto_apps', format: 'ical', key: 'name' }"), 'a derived source takes no "format"');
		hasError(withRegistry((t) => t.replace('license:', "source: { kind: 'pds', collection: 'app.example.item', from: 'x', map: { item_name: 'name' } },\n\tlicense:")), '"from" is only for a derived source');
	});

	it('refuses hasVisibility: false on a community passport or non-boolean values', () => {
		hasError(withRegistry((t) => t.replace('hasVisibility: true,', 'hasVisibility: false,')), '"hasVisibility" must be true');
		hasError(withRegistry((t) => t.replace('hasVisibility: true,', "hasVisibility: 'no',")), '"hasVisibility" must be true');
	});

	it('validates cardWidth maps against entrySlugs and rem values', () => {
		const add = (prop) => withRegistry((t) => t.replace('license:', `${prop},\n\tlicense:`));
		expect(add("cardWidth: { sample_stamp: '8rem' }")).toEqual([]);
		hasError(add('cardWidth: {}'), '"cardWidth" map must not be empty');
		hasError(add("cardWidth: { missing_card: '8rem' }"), 'cardWidth names "missing_card", which is not in "entrySlugs"');
		hasError(add("cardWidth: { sample_stamp: '120px' }"), 'cardWidth.sample_stamp must be a size in rem');
	});

	it('validates cardGrid values', () => {
		const add = (prop) => withRegistry((t) => t.replace('license:', `${prop},\n\tlicense:`));
		expect(add("cardGrid: 'fixed'")).toEqual([]);
		expect(add("cardGrid: 'fluid'")).toEqual([]);
		hasError(add("cardGrid: 'masonry'"), '"cardGrid" must be "fixed" or "fluid"');
	});

	it('validates cardOptions items and prop collisions', () => {
		const add = (prop) => withRegistry((t) => t.replace('license:', `${prop},\n\tlicense:`));
		expect(add("cardOptions: [{ prop: 'showMeta', label: 'Metadata', default: false }]")).toEqual([]);
		hasError(add('cardOptions: []'), '"cardOptions" must be a list of 1 to 6 options');
		hasError(add("cardOptions: [{ prop: 'a', label: 'A', default: true, extra: 1 }]"), 'cardOptions[0]: unknown key "extra"');
		hasError(add("cardOptions: [{ prop: '1bad', label: 'A', default: true }]"), 'cardOptions[0]: invalid prop');
		hasError(add("cardOptions: [{ prop: 'a', label: 'A', default: true }, { prop: 'a', label: 'B', default: false }]"), 'cardOptions[1]: "a" is listed twice');
		hasError(add("cardOptions: [{ prop: 'title', label: 'Title', default: true }]"), 'cardOptions[0]: "title" collides with a card prop');
		hasError(add("cardOptions: [{ prop: 'color', label: 'Color', default: true }]"), 'cardOptions[0]: "color" collides with a card prop');
		hasError(add("cardOptions: [{ prop: 'a', label: '', default: true }]"), 'cardOptions[0]: "label" must be a short non-empty string');
		hasError(add("cardOptions: [{ prop: 'a', label: 'A', default: 'yes' }]"), 'cardOptions[0]: "default" must be true or false');
	});

	it('rejects string-array sample values on non-reserved passports or with non-string elements', () => {
		hasError(runDerived('', undefined, '[{ "name": "Bluesky", "collections": [1, 2] }]'), 'row 0: "collections" must be text');
		hasError(
			check(({ write }) => write('sample.json', '[{ "item_name": ["a"], "item_code": "X", "visit_date": "2026-01-01" }]')),
			'row 0: "item_name" must be text'
		);
	});
});
