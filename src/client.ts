import { type Client, createClient, createConfig } from './generated/client/index.js';
import {
	AddOnService,
	AppointmentService,
	AvailabilityService,
	CheckoutQuestionService,
	CollectionService,
	ConnectionService,
	CustomerService,
	DiscountService,
	PricingRuleService,
	FeedbackQuestionService,
	InstallationService,
	LocationService,
	MetafieldService,
	OrderService,
	PoolService,
	ProductImageService,
	ProductService,
	ScheduleService,
	StaffMemberImageService,
	StaffMemberService,
	StoreService,
	TeamService,
	WebhookSubscriptionService,
} from './generated/sdk.gen.js';
import { OpencalsAdminError } from './errors.js';

/** The API version this SDK release is generated from. Every path is under `/admin/<version>`. */
export const ADMIN_API_VERSION = '2027-01';

export const DEFAULT_BASE_URL = `https://api.opencals.com/admin/${ADMIN_API_VERSION}`;

export interface AdminClientOptions {
	/** An app token (`oca_…`): a store token or a member's personal token. Sent as `Authorization: Bearer`. */
	token: string;
	/** Defaults to production, `https://api.opencals.com/admin/2027-01`. Point it at another host for tests. */
	baseUrl?: string;
	/** A `fetch` to use instead of `globalThis.fetch` (a proxy agent, a test double). */
	fetch?: typeof globalThis.fetch;
	/** Extra headers sent with every request. */
	headers?: Record<string, string>;
}

/**
 * A generated service's static methods with the client filled in. Each method stands alone, so it can be passed on
 * its own: `paginate(admin.appointments.list)`.
 */
export type Bound<S> = { readonly [K in Exclude<keyof S, 'prototype'>]: BoundMethod<S[K]> };

/** A call's options without `throwOnError`: a bound method always throws on a non-2xx. */
type WithoutThrowOption<T> = T extends object ? Omit<T, 'throwOnError'> : T;

/**
 * A generated method with `throwOnError` fixed to true: its options can't turn throwing off, and it resolves to
 * `{ data, request, response }` with `data` never undefined.
 */
export type BoundMethod<M> = M extends (...args: infer P) => infer R
	? (...args: { [I in keyof P]: WithoutThrowOption<P[I]> }) => Promise<Extract<Awaited<R>, { request: Request; response: Response }>>
	: M;

/** One service per API tag, all bound to the same configured client. */
export interface AdminClient {
	/** The underlying hey-api client, for interceptors or calls the services don't cover. */
	readonly client: Client;
	readonly store: Bound<typeof StoreService>;
	readonly webhookSubscriptions: Bound<typeof WebhookSubscriptionService>;
	readonly connection: Bound<typeof ConnectionService>;
	readonly installation: Bound<typeof InstallationService>;
	readonly appointments: Bound<typeof AppointmentService>;
	readonly customers: Bound<typeof CustomerService>;
	readonly orders: Bound<typeof OrderService>;
	readonly products: Bound<typeof ProductService>;
	readonly productImages: Bound<typeof ProductImageService>;
	readonly collections: Bound<typeof CollectionService>;
	readonly pools: Bound<typeof PoolService>;
	readonly addOns: Bound<typeof AddOnService>;
	readonly staffMembers: Bound<typeof StaffMemberService>;
	readonly staffMemberImages: Bound<typeof StaffMemberImageService>;
	readonly locations: Bound<typeof LocationService>;
	readonly team: Bound<typeof TeamService>;
	readonly schedules: Bound<typeof ScheduleService>;
	readonly availability: Bound<typeof AvailabilityService>;
	readonly discounts: Bound<typeof DiscountService>;
	readonly pricingRules: Bound<typeof PricingRuleService>;
	readonly checkoutQuestions: Bound<typeof CheckoutQuestionService>;
	readonly feedbackQuestions: Bound<typeof FeedbackQuestionService>;
	readonly metafields: Bound<typeof MetafieldService>;
}

/**
 * A client for one app token. Every call resolves to `{ data, request, response }` on a 2xx and throws an
 * `OpencalsAdminError` on any other status. The version is in the path, so no `X-Api-Version` header is sent.
 */
export function createAdminClient(options: AdminClientOptions): AdminClient {
	if (!options.token) {
		throw new TypeError('createAdminClient: `token` is required');
	}

	const client = createClient(
		createConfig({
			baseUrl: stripTrailingSlash(options.baseUrl ?? DEFAULT_BASE_URL),
			auth: options.token,
			fetch: options.fetch,
			headers: options.headers,
			throwOnError: true,
		}),
	);

	client.interceptors.error.use((error, response) => toAdminError(error, response));

	const bind = <S extends object>(service: S): Bound<S> => bindService(service, client);

	return {
		client,
		store: bind(StoreService),
		webhookSubscriptions: bind(WebhookSubscriptionService),
		connection: bind(ConnectionService),
		installation: bind(InstallationService),
		appointments: bind(AppointmentService),
		customers: bind(CustomerService),
		orders: bind(OrderService),
		products: bind(ProductService),
		productImages: bind(ProductImageService),
		collections: bind(CollectionService),
		pools: bind(PoolService),
		addOns: bind(AddOnService),
		staffMembers: bind(StaffMemberService),
		staffMemberImages: bind(StaffMemberImageService),
		locations: bind(LocationService),
		team: bind(TeamService),
		schedules: bind(ScheduleService),
		availability: bind(AvailabilityService),
		discounts: bind(DiscountService),
		pricingRules: bind(PricingRuleService),
		checkoutQuestions: bind(CheckoutQuestionService),
		feedbackQuestions: bind(FeedbackQuestionService),
		metafields: bind(MetafieldService),
	};
}

/**
 * Wraps each static method of a generated service so it sends through `client`. A `client` passed in a call's
 * options still wins, as with the generated methods.
 */
function bindService<S extends object>(service: S, client: Client): Bound<S> {
	const bound: Record<string, unknown> = {};

	for (const name of Object.getOwnPropertyNames(service)) {
		const method = (service as Record<string, unknown>)[name];

		if (typeof method === 'function') {
			// throwOnError is forced: a non-2xx always becomes an OpencalsAdminError, whatever the call passes.
			bound[name] = (options?: { client?: Client }) =>
				method.call(service, { ...options, client: options?.client ?? client, throwOnError: true });
		}
	}

	return bound as Bound<S>;
}

/**
 * The client throws the parsed body of a non-2xx response; that becomes an `OpencalsAdminError`. Anything else (a
 * network failure, a 2xx whose body isn't JSON) is rethrown as it was.
 */
function toAdminError(error: unknown, response: Response | undefined): unknown {
	if (!response || response.ok || error instanceof OpencalsAdminError) {
		return error;
	}

	return OpencalsAdminError.fromResponse(response, error);
}

function stripTrailingSlash(url: string): string {
	return url.endsWith('/') ? url.slice(0, -1) : url;
}
