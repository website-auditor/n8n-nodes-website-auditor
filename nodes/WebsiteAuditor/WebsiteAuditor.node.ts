import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { describeError } from '../shared/errors';
import { simplifyAudit } from '../shared/simplify';
import {
	apiRequest,
	AUDIT_TIMEOUT_MS,
	type Authentication,
	type RequestArgs,
} from '../shared/transport';
import {
	authenticationProperty,
	fieldProperties,
	operationProperties,
	resourceProperty,
} from './descriptions';

/**
 * Programmatic rather than declarative because Audit > Run needs its own
 * timeout and failure wording (the API answers synchronously after up to three
 * minutes, and a 504 there means something different from a 504 elsewhere),
 * and every failure is rewritten so that no request detail, and so no
 * credential, can reach an error or an output item.
 */
export class WebsiteAuditor implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Website Auditor',
		name: 'websiteAuditor',
		icon: { light: 'file:websiteAuditor.svg', dark: 'file:websiteAuditor.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Audit websites and their visibility in AI assistants with Website Auditor',
		defaults: { name: 'Website Auditor' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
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
		properties: [authenticationProperty, resourceProperty, ...operationProperties, ...fieldProperties],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			const isAudit = resource === 'audit' && operation === 'run';
			try {
				const authentication = this.getNodeParameter('authentication', i) as Authentication;
				const request = buildRequest.call(this, resource, operation, i);
				let response: IDataObject;
				try {
					response = await apiRequest(this, authentication, request);
				} catch (error) {
					const described = describeError(error, { isAudit });
					throw new NodeApiError(this.getNode(), described.details, {
						message: described.message,
						description: described.description,
						httpCode: described.status !== undefined ? String(described.status) : undefined,
						itemIndex: i,
					});
				}
				for (const json of shapeResponse.call(this, resource, operation, response, i)) {
					returnData.push({ json, pairedItem: { item: i } });
				}
			} catch (error) {
				const failure =
					error instanceof NodeApiError || error instanceof NodeOperationError
						? error
						: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				if (this.continueOnFail()) {
					returnData.push({
						json: {
							error: failure.message,
							...(failure.description ? { description: failure.description } : {}),
							...('httpCode' in failure && failure.httpCode
								? { status: Number(failure.httpCode) }
								: {}),
						},
						pairedItem: { item: i },
					});
					continue;
				}
				throw failure;
			}
		}

		return [returnData];
	}
}

function requiredText(this: IExecuteFunctions, name: string, label: string, i: number): string {
	const value = String(this.getNodeParameter(name, i, '') ?? '').trim();
	if (!value) {
		throw new NodeOperationError(this.getNode(), `'${label}' is empty`, {
			description: `Enter a value for '${label}'.`,
			itemIndex: i,
		});
	}
	return value;
}

function optionalText(source: IDataObject, key: string): string | undefined {
	const value = source[key];
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	return trimmed ? trimmed : undefined;
}

function buildRequest(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): RequestArgs {
	const key = `${resource}:${operation}`;
	switch (key) {
		case 'audit:run': {
			const url = requiredText.call(this, 'url', 'Website URL', i);
			const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
			const qs: IDataObject = { businessUrl: url };
			const businessName = optionalText(extra, 'businessName');
			const businessCity = optionalText(extra, 'businessCity');
			if (businessName) qs.businessName = businessName;
			if (businessCity) qs.businessCity = businessCity;
			// Never `fresh`: without it, the same request repeated while the audit
			// is still running, or minutes after it finished, gets that audit back
			// without using another one.
			return { method: 'GET', path: '/api/audit', qs, timeout: AUDIT_TIMEOUT_MS };
		}
		case 'report:get':
			return {
				method: 'GET',
				path: '/api/report',
				qs: { domain: requiredText.call(this, 'domain', 'Domain', i) },
			};
		case 'recommendation:get':
			return {
				method: 'GET',
				path: '/api/recommendations',
				qs: { domain: requiredText.call(this, 'domain', 'Domain', i) },
			};
		case 'aiVisibility:getHistory': {
			const qs: IDataObject = { domain: requiredText.call(this, 'domain', 'Domain', i) };
			const options = this.getNodeParameter('options', i, {}) as IDataObject;
			const since = optionalText(options, 'since');
			if (since) {
				const parsed = Date.parse(since);
				if (Number.isNaN(parsed)) {
					throw new NodeOperationError(this.getNode(), `'Since' is not a date`, {
						description: `Enter a date and time for 'Since', or remove it.`,
						itemIndex: i,
					});
				}
				qs.since = new Date(parsed).toISOString();
			}
			if (typeof options.limit === 'number') qs.limit = options.limit;
			return { method: 'GET', path: '/api/ai-visibility-history', qs };
		}
		case 'trackedSite:add': {
			const body: IDataObject = { domain: requiredText.call(this, 'domain', 'Domain', i) };
			const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
			const businessCity = optionalText(extra, 'businessCity');
			if (businessCity) body.businessCity = businessCity;
			return { method: 'POST', path: '/api/tracked-domains', body };
		}
		case 'trackedSite:getAll':
			return { method: 'GET', path: '/api/tracked-domains' };
		case 'trackedSite:remove':
			return {
				method: 'DELETE',
				path: '/api/tracked-domains',
				body: { domain: requiredText.call(this, 'domain', 'Domain', i) },
			};
		case 'monitoring:getStatus':
			return { method: 'GET', path: '/api/monitoring-status' };
		case 'account:getSubscription':
			return { method: 'GET', path: '/api/subscription' };
		default:
			throw new NodeOperationError(
				this.getNode(),
				`The operation '${operation}' is not supported for '${resource}'`,
				{ itemIndex: i },
			);
	}
}

/** Drops the API's `success` envelope flag, which is always true here. */
function withoutEnvelope(response: IDataObject): IDataObject {
	const rest = { ...response };
	delete rest.success;
	return rest;
}

function shapeResponse(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	response: IDataObject,
	i: number,
): IDataObject[] {
	if (resource === 'audit' && operation === 'run') {
		const simplify = this.getNodeParameter('simplify', i, true) as boolean;
		return [simplify ? simplifyAudit(response) : withoutEnvelope(response)];
	}
	if (resource === 'trackedSite' && operation === 'getAll') {
		const tracked = Array.isArray(response.tracked) ? (response.tracked as IDataObject[]) : [];
		const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
		const limit = this.getNodeParameter('limit', i, 50) as number;
		return returnAll ? tracked : tracked.slice(0, limit);
	}
	if (resource === 'trackedSite' && operation === 'remove') {
		const { removed, ...rest } = withoutEnvelope(response);
		return [{ deleted: removed === true, ...rest }];
	}
	return [withoutEnvelope(response)];
}
