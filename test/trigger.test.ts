// Unit tests run on Node's test runner and are not shipped (package.json "files" is dist only).
/* eslint-disable @n8n/community-nodes/no-restricted-imports */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { IDataObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

import {
	SAMPLE_SITE,
	WebsiteAuditorTrigger,
} from '../nodes/WebsiteAuditorTrigger/WebsiteAuditorTrigger.node';
import { decidePoll } from '../nodes/shared/triggerState';
import { assertNoSecrets, httpFailure, pollContext } from './helpers';

const trigger = new WebsiteAuditorTrigger();

/** A site whose latest result is the weekly re-audit captured at `at`. */
const site = (domain: string, at: string | null, extra: IDataObject = {}): IDataObject => ({
	domain,
	cadence: 'weekly',
	active: true,
	last_audited_at: at,
	latest: at ? { captured_at: at, score: 50, source: 'scheduled' } : null,
	...extra,
});

/**
 * A site as Website Auditor reports it: `claimedAt` is when the scheduler last
 * picked it up (written before the audit runs), `latest` the newest result.
 */
const reported = (
	domain: string,
	claimedAt: string | null,
	latest: { at: string; source: string | null; score?: number } | null,
	previous: { at: string; source: string | null; score?: number } | null = null,
): IDataObject => ({
	domain,
	cadence: 'weekly',
	active: true,
	last_audited_at: claimedAt,
	latest: latest ? { captured_at: latest.at, score: latest.score ?? 50, source: latest.source } : null,
	previous: previous ? { captured_at: previous.at, score: previous.score ?? 50, source: previous.source } : null,
});

const status = (...sites: IDataObject[]): IDataObject => ({
	success: true,
	limit: 3,
	used: sites.length,
	remaining: 3 - sites.length,
	sites,
});

async function poll(staticData: IDataObject, response: IDataObject, mode: 'manual' | 'trigger' = 'trigger') {
	const { context, calls } = pollContext({ staticData, mode, responder: () => response });
	const result = await trigger.poll.call(context);
	return { result, calls, staticData };
}

describe('WebsiteAuditorTrigger', () => {
	it('polls GET /api/monitoring-status with the chosen credential', async () => {
		const { calls } = await poll({}, status());
		assert.equal(calls.length, 1);
		assert.equal(calls[0].credentialType, 'websiteAuditorApi');
		assert.equal(calls[0].options.method, 'GET');
		assert.equal(calls[0].options.url, 'https://api.website-auditor.io/api/monitoring-status');
	});

	it('first poll after activation records a baseline and fires nothing', async () => {
		const staticData: IDataObject = {};
		const { result } = await poll(
			staticData,
			status(site('a.example', '2026-01-01T06:00:00.000Z'), site('b.example', null)),
		);
		assert.equal(result, null);
		assert.ok(typeof staticData.baselineAt === 'string');
		assert.deepEqual(staticData.seen, { 'a.example': '2026-01-01T06:00:00.000Z' });
	});

	it('fires once per newly re-audited site, oldest first, and never twice', async () => {
		const staticData: IDataObject = {};
		await poll(
			staticData,
			status(
				site('a.example', '2026-01-01T06:00:00.000Z'),
				site('b.example', '2026-01-01T07:00:00.000Z'),
				site('c.example', '2026-01-01T08:00:00.000Z'),
			),
		);
		const changed = status(
			site('a.example', '2026-01-08T09:00:00.000Z'),
			site('b.example', '2026-01-08T06:00:00.000Z'),
			site('c.example', '2026-01-01T08:00:00.000Z'),
		);
		const second = await poll(staticData, changed);
		assert.ok(second.result);
		const domains = second.result![0].map((i) => i.json.domain);
		assert.deepEqual(domains, ['b.example', 'a.example']);
		assert.equal(second.result![0][0].json.audited_at, '2026-01-08T06:00:00.000Z');

		const third = await poll(staticData, changed);
		assert.equal(third.result, null, 'the same re-audits must not fire again');
	});

	it('a site added after activation fires for its first re-audit, an old one does not replay', () => {
		const baselineAt = '2026-01-05T00:00:00.000Z';
		const outcome = decidePoll(
			{ baselineAt, seen: {} },
			status(site('new.example', '2026-01-06T00:00:00.000Z'), site('old.example', '2025-12-01T00:00:00.000Z')),
		);
		assert.deepEqual(
			outcome.fire.map((s) => s.domain),
			['new.example'],
		);
		assert.equal(outcome.next.seen!['old.example'], '2025-12-01T00:00:00.000Z');
	});

	it('ignores sites without a re-audit time and malformed entries', () => {
		const outcome = decidePoll(
			{ baselineAt: '2026-01-05T00:00:00.000Z', seen: {} },
			{ sites: [site('x.example', null), null, { nodomain: true }, site('y.example', 'not a date')] },
		);
		assert.equal(outcome.fire.length, 0);
	});

	it('does not fire while a re-audit runs, then fires once when its result lands', async () => {
		const staticData: IDataObject = {};
		const week1 = { at: '2026-01-01T06:04:00.000Z', source: 'scheduled' };
		await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', week1)));
		// Claimed for week 2: last_audited_at moves, the result is still week 1's.
		const running = await poll(staticData, status(reported('a.example', '2026-01-08T06:00:00.000Z', week1)));
		assert.equal(running.result, null, 'a claim is not a result');
		assert.deepEqual(staticData.seen, { 'a.example': week1.at });
		const week2 = { at: '2026-01-08T06:05:00.000Z', source: 'scheduled' };
		// As the API reports it: the new weekly result in latest, last week's in previous.
		const landed = await poll(staticData, status(reported('a.example', '2026-01-08T06:00:00.000Z', week2, week1)));
		assert.equal(landed.result![0].length, 1);
		assert.equal(landed.result![0][0].json.audited_at, week2.at);
		assert.deepEqual((landed.result![0][0].json.latest as IDataObject).captured_at, week2.at);
		const again = await poll(staticData, status(reported('a.example', '2026-01-08T06:00:00.000Z', week2, week1)));
		assert.equal(again.result, null);
	});

	it('a re-audit that fails (claimed, no new result) never fires', async () => {
		const staticData: IDataObject = {};
		const week1 = { at: '2026-01-01T06:04:00.000Z', source: 'scheduled' };
		await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', week1)));
		for (const claim of ['2026-01-08T06:00:00.000Z', '2026-01-15T06:00:00.000Z']) {
			const { result } = await poll(staticData, status(reported('a.example', claim, week1)));
			assert.equal(result, null);
		}
	});

	it('a manual audit of a newly added site is not a re-audit', async () => {
		const staticData: IDataObject = {};
		await poll(staticData, status());
		const manual = { at: new Date(Date.now() + 60_000).toISOString(), source: null };
		const { result } = await poll(staticData, status(reported('new.example', null, manual)));
		assert.equal(result, null);
		const scan = { at: new Date(Date.now() + 120_000).toISOString(), source: 'extension' };
		const second = await poll(staticData, status(reported('new.example', null, scan)));
		assert.equal(second.result, null);
	});

	it('a manual audit after a weekly one does not fire; the next weekly result does', async () => {
		const staticData: IDataObject = {};
		const week1 = { at: '2026-01-01T06:04:00.000Z', source: 'scheduled' };
		await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', week1)));
		const manual = { at: '2026-01-03T10:00:00.000Z', source: null };
		const afterManual = await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', manual)));
		assert.equal(afterManual.result, null);
		const week2 = { at: '2026-01-08T06:05:00.000Z', source: 'scheduled' };
		const next = await poll(staticData, status(reported('a.example', '2026-01-08T06:00:00.000Z', week2)));
		assert.deepEqual(next.result![0].map((i) => i.json.audited_at), [week2.at]);
	});

	it('a weekly result followed by a manual audit before the poll fires once, with the weekly result', async () => {
		const staticData: IDataObject = {};
		const week1 = { at: '2026-01-01T06:04:00.000Z', source: 'scheduled', score: 40 };
		await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', week1)));
		const week2 = { at: '2026-01-08T06:05:00.000Z', source: 'scheduled', score: 45 };
		const manual = { at: '2026-01-08T09:00:00.000Z', source: null, score: 70 };
		const hidden = status(reported('a.example', '2026-01-08T06:00:00.000Z', manual, week2));
		const first = await poll(staticData, hidden);
		assert.equal(first.result![0].length, 1);
		const item = first.result![0][0].json;
		assert.equal(item.audited_at, week2.at);
		assert.equal((item.weekly_result as IDataObject).score, 45, 'the weekly score, not the manual one');
		assert.equal((item.weekly_result as IDataObject).captured_at, week2.at);
		const again = await poll(staticData, hidden);
		assert.equal(again.result, null);
	});

	it('an already reported weekly result in previous does not fire again', async () => {
		const staticData: IDataObject = {};
		const week1 = { at: '2026-01-01T06:04:00.000Z', source: 'scheduled' };
		await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', week1)));
		const manual = { at: '2026-01-03T09:00:00.000Z', source: null };
		const { result } = await poll(staticData, status(reported('a.example', '2026-01-01T06:00:00.000Z', manual, week1)));
		assert.equal(result, null);
	});

	it('the baseline counts a weekly result found in previous', async () => {
		const staticData: IDataObject = {};
		const week1 = { at: '2026-01-01T06:04:00.000Z', source: 'scheduled' };
		const manual = { at: '2026-01-03T09:00:00.000Z', source: null };
		const site1 = status(reported('a.example', '2026-01-01T06:00:00.000Z', manual, week1));
		const first = await poll(staticData, site1);
		assert.equal(first.result, null);
		assert.deepEqual(staticData.seen, { 'a.example': week1.at });
		const second = await poll(staticData, site1);
		assert.equal(second.result, null);
	});

	it('a site added back does not replay an old weekly result from previous', () => {
		const outcome = decidePoll(
			{ baselineAt: '2026-01-05T00:00:00.000Z', seen: {} },
			status(
				reported(
					'back.example',
					null,
					{ at: '2026-01-06T09:00:00.000Z', source: null },
					{ at: '2025-12-01T06:04:00.000Z', source: 'scheduled' },
				),
			),
		);
		assert.equal(outcome.fire.length, 0);
	});

	it('two manual audits after a weekly result hide it (the documented limit)', () => {
		const outcome = decidePoll(
			{ baselineAt: '2026-01-05T00:00:00.000Z', seen: { 'a.example': '2026-01-01T06:04:00.000Z' } },
			status(
				reported(
					'a.example',
					'2026-01-08T06:00:00.000Z',
					{ at: '2026-01-08T10:00:00.000Z', source: null },
					{ at: '2026-01-08T09:00:00.000Z', source: null },
				),
			),
		);
		assert.equal(outcome.fire.length, 0);
	});

	it('test mode marks the weekly result when it is previous, like a real item', async () => {
		const week = { at: '2026-01-08T06:05:00.000Z', source: 'scheduled', score: 45 };
		const manual = { at: '2026-01-08T09:00:00.000Z', source: null, score: 70 };
		const { result } = await poll({}, status(reported('a.example', '2026-01-08T06:00:00.000Z', manual, week)), 'manual');
		const item = result![0][0].json;
		assert.equal((item.weekly_result as IDataObject).score, 45);
		assert.equal(item.audited_at, week.at);
		for (const key of ['domain', 'latest', 'previous', 'weekly_result', 'audited_at']) {
			assert.ok(key in item, `real item has ${key}`);
			assert.ok(key in SAMPLE_SITE, `sample has ${key}`);
		}
		assert.equal((SAMPLE_SITE.weekly_result as IDataObject).source, 'scheduled');
	});

	it('test mode returns the most recent re-audit and leaves the state alone', async () => {
		const staticData: IDataObject = {};
		const { result } = await poll(
			staticData,
			status(site('a.example', '2026-01-01T06:00:00.000Z'), site('b.example', '2026-01-03T06:00:00.000Z')),
			'manual',
		);
		assert.equal(result![0].length, 1);
		assert.equal(result![0][0].json.domain, 'b.example');
		assert.deepEqual(staticData, {}, 'test mode must not take the baseline');
	});

	it('test mode returns a sample when nothing has been re-audited', async () => {
		const { result } = await poll(
			{},
			status(site('a.example', null), reported('b.example', null, { at: '2026-01-03T10:00:00.000Z', source: null })),
			'manual',
		);
		assert.deepEqual(result![0][0].json, SAMPLE_SITE);
	});

	it('a failed poll throws a cleaned NodeApiError and keeps the state', async () => {
		const staticData: IDataObject = { baselineAt: '2026-01-05T00:00:00.000Z', seen: { 'a.example': '2026-01-01T00:00:00.000Z' } };
		const before = JSON.stringify(staticData);
		const { context } = pollContext({
			staticData,
			responder: () => httpFailure(403, { success: false, error: 'This endpoint requires a Website Auditor Pro subscription.' }),
		});
		await assert.rejects(trigger.poll.call(context), (error: unknown) => {
			assert.ok(error instanceof NodeApiError);
			assert.equal((error as NodeApiError).message, 'This needs a Website Auditor Pro plan');
			assertNoSecrets(error);
			return true;
		});
		assert.equal(JSON.stringify(staticData), before);
	});
});
