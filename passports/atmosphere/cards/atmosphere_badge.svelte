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

<div class="app-badge" style:font-family={fontFamily(font)} style="--accent: {accent}">
	<div class="app-badge-icon">
		{#if icon}
			<img src={icon} alt={name} />
		{:else}
			<div class="icon-fallback">{initial}</div>
		{/if}
	</div>
	<div class="app-badge-content">
		<div class="app-badge-header">
			<span class="app-badge-name">{name}</span>
			<span class="app-badge-meta">{authority} · {list.length} {list.length === 1 ? 'type' : 'types'}</span>
		</div>
		{#if showCollections}
			<div class="app-badge-chips">
				{#each list as col (col)}
					<span class="app-badge-chip">{col.split('.').slice(2).join('.')}</span>
				{/each}
			</div>
		{/if}
	</div>
	{#if href}
		<a href={href} target="_blank" rel="noopener noreferrer" class="app-link" aria-label="Open {name}">
			<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
		</a>
	{/if}
</div>

<style>
	.app-badge {
		/* Cream paper like the other cards (it depicts a physical card), so its text is dark in both themes:
		   the theme's own text color is light in dracula and was unreadable on this background. */
		--paper: oklch(97% 0.01 85);
		--ink: oklch(22% 0.01 85);
		background: var(--paper);
		color: var(--ink);
		border: 1px solid color-mix(in oklch, var(--ink) 12%, transparent);
		border-left: 3px solid var(--accent);
		border-radius: 0;
		display: flex;
		align-items: flex-start;
		gap: 0.65rem;
		padding: 0.625rem 0.75rem;
		position: relative;
		height: 100%;
	}

	.app-badge-icon {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 0.5rem;
		overflow: hidden;
		flex-shrink: 0;
	}

	.app-badge-icon img {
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
		font-size: 1rem;
		font-weight: 700;
	}

	.app-badge-content {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
	}

	.app-badge-header {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}

	.app-badge-name {
		font-size: 0.875rem;
		font-weight: 600;
	}

	.app-badge-meta {
		font-size: 0.7rem;
		font-family: monospace;
		opacity: 0.5;
	}

	.app-badge-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	.app-badge-chip {
		font-size: 0.65rem;
		font-family: monospace;
		padding: 0.15rem 0.4rem;
		border-radius: 9999px;
		background: color-mix(in oklch, var(--ink) 8%, transparent);
		color: color-mix(in oklch, var(--ink) 65%, transparent);
		white-space: nowrap;
	}

	.app-link {
		position: absolute;
		bottom: 0.4rem;
		right: 0.4rem;
		opacity: 0.35;
		color: inherit;
		line-height: 0;
	}

	.app-link:hover {
		opacity: 0.8;
	}
</style>
