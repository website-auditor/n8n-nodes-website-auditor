import type { IDataObject } from 'n8n-workflow';

/**
 * What the trigger remembers between polls, in the workflow's static data.
 *
 * `seen` maps each monitored domain to the `captured_at` of the last weekly
 * re-audit result already reported (or recorded as the baseline). `baselineAt`
 * is when the trigger's first poll ran: a site the trigger has never seen fires
 * only for a result captured after that moment, so re-adding an old site does
 * not replay it.
 */
export interface TriggerState {
	baselineAt?: string;
	seen?: Record<string, string>;
}

export interface MonitoredSite extends IDataObject {
	domain: string;
}

export interface PollOutcome {
	/** Sites with a re-audit result not reported before, oldest first. */
	fire: MonitoredSite[];
	/** The state to store for the next poll. */
	next: TriggerState;
}

/**
 * The source Website Auditor writes on a weekly re-audit that measured the
 * site. Manual audits carry no source, extension scans 'extension', and a
 * re-audit that measured nothing is never returned as `latest`.
 */
const WEEKLY_SOURCE = 'scheduled';

function snapshot(value: unknown): IDataObject | undefined {
	return value && typeof value === 'object' ? (value as IDataObject) : undefined;
}

function weeklyTime(snap: IDataObject | undefined): number | undefined {
	if (!snap || snap.source !== WEEKLY_SOURCE || typeof snap.captured_at !== 'string') return undefined;
	const ms = Date.parse(snap.captured_at);
	return Number.isNaN(ms) ? undefined : ms;
}

/**
 * The site's newest weekly re-audit result that monitoring-status shows, or
 * undefined when it shows none.
 *
 * Usually `latest`. When an audit run by hand has become `latest`,
 * monitoring-status puts the newest earlier result that asked the same
 * question in `previous`, which is then the weekly result the manual audit
 * followed, so it is looked for there too.
 *
 * Keyed on results, never on `last_audited_at`: Website Auditor stamps that
 * when it picks the site up, before the re-audit runs, and stamps it even if the
 * re-audit then fails. Only a result that has landed is worth firing for.
 */
export function weeklyResult(site: IDataObject): IDataObject | undefined {
	let best: IDataObject | undefined;
	let bestMs = -Infinity;
	for (const snap of [snapshot(site.latest), snapshot(site.previous)]) {
		const ms = weeklyTime(snap);
		if (ms !== undefined && ms > bestMs) {
			best = snap;
			bestMs = ms;
		}
	}
	return best;
}

/** When the site's newest weekly re-audit result was captured, or undefined. */
export function auditedAt(site: IDataObject): string | undefined {
	return weeklyResult(site)?.captured_at as string | undefined;
}

function sites(response: IDataObject): MonitoredSite[] {
	const list = Array.isArray(response.sites) ? (response.sites as unknown[]) : [];
	return list.filter(
		(s): s is MonitoredSite =>
			Boolean(s) && typeof s === 'object' && typeof (s as IDataObject).domain === 'string',
	);
}

/**
 * Decides which sites fire on this poll.
 *
 * The first poll (no `baselineAt`) records every site's latest weekly result
 * and fires nothing. Later polls fire once for each site whose latest weekly
 * result is newer than the one recorded, however many sites changed at once,
 * and record it so the same result never fires twice. A site whose latest
 * result is a manual audit, or whose re-audit has not finished, changes
 * nothing.
 */
export function decidePoll(
	state: TriggerState,
	response: IDataObject,
	now: Date = new Date(),
): PollOutcome {
	const current = sites(response);
	const seen: Record<string, string> = { ...(state.seen ?? {}) };

	if (!state.baselineAt) {
		for (const site of current) {
			const at = auditedAt(site);
			if (at) seen[site.domain] = at;
		}
		return { fire: [], next: { baselineAt: now.toISOString(), seen } };
	}

	const baselineMs = Date.parse(state.baselineAt);
	const fire: MonitoredSite[] = [];
	for (const site of current) {
		const at = auditedAt(site);
		if (!at) continue;
		const atMs = Date.parse(at);
		const previous = seen[site.domain];
		const isNew = previous ? atMs > Date.parse(previous) : atMs > baselineMs;
		if (isNew) fire.push(site);
		if (!previous || atMs > Date.parse(previous)) seen[site.domain] = at;
	}

	fire.sort((a, b) => Date.parse(auditedAt(a)!) - Date.parse(auditedAt(b)!));
	return { fire, next: { baselineAt: state.baselineAt, seen } };
}

/**
 * One output item for a re-audited site: the site as monitoring-status reports
 * it, plus `weekly_result`, the weekly re-audit result that fired (which is
 * `previous`, not `latest`, when an audit run by hand came after it), and
 * `audited_at`, when that result was captured.
 */
export function siteToItem(site: MonitoredSite): IDataObject {
	const weekly = weeklyResult(site) ?? null;
	return { ...site, weekly_result: weekly, audited_at: (weekly?.captured_at as string) ?? null };
}
