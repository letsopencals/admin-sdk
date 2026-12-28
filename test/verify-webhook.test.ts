import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseWebhook, verifyWebhook, WebhookVerificationError } from '../src/index.js';

const body = JSON.stringify({
	id: 'evt_1',
	topic: 'app/connection_revoked',
	storeId: 'store-1',
	createdAt: '2027-01-05T09:00:00.000Z',
	actor: { type: 'user', id: 'user-1' },
	changes: null,
	data: { connectionId: 'conn-1', userId: 'user-1', connectionVersion: 3, reason: 'member_ended' },
});

const sign = (payload: string | Buffer, secret: string) => createHmac('sha256', secret).update(payload).digest('base64');

describe('verifyWebhook', () => {
	it('accepts the current signature', () => {
		expect(verifyWebhook(body, { 'X-Opencals-Hmac-Sha256': sign(body, 'whsec_new') }, 'whsec_new')).toBe(true);
	});

	it('accepts the previous-secret header while a rotation is under way', () => {
		const headers = {
			'X-Opencals-Hmac-Sha256': sign(body, 'whsec_new'),
			'X-Opencals-Hmac-Sha256-Previous': sign(body, 'whsec_old'),
		};

		expect(verifyWebhook(body, headers, 'whsec_old')).toBe(true);
		expect(verifyWebhook(body, headers, 'whsec_new')).toBe(true);
		expect(verifyWebhook(body, headers, ['whsec_new', 'whsec_old'])).toBe(true);
	});

	it('rejects a secret neither header was signed with', () => {
		const headers = {
			'X-Opencals-Hmac-Sha256': sign(body, 'whsec_new'),
			'X-Opencals-Hmac-Sha256-Previous': sign(body, 'whsec_old'),
		};

		expect(verifyWebhook(body, headers, 'whsec_other')).toBe(false);
	});

	it('rejects a body with one byte changed', () => {
		const signature = sign(body, 'whsec_new');
		const tampered = Buffer.from(body, 'utf8');
		tampered[10] = tampered[10] ^ 0x01;

		expect(verifyWebhook(tampered, { 'x-opencals-hmac-sha256': signature }, 'whsec_new')).toBe(false);
	});

	it('rejects a signature with one character changed', () => {
		const signature = sign(body, 'whsec_new');
		const changed = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);

		expect(verifyWebhook(body, { 'x-opencals-hmac-sha256': changed }, 'whsec_new')).toBe(false);
	});

	it('answers false for a signature of the wrong length without throwing', () => {
		const signature = sign(body, 'whsec_new');

		expect(() => verifyWebhook(body, { 'x-opencals-hmac-sha256': signature.slice(0, -4) }, 'whsec_new')).not.toThrow();
		expect(verifyWebhook(body, { 'x-opencals-hmac-sha256': signature.slice(0, -4) }, 'whsec_new')).toBe(false);
		expect(verifyWebhook(body, { 'x-opencals-hmac-sha256': `${signature}AAAA` }, 'whsec_new')).toBe(false);
		expect(verifyWebhook(body, { 'x-opencals-hmac-sha256': '' }, 'whsec_new')).toBe(false);
	});

	it('answers false when no signature header is present', () => {
		expect(verifyWebhook(body, {}, 'whsec_new')).toBe(false);
	});

	it('verifies the raw bytes: a re-serialized body does not match', () => {
		const signature = sign(body, 'whsec_new');
		const reserialized = JSON.stringify(JSON.parse(body), null, 2);

		expect(verifyWebhook(reserialized, { 'x-opencals-hmac-sha256': signature }, 'whsec_new')).toBe(false);
	});

	it('reads a Fetch Headers object and Node header arrays', () => {
		const signature = sign(body, 'whsec_new');

		expect(verifyWebhook(body, new Headers({ 'X-Opencals-Hmac-Sha256': signature }), 'whsec_new')).toBe(true);
		expect(verifyWebhook(body, { 'x-opencals-hmac-sha256': [signature] }, 'whsec_new')).toBe(true);
	});

	it('handles UTF-8 bodies given as a string or as bytes', () => {
		const unicode = JSON.stringify({ id: 'evt_2', topic: 'customers/updated', data: { name: 'Zoë Ångström' } });
		const signature = sign(Buffer.from(unicode, 'utf8'), 'whsec_new');

		expect(verifyWebhook(unicode, { 'x-opencals-hmac-sha256': signature }, 'whsec_new')).toBe(true);
		expect(verifyWebhook(new TextEncoder().encode(unicode), { 'x-opencals-hmac-sha256': signature }, 'whsec_new')).toBe(
			true,
		);
	});

	it('throws when no secret is configured', () => {
		expect(() => verifyWebhook(body, {}, [])).toThrow(TypeError);
		expect(() => verifyWebhook(body, {}, '')).toThrow(TypeError);
		expect(() => verifyWebhook(body, {}, undefined as unknown as string)).toThrow(/at least one signing secret/);
		expect(() => verifyWebhook(body, {}, [undefined, null, 42] as unknown as string[])).toThrow(
			/at least one signing secret/,
		);
	});

	it('ignores non-string secrets next to a usable one', () => {
		const headers = { 'x-opencals-hmac-sha256': sign(body, 'whsec_new') };

		expect(verifyWebhook(body, headers, [undefined, 'whsec_new'] as unknown as string[])).toBe(true);
	});

	it('answers false, without throwing, for a body that is not raw', () => {
		const headers = { 'x-opencals-hmac-sha256': sign(body, 'whsec_new') };

		for (const parsed of [JSON.parse(body), undefined, null, 42]) {
			expect(() => verifyWebhook(parsed, headers, 'whsec_new')).not.toThrow();
			expect(verifyWebhook(parsed, headers, 'whsec_new')).toBe(false);
		}
	});

	it('answers false, without throwing, for odd headers', () => {
		for (const headers of [undefined, null, { 'x-opencals-hmac-sha256': 42 }, { 'x-opencals-hmac-sha256': [] }]) {
			expect(() => verifyWebhook(body, headers as never, 'whsec_new')).not.toThrow();
			expect(verifyWebhook(body, headers as never, 'whsec_new')).toBe(false);
		}
	});

	it('verifies a Uint8Array view into a larger buffer', () => {
		const signature = sign(body, 'whsec_new');
		const padded = Buffer.concat([Buffer.from('xx'), Buffer.from(body, 'utf8'), Buffer.from('yy')]);
		const view = new Uint8Array(padded.buffer, padded.byteOffset + 2, padded.length - 4);

		expect(verifyWebhook(view, { 'x-opencals-hmac-sha256': signature }, 'whsec_new')).toBe(true);
	});
});

describe('parseWebhook', () => {
	it('returns the typed payload of a verified delivery', () => {
		const payload = parseWebhook(body, { 'x-opencals-hmac-sha256': sign(body, 'whsec_new') }, 'whsec_new');

		expect(payload.topic).toBe('app/connection_revoked');

		if (payload.topic === 'app/connection_revoked') {
			expect(payload.data.reason).toBe('member_ended');
			expect(payload.data.connectionVersion).toBe(3);
		}
	});

	it('throws WebhookVerificationError for a parsed body', () => {
		const headers = { 'x-opencals-hmac-sha256': sign(body, 'whsec_new') };

		expect(() => parseWebhook(JSON.parse(body), headers, 'whsec_new')).toThrow(WebhookVerificationError);
	});

	it('throws WebhookVerificationError on a bad signature', () => {
		expect(() => parseWebhook(body, { 'x-opencals-hmac-sha256': 'nope' }, 'whsec_new')).toThrow(
			WebhookVerificationError,
		);
	});
});
