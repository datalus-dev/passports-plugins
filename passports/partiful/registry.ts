export default {
	slug: 'partiful',
	emoji: '🎉',
	name: 'Partiful',
	description: 'Social events and gatherings from calendar sources',
	entryName: 'event',
	entriesTitle: 'Events',
	entrySlugs: ['partiful_event'],
	folioName: null,
	entryTable: 'partiful_events',
	hasVisibility: true,
	dateFields: ['starts_at', 'ends_at'],
	// Events come from the iCal calendars the owner adds (the feeds are the reserved passport's `partiful_sources` table, see
	// src/lib/reserved-passports.ts). A re-sync updates an event by its calendar UID and never touches its visibility.
	source: {
		kind: 'feed',
		format: 'ical',
		key: 'ical_uid',
		map: {
			ical_uid: 'UID',
			// Partiful puts its name on the end of every title
			title: { path: 'SUMMARY', trimSuffix: '| Partiful', default: 'Untitled Event' },
			starts_at: { path: 'DTSTART', type: 'datetime' },
			ends_at: { path: 'DTEND', type: 'datetime' },
			location: 'LOCATION',
			description: 'DESCRIPTION',
			url: 'URL',
			// no answer means the organizer, who counts as going
			rsvp_status: { path: 'PARTSTAT', lookup: { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative', 'NEEDS-ACTION': 'invited' } }
		}
	},
	// The flyer is found on the event's page and kept in our storage; who else went comes from other passports.social people.
	enrich: ['partiful_poster', 'partiful_coattendees'],
	// The calendar chart (its slug is the registry_plot row users' layouts point at); clicking a day narrows the list to it.
	plots: [{ slug: 'calendar_heatmap', kind: 'calendar', name: 'Activity Calendar', date: 'starts_at', noun: 'event', size: 'full' }],
	entryColor: true,
	split: { column: 'starts_at', upcoming: 'Upcoming', past: 'Past' },
	cardWidth: '9rem',
	// Every column the sync fills or an enricher adds, for the cards and the checks. Events aren't typed in.
	fields: [
		{ column: 'ical_uid', label: 'Calendar ID', type: 'text', search: false },
		{ column: 'title', label: 'Title', type: 'text', card: 'title' },
		{ column: 'starts_at', label: 'Starts', type: 'date', card: 'starts_at', raw: true },
		{ column: 'ends_at', label: 'Ends', type: 'date', card: 'ends_at', raw: true },
		{ column: 'location', label: 'Location', type: 'text', card: 'location' },
		{ column: 'description', label: 'About', type: 'longtext' },
		{ column: 'url', label: 'Event link', type: 'text', card: 'url', search: false },
		{ column: 'rsvp_status', label: 'RSVP', type: 'text', search: false },
		{ column: 'poster_url', label: 'Flyer', type: 'text', card: 'poster_url', search: false },
		{ column: 'poster_source_url', label: 'Flyer source', type: 'text', card: 'poster_source_url', search: false }
	],
	// The device copy of the events and of the calendars list is described by the host with the rest of what it knows
	// about these existing tables (src/lib/reserved-passports.ts), so this stays plain data.
	// The manifest: who made it and under what terms (credited wherever the passport is shown).
	authors: [{ name: 'Teon L. Brooks', url: 'https://teonbrooks.com', did: 'did:plc:yl7wcldipsfnjdww2jg5mnrv' }],
	license: 'MIT'
} as const;
