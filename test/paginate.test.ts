import { describe, expect, expectTypeOf, it } from 'vitest';
import { type Appointment, createAdminClient, paginate, paginatePages } from '../src/index.js';

/** A fake list endpoint over `total` items, paged by `limit` with an opaque cursor. */
function fakeApi(total: number) {
	const urls: URL[] = [];
	const items = Array.from({ length: total }, (_, i) => ({ id: `apt-${i + 1}` }));
	const admin = createAdminClient({
		token: 'oca_test',
		baseUrl: 'https://api.test/admin/2027-01',
		fetch: async (input, init) => {
			const url = new URL(new Request(input, init).url);
			urls.push(url);
			const limit = Number(url.searchParams.get('limit') ?? 50);
			const start = url.searchParams.has('cursor') ? Number(atob(url.searchParams.get('cursor')!)) : 0;
			const data = items.slice(start, start + limit);
			const hasNextPage = start + limit < total;

			return new Response(
				JSON.stringify({ data, pageInfo: { nextCursor: hasNextPage ? btoa(String(start + limit)) : null, hasNextPage } }),
				{ status: 200, headers: { 'Content-Type': 'application/json' } },
			);
		},
	});

	return { admin, urls };
}

const collect = async <T>(iterable: AsyncIterable<T>) => {
	const out: T[] = [];
	for await (const item of iterable) out.push(item);

	return out;
};

describe('paginate', () => {
	it('walks every page with the same filters and the previous cursor', async () => {
		const { admin, urls } = fakeApi(12);

		const items = await collect(paginate(admin.appointments.list, { limit: 5, status: ['scheduled'] }));

		expectTypeOf(items).toEqualTypeOf<Appointment[]>();
		expect(items.map((item) => item.id)).toEqual(Array.from({ length: 12 }, (_, i) => `apt-${i + 1}`));
		expect(urls).toHaveLength(3);
		expect(urls[0].searchParams.has('cursor')).toBe(false);
		expect(urls[1].searchParams.get('cursor')).toBe(btoa('5'));
		expect(urls[2].searchParams.get('cursor')).toBe(btoa('10'));
		for (const url of urls) {
			expect(url.searchParams.get('limit')).toBe('5');
			expect(url.searchParams.getAll('status')).toEqual(['scheduled']);
		}
	});

	it('makes one call for an empty list', async () => {
		const { admin, urls } = fakeApi(0);

		expect(await collect(paginate(admin.appointments.list))).toEqual([]);
		expect(urls).toHaveLength(1);
	});

	it('stops early when the loop breaks', async () => {
		const { admin, urls } = fakeApi(100);
		let seen = 0;

		for await (const _ of paginate(admin.appointments.list, { limit: 10 })) {
			if (++seen === 3) break;
		}

		expect(urls).toHaveLength(1);
	});

	it('resumes from a cursor', async () => {
		const { admin } = fakeApi(12);

		const items = await collect(paginate(admin.appointments.list, { limit: 5, cursor: btoa('10') }));

		expect(items.map((item) => item.id)).toEqual(['apt-11', 'apt-12']);
	});

	it('yields whole pages with paginatePages', async () => {
		const { admin } = fakeApi(7);

		const pages = await collect(paginatePages(admin.appointments.list, { limit: 5 }));

		expect(pages.map((page) => page.data.length)).toEqual([5, 2]);
		expect(pages[1].pageInfo).toEqual({ nextCursor: null, hasNextPage: false });
	});

	it('passes path options for lists under a record', async () => {
		const { admin, urls } = fakeApi(3);

		await collect(paginate(admin.metafields.listOfAppointment, { limit: 2 }, { path: { id: 'apt-1' } }));

		expect(urls[0].pathname).toBe('/admin/2027-01/appointments/apt-1/metafields');
	});

	it('requires the path for lists under a record, and only there', () => {
		const { admin } = fakeApi(0);

		// @ts-expect-error a metafield list needs the record's path
		void paginate(admin.metafields.listOfAppointment, { limit: 2 });
		void paginate(admin.metafields.listOfAppointment, { limit: 2 }, { path: { id: 'apt-1' } });
		void paginate(admin.appointments.list);
		void paginate(admin.appointments.list, { limit: 2 });
	});

	it('throws instead of looping on a repeated cursor', async () => {
		const admin = createAdminClient({
			token: 'oca_test',
			baseUrl: 'https://api.test/admin/2027-01',
			fetch: async () =>
				new Response(JSON.stringify({ data: [{ id: 'x' }], pageInfo: { nextCursor: 'same', hasNextPage: true } }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				}),
		});

		await expect(collect(paginate(admin.appointments.list))).rejects.toThrow(/cursor/);
	});
});
