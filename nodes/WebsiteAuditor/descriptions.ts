import type { INodeProperties } from 'n8n-workflow';

export const authenticationProperty: INodeProperties = {
	displayName: 'Authentication',
	name: 'authentication',
	type: 'options',
	options: [
		{ name: 'Account Sign-In (OAuth2)', value: 'oAuth2' },
		{ name: 'API Key', value: 'apiKey' },
	],
	default: 'oAuth2',
};

const domainField = (operations: string[], resource: string, description: string): INodeProperties => ({
	displayName: 'Domain',
	name: 'domain',
	type: 'string',
	required: true,
	default: '',
	placeholder: 'e.g. example.com',
	description,
	displayOptions: { show: { resource: [resource], operation: operations } },
});

export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Account', value: 'account' },
		{ name: 'AI Visibility', value: 'aiVisibility' },
		{ name: 'Audit', value: 'audit' },
		{ name: 'Monitoring', value: 'monitoring' },
		{ name: 'Recommendation', value: 'recommendation' },
		{ name: 'Report', value: 'report' },
		{ name: 'Tracked Site', value: 'trackedSite' },
	],
	default: 'audit',
};

export const operationProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['audit'] } },
		options: [
			{
				name: 'Run',
				value: 'run',
				description:
					'Audit a website and its visibility in AI assistants. Takes up to 3 minutes and uses one audit.',
				action: 'Run an audit',
			},
		],
		default: 'run',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['report'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get the shareable report link and badge for the latest audit of a site',
				action: 'Get a report',
			},
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['recommendation'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get the prioritized fixes from the latest audit of a site',
				action: 'Get recommendations',
			},
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['aiVisibility'] } },
		options: [
			{
				name: 'Get History',
				value: 'getHistory',
				description: 'Get AI-visibility snapshots of a site over time',
				action: 'Get AI visibility history',
			},
		],
		default: 'getHistory',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['trackedSite'] } },
		options: [
			{
				name: 'Add',
				value: 'add',
				description: 'Start weekly monitoring of a site',
				action: 'Add a tracked site',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the sites under weekly monitoring',
				action: 'Get many tracked sites',
			},
			{
				name: 'Remove',
				value: 'remove',
				description: 'Stop monitoring a site. Its history is kept.',
				action: 'Remove a tracked site',
			},
		],
		default: 'add',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['monitoring'] } },
		options: [
			{
				name: 'Get Status',
				value: 'getStatus',
				description: 'Get the latest and previous re-audit of every monitored site',
				action: 'Get monitoring status',
			},
		],
		default: 'getStatus',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Subscription',
				value: 'getSubscription',
				description: 'Get the plan and status of the connected account',
				action: 'Get the account subscription',
			},
		],
		default: 'getSubscription',
	},
];

export const fieldProperties: INodeProperties[] = [
	// Audit > Run
	{
		displayName: 'Website URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. https://example.com',
		description: 'The website to audit',
		displayOptions: { show: { resource: ['audit'], operation: ['run'] } },
	},
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		description: 'Whether to return a simplified version of the response instead of the raw data',
		displayOptions: { show: { resource: ['audit'], operation: ['run'] } },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['audit'], operation: ['run'] } },
		options: [
			{
				displayName: 'Business Name',
				name: 'businessName',
				type: 'string',
				default: '',
				placeholder: 'e.g. Example Bakery',
				description: 'The business name, if the website does not make it clear',
			},
			{
				displayName: 'Business City',
				name: 'businessCity',
				type: 'string',
				default: '',
				placeholder: 'e.g. Austin, TX',
				description: 'Where the business serves customers, for local AI-assistant questions',
			},
		],
	},

	// Report > Get, Recommendation > Get
	domainField(['get'], 'report', 'The site whose latest audit to share'),
	domainField(['get'], 'recommendation', 'The site whose latest audit to read'),

	// AI Visibility > Get History
	domainField(['getHistory'], 'aiVisibility', 'The site whose history to read'),
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['aiVisibility'], operation: ['getHistory'] } },
		options: [
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
				description: 'Only snapshots taken after this time',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100 },
				default: 50,
				description: 'Max number of results to return',
			},
		],
	},

	// Tracked Site
	domainField(['add', 'remove'], 'trackedSite', 'The site to monitor or stop monitoring'),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['trackedSite'], operation: ['add'] } },
		options: [
			{
				displayName: 'Business City',
				name: 'businessCity',
				type: 'string',
				default: '',
				placeholder: 'e.g. Austin, TX',
				description: 'Where the business serves customers, for local AI-assistant questions',
			},
		],
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: { show: { resource: ['trackedSite'], operation: ['getAll'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: ['trackedSite'], operation: ['getAll'], returnAll: [false] } },
	},
];
