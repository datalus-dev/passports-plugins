export default {
	slug: 'beacon_bits',
	emoji: '📍',
	name: 'Beacon Bits',
	description: 'Your check-ins from Beacon Bits',
	entryName: 'beacon',
	entriesTitle: 'Beacons',
	entrySlugs: ['beacon_card'],
	folioName: null,
	entryTable: 'beacon_bits',
	hasVisibility: true,
	dateFields: ['created_at'], // beacon time; records come from Beacon Bits
	// No masked view: visitors see public beacons only (a view's can_view() rows would add
	// followers/mutuals), and those are public on the user's PDS, dates included.
	dateView: false,
	// The charts, drawn by the host's `map` and `globe` kinds (src/lib/passport-plots.ts). The slugs are the
	// registry_plot rows users already have in their layouts.
	plots: [
		{ slug: 'beacon_map', kind: 'map', name: 'Map', title: 'Check-in Map', lat: 'latitude', lon: 'longitude', label: 'venue_name', sublabel: 'venue_category', date: 'created_at', pin: '📍' },
		{ slug: 'beacon_globe', kind: 'globe', name: 'Globe', lat: 'latitude', lon: 'longitude', label: 'venue_name', sublabel: 'venue_category', date: 'created_at', pin: '📍' }
	],
	// The table already exists, so it is a reserved passport with its own table (src/lib/reserved-passports.ts, decided by the host, not here):
	// no migration is generated, and it has its own columns and key.
	// The card (cards/beacon_card.svelte) is wider than a stamp, and beacons carry no visibility controls of their own
	// for now, while we decide whether passports.social manages Beacon Bits data or only mirrors it.
	cardWidth: '11rem',
	visibilityControls: false,
	// A beacon copied over from Foursquare is told apart from one made in Beacon Bits; the dropdown shows only
	// when the owner has both. Older beacons have no source, and were all made in Beacon Bits.
	filters: [{ column: 'source', label: 'Filter by source', options: { beacon_bits: 'Beacon Bits', foursquare: 'Foursquare' }, default: 'beacon_bits' }],
	// Every column the source fills, for the forms, the cards and the checks. Beacons aren't typed in, so these
	// only say what each column is.
	fields: [
		{ column: 'venue_name', label: 'Venue', type: 'text', card: 'title' },
		{ column: 'venue_category', label: 'Category', type: 'text', card: 'category' },
		{ column: 'venue_address', label: 'Address', type: 'text' },
		{ column: 'venue_uri', label: 'Venue link', type: 'text' },
		{ column: 'venue_place_id', label: 'Place', type: 'text', card: 'place_id' },
		{ column: 'atproto_uri', label: 'Record', type: 'text', card: 'uri' },
		{ column: 'shout', label: 'Shout', type: 'longtext', card: 'shout' },
		{ column: 'rating', label: 'Rating', type: 'number', card: 'rating' },
		{ column: 'latitude', label: 'Latitude', type: 'number' },
		{ column: 'longitude', label: 'Longitude', type: 'number' },
		{ column: 'source', label: 'Source', type: 'text' },
		{ column: 'created_at', label: 'Checked in', type: 'date', card: 'date' }
	],
	// Where beacons come from: the owner's own PDS. The host reads the collection and mirrors it into `entryTable`
	// automatically (src/lib/passport-source.ts), so this says only which record value fills which column. A column
	// without a `type` is written as the record has it; `rating` is an integer in the record and in the table.
	source: {
		kind: 'pds',
		collection: 'app.beaconbits.beacon',
		map: {
			venue_uri: 'venueUri',
			venue_name: { path: 'venueName', default: '' },
			venue_address: 'venueAddress',
			venue_category: 'venueCategory',
			shout: 'shout',
			rating: 'rating',
			latitude: { path: 'location.latitude', type: 'number' },
			longitude: { path: 'location.longitude', type: 'number' },
			visibility: { path: 'visibility', default: 'public' },
			created_at: 'createdAt'
		},
		// A beacon carries a Foursquare check-in when it was copied over from one.
		derive: { source: { when: 'foursquare.$type', equals: 'social.passports.foursquare.checkin', then: 'foursquare', else: 'beacon_bits' } },
		// venue_place_id comes from upsert_place, not from the record
		place: { column: 'venue_place_id', from: 'venue_name', category: 'venue' }
	},
	// The device copy for offline use is described by the host with the rest of what it knows about this existing table
	// (src/lib/reserved-passports.ts), so this stays plain data.
	// The manifest: who made it and under what terms (credited wherever the passport is shown).
	authors: [{ name: 'Teon L. Brooks', url: 'https://teonbrooks.com', did: 'did:plc:yl7wcldipsfnjdww2jg5mnrv' }],
	license: 'MIT'
} as const;
