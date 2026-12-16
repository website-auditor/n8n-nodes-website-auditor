// Unit tests run on Node's test runner and are not shipped (package.json "files" is dist only).
/* eslint-disable @n8n/community-nodes/no-restricted-imports */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { IDataObject } from 'n8n-workflow';

import { WebsiteAuditorApi } from '../credentials/WebsiteAuditorApi.credentials';
import { WebsiteAuditorOAuth2Api } from '../credentials/WebsiteAuditorOAuth2Api.credentials';
import { cleanApiText } from '../nodes/shared/errors';

describe('Website Auditor API credential', () => {
	const credential = new WebsiteAuditorApi();

	it('sends the key only as X-API-Key', () => {
		assert.deepEqual(credential.authenticate, {
			type: 'generic',
			properties: { headers: { 'X-API-Key': '={{$credentials.apiKey}}' } },
		});
	});

	it('stores the key as a password and offers no URL field', () => {
		const names = credential.properties.map((p) => p.name);
		assert.deepEqual(names, ['apiKey']);
		assert.equal(credential.properties[0].typeOptions?.password, true);
	});

	it('tests the key against the fixed host without using an audit', () => {
		const request = (credential.test as { request: IDataObject }).request;
		assert.equal(request.baseURL, 'https://api.website-auditor.io');
		assert.equal(request.url, '/api/subscription');
		assert.equal(request.method, 'GET');
	});
});

describe('Website Auditor OAuth2 credential', () => {
	const credential = new WebsiteAuditorOAuth2Api();
	const prop = (name: string) => credential.properties.find((p) => p.name === name);

	it('extends oAuth2Api with automatic client registration', () => {
		assert.deepEqual(credential.extends, ['oAuth2Api']);
		assert.equal(credential.dynamicClientRegistration, true);
		assert.equal(prop('useDynamicClientRegistration')?.type, 'hidden');
		assert.equal(prop('useDynamicClientRegistration')?.default, true);
	});

	it('pins the server to Website Auditor and asks only for the audit scope', () => {
		assert.equal(prop('serverUrl')?.type, 'hidden');
		assert.equal(prop('serverUrl')?.default, 'https://api.website-auditor.io');
		assert.equal(prop('scope')?.type, 'hidden');
		assert.equal(prop('scope')?.default, 'audit');
	});

	it('exposes no field a user could point at another host', () => {
		for (const p of credential.properties) assert.equal(p.type, 'hidden', `${p.name} must be hidden`);
	});
});

describe('cleanApiText', () => {
	it('redacts keys, tokens and bearer values', () => {
		assert.equal(cleanApiText('key wa_abcdef123456 bad'), 'key [redacted] bad');
		assert.equal(cleanApiText('token wao_abcdef123456'), 'token [redacted]');
		assert.equal(cleanApiText('Authorization: Bearer abc.def-ghi'), 'Authorization: [redacted]');
	});

	it('drops control characters and bounds length', () => {
		assert.equal(cleanApiText('a\n\tb'), 'a b');
		assert.equal(cleanApiText('x'.repeat(900))!.length, 500);
		assert.equal(cleanApiText(42), undefined);
	});
});
