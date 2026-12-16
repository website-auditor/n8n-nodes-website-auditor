// Unit tests run on Node's test runner and are not shipped (package.json "files" is dist only).
/* eslint-disable @n8n/community-nodes/no-restricted-imports */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { IDataObject, INodeExecutionData } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import { WebsiteAuditor } from '../nodes/WebsiteAuditor/WebsiteAuditor.node';
import {
	assertNoSecrets,
	executeContext,
	httpFailure,
	networkFailure,
	type Responder,
} from './helpers';

const node = new WebsiteAuditor();

async function run(
	items: IDataObject[],
	responder: Responder,
	continueOnFail = false,
): Promise<{ output: INodeExecutionData[]; calls: ReturnType<typeof executeContext>['calls'] }> {
	const { context, calls } = executeContext({ items, responder, continueOnFail });
	const [output] = await node.execute.call(context);
	return { output, calls };
}

const AUDIT_RESPONSE = {
	success: true,
	request_id: 'req-1',
	run_id: 'run-1',
	timestamp: '2026-01-05T06:00:00.000Z',
	duration_ms: 95000,
	audit: {
		run_id: 'run-1',
		base_url: 'https://example.com',
		status: 'completed',
		finished_at: '2026-01-05T06:01:35.000Z',
		summary: { total: 4, passed: 1, failed: 2, warnings: 1, errors: 0, pass_rate: 25 },
		results: [
			{ name: 'Page load', status: 'passed', severity: 'info', module: 'availability' },
			{ name: 'Slow page', status: 'warning', severity: 'medium', module: 'performance' },
			{
				name: 'Missing HSTS header',
				status: 'failed',
				severity: 'high',
				module: 'security',
				url: 'https://example.com/',
				recommendation: 'Add a Strict-Transport-Security header.',
			},
			{ name: 'Broken link', status: 'failed', severity: 'critical', module: 'links' },
		],
		ai_visibility: {
			business_info: { business_name: 'Example Inc' },
			overall_score: 62,
			platform_scores: { ChatGPT: { score: 75 }, Claude: { score: 50 } },
		},
	},
};

const ok = (body: IDataObject): Responder => () => body;

describe('WebsiteAuditor node: requests', () => {
	it('Audit > Run calls GET /api/audit with the inputs, a long timeout and no fresh flag', async () => {
		const { calls } = await run(
			[
				{
					authentication: 'apiKey',
					resource: 'audit',
					operation: 'run',
					url: ' https://example.com ',
					simplify: true,
					additionalFields: { businessName: 'Example Inc', businessCity: ' Austin, TX ' },
				},
			],
			ok(AUDIT_RESPONSE),
		);
		assert.equal(calls.length, 1);
		const { credentialType, options } = calls[0];
		assert.equal(credentialType, 'websiteAuditorApi');
		assert.equal(options.method, 'GET');
		assert.equal(options.url, 'https://api.website-auditor.io/api/audit');
		assert.deepEqual(options.qs, {
			businessUrl: 'https://example.com',
			businessName: 'Example Inc',
			businessCity: 'Austin, TX',
		});
		assert.equal(options.timeout, 290_000);
		assert.ok(options.timeout! > 180_000, 'must outwait the API, which polls for 180 s');
		assert.equal((options.qs as IDataObject).fresh, undefined);
	});

	it('uses the OAuth2 credential when sign-in is chosen', async () => {
		const { calls } = await run(
			[{ authentication: 'oAuth2', resource: 'account', operation: 'getSubscription' }],
			ok({ success: true, tier: 'pro' }),
		);
		assert.equal(calls[0].credentialType, 'websiteAuditorOAuth2Api');
		assert.equal(calls[0].options.url, 'https://api.website-auditor.io/api/subscription');
	});

	const cases: Array<{
		name: string;
		params: IDataObject;
		method: string;
		path: string;
		qs?: IDataObject;
		body?: IDataObject;
	}> = [
		{
			name: 'Report > Get',
			params: { resource: 'report', operation: 'get', domain: 'example.com' },
			method: 'GET',
			path: '/api/report',
			qs: { domain: 'example.com' },
		},
		{
			name: 'Recommendation > Get',
			params: { resource: 'recommendation', operation: 'get', domain: 'example.com' },
			method: 'GET',
			path: '/api/recommendations',
			qs: { domain: 'example.com' },
		},
		{
			name: 'AI Visibility > Get History',
			params: {
				resource: 'aiVisibility',
				operation: 'getHistory',
				domain: 'example.com',
				options: { since: '2026-01-01T00:00:00', limit: 10 },
			},
			method: 'GET',
			path: '/api/ai-visibility-history',
			qs: {
				domain: 'example.com',
				since: new Date('2026-01-01T00:00:00').toISOString(),
				limit: 10,
			},
		},
		{
			name: 'Tracked Site > Add',
			params: {
				resource: 'trackedSite',
				operation: 'add',
				domain: 'example.com',
				additionalFields: { businessCity: 'Austin, TX' },
			},
			method: 'POST',
			path: '/api/tracked-domains',
			body: { domain: 'example.com', businessCity: 'Austin, TX' },
		},
		{
			name: 'Tracked Site > Get Many',
			params: { resource: 'trackedSite', operation: 'getAll', returnAll: true },
			method: 'GET',
			path: '/api/tracked-domains',
		},
		{
			name: 'Tracked Site > Remove',
			params: { resource: 'trackedSite', operation: 'remove', domain: 'example.com' },
			method: 'DELETE',
			path: '/api/tracked-domains',
			body: { domain: 'example.com' },
		},
		{
			name: 'Monitoring > Get Status',
			params: { resource: 'monitoring', operation: 'getStatus' },
			method: 'GET',
			path: '/api/monitoring-status',
		},
		{
			name: 'Account > Get Subscription',
			params: { resource: 'account', operation: 'getSubscription' },
			method: 'GET',
			path: '/api/subscription',
		},
	];

	for (const c of cases) {
		it(`${c.name} calls ${c.method} ${c.path}`, async () => {
			const { calls } = await run(
				[{ authentication: 'apiKey', ...c.params }],
				ok({ success: true, tracked: [], removed: true }),
			);
			assert.equal(calls.length, 1);
			const { options } = calls[0];
			assert.equal(options.method, c.method);
			assert.equal(options.url, `https://api.website-auditor.io${c.path}`);
			assert.deepEqual(options.qs, c.qs);
			assert.deepEqual(options.body, c.body);
			assert.equal(options.timeout, 60_000);
		});
	}

	it('refuses an empty domain without calling the API', async () => {
		const { context, calls } = executeContext({
			items: [{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: '  ' }],
			responder: ok({}),
		});
		await assert.rejects(node.execute.call(context), (error: unknown) => {
			assert.ok(error instanceof NodeOperationError);
			assert.match((error as Error).message, /'Domain' is empty/);
			return true;
		});
		assert.equal(calls.length, 0);
	});
});

describe('WebsiteAuditor node: output', () => {
	it('simplifies an audit by default: scores, counts and the worst issues first', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'example.com', simplify: true }],
			ok(AUDIT_RESPONSE),
		);
		assert.equal(output.length, 1);
		const json = output[0].json;
		assert.equal(json.runId, 'run-1');
		assert.equal(json.aiVisibilityScore, 62);
		assert.deepEqual(json.aiScores, { ChatGPT: 75, Claude: 50 });
		assert.equal(json.businessName, 'Example Inc');
		const issues = json.topIssues as IDataObject[];
		assert.deepEqual(
			issues.map((i) => i.name),
			['Broken link', 'Missing HSTS header', 'Slow page'],
		);
		assert.deepEqual(output[0].pairedItem, { item: 0 });
	});

	it('returns the raw audit without the success flag when Simplify is off', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'example.com', simplify: false }],
			ok(AUDIT_RESPONSE),
		);
		assert.equal(output[0].json.success, undefined);
		assert.deepEqual(output[0].json.audit, AUDIT_RESPONSE.audit);
	});

	it('Get Many returns one item per site, limited unless Return All', async () => {
		const tracked = [{ domain: 'a.example' }, { domain: 'b.example' }, { domain: 'c.example' }];
		const limited = await run(
			[{ authentication: 'apiKey', resource: 'trackedSite', operation: 'getAll', returnAll: false, limit: 2 }],
			ok({ success: true, limit: 3, used: 3, remaining: 0, tracked }),
		);
		assert.deepEqual(
			limited.output.map((o) => o.json.domain),
			['a.example', 'b.example'],
		);
		assert.ok(limited.output.every((o) => (o.pairedItem as unknown as IDataObject).item === 0));
		const all = await run(
			[{ authentication: 'apiKey', resource: 'trackedSite', operation: 'getAll', returnAll: true }],
			ok({ success: true, tracked }),
		);
		assert.equal(all.output.length, 3);
	});

	it('Remove answers with deleted and the freed slots', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'trackedSite', operation: 'remove', domain: 'example.com' }],
			ok({ success: true, removed: true, limit: 3, used: 1, remaining: 2 }),
		);
		assert.deepEqual(output[0].json, { deleted: true, limit: 3, used: 1, remaining: 2 });
	});

	it('pairs one output item with each input item', async () => {
		const { output } = await run(
			[
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'a.example' },
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'b.example' },
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'c.example' },
			],
			(call) => ({ success: true, report_url: `https://r/${(call.options.qs as IDataObject).domain}` }),
		);
		assert.equal(output.length, 3);
		output.forEach((o, i) => assert.deepEqual(o.pairedItem, { item: i }));
		assert.equal(output[1].json.report_url, 'https://r/b.example');
	});
});

describe('WebsiteAuditor node: failures', () => {
	const report = (status: number, data: IDataObject, headers: Record<string, string> = {}) =>
		run(
			[{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'example.com' }],
			() => httpFailure(status, data, headers),
			true,
		);

	it('401 says the credentials were not accepted and passes on the API wording', async () => {
		const { output } = await report(401, { success: false, error: 'Invalid API key. Check that your key is correct.' });
		assert.equal(output[0].json.error, 'Website Auditor did not accept the credentials');
		assert.equal(output[0].json.description, 'Invalid API key. Check that your key is correct.');
		assert.equal(output[0].json.status, 401);
	});

	it('403 says a Pro plan is needed', async () => {
		const { output } = await report(403, {
			success: false,
			error: 'This endpoint requires a Website Auditor Pro subscription.',
			tier: 'free',
		});
		assert.equal(output[0].json.error, 'This needs a Website Auditor Pro plan');
		assert.match(String(output[0].json.description), /Pro subscription/);
	});

	it('429 says the allowance is used and when to try again', async () => {
		const { output } = await report(
			429,
			{ success: false, error: 'Rate limit exceeded. You can make 10 requests per day.' },
			{ 'retry-after': '7200' },
		);
		assert.equal(output[0].json.error, 'Website Auditor allowance used');
		assert.match(String(output[0].json.description), /10 requests per day/);
		assert.match(String(output[0].json.description), /about 2 hours/);
	});

	it('404 passes on what the API has no record of', async () => {
		const { output } = await report(404, {
			success: false,
			error: 'No audit on record for example.com. Run an audit first to get a shareable report.',
		});
		assert.equal(output[0].json.error, 'Not found');
		assert.match(String(output[0].json.description), /Run an audit first/);
	});

	for (const status of [500, 502, 503]) {
		it(`${status} says the service is temporarily unavailable`, async () => {
			const { output } = await report(status, { success: false, error: 'Failed to build report link.' });
			assert.equal(output[0].json.error, 'Website Auditor is temporarily unavailable');
			assert.equal(output[0].json.status, status);
		});
	}

	it('an audit 504 explains the attempt counted and a rerun is a new audit', async () => {
		const { output, calls } = await run(
			[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'example.com', simplify: true }],
			() =>
				httpFailure(504, {
					success: false,
					error:
						'The audit did not complete within 3 minutes. The site may be very large. The audit may still be running on website-auditor.io. This attempt counted toward your daily allowance.',
				}),
			true,
		);
		assert.equal(calls.length, 1, 'the node never retries an audit itself');
		assert.equal(output[0].json.error, 'The audit did not finish within 3 minutes');
		assert.match(String(output[0].json.description), /counted toward your daily allowance/);
		assert.match(String(output[0].json.description), /starts and counts a new audit/);
	});

	it('a client timeout on an audit says the audit may still be running', async () => {
		const { output, calls } = await run(
			[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'example.com', simplify: true }],
			() => networkFailure('ECONNABORTED', 'timeout of 290000ms exceeded'),
			true,
		);
		assert.equal(calls.length, 1);
		assert.equal(output[0].json.error, 'No answer from Website Auditor within 290 seconds');
		assert.match(String(output[0].json.description), /only if it finished within the last 10 minutes/);
		assert.doesNotMatch(String(output[0].json.description), /usually/);
	});

	it('an early connection reset on an audit is not called a 290-second timeout', async () => {
		for (const failure of [
			() => networkFailure('ECONNRESET', 'read ECONNRESET'),
			() => networkFailure(undefined, 'socket hang up'),
		]) {
			const { output, calls } = await run(
				[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'example.com', simplify: true }],
				failure,
				true,
			);
			assert.equal(calls.length, 1, 'the node never retries an audit itself');
			assert.equal(output[0].json.error, 'The connection to Website Auditor dropped during the audit');
			assert.match(String(output[0].json.description), /may still be running/);
		}
	});

	it('a connection reset outside audits says the connection dropped', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'example.com' }],
			() => networkFailure('ECONNRESET', 'read ECONNRESET'),
			true,
		);
		assert.equal(output[0].json.error, 'The connection to Website Auditor dropped');
	});

	it('recognises a timeout by its error code alone', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'example.com', simplify: true }],
			() => networkFailure('ETIMEDOUT', 'connect ETIMEDOUT'),
			true,
		);
		assert.equal(output[0].json.error, 'No answer from Website Auditor within 290 seconds');
	});

	it('an unreachable host is not called a timeout', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'example.com' }],
			() => networkFailure('ENOTFOUND', 'getaddrinfo ENOTFOUND api.website-auditor.io'),
			true,
		);
		assert.equal(output[0].json.error, 'Could not reach Website Auditor');
	});

	it('a 504 outside audits is a plain outage', async () => {
		const { output } = await report(504, {});
		assert.equal(output[0].json.error, 'Website Auditor is temporarily unavailable');
	});

	it('400 passes on the fields the API named', async () => {
		const { output } = await run(
			[{ authentication: 'apiKey', resource: 'audit', operation: 'run', url: 'nope', simplify: true }],
			() =>
				httpFailure(400, {
					success: false,
					error: 'Validation failed',
					details: ['businessUrl is not a valid URL. Example: https://example.com'],
				}),
			true,
		);
		assert.equal(output[0].json.error, 'Website Auditor could not use the parameters');
		assert.match(String(output[0].json.description), /businessUrl is not a valid URL/);
	});

	it('never puts the key or token in an error, even when the API echoes one', async () => {
		const { context } = executeContext({
			items: [{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'example.com' }],
			responder: () =>
				httpFailure(401, { success: false, error: 'Key wa_test_FAKEKEY0000000000000000 is unknown' }),
		});
		await assert.rejects(node.execute.call(context), (error: unknown) => {
			assert.ok(error instanceof NodeApiError);
			assertNoSecrets(error);
			assertNoSecrets({ message: (error as NodeApiError).message, description: (error as NodeApiError).description });
			assert.match(String((error as NodeApiError).description), /\[redacted\]/);
			return true;
		});
		const cof = await run(
			[{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'example.com' }],
			() => httpFailure(500, { success: false, error: 'boom Bearer wao_test_FAKETOKEN000000000000' }),
			true,
		);
		assertNoSecrets(cof.output);
	});

	it('without Continue On Fail, throws a NodeApiError tied to the item', async () => {
		const { context } = executeContext({
			items: [
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'a.example' },
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'b.example' },
			],
			responder: (_call, n) => (n === 1 ? httpFailure(403, { success: false }) : { success: true }),
		});
		await assert.rejects(node.execute.call(context), (error: unknown) => {
			assert.ok(error instanceof NodeApiError);
			assert.equal((error as NodeApiError).context.itemIndex, 1);
			assert.equal((error as NodeApiError).httpCode, '403');
			return true;
		});
	});

	it('with Continue On Fail, keeps going and pairs each failure with its item', async () => {
		const { output } = await run(
			[
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'a.example' },
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: '' },
				{ authentication: 'apiKey', resource: 'report', operation: 'get', domain: 'c.example' },
			],
			(call) =>
				(call.options.qs as IDataObject).domain === 'c.example'
					? httpFailure(429, { success: false, error: 'Rate limit exceeded.' })
					: { success: true, report_url: 'https://r/a' },
			true,
		);
		assert.equal(output.length, 3);
		output.forEach((o, i) => assert.deepEqual(o.pairedItem, { item: i }));
		assert.equal(output[0].json.report_url, 'https://r/a');
		assert.match(String(output[1].json.error), /'Domain' is empty/);
		assert.equal(output[2].json.error, 'Website Auditor allowance used');
	});
});
