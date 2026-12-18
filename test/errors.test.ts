import { describe, expect, expectTypeOf, it } from 'vitest';
import { AppointmentService, createAdminClient, OpencalsAdminError, type Store } from '../src/index.js';

type Handler = (request: Request) => Response | Promise<Response>;

const clientWith = (handler: Handler) => {
	const requests: Request[] = [];
	const admin = createAdminClient({
		token: 'oca_test',
		baseUrl: 'https://api.test/admin/2027-01/',
		fetch: async (input, init) => {
			const request = new Request(input, init);
			requests.push(request);

			return handler(request);
		},
	});

	return { admin, requests };
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('createAdminClient', () => {
	it('sends the bearer token to the base URL, without X-Api-Version', async () => {
		const { admin, requests } = clientWith(() => json(200, { id: 'store-1' }));

		const { data } = await admin.store.get();

		expect(data).toEqual({ id: 'store-1' });
		expect(requests[0].url).toBe('https://api.test/admin/2027-01/store');
		expect(requests[0].headers.get('authorization')).toBe('Bearer oca_test');
		expect(requests[0].headers.has('x-api-version')).toBe(false);
	});

	it('defaults to the production base URL', async () => {
		const requests: Request[] = [];
		const admin = createAdminClient({
			token: 'oca_test',
			fetch: async (input, init) => {
				requests.push(new Request(input, init));

				return json(200, {});
			},
		});

		await admin.store.get();

		expect(requests[0].url).toBe('https://api.opencals.com/admin/2027-01/store');
	});

	it('requires a token', () => {
		expect(() => createAdminClient({ token: '' })).toThrow(TypeError);
	});

	it('keeps two clients apart', async () => {
		const one = clientWith(() => json(200, {}));
		const two = clientWith(() => json(200, {}));

		await one.admin.store.get();
		await two.admin.store.get();

		expect(one.requests).toHaveLength(1);
		expect(two.requests).toHaveLength(1);
	});

	it('keeps no module-level state per client (nothing to leak across many clients)', () => {
		for (let i = 0; i < 100; i++) createAdminClient({ token: `oca_${i}` });

		const statics = Object.getOwnPropertyNames(AppointmentService).filter(
			(name) => typeof (AppointmentService as unknown as Record<string, unknown>)[name] !== 'function',
		);
		expect(statics.sort()).toEqual(['length', 'name', 'prototype']);
	});

	it('throws even when a call asks not to', async () => {
		const { admin } = clientWith(() =>
			json(404, { error: { code: 'APPOINTMENT_NOT_FOUND', message: 'x', details: null, requestId: 'r' } }),
		);

		const options = { path: { id: 'missing' }, throwOnError: false };
		// @ts-expect-error throwOnError isn't an option of a bound method
		const call = admin.appointments.get({ path: { id: 'missing' }, throwOnError: false });
		await expect(call).rejects.toBeInstanceOf(OpencalsAdminError);
		await expect(admin.appointments.get(options)).rejects.toBeInstanceOf(OpencalsAdminError);
	});

	it('types data as never undefined', async () => {
		const { admin } = clientWith(() => json(200, { id: 'store-1' }));

		const { data } = await admin.store.get();

		expectTypeOf(data).not.toEqualTypeOf<undefined>();
		expectTypeOf(data).toEqualTypeOf<Store>();
	});

	it('lets a call pass its own client', async () => {
		const one = clientWith(() => json(200, {}));
		const two = clientWith(() => json(200, {}));

		await one.admin.store.get({ client: two.admin.client });

		expect(one.requests).toHaveLength(0);
		expect(two.requests).toHaveLength(1);
	});
});

describe('OpencalsAdminError', () => {
	it('is thrown with the envelope fields on a 404', async () => {
		const { admin } = clientWith(() =>
			json(
				404,
				{ error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found', details: null, requestId: 'req-1' } },
				{ 'X-Request-Id': 'req-1' },
			),
		);

		const error = await admin.appointments.get({ path: { id: 'missing' } }).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(OpencalsAdminError);
		expect(error).toMatchObject({
			code: 'APPOINTMENT_NOT_FOUND',
			message: 'Appointment not found',
			details: null,
			requestId: 'req-1',
			status: 404,
		});
	});

	it('keeps validation details', async () => {
		const details = [{ field: 'limit', issue: 'must not be greater than 250' }];
		const { admin } = clientWith(() =>
			json(400, { error: { code: 'VALIDATION_FAILED', message: 'Invalid request', details, requestId: 'req-2' } }),
		);

		const error = (await admin.appointments.list({ query: { limit: 500 } }).catch((caught: unknown) => caught)) as OpencalsAdminError;

		expect(error.code).toBe('VALIDATION_FAILED');
		expect(error.status).toBe(400);
		expect(error.details).toEqual(details);
	});

	it('is thrown for a 429 and a 500 too', async () => {
		for (const status of [429, 500]) {
			const { admin } = clientWith(() =>
				json(status, { error: { code: status === 429 ? 'RATE_LIMITED' : 'INTERNAL', message: 'x', details: null, requestId: 'r' } }),
			);

			await expect(admin.store.get()).rejects.toMatchObject({ name: 'OpencalsAdminError', status });
		}
	});

	it('reads Retry-After on a 429', async () => {
		const { admin } = clientWith(() =>
			json(
				429,
				{ error: { code: 'RATE_LIMITED', message: 'Too many requests', details: null, requestId: 'r' } },
				{ 'Retry-After': '3' },
			),
		);

		await expect(admin.store.get()).rejects.toMatchObject({ code: 'RATE_LIMITED', retryAfter: 3 });
	});

	it('wraps a body that is not the envelope, taking the request id from the header', async () => {
		const { admin } = clientWith(
			() => new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway', headers: { 'X-Request-Id': 'req-3' } }),
		);

		const error = (await admin.store.get().catch((caught: unknown) => caught)) as OpencalsAdminError;

		expect(error).toBeInstanceOf(OpencalsAdminError);
		expect(error.code).toBe('HTTP_502');
		expect(error.status).toBe(502);
		expect(error.requestId).toBe('req-3');
		expect(error.details).toBe('<html>Bad gateway</html>');
	});

	it('leaves a network failure as it was', async () => {
		const { admin } = clientWith(() => {
			throw new TypeError('fetch failed');
		});

		await expect(admin.store.get()).rejects.toThrow(TypeError);
	});
});
