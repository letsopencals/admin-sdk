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

/** One service per API tag, all bound to the same configured client. */
export interface AdminClient {
	/** The underlying hey-api client, for interceptors or calls the services don't cover. */
	readonly client: Client;
	readonly store: StoreService;
	readonly webhookSubscriptions: WebhookSubscriptionService;
	readonly connection: ConnectionService;
	readonly installation: InstallationService;
	readonly appointments: AppointmentService;
	readonly customers: CustomerService;
	readonly orders: OrderService;
	readonly products: ProductService;
	readonly productImages: ProductImageService;
	readonly collections: CollectionService;
	readonly pools: PoolService;
	readonly addOns: AddOnService;
	readonly staffMembers: StaffMemberService;
	readonly staffMemberImages: StaffMemberImageService;
	readonly locations: LocationService;
	readonly team: TeamService;
	readonly schedules: ScheduleService;
	readonly availability: AvailabilityService;
	readonly discounts: DiscountService;
	readonly checkoutQuestions: CheckoutQuestionService;
	readonly feedbackQuestions: FeedbackQuestionService;
	readonly metafields: MetafieldService;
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

	// A key per client keeps the generated classes' shared registry from mixing clients up.
	const key = `opencals-admin-${++clientCount}`;
	const args = { client, key };

	return {
		client,
		store: bound(new StoreService(args)),
		webhookSubscriptions: bound(new WebhookSubscriptionService(args)),
		connection: bound(new ConnectionService(args)),
		installation: bound(new InstallationService(args)),
		appointments: bound(new AppointmentService(args)),
		customers: bound(new CustomerService(args)),
		orders: bound(new OrderService(args)),
		products: bound(new ProductService(args)),
		productImages: bound(new ProductImageService(args)),
		collections: bound(new CollectionService(args)),
		pools: bound(new PoolService(args)),
		addOns: bound(new AddOnService(args)),
		staffMembers: bound(new StaffMemberService(args)),
		staffMemberImages: bound(new StaffMemberImageService(args)),
		locations: bound(new LocationService(args)),
		team: bound(new TeamService(args)),
		schedules: bound(new ScheduleService(args)),
		availability: bound(new AvailabilityService(args)),
		discounts: bound(new DiscountService(args)),
		checkoutQuestions: bound(new CheckoutQuestionService(args)),
		feedbackQuestions: bound(new FeedbackQuestionService(args)),
		metafields: bound(new MetafieldService(args)),
	};
}

let clientCount = 0;

/**
 * Binds every method to its service, so a method can be passed on its own: `paginate(admin.appointments.list)`.
 * The generated methods read `this.client`.
 */
function bound<T extends object>(service: T): T {
	const target = service as Record<string, unknown>;

	for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(service))) {
		const value = target[name];

		if (name !== 'constructor' && typeof value === 'function') {
			target[name] = value.bind(service);
		}
	}

	return service;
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
