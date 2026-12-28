/** The cursor block of every list answer: `{ data: [...], pageInfo: { nextCursor, hasNextPage } }`. */
export interface PageInfo {
	nextCursor: string | null;
	hasNextPage: boolean;
}

export interface Page<TItem> {
	data: TItem[];
	pageInfo: PageInfo;
}

/** A list method of an `AdminClient` service, e.g. `admin.appointments.list`. */
export type ListMethod = (options: any) => Promise<{ data?: Page<unknown> | undefined }>;

type OptionsOf<F extends ListMethod> = NonNullable<Parameters<F>[0]>;

/** The method's query. A `cursor` in it is the page to start from; paginate sets it for every later page. */
export type ListQuery<F extends ListMethod> = OptionsOf<F> extends { query?: infer Q } ? NonNullable<Q> : never;

/** The method's other options (`path`, `headers`, …), for lists under a record such as metafields. */
export type ListExtraOptions<F extends ListMethod> = Omit<OptionsOf<F>, 'query'>;

/** The options argument: required when the method has required options (a `path`), optional otherwise. */
export type ListExtraArgs<F extends ListMethod> = {} extends ListExtraOptions<F>
	? [options?: ListExtraOptions<F>]
	: [options: ListExtraOptions<F>];

export type ListItem<F extends ListMethod> =
	NonNullable<Awaited<ReturnType<F>>['data']> extends Page<infer T> ? T : never;

/**
 * Every item of a list, page by page. Each page is fetched with the same filters and the previous page's
 * `pageInfo.nextCursor` as `?cursor=`, until a page says there is no next one.
 *
 * ```ts
 * for await (const appointment of paginate(admin.appointments.list, { limit: 100, status: ['scheduled'] })) {
 *   console.log(appointment.id);
 * }
 * ```
 *
 * Errors (an `OpencalsAdminError`, e.g. `429 RATE_LIMITED`) are thrown from the loop; items already yielded stay
 * yielded. Pass `cursor` in `query` to resume from a page you stopped at.
 */
export async function* paginate<F extends ListMethod>(
	fn: F,
	query?: ListQuery<F>,
	...[options]: ListExtraArgs<F>
): AsyncGenerator<ListItem<F>, void, undefined> {
	for await (const page of paginatePages(fn, query, ...([options] as ListExtraArgs<F>))) {
		yield* page.data;
	}
}

/** The same walk as `paginate`, one page at a time (to keep `pageInfo.nextCursor` for resuming later). */
export async function* paginatePages<F extends ListMethod>(
	fn: F,
	query?: ListQuery<F>,
	...[options]: ListExtraArgs<F>
): AsyncGenerator<Page<ListItem<F>>, void, undefined> {
	const base = (query ?? {}) as Record<string, unknown>;
	let cursor = typeof base.cursor === 'string' ? base.cursor : undefined;
	const seen = new Set<string>();

	while (true) {
		const result = await fn({ ...options, query: { ...base, cursor } });
		const page = result.data as Page<ListItem<F>> | undefined;

		if (!page || !Array.isArray(page.data)) {
			throw new Error('paginate: the call did not answer a page ({ data, pageInfo })');
		}

		yield page;

		const next = page.pageInfo?.nextCursor;

		if (!page.pageInfo?.hasNextPage || !next) {
			return;
		}

		// A cursor that comes back twice would loop forever; stop loudly instead.
		if (seen.has(next)) {
			throw new Error('paginate: the API returned a cursor it had already returned');
		}

		seen.add(next);
		cursor = next;
	}
}
