export default {
	slug: 'atmosphere',
	emoji: '☁️',
	name: 'Atmosphere',
	description: 'Your footprint across the Atmosphere.',
	entryName: 'app',
	entriesTitle: 'Apps',
	entrySlugs: ['atmosphere_card', 'atmosphere_stamp', 'atmosphere_tile', 'atmosphere_badge'],
	folioName: null,
	entryTable: 'atmosphere_apps',
	hasVisibility: false,
	visibilityControls: false,
	entryColor: true,
	cardWidth: {
		atmosphere_card: '16rem',
		atmosphere_stamp: '8rem',
		atmosphere_tile: '6rem',
		atmosphere_badge: '16rem'
	},
	cardGrid: 'fluid',
	cardOptions: [{ prop: 'showCollections', label: 'Collections', default: true }],
	fields: [
		{ column: 'name', label: 'Name', type: 'text', card: 'name' },
		{ column: 'authority', label: 'Authority', type: 'text', card: 'authority' },
		{ column: 'icon_url', label: 'Icon', type: 'text', card: 'icon_url', search: false },
		{ column: 'url', label: 'URL', type: 'text', card: 'url', search: false },
		{ column: 'collections', label: 'Collections', type: 'text', card: 'collections', search: false }
	],
	source: { kind: 'derived', from: 'atproto_apps' },
	authors: [{ name: 'Teon L. Brooks', url: 'https://teonbrooks.com', did: 'did:plc:yl7wcldipsfnjdww2jg5mnrv' }],
	license: 'MIT'
} as const;
