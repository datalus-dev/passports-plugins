import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { reservedTablesFrom, loadReserved, reservedMap } from '../scripts/validate-plugin.mjs';

// reserved.json says which slugs a contributor can't take (the core passports and a few route names) and which core
// passports read a table that already exists. Anyone who can change it can let a folder here claim a core passport's
// name, or point a core passport at another table, so it is a maintainer decision (CODEOWNERS).
//
// CI can't stop a pull request that edits this file and this test together. What it does is make a change to the list
// loud: removing a slug or changing a reserved entry's table fails here, so the pull request has to edit this list too, in the
// same diff, where a reviewer sees it. The app's `sync-plugins` makes the same check from its side, against the
// passports it actually has (src/lib/reserved-passports.ts, checkCoreSlugsReserved).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reserved = loadReserved(ROOT);

// The floor: these stay reserved. Adding a slug to reserved.json needs no change here; removing one does.
const CORE = ['travel', 'tickets', 'raver', 'camino', 'beacon_bits', 'united_states', 'fifty_states', 'amtrak', 'atmosphere', 'foursquare', 'partiful'];
const ROUTES = ['template', 'explore', 'settings', 'profile', 'new', 'login', 'api'];

// The core passports that read an existing table, and the exact table (and feeds) each is allowed. Changing an entry needs a change here.
const WITH_TABLE = {
	atmosphere: { table: 'atmosphere_apps' },
	beacon_bits: { table: 'beacon_bits' },
	partiful: { table: 'partiful_events', feeds: true }
};

describe('reserved.json is a maintainer decision', () => {
	it('keeps every core passport reserved, so a contributor can never take its name', () => {
		const missing = [...CORE, ...ROUTES].filter((slug) => !(slug in reservedMap(reserved)));
		expect(missing, `removed from reserved.json: ${missing.join(', ')}. If that is intended, change CORE or ROUTES in test/reserved.test.mjs in the same pull request.`).toEqual([]);
	});
	it('gives exactly the passports and tables listed above an existing table, and nothing else', () => {
		expect(reservedTablesFrom(reserved)).toEqual(WITH_TABLE);
	});
	it('keeps every passport with an existing table on the core list', () => {
		for (const slug of Object.keys(WITH_TABLE)) expect(CORE, slug).toContain(slug);
	});
	it('does not reserve a slug that is a contributed passport', () => {
		expect(Object.keys(reservedMap(reserved))).not.toContain('national_parks');
	});
});
