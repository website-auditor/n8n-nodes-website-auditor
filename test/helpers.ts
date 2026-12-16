import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INode,
	INodeExecutionData,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

// Made-up values that only exist in these tests, so the tests can prove they never leak.
// eslint-disable-next-line @n8n/community-nodes/no-hardcoded-secrets
export const FAKE_KEY = 'wa_test_FAKEKEY0000000000000000';
// eslint-disable-next-line @n8n/community-nodes/no-hardcoded-secrets
export const FAKE_TOKEN = 'wao_test_FAKETOKEN000000000000';

export const NODE: INode = {
	id: 'node-1',
	name: 'Website Auditor',
	type: '@website-auditor/n8n-nodes-website-auditor.websiteAuditor',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

export interface RecordedCall {
	credentialType: string;
	options: IHttpRequestOptions;
}

export type Responder = (call: RecordedCall, callIndex: number) => unknown;

/** An Error shaped like the one axios throws, carrying the request's headers. */
export class FakeAxiosError extends Error {
	code?: string;
	config: IDataObject;
	response?: { status: number; data: unknown; headers: Record<string, string> };
	constructor(
		message: string,
		opts: {
			status?: number;
			data?: unknown;
			headers?: Record<string, string>;
			code?: string;
		},
	) {
		super(message);
		this.name = 'AxiosError';
		this.code = opts.code;
		// What n8n-core's request carries: the credential header and the URL.
		this.config = {
			headers: { 'X-API-Key': FAKE_KEY, Authorization: `Bearer ${FAKE_TOKEN}` },
			url: 'https://api.website-auditor.io/api/audit',
		};
		if (opts.status !== undefined) {
			this.response = {
				status: opts.status,
				data: opts.data ?? {},
				headers: opts.headers ?? {},
			};
		}
	}
}
Object.defineProperty(FakeAxiosError, 'name', { value: 'AxiosError' });

/**
 * What httpRequestWithAuthentication throws for an HTTP failure: n8n-core
 * wraps the axios error in a NodeApiError.
 */
export function httpFailure(
	status: number,
	data: unknown,
	headers: Record<string, string> = {},
): NodeApiError {
	return new NodeApiError(
		NODE,
		new FakeAxiosError(`Request failed with status code ${status}`, {
			status,
			data,
			headers,
		}) as never,
	);
}

export function networkFailure(code: string | undefined, message: string): NodeApiError {
	return new NodeApiError(NODE, new FakeAxiosError(message, { code }) as never);
}

export interface ExecuteContextOptions {
	/** Parameters for each input item. */
	items: IDataObject[];
	responder: Responder;
	continueOnFail?: boolean;
}

export function executeContext(opts: ExecuteContextOptions): {
	context: IExecuteFunctions;
	calls: RecordedCall[];
} {
	const calls: RecordedCall[] = [];
	const inputItems: INodeExecutionData[] = opts.items.map((_, i) => ({ json: { index: i } }));
	const context = {
		getInputData: () => inputItems,
		getNode: () => NODE,
		continueOnFail: () => opts.continueOnFail === true,
		getNodeParameter: (name: string, itemIndex: number, fallback?: unknown) => {
			const params = opts.items[itemIndex] ?? {};
			if (name in params) return params[name];
			if (fallback !== undefined) return fallback;
			throw new Error(`Test did not set parameter '${name}'`);
		},
		helpers: {
			httpRequestWithAuthentication: async function (
				credentialType: string,
				options: IHttpRequestOptions,
			) {
				const call = { credentialType, options };
				calls.push(call);
				const result = opts.responder(call, calls.length - 1);
				if (result instanceof Error) throw result;
				return result;
			},
		},
	} as unknown as IExecuteFunctions;
	return { context, calls };
}

export interface PollContextOptions {
	params?: IDataObject;
	mode?: 'manual' | 'trigger';
	staticData?: IDataObject;
	responder: Responder;
}

export function pollContext(opts: PollContextOptions): {
	context: IPollFunctions;
	calls: RecordedCall[];
	staticData: IDataObject;
} {
	const calls: RecordedCall[] = [];
	const staticData = opts.staticData ?? {};
	const params = { authentication: 'apiKey', event: 'newReaudit', ...(opts.params ?? {}) };
	const context = {
		getNode: () => ({ ...NODE, name: 'Website Auditor Trigger' }),
		getMode: () => opts.mode ?? 'trigger',
		getNodeParameter: (name: string) => params[name as keyof typeof params],
		getWorkflowStaticData: () => staticData,
		helpers: {
			returnJsonArray: (items: IDataObject[]) => items.map((json) => ({ json })),
			httpRequestWithAuthentication: async function (
				credentialType: string,
				options: IHttpRequestOptions,
			) {
				const call = { credentialType, options };
				calls.push(call);
				const result = opts.responder(call, calls.length - 1);
				if (result instanceof Error) throw result;
				return result;
			},
		},
	} as unknown as IPollFunctions;
	return { context, calls, staticData };
}

/** Fails if a credential value appears anywhere in the value. */
export function assertNoSecrets(value: unknown): void {
	const text = JSON.stringify(value, (_k, v: unknown) =>
		v instanceof Error ? { message: v.message, ...(v as unknown as IDataObject) } : v,
	);
	if (text.includes(FAKE_KEY) || text.includes(FAKE_TOKEN)) {
		throw new Error(`A credential leaked into: ${text.slice(0, 300)}`);
	}
}
