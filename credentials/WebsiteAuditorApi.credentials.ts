import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class WebsiteAuditorApi implements ICredentialType {
	name = 'websiteAuditorApi';

	displayName = 'Website Auditor API';

	icon: Icon = { light: 'file:websiteAuditor.svg', dark: 'file:websiteAuditor.dark.svg' };

	documentationUrl =
		'https://github.com/website-auditor/n8n-nodes-website-auditor?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'e.g. wa_xxxxxxxxxxxx',
			description:
				'Your Website Auditor API key. Create one in your Website Auditor account under API keys.',
		},
	];

	// The key is only ever sent to Website Auditor's own API. The base URL is not
	// a field, so a credential cannot be pointed at another host.
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-API-Key': '={{$credentials.apiKey}}',
			},
		},
	};

	// GET /api/subscription answers any valid key, with or without a plan, so it
	// checks the key without using an audit.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.website-auditor.io',
			url: '/api/subscription',
			method: 'GET',
		},
	};
}
