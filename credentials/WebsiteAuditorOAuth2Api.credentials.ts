import type { Icon, ICredentialType, INodeProperties } from 'n8n-workflow';

/**
 * Sign in with a Website Auditor account instead of pasting an API key.
 *
 * n8n registers itself with Website Auditor's authorization server the first
 * time the user clicks Connect (dynamic client registration), as a public
 * client using PKCE (S256), and refreshes the access token when it expires.
 * The server URL is hidden and fixed, so the sign-in and the token always go to
 * Website Auditor.
 */
export class WebsiteAuditorOAuth2Api implements ICredentialType {
	name = 'websiteAuditorOAuth2Api';

	extends = ['oAuth2Api'];

	displayName = 'Website Auditor OAuth2 API';

	icon: Icon = { light: 'file:websiteAuditor.svg', dark: 'file:websiteAuditor.dark.svg' };

	documentationUrl =
		'https://github.com/website-auditor/n8n-nodes-website-auditor?tab=readme-ov-file#credentials';

	dynamicClientRegistration = true;

	properties: INodeProperties[] = [
		{
			displayName: 'Use Dynamic Client Registration',
			name: 'useDynamicClientRegistration',
			type: 'hidden',
			default: true,
		},
		{
			displayName: 'Server URL',
			name: 'serverUrl',
			type: 'hidden',
			default: 'https://api.website-auditor.io',
		},
		{
			// The one capability the nodes use: run audits and manage monitored sites.
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			default: 'audit',
		},
	];
}
