import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IPollFunctions,
} from 'n8n-workflow';

/**
 * Website Auditor's public API. Fixed on purpose: neither credential has a URL
 * field, so an API key or access token is never sent anywhere else.
 */
export const BASE_URL = 'https://api.website-auditor.io';

export type Authentication = 'oAuth2' | 'apiKey';

/** The credential type name behind each Authentication choice. */
export function credentialTypeFor(authentication: Authentication): string {
	return authentication === 'apiKey' ? 'websiteAuditorApi' : 'websiteAuditorOAuth2Api';
}

/** Ordinary calls answer in seconds. */
export const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * GET /api/audit is synchronous: the API polls the audit for up to 3 minutes,
 * then fetches the report, and answers 504 if the audit did not finish. The
 * client must wait longer than the API does, or it would give up on an answer
 * that is still coming.
 */
export const AUDIT_TIMEOUT_MS = 290_000;

export interface RequestArgs {
	method: IHttpRequestMethods;
	path: string;
	qs?: IDataObject;
	body?: IDataObject;
	timeout?: number;
}

type Context = IExecuteFunctions | IPollFunctions;

export async function apiRequest(
	context: Context,
	authentication: Authentication,
	{ method, path, qs, body, timeout }: RequestArgs,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		json: true,
		timeout: timeout ?? DEFAULT_TIMEOUT_MS,
		headers: { Accept: 'application/json' },
	};
	if (qs && Object.keys(qs).length > 0) options.qs = qs;
	if (body !== undefined) options.body = body;

	const credentialType = credentialTypeFor(authentication);
	return (await context.helpers.httpRequestWithAuthentication.call(
		context,
		credentialType,
		options,
	)) as IDataObject;
}
