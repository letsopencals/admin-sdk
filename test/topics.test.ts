import { describe, expect, expectTypeOf, it } from 'vitest';
import {
	CONNECTION_REVOKED_REASONS,
	type ConnectionRevokedReason,
	isKnownConnectionRevokedReason,
	type KnownConnectionRevokedReason,
	type WebhookPayload,
} from '../src/index.js';

describe('app/connection_revoked reasons', () => {
	it('lists the reasons the backend sends', () => {
		expect([...CONNECTION_REVOKED_REASONS].sort()).toEqual(
			['disconnected', 'member_ended', 'member_suspended', 'personal_access_off', 'role_changed', 'uninstalled', 'user_deleted'].sort(),
		);
		expect(isKnownConnectionRevokedReason('migration_rollback')).toBe(false);
		expectTypeOf<'member_ended'>().toMatchTypeOf<KnownConnectionRevokedReason>();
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
