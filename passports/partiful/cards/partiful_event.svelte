<script>
	// A Partiful event: a date block (or the flyer with the date over it), the title, when and where, who else went,
	// and a link to the event. The flyer opens full size in a dialog. The color is the owner's entry color.
	let {
		title = '',
		starts_at = '',
		ends_at = '',
		// `location` is a browser global the plugins checks keep a card away from, so it is read under another name
		location: where = '',
		url = '',
		poster_url = '',
		poster_source_url = '',
		coattendees = /** @type {string[]} */ ([]),
		color = 'oklch(40% 0.12 200)',
		variant = 'full',
		font = 'mono',
		controls,
		strip
	} = $props();

	const simple = $derived(variant === 'simplified');
	const family = $derived(font === 'inherit' ? 'inherit' : "var(--ps-font, 'DM Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace)");

	// The flyer we keep, else the one on the event's own page.
	const poster = $derived(poster_url || poster_source_url || '');
	// The address comes from a calendar feed, so only a web address is made a link.
	const link = $derived(/^https?:\/\//i.test(String(url ?? '')) ? url : '');

	const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
	const start = $derived(starts_at ? new Date(starts_at) : null);
	const end = $derived(ends_at ? new Date(ends_at) : null);
	const valid = (/** @type {Date | null} */ d) => (d && !Number.isNaN(d.getTime()) ? d : null);
	const startDate = $derived(valid(start));
	const endDate = $derived(valid(end));

	// An all-day event is stored as whole days, midnight to midnight UTC: it has a date but no time, the same in every time zone.
	const DAY = 86_400_000;
	const allDay = $derived(!!startDate && !!endDate && endDate > startDate && startDate.getTime() % DAY === 0 && endDate.getTime() % DAY === 0);

	const monthLabel = $derived(startDate ? MONTHS[allDay ? startDate.getUTCMonth() : startDate.getMonth()] : '');
	const dayLabel = $derived(startDate ? String(allDay ? startDate.getUTCDate() : startDate.getDate()) : '');

	const formatTime = (/** @type {Date} */ d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	const timeRange = $derived.by(() => {
		if (!startDate) return null;
		if (allDay) return 'All day';
		const first = formatTime(startDate);
		if (!endDate) return first;
		return startDate.toDateString() === endDate.toDateString() ? `${first} – ${formatTime(endDate)}` : first;
	});

	/** @type {HTMLDialogElement | undefined} */
	let dialog = $state();
	let open = $state(false);
</script>

<div class="pf-card" style:font-family={family}>
	{#if !simple}{@render controls?.()}{/if}
	{#if poster}
		<div class="pf-poster">
			<img src={poster} alt={title} class="pf-poster-img" loading="lazy" />
			<div class="pf-badge">
				<span class="pf-month">{monthLabel}</span>
				<span class="pf-day">{dayLabel}</span>
			</div>
		</div>
	{:else}
		<div class="pf-date" style:background={color}>
			<span class="pf-month">{monthLabel}</span>
			<span class="pf-day">{dayLabel}</span>
		</div>
	{/if}

	<div class="pf-body">
		<p class="pf-title" {title}>{title}</p>
		{#if timeRange}<p class="pf-meta">🕐 {timeRange}</p>{/if}
		{#if where}<p class="pf-meta">📍 {where}</p>{/if}
		{#if coattendees.length > 0}
			<p class="pf-meta">👥 {coattendees.length === 1 ? '1 other went' : `${coattendees.length} others went`}</p>
		{/if}
		{#if !simple}
			<div class="pf-foot">
				{#if link}<a class="pf-link" href={link} target="_blank" rel="noopener noreferrer" onclick={(e) => e.stopPropagation()}>View event ↗</a>{:else}<span></span>{/if}
				<button
					class="pf-photo"
					class:pf-hidden={!poster}
					type="button"
					aria-label="View event flyer"
					onclick={(e) => {
						e.stopPropagation();
						if (poster) {
							open = true;
							dialog?.showModal();
						}
					}}
				>🖼</button>
			</div>
		{/if}
	</div>
	{#if !simple}{@render strip?.()}{/if}
</div>

{#if poster && !simple}
	<!-- The flyer loads only while the dialog is open: every event has one, and loading each full-size flyer up front cost ~50 downloads a visit. -->
	<dialog
		bind:this={dialog}
		class="pf-dialog"
		aria-label={title}
		onclose={() => (open = false)}
		onclick={(e) => {
			if (e.target === dialog) dialog?.close();
		}}
	>
		<button type="button" class="pf-close" aria-label="Close" onclick={() => dialog?.close()}>✕</button>
		{#if open}<img class="pf-dialog-img" src={poster} alt={title} />{/if}
	</dialog>
{/if}

<style>
	.pf-card {
		position: relative;
		width: 9rem;
		border-radius: 0.75rem;
		background: var(--color-base-100, #ffffff);
		border: 1px solid color-mix(in oklch, var(--color-base-content, #2f3948) 10%, transparent);
		overflow: hidden;
		display: flex;
		flex-direction: column;
		font-size: 0.78rem;
	}

	.pf-poster {
		position: relative;
		width: 100%;
		aspect-ratio: 1 / 1;
		overflow: hidden;
		flex-shrink: 0;
	}

	.pf-poster-img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.pf-badge {
		position: absolute;
		bottom: 0.3rem;
		left: 0.35rem;
		background: rgba(0, 0, 0, 0.55);
		border-radius: 0.3rem;
		padding: 0.1rem 0.35rem 0.15rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		color: #fff;
		backdrop-filter: blur(2px);
	}

	.pf-date {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 0.5rem 0.4rem 0.4rem;
		gap: 0;
		color: #fff;
	}

	.pf-month {
		font-size: 0.6rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		opacity: 0.85;
		line-height: 1;
	}

	.pf-day {
		font-size: 1.6rem;
		font-weight: 800;
		line-height: 1.1;
	}

	.pf-body {
		padding: 0.5rem 0.55rem 0.4rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		flex: 1;
	}

	.pf-title {
		font-weight: 600;
		font-size: 0.78rem;
		line-height: 1.3;
		min-height: calc(2 * 1.3em);
		margin: 0;
		overflow: hidden;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
	}

	.pf-meta {
		font-size: 0.68rem;
		opacity: 0.65;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pf-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 0.1rem;
	}

	.pf-link {
		font-size: 0.65rem;
		color: var(--color-primary, oklch(45% 0.15 275));
		text-decoration: none;
	}

	.pf-link:hover {
		text-decoration: underline;
	}

	.pf-photo {
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		font-size: 0.8rem;
		line-height: 1;
		opacity: 0.55;
		transition: opacity 0.1s;
		flex-shrink: 0;
	}

	.pf-photo:hover {
		opacity: 1;
	}

	.pf-hidden {
		visibility: hidden;
	}

	.pf-dialog {
		margin: auto;
		padding: 0.75rem;
		border: none;
		border-radius: 0.75rem;
		background: var(--color-base-100, #ffffff);
		color: var(--color-base-content, #2f3948);
		max-width: min(92vw, 36rem);
	}

	.pf-dialog::backdrop {
		background: rgba(0, 0, 0, 0.5);
	}

	.pf-dialog-img {
		width: 100%;
		max-height: 70vh;
		object-fit: contain;
		display: block;
	}

	.pf-close {
		position: absolute;
		top: 0.4rem;
		right: 0.4rem;
		background: none;
		border: none;
		cursor: pointer;
		font-size: 0.9rem;
		opacity: 0.6;
	}

	.pf-close:hover {
		opacity: 1;
	}
</style>
