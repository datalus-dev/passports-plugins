<script>
	// The Atmosphere app card: the app's name, icon and color, the collections it writes, and a link to it. Takes plain
	// props, so the host maps its own record onto them.
	/** @type {{ name?: string, authority?: string, collections?: string[], color?: string | null, icon_url?: string | null, iconUrl?: string | null, url?: string | null, showCollections?: boolean, variant?: 'full' | 'simplified', font?: 'mono' | 'inherit' }} */
	let { name = '', authority = '', collections = [], color = '', icon_url = null, iconUrl = null, url = null, showCollections = true, font = 'mono' } = $props();

	// The font stack: "mono" is the passports.social look (override with --ps-font); "inherit" uses the host page's font.
	const fontFamily = (/** @type {string} */ f = 'mono') => (f === 'inherit' ? 'inherit' : "var(--ps-font, 'DM Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace)");

	/** Deterministic default accent color for an authority: fixed lightness and chroma, hue hashed across 0..359. */
	function appColor(/** @type {string} */ auth) {
		let h = 2166136261;
		for (let i = 0; i < auth.length; i++) h = Math.imul(h ^ auth.charCodeAt(i), 16777619);
		h ^= h >>> 16;
		h = Math.imul(h, 0x85ebca6b);
		h ^= h >>> 13;
		h = Math.imul(h, 0xc2b2ae35);
		h ^= h >>> 16;
		return `oklch(55% 0.18 ${(h >>> 0) % 360})`;
	}

	const accent = $derived(color || appColor(authority || name));
	const icon = $derived(icon_url ?? iconUrl);
	const list = $derived(Array.isArray(collections) ? collections : []);
	const initial = $derived((name || authority || '?')[0].toUpperCase());

	// Only a web address is made a link.
	const href = $derived(/^https?:\/\//i.test(String(url ?? '')) ? url : null);
</script>

<div class="tile" style:font-family={fontFamily(font)} style="--accent: {accent}">
	<div class="tile-icon-wrap">
		<div class="tile-icon">
			{#if icon}
				<img src={icon} alt={name} />
			{:else}
				<div class="icon-fallback">{initial}</div>
			{/if}
		</div>
		<span class="tile-badge">{list.length}</span>
	</div>
	<span class="tile-name">{name}</span>
	{#if showCollections}
		<div class="tile-chips">
			{#each list as col (col)}
				<span class="tile-chip">{col.split('.').slice(2).join('.')}</span>
			{/each}
		</div>
	{/if}
	{#if href}
		<a href={href} target="_blank" rel="noopener noreferrer" class="app-link" aria-label="Open {name}">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
		</a>
	{/if}
</div>

<style>
	.tile {
		background: var(--color-base-100, #ffffff);
		border: 1px solid color-mix(in oklch, var(--color-base-content, #2f3948) 12%, transparent);
		border-radius: 0.875rem;
		padding: 0.625rem 0.5rem 0.5rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.4rem;
		max-width: 7rem;
		margin: 0 auto;
		width: 100%;
		height: 100%;
		position: relative;
	}

	.tile-icon-wrap {
		position: relative;
	}

	.tile-icon {
		width: 3.25rem;
		height: 3.25rem;
		border-radius: 0.75rem;
		overflow: hidden;
	}

	.tile-icon img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.icon-fallback {
		width: 100%;
		height: 100%;
		background: var(--accent);
		display: flex;
		align-items: center;
		justify-content: center;
		color: white;
		font-size: 1.3rem;
		font-weight: 700;
	}

	.tile-badge {
		position: absolute;
		top: -0.25rem;
		right: -0.35rem;
		background: var(--accent);
		color: white;
		font-size: 0.6rem;
		font-weight: 600;
		border-radius: 9999px;
		padding: 0.1rem 0.3rem;
		min-width: 1rem;
		text-align: center;
		line-height: 1.4;
	}

	.tile-name {
		font-size: 0.7rem;
		font-weight: 600;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}

	.tile-chips {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.2rem;
	}

	.tile-chip {
		font-size: 0.6rem;
		font-family: monospace;
		padding: 0.1rem 0.35rem;
		border-radius: 9999px;
		background: color-mix(in oklch, var(--color-base-content, #2f3948) 8%, transparent);
		color: color-mix(in oklch, var(--color-base-content, #2f3948) 60%, transparent);
		white-space: nowrap;
	}

	.app-link {
		position: absolute;
		bottom: 0.25rem;
		right: 0.25rem;
		opacity: 0.35;
		color: inherit;
		line-height: 0;
	}

	.app-link:hover {
		opacity: 0.8;
	}
</style>
