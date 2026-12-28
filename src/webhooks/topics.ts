import type { Appointment, Customer, Discount, Location, Order, PricingRule, Product, StaffMember } from '../generated/types.gen.js';

/*
 * Webhook topics and payloads, kept by hand. The OpenAPI spec describes requests and responses only: topics are a
 * free string on a subscription and the delivered body has no schema, so there is nothing to generate them from.
 * Update this file with each API version; `npm run sync-spec` compares it with the backend's topic list.
 */

/** Topics an app can subscribe to with `POST /webhook-subscriptions`. */
export const SUBSCRIBABLE_TOPICS = [
	'appointments/created',
	'appointments/confirmed',
	'appointments/rescheduled',
	'appointments/updated',
	'appointments/cancelled',
	'appointments/completed',
	'appointments/released',
	'appointments/feedback_submitted',
	'customers/created',
	'customers/updated',
	'customers/deleted',
	'orders/created',
	'orders/paid',
	'orders/refunded',
	'orders/cancelled',
	'products/created',
	'products/updated',
	'products/deleted',
	'staff_members/created',
	'staff_members/updated',
	'staff_members/deleted',
	'locations/created',
	'locations/updated',
	'locations/deleted',
	'discounts/created',
	'discounts/updated',
	'discounts/deleted',
	'pricing_rules/created',
	'pricing_rules/updated',
	'pricing_rules/deleted',
	'app/scopes_updated',
	'app/uninstalled',
	'app/connection_revoked',
] as const;

/**
 * Compliance topics. They go to the app's compliance URL (set by its organization), never to subscriptions, and
 * can't be subscribed to. They are signed like every other webhook.
 */
export const COMPLIANCE_TOPICS = ['shop/redact', 'customers/redact'] as const;

/** A test delivery the app's organization sends from the app's page to one subscription. */
export const TEST_TOPICS = ['test/ping'] as const;

export const WEBHOOK_TOPICS = [...SUBSCRIBABLE_TOPICS, ...COMPLIANCE_TOPICS, ...TEST_TOPICS] as const;

export type SubscribableTopic = (typeof SUBSCRIBABLE_TOPICS)[number];
export type ComplianceTopic = (typeof COMPLIANCE_TOPICS)[number];
export type WebhookTopic = (typeof WEBHOOK_TOPICS)[number];

/**
 * Why a member's connection ended, as known to this SDK release. `role_changed` covers any narrowing of access;
 * treat it like `member_ended`.
 */
export const CONNECTION_REVOKED_REASONS = [
	'disconnected',
	'member_ended',
	'member_suspended',
	'role_changed',
	'personal_access_off',
	'uninstalled',
	'user_deleted',
] as const;

export type KnownConnectionRevokedReason = (typeof CONNECTION_REVOKED_REASONS)[number];

/**
 * A known reason, or one added to the API after this release. Treat an unknown reason like `member_ended`: the
 * connection is gone either way.
 */
export type ConnectionRevokedReason = KnownConnectionRevokedReason | (string & {});

export function isKnownConnectionRevokedReason(value: unknown): value is KnownConnectionRevokedReason {
	return typeof value === 'string' && (CONNECTION_REVOKED_REASONS as readonly string[]).includes(value);
}

/**
 * A resource the app can no longer see (deleted, or out of its access scope): only its id. Every resource topic can
 * carry this instead of the full resource.
 */
export interface GoneResource {
	id: string;
}

/** `appointments/*` `changes`, as an app sees them. */
export interface AppointmentChanges {
	/** Fields that changed, by their resource names (`startsAt`, `staffMember`, …). */
	fields?: string[];
	/** The values before the change (only with `fields`, and only when the receiver could see the booking before). */
	previous?: {
		startsAt: string | null;
		endsAt: string | null;
		staffMember: { id: string } | null;
		location: { id: string } | null;
		status: string | null;
		numberOfAttendees: number | null;
		/** The group slot the booking was in; missing on events recorded before group keys existed. */
		groupKey?: string;
	};
	status?: string;
	wasScheduled?: boolean;
	reason?: string;
	viaOrderEdit?: boolean;
}

type ResourceChanges = Record<string, unknown> | null;

interface TopicShapes {
	appointment: { data: Appointment | GoneResource; changes: AppointmentChanges | null };
	customer: { data: Customer | GoneResource; changes: ResourceChanges };
	order: { data: Order | GoneResource; changes: ResourceChanges };
	product: { data: Product | GoneResource; changes: ResourceChanges };
	staffMember: { data: StaffMember | GoneResource; changes: ResourceChanges };
	location: { data: Location | GoneResource; changes: ResourceChanges };
	discount: { data: Discount | GoneResource; changes: ResourceChanges };
	pricingRule: { data: PricingRule | GoneResource; changes: ResourceChanges };
}

type Shape<K extends keyof TopicShapes> = TopicShapes[K];

/** `data` and `changes` of each topic. */
export interface WebhookTopicMap {
	'appointments/created': Shape<'appointment'>;
	'appointments/confirmed': Shape<'appointment'>;
	'appointments/rescheduled': Shape<'appointment'>;
	'appointments/updated': Shape<'appointment'>;
	'appointments/cancelled': Shape<'appointment'>;
	'appointments/completed': Shape<'appointment'>;
	'appointments/released': Shape<'appointment'>;
	'appointments/feedback_submitted': Shape<'appointment'>;
	'customers/created': Shape<'customer'>;
	'customers/updated': Shape<'customer'>;
	'customers/deleted': Shape<'customer'>;
	'orders/created': Shape<'order'>;
	'orders/paid': Shape<'order'>;
	'orders/refunded': Shape<'order'>;
	'orders/cancelled': Shape<'order'>;
	'products/created': Shape<'product'>;
	'products/updated': Shape<'product'>;
	'products/deleted': Shape<'product'>;
	'staff_members/created': Shape<'staffMember'>;
	'staff_members/updated': Shape<'staffMember'>;
	'staff_members/deleted': Shape<'staffMember'>;
	'locations/created': Shape<'location'>;
	'locations/updated': Shape<'location'>;
	'locations/deleted': Shape<'location'>;
	'discounts/created': Shape<'discount'>;
	'discounts/updated': Shape<'discount'>;
	'discounts/deleted': Shape<'discount'>;
	'pricing_rules/created': Shape<'pricingRule'>;
	'pricing_rules/updated': Shape<'pricingRule'>;
	'pricing_rules/deleted': Shape<'pricingRule'>;
	/** The installation now: ids, the store's domain and the granted keys. */
	'app/scopes_updated': {
		data: {
			id: string;
			appId: string;
			appHandle: string | null;
			store: { id: string; domain: string | null };
			grantedKeys: string[];
			updatedAt: string;
		};
		changes: { addedKeys: string[] };
	};
	'app/uninstalled': {
		data: { id: string; appId: string };
		changes: { subscriptionIds: string[] };
	};
	/** A member's connection ended. Ignore a `connectionVersion` older than one you already stored. */
	'app/connection_revoked': {
		data: { connectionId: string; userId: string; connectionVersion: number; reason: ConnectionRevokedReason };
		changes: null;
	};
	/** The store's data was erased for the app, 48 hours after an uninstall. `actor` is always the system. */
	'shop/redact': {
		data: { store: { id: string }; installation: { id: string } };
		changes: null;
	};
	/** A customer's personal data was erased. `actor` is always the system. */
	'customers/redact': {
		data: { customer: { id: string }; store: { id: string } };
		changes: null;
	};
	'test/ping': {
		data: { id: string; appId: string };
		changes: null;
	};
}

/**
 * The JSON body of a delivery. `id` is the event id (also `X-Opencals-Event-Id`): deliveries are at least once, so
 * drop an id you already handled.
 */
export interface WebhookPayload<T extends WebhookTopic = WebhookTopic> {
	id: string;
	topic: T;
	storeId: string;
	createdAt: string;
	/** Who caused the event. */
	actor: { type: 'user' | 'admin' | 'customer' | 'system' | 'app'; id: string | null };
	changes: WebhookTopicMap[T]['changes'];
	data: WebhookTopicMap[T]['data'];
}

/** A payload of any topic, narrowed by `topic` in a `switch`. */
export type AnyWebhookPayload = { [T in WebhookTopic]: WebhookPayload<T> }[WebhookTopic];

export function isWebhookTopic(value: unknown): value is WebhookTopic {
	return typeof value === 'string' && (WEBHOOK_TOPICS as readonly string[]).includes(value);
}
