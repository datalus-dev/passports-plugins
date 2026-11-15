<script>
	// A beacon: where, what kind of place, how it went, and when. The category picks the accent color and icon.
	// The icons are Tabler's icon font, which the host page loads; without it the glyph is blank.
	let {
		title = '',
		place_id = '',
		category = '',
		rating = null,
		shout = '',
		date = '',
		uri = '',
		variant = 'full',
		font = 'mono',
		controls,
		strip
	} = $props();

	const simple = $derived(variant === 'simplified');
	const family = $derived(font === 'inherit' ? 'inherit' : "var(--ps-font, 'DM Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace)");

	// Accent color and Tabler icon for each venue category.
	/** @type {Record<string, { color: string, icon: string }>} */
	const CATEGORIES = {
		cafe: { color: '#1D9E75', icon: 'ti-coffee' },
		coffee: { color: '#1D9E75', icon: 'ti-coffee' },
		restaurant: { color: '#BA7517', icon: 'ti-soup' },
		food: { color: '#BA7517', icon: 'ti-soup' },
		bar: { color: '#7F77DD', icon: 'ti-beer' },
		nightlife: { color: '#7F77DD', icon: 'ti-beer' },
		club: { color: '#7F77DD', icon: 'ti-beer' },
		venue: { color: '#378ADD', icon: 'ti-music' },
		music: { color: '#378ADD', icon: 'ti-music' },
		arts: { color: '#D85A30', icon: 'ti-palette' },
		museum: { color: '#D85A30', icon: 'ti-building' },
		theatre: { color: '#D85A30', icon: 'ti-masks-theater' },
		theater: { color: '#D85A30', icon: 'ti-masks-theater' },
		shop: { color: '#D85A30', icon: 'ti-shopping-bag' },
		outdoors: { color: '#639922', icon: 'ti-trees' },
		park: { color: '#639922', icon: 'ti-trees' },
		beach: { color: '#1D9E75', icon: 'ti-wave-sine' },
		hotel: { color: '#378ADD', icon: 'ti-building' },
		gym: { color: '#639922', icon: 'ti-run' }
	};
	const FALLBACK = { color: '#888780', icon: 'ti-map-pin' };
	const cfg = $derived(CATEGORIES[String(category ?? '').toLowerCase()] ?? FALLBACK);

	// The venue's page in the app, and the check-in in Beacon Bits (its address is the owner's identifier and the record key).
	const venueHref = $derived(place_id ? `/venues/${place_id}` : null);
	const checkinHref = $derived.by(() => {
		const parts = String(uri ?? '').match(/^at:\/\/did:[^:/]+:([^/]+)\/[^/]+\/([^/]+)$/);
		return parts ? `https://www.beaconbits.app/beacons/${parts[1]}/${parts[2]}` : null;
	});
	const stars = $derived(Number.isFinite(Number(rating)) && rating !== '' ? Number(rating) : null);
</script>

<div class="bb-card" style="--bb-accent: {cfg.color};" style:font-family={family}>
	{#if !simple}{@render controls?.()}{/if}
	<div class="bb-header">
		<i class="ti {cfg.icon} bb-icon" aria-hidden="true"></i>
		<span class="bb-venue">{#if venueHref}<a href={venueHref}>{title}</a>{:else}{title}{/if}</span>
	</div>
	{#if !simple}
		<div class="bb-meta"><span class="bb-category">{category ?? ''}</span></div>
		<div class="bb-rating" aria-label={stars ? `${stars} out of 5` : 'no rating'}>
			{#each Array.from({ length: 5 }) as _, i}
				<span class="bb-dot" class:bb-dot--filled={stars != null && i < stars}></span>
			{/each}
		</div>
	{/if}
	{#if shout}<p class="bb-shout">{shout}</p>{/if}
	{#if date}<p class="bb-date">{date}</p>{/if}
	{#if !simple}{@render strip?.()}{/if}
	{#if checkinHref && !simple}
		<a href={checkinHref} target="_blank" rel="noopener noreferrer" class="bb-link" aria-label="Open in Beacon Bits">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
		</a>
	{/if}
</div>

<style>
	.bb-card {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		padding: 0.75rem;
		border-radius: 0;
		color: var(--color-base-content, #2f3948);
		background: var(--color-base-100, #ffffff);
		border: 1px solid color-mix(in oklch, var(--color-base-content, #2f3948) 10%, transparent);
		border-left: 3px solid var(--bb-accent);
		font-size: 0.8rem;
		min-width: 9rem;
	}

	.bb-header {
		display: flex;
		align-items: flex-start;
		gap: 0.3rem;
	}

	.bb-icon {
		flex-shrink: 0;
		font-size: 0.9rem;
		color: var(--bb-accent);
		margin-top: 0.05rem;
	}

	.bb-venue {
		font-weight: 600;
		line-height: 1.3;
		min-height: calc(1.3em * 2);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.bb-venue a {
		color: inherit;
		text-decoration: underline;
	}

	.bb-meta {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		opacity: 0.6;
	}

	.bb-category {
		text-transform: capitalize;
		font-size: 0.72rem;
	}

	.bb-rating {
		display: flex;
		align-items: center;
		gap: 0.2rem;
		height: 0.875rem;
	}

	.bb-dot {
		display: inline-block;
		width: 0.375rem;
		height: 0.375rem;
		border-radius: 50%;
		background: transparent;
	}

	.bb-dot--filled {
		background: var(--bb-accent);
	}

	.bb-shout {
		font-style: italic;
		opacity: 0.75;
		line-height: 1.4;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		margin: 0;
	}

	.bb-date {
		opacity: 0.5;
		font-size: 0.72rem;
		margin: auto 0 0;
	}

	.bb-link {
		position: absolute;
		bottom: 0.4rem;
		right: 0.4rem;
		opacity: 0.35;
		color: inherit;
		line-height: 0;
	}

	.bb-link:hover {
		opacity: 0.8;
	}
</style>
