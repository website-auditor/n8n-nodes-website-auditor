import type { IDataObject, JsonObject } from 'n8n-workflow';

/**
 * Turns whatever a request threw into a message a person can act on.
 *
 * Only the response status, the API's own `error` wording and a Retry-After
 * value are read from the failure. Request options and headers are never
 * copied into the result, so neither the API key nor an access token can
 * reach an error message, the execution log or a node's output.
 */

export interface DescribedError {
	/** Short, actionable message. */
	message: string;
	/** Longer explanation, if any. */
	description?: string;
	/** HTTP status, when the API answered. */
	status?: number;
	/** The API's own wording, cleaned for display. */
	apiMessage?: string;
	/** Seconds until the allowance resets, when the API said. */
	retryAfterSeconds?: number;
	/** Safe JSON to attach to a NodeApiError or a Continue On Fail item. */
	details: JsonObject;
}

export interface DescribeOptions {
	/** True for Audit > Run, whose 504 and client timeout need their own words. */
	isAudit?: boolean;
}

const SECRET_PATTERNS: RegExp[] = [
	// API keys and keys derived from tokens.
	/\bwa_[A-Za-z0-9_-]{6,}/g,
	// OAuth access and refresh tokens and client IDs issued by Website Auditor.
	/\bwa[a-z]_[A-Za-z0-9_-]{6,}/g,
	// Any bearer value that slipped into a message.
	/Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
];

const MAX_MESSAGE_LENGTH = 500;

/** Removes anything that looks like a credential and bounds the length. */
export function cleanApiText(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	let text = value;
	for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[redacted]');
	// eslint-disable-next-line no-control-regex
	text = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
	if (!text) return undefined;
	return text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : text;
}

interface ResponseLike {
	status?: number;
	statusCode?: number;
	data?: unknown;
	body?: unknown;
	headers?: Record<string, unknown>;
}

interface ErrorLike {
	httpCode?: string | number | null;
	code?: string;
	message?: string;
	context?: { data?: unknown };
	response?: ResponseLike;
	cause?: ErrorLike;
}

function asObject(value: unknown): IDataObject | undefined {
	if (value && typeof value === 'object' && !Array.isArray(value)) return value as IDataObject;
	if (typeof value === 'string') {
		try {
			const parsed: unknown = JSON.parse(value);
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				return parsed as IDataObject;
			}
		} catch {
			return undefined;
		}
	}
	return undefined;
}

function readStatus(error: ErrorLike): number | undefined {
	const candidates: unknown[] = [
		error.response?.status,
		error.response?.statusCode,
		error.cause?.response?.status,
		error.cause?.response?.statusCode,
		error.httpCode,
	];
	for (const candidate of candidates) {
		const n = typeof candidate === 'string' ? parseInt(candidate, 10) : candidate;
		if (typeof n === 'number' && Number.isInteger(n) && n >= 100 && n <= 599) return n;
	}
	return undefined;
}

function readBody(error: ErrorLike): IDataObject | undefined {
	return (
		asObject(error.cause?.response?.data) ??
		asObject(error.response?.data) ??
		asObject(error.response?.body) ??
		asObject(error.context?.data)
	);
}

function readRetryAfter(error: ErrorLike): number | undefined {
	const headers = error.cause?.response?.headers ?? error.response?.headers;
	if (!headers) return undefined;
	const raw = headers['retry-after'] ?? headers['Retry-After'];
	const n = typeof raw === 'string' ? parseInt(raw, 10) : typeof raw === 'number' ? raw : NaN;
	return Number.isFinite(n) && n > 0 ? n : undefined;
}

const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ECONNABORTED', 'ESOCKETTIMEDOUT']);
const RESET_CODES = new Set(['ECONNRESET', 'EPIPE']);

function codesOf(error: ErrorLike): string[] {
	return [error.code, error.cause?.code].filter((c): c is string => typeof c === 'string');
}

function textOf(error: ErrorLike): string {
	return `${error.message ?? ''} ${error.cause?.message ?? ''}`;
}

/** n8n gave up waiting: the request's own timeout ran out. */
function isClientTimeout(error: ErrorLike): boolean {
	if (codesOf(error).some((c) => TIMEOUT_CODES.has(c))) return true;
	return /timeout of \d+ms exceeded/i.test(textOf(error));
}

/** The connection was dropped, at any point, by something on the way. */
function isConnectionReset(error: ErrorLike): boolean {
	if (codesOf(error).some((c) => RESET_CODES.has(c))) return true;
	return /socket hang up/i.test(textOf(error));
}

/** What a rerun of the same audit can expect, said once for both cases. */
const AUDIT_RERUN_ADVICE =
	'Running the node again with exactly the same inputs returns that audit without using another one only if it finished within the last 10 minutes (or is still running and Website Auditor can match it); otherwise a new audit runs and counts.';

function apiWording(body: IDataObject | undefined): string | undefined {
	if (!body) return undefined;
	const main = cleanApiText(body.error) ?? cleanApiText(body.message);
	const details = Array.isArray(body.details)
		? body.details.map(cleanApiText).filter((d): d is string => Boolean(d))
		: [];
	if (main && details.length > 0) return `${main}: ${details.join(' ')}`;
	return main ?? (details.length > 0 ? details.join(' ') : undefined);
}

function formatWait(seconds: number): string {
	if (seconds < 90) return `${seconds} seconds`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 90) return `${minutes} minutes`;
	return `${Math.round(minutes / 60)} hours`;
}

export function describeError(error: unknown, options: DescribeOptions = {}): DescribedError {
	const e = (error && typeof error === 'object' ? error : {}) as ErrorLike;
	const status = readStatus(e);
	const body = readBody(e);
	const apiMessage = apiWording(body);
	const retryAfterSeconds = readRetryAfter(e);
	const code = typeof body?.code === 'string' ? cleanApiText(body.code) : undefined;

	let message: string;
	let description: string | undefined;

	if (status === undefined) {
		if (options.isAudit && isClientTimeout(e)) {
			message = 'No answer from Website Auditor within 290 seconds';
			description = `The audit may still be running. ${AUDIT_RERUN_ADVICE}`;
		} else if (options.isAudit && isConnectionReset(e)) {
			message = 'The connection to Website Auditor dropped during the audit';
			description = `The audit may have started and may still be running. ${AUDIT_RERUN_ADVICE}`;
		} else if (isConnectionReset(e)) {
			message = 'The connection to Website Auditor dropped';
			description = 'Try again in a moment.';
		} else if (isClientTimeout(e)) {
			message = 'Website Auditor did not answer in time';
			description = 'Try again in a moment.';
		} else {
			message = 'Could not reach Website Auditor';
			description = 'Check the n8n instance can reach https://api.website-auditor.io, then try again.';
		}
	} else if (status === 401) {
		message = 'Website Auditor did not accept the credentials';
		description =
			'Check the API key, or reconnect the Website Auditor account in the credential.';
	} else if (status === 403) {
		message = 'This needs a Website Auditor Pro plan';
		description =
			'The account behind this credential has no active Pro plan or trial. See https://website-auditor.io/pricing.';
	} else if (status === 429) {
		message = 'Website Auditor allowance used';
		description = retryAfterSeconds
			? `Try again in about ${formatWait(retryAfterSeconds)}. Daily allowances reset at midnight UTC.`
			: 'Daily allowances reset at midnight UTC.';
	} else if (status === 404) {
		message = 'Not found';
		description = 'Website Auditor has nothing on record for this request.';
	} else if (status === 504 && options.isAudit) {
		message = 'The audit did not finish within 3 minutes';
		description =
			'This attempt counted toward the daily allowance. The audit may still finish on website-auditor.io, but the API offers no way to fetch that run later, so running the node again starts and counts a new audit.';
	} else if (status >= 500) {
		message = 'Website Auditor is temporarily unavailable';
		description = retryAfterSeconds
			? `Try again in about ${formatWait(retryAfterSeconds)}.`
			: 'Try again in a moment.';
	} else if (status === 400) {
		message = 'Website Auditor could not use the parameters';
		description = 'Check the fields named below.';
	} else if (status === 409) {
		message = 'Website Auditor could not do that now';
	} else {
		message = `Website Auditor answered with status ${status}`;
	}

	// The API's own wording is the most specific explanation, so it leads. For a
	// spent allowance and an audit timeout the advice above still matters, so it
	// follows; otherwise the API's words replace the generic advice.
	const auditTimedOut = status === 504 && options.isAudit === true;
	if (apiMessage) {
		if (auditTimedOut) {
			description = `${apiMessage} The API offers no way to fetch that run later, so running the node again starts and counts a new audit.`;
		} else if (status === 429 && description) {
			description = `${apiMessage} ${description}`;
		} else {
			description = apiMessage;
		}
	}

	const details: JsonObject = { message };
	if (description) details.description = description;
	if (status !== undefined) details.status = status;
	if (code) details.code = code;
	if (retryAfterSeconds !== undefined) details.retryAfterSeconds = retryAfterSeconds;

	return { message, description, status, apiMessage, retryAfterSeconds, details };
}
