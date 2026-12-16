import type { IDataObject } from 'n8n-workflow';

const MAX_ISSUES = 10;

const SEVERITY_ORDER: Record<string, number> = {
	critical: 0,
	high: 1,
	medium: 2,
	low: 3,
	info: 4,
};

function obj(value: unknown): IDataObject | undefined {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as IDataObject)
		: undefined;
}

/**
 * The fields most workflows need from a full audit answer: the scores, the
 * counts, and the worst failed or warning checks. The raw answer (every check,
 * every AI answer) is returned when Simplify is off.
 */
export function simplifyAudit(response: IDataObject): IDataObject {
	const audit = obj(response.audit) ?? {};
	const ai = obj(audit.ai_visibility);
	const business = obj(ai?.business_info);
	const platforms = obj(ai?.platform_scores) ?? {};

	const aiScores: IDataObject = {};
	for (const [name, value] of Object.entries(platforms)) {
		const score = obj(value)?.score;
		aiScores[name] = typeof score === 'number' ? score : null;
	}

	const results = Array.isArray(audit.results) ? (audit.results as unknown[]) : [];
	const issues = results
		.map(obj)
		.filter((r): r is IDataObject => Boolean(r) && (r!.status === 'failed' || r!.status === 'warning'))
		.sort(
			(a, b) =>
				(SEVERITY_ORDER[String(a.severity)] ?? 9) - (SEVERITY_ORDER[String(b.severity)] ?? 9),
		)
		.slice(0, MAX_ISSUES)
		.map((r) => ({
			name: r.name ?? null,
			status: r.status ?? null,
			severity: r.severity ?? null,
			module: r.module ?? null,
			url: r.url ?? null,
			recommendation: r.recommendation || null,
		}));

	return {
		runId: response.run_id ?? audit.run_id ?? null,
		url: audit.base_url ?? null,
		status: audit.status ?? null,
		finishedAt: audit.finished_at ?? null,
		reused: response.reused ? true : false,
		businessName: business?.business_name ?? null,
		aiVisibilityScore: typeof ai?.overall_score === 'number' ? ai.overall_score : null,
		aiScores,
		summary: obj(audit.summary) ?? null,
		topIssues: issues,
	};
}
