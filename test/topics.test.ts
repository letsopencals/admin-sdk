import { describe, expect, expectTypeOf, it } from 'vitest';
import {
	CONNECTION_REVOKED_REASONS,
	type ConnectionRevokedReason,
	isKnownConnectionRevokedReason,
	type KnownConnectionRevokedReason,
	type WebhookPayload,
} from '../src/index.js';

describe('app/connection_revoked reasons', () => {
	it('knows migration_rollback', () => {
		expect(CONNECTION_REVOKED_REASONS).toContain('migration_rollback');
		expect(isKnownConnectionRevokedReason('migration_rollback')).toBe(true);
		expectTypeOf<'migration_rollback'>().toMatchTypeOf<KnownConnectionRevokedReason>();
	});

	it('accepts a reason added after this release, and tells it apart from the known ones', () => {
		const data: WebhookPayload<'app/connection_revoked'>['data'] = {
			connectionId: 'c',
			userId: 'u',
			connectionVersion: 1,
			reason: 'some_future_reason',
		};

		expectTypeOf<string>().toMatchTypeOf<ConnectionRevokedReason>();
		expect(isKnownConnectionRevokedReason(data.reason)).toBe(false);
		expect(isKnownConnectionRevokedReason('member_ended')).toBe(true);
	});
});
