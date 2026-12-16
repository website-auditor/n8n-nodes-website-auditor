import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';

import { describeError } from '../shared/errors';
import { apiRequest, type Authentication } from '../shared/transport';
import { decidePoll, siteToItem, type TriggerState, auditedAt } from '../shared/triggerState';

/** Returned in test mode when the account has no re-audited site yet. */
export const SAMPLE_SITE: IDataObject = {
	domain: 'example.com',
	cadence: 'weekly',
	active: true,
	last_audited_at: '2026-01-05T06:00:00.000Z',
	next_run_at: '2026-01-12T06:00:00.000Z',
	snapshots_count: 2,
	latest: {
		score: 62,
		captured_at: '2026-01-05T06:04:00.000Z',
		is_simulated: false,
		source: 'scheduled',
	},
	previous: {
		score: 55,
		captured_at: '2025-12-29T06:04:00.000Z',
		is_simulated: false,
		source: 'scheduled',
	},
	comparison: { status: 'compared', skipped_snapshots: 0 },
	weekly_result: {
		score: 62,
		captured_at: '2026-01-05T06:04:00.000Z',
		is_simulated: false,
		source: 'scheduled',
	},
	audited_at: '2026-01-05T06:04:00.000Z',
	sample: true,
};

export class WebsiteAuditorTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Website Auditor Trigger',
		name: 'websiteAuditorTrigger',
		icon: { light: 'file:websiteAuditor.svg', dark: 'file:websiteAuditor.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: 'New re-audit result',
		description: 'Starts the workflow when Website Auditor re-audits a monitored site',
		defaults: { name: 'Website Auditor Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'websiteAuditorOAuth2Api',
				required: true,
				displayOptions: { show: { authentication: ['oAuth2'] } },
			},
			{
				name: 'websiteAuditorApi',
				required: true,
				displayOptions: { show: { authentication: ['apiKey'] } },
			},
		],
		properties: [
			{
				displayName: 'Authentication',
				name: 'authentication',
				type: 'options',
				options: [
					{ name: 'Account Sign-In (OAuth2)', value: 'oAuth2' },
					{ name: 'API Key', value: 'apiKey' },
				],
				default: 'oAuth2',
			},
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'New Re-Audit Result',
						value: 'newReaudit',
						description: 'A weekly re-audit of a monitored site finished with a new result. One item per site.',
					},
				],
				default: 'newReaudit',
			},
			{
				displayName:
					'Fires once for each new weekly re-audit result. Audits you run yourself do not fire. The first check after the workflow is first activated only records where things stand.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const authentication = this.getNodeParameter('authentication') as Authentication;

		let response: IDataObject;
		try {
			response = await apiRequest(this, authentication, {
				method: 'GET',
				path: '/api/monitoring-status',
			});
		} catch (error) {
			const described = describeError(error);
			throw new NodeApiError(this.getNode(), described.details, {
				message: described.message,
				description: described.description,
				httpCode: described.status !== undefined ? String(described.status) : undefined,
			});
		}

		if (this.getMode() === 'manual') {
			// Test mode: show the most recently re-audited site, or a sample, and
			// leave the stored state alone so activation still starts from a baseline.
			const list = Array.isArray(response.sites) ? (response.sites as IDataObject[]) : [];
			const audited = list
				.filter((s) => s && typeof s.domain === 'string' && auditedAt(s))
				.sort((a, b) => Date.parse(auditedAt(b)!) - Date.parse(auditedAt(a)!));
			const item = audited.length > 0 ? siteToItem(audited[0] as never) : SAMPLE_SITE;
			return [this.helpers.returnJsonArray([item])];
		}

		const staticData = this.getWorkflowStaticData('node') as TriggerState & IDataObject;
		const { fire, next } = decidePoll(
			{ baselineAt: staticData.baselineAt, seen: staticData.seen },
			response,
		);
		staticData.baselineAt = next.baselineAt;
		staticData.seen = next.seen;

		if (fire.length === 0) return null;
		return [this.helpers.returnJsonArray(fire.map(siteToItem))];
	}
}
