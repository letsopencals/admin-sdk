import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AnyWebhookPayload } from './topics.js';

export const SIGNATURE_HEADER = 'x-opencals-hmac-sha256';
/** Sent while the app's signing secret is being rotated (24 hours): the same body signed with the replaced secret. */
export const PREVIOUS_SIGNATURE_HEADER = 'x-opencals-hmac-sha256-previous';

/** Node's `req.headers`, a Fetch `Headers`, or a plain object with any header-name casing. */
export type WebhookHeaders =
	| Headers
	| Record<string, string | string[] | undefined>
	| { get(name: string): string | null };

export type WebhookBody = string | Uint8Array;

/**
 * Whether a delivery is signed by Opencals with one of your signing secrets.
 *
 * Each delivery carries `X-Opencals-Hmac-Sha256`: the base64 HMAC-SHA256 of the exact body bytes under the app's
 * current signing secret. While a secret is being rotated it also carries `X-Opencals-Hmac-Sha256-Previous`, the
 * same under the replaced secret. A delivery is accepted when either header matches any secret you pass, so you can
 * keep the old secret until you have deployed the new one.
 *
 * `rawBody` must be the bytes as received, before any JSON parsing: re-serialized JSON doesn't match. The signature
 * covers the body only (`X-Opencals-Triggered-At` isn't signed and stays the same on retries), so use
 * `X-Opencals-Event-Id` to drop repeats rather than a time window.
 *
 * Never throws for a bad or missing signature, headers or body: it answers `false`, also for a body that was already
 * parsed (an object instead of the raw string or bytes). Comparisons take constant time.
 *
 * Throws a `TypeError` only for a configuration mistake: no usable secret (empty strings and non-strings, such as an
 * unset environment variable, are left out, and none remained).
 */
export function verifyWebhook(
	rawBody: WebhookBody,
	headers: WebhookHeaders,
	secrets: string | readonly string[],
): boolean {
	const keys = usableSecrets(secrets);

	if (!isRawBody(rawBody)) {
		return false;
	}

	const signatures = [readHeader(headers, SIGNATURE_HEADER), readHeader(headers, PREVIOUS_SIGNATURE_HEADER)].filter(
		(value): value is string => !!value,
	);

	if (signatures.length === 0) {
		return false;
	}

	const body = toBuffer(rawBody);
	let matched = false;

	// Every secret is checked against every signature, without stopping early, so timing doesn't tell which matched.
	for (const secret of keys) {
		const expected = Buffer.from(createHmac('sha256', secret).update(body).digest('base64'), 'utf8');

		for (const signature of signatures) {
			matched = safeEqual(expected, Buffer.from(signature, 'utf8')) || matched;
		}
	}

	return matched;
}

export class WebhookVerificationError extends Error {
	override readonly name = 'WebhookVerificationError';
}

/**
 * Verifies a delivery and parses its body. Throws `WebhookVerificationError` when the signature doesn't match or the
 * body isn't a webhook payload. Narrow the result with `switch (payload.topic)`.
 */
export function parseWebhook(
	rawBody: WebhookBody,
	headers: WebhookHeaders,
	secrets: string | readonly string[],
): AnyWebhookPayload {
	usableSecrets(secrets);

	if (!isRawBody(rawBody)) {
		throw new WebhookVerificationError('Webhook body must be the raw string or bytes as received, not parsed JSON');
	}

	if (!verifyWebhook(rawBody, headers, secrets)) {
		throw new WebhookVerificationError('Webhook signature does not match');
	}

	const text = toBuffer(rawBody).toString('utf8');
	let payload: unknown;

	try {
		payload = JSON.parse(text);
	} catch {
		throw new WebhookVerificationError('Webhook body is not JSON');
	}

	if (typeof payload !== 'object' || payload === null || typeof (payload as { topic?: unknown }).topic !== 'string') {
		throw new WebhookVerificationError('Webhook body has no topic');
	}

	return payload as AnyWebhookPayload;
}

/** The secrets that can sign: non-empty strings. None at all is a configuration mistake, reported at once. */
function usableSecrets(secrets: unknown): string[] {
	const list: unknown[] = Array.isArray(secrets) ? secrets : [secrets];
	const keys = list.filter((secret): secret is string => typeof secret === 'string' && secret.length > 0);

	if (keys.length === 0) {
		throw new TypeError('verifyWebhook: pass at least one signing secret');
	}

	return keys;
}

function isRawBody(value: unknown): value is WebhookBody {
	return typeof value === 'string' || value instanceof Uint8Array;
}

function toBuffer(body: WebhookBody): Buffer {
	return typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body.buffer, body.byteOffset, body.byteLength);
}

/** Signatures are compared as their base64 text, so a length mismatch is a plain `false`, never a throw. */
function safeEqual(expected: Buffer, actual: Buffer): boolean {
	if (expected.length !== actual.length) {
		// Still spend a comparison, so a wrong length takes about as long as a wrong value.
		timingSafeEqual(expected, expected);

		return false;
	}

	return timingSafeEqual(expected, actual);
}

function readHeader(headers: WebhookHeaders, name: string): string | undefined {
	if (typeof headers !== 'object' || headers === null) {
		return undefined;
	}

	if (typeof (headers as { get?: unknown }).get === 'function') {
		const value = (headers as { get(name: string): unknown }).get(name);

		return typeof value === 'string' ? value : undefined;
	}

	const record = headers as Record<string, unknown>;

	for (const key of Object.keys(record)) {
		if (key.toLowerCase() === name) {
			const value = Array.isArray(record[key]) ? (record[key] as unknown[])[0] : record[key];

			return typeof value === 'string' ? value : undefined;
		}
	}

	return undefined;
}
