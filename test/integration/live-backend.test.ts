import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createAdminClient, OpencalsAdminError, paginate, paginatePages } from '../../src/index.js';

/*
 * Calls a running backend. Set both variables to run it, e.g.
 *   OPENCALS_ADMIN_TEST_URL=http://localhost:3000/admin/2027-01 OPENCALS_ADMIN_TEST_TOKEN=oca_… npm run test:integration
 * The token needs appointments.view on a store that has appointments.
 */
const baseUrl = process.env.OPENCALS_ADMIN_TEST_URL;
const token = process.env.OPENCALS_ADMIN_TEST_TOKEN;

describe.skipIf(!baseUrl || !token)('against a live backend', () => {
	// Created lazily: the describe body runs even when the suite is skipped.
	const client = () => createAdminClient({ token: token as string, baseUrl });

	it('paginate walks every appointment of a day, five per page', async () => {
		const admin = client();
		const { data: newest } = await admin.appointments.list({ query: { limit: 1 } });
		expect(newest.data.length).toBeGreaterThan(0);
		const day = newest.data[0].startsAt.slice(0, 10);

		// The whole day in one page, as the reference.
		const { data: reference } = await admin.appointments.list({ query: { date: day, limit: 250 } });
		expect(reference.pageInfo.hasNextPage).toBe(false);
		const expected = reference.data.map((appointment) => appointment.id);

		const pages: number[] = [];
		const ids: string[] = [];

		for await (const page of paginatePages(admin.appointments.list, { date: day, limit: 5 })) {
			pages.push(page.data.length);
			ids.push(...page.data.map((appointment) => appointment.id));
		}

		console.info(`day ${day}: ${expected.length} appointments over ${pages.length} pages`);
		expect(ids).toHaveLength(expected.length);
		expect(new Set(ids).size).toBe(ids.length);
		expect([...ids].sort()).toEqual([...expected].sort());
		expect(pages.length).toBe(Math.max(1, Math.ceil(expected.length / 5)));

		let viaItems = 0;
		for await (const appointment of paginate(admin.appointments.list, { date: day, limit: 5 })) {
			expect(typeof appointment.groupKey).toBe('string');
			viaItems++;
		}
		expect(viaItems).toBe(expected.length);
	});

	it('throws OpencalsAdminError with the code on a 404', async () => {
		const admin = client();
		const error = await admin.appointments.get({ path: { id: randomUUID() } }).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(OpencalsAdminError);
		expect(error).toMatchObject({ code: 'APPOINTMENT_NOT_FOUND', status: 404 });
		expect((error as OpencalsAdminError).requestId).toMatch(/\S/);
	});

	it('throws OpencalsAdminError with the code on a 400', async () => {
		const admin = client();
		const error = await admin.appointments
			.list({ query: { groupKey: '0'.repeat(32) } })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(OpencalsAdminError);
		expect(error).toMatchObject({ code: 'GROUP_KEY_NEEDS_DATE', status: 400 });
	});
});
