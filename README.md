# @opencals/admin-sdk

A type-safe client for the [Opencals](https://opencals.com) Admin API, for apps installed on an Opencals store. It is a client generated from the API's OpenAPI spec, plus a small hand-written layer: one error type, cursor pagination and webhook verification.

- Node 20 or later, ESM only. No framework dependency, no runtime dependencies.
- Version `0.1.x` tracks Admin API version **`2027-01`** (see [Versioning](#versioning)).

## Install

```bash
npm install @opencals/admin-sdk
```

## Create a client

```ts
import { createAdminClient } from '@opencals/admin-sdk';

const admin = createAdminClient({
	token: process.env.OPENCALS_TOKEN!, // an app token, oca_…
	// baseUrl: 'https://api.opencals.com/admin/2027-01', // the default
	// fetch: myFetch,                                    // optional, defaults to globalThis.fetch
});

const { data: store } = await admin.store.get();
const { data: appointment } = await admin.appointments.get({ path: { id: appointmentId } });
```

The token can be a store token or a member's personal token (see the [Admin API docs](https://opencals.com/docs/admin-api/overview); getting one through [OAuth](https://opencals.com/docs/admin-api/oauth) is up to your app). It's sent as `Authorization: Bearer`. The API version is part of the path, so no version header is sent.

There's one service per API tag, and every service shares the same client: `store`, `appointments`, `customers`, `orders`, `products`, `productImages`, `collections`, `pools`, `addOns`, `staffMembers`, `staffMemberImages`, `locations`, `team`, `schedules`, `availability`, `discounts`, `pricingRules`, `checkoutQuestions`, `feedbackQuestions`, `metafields`, `webhookSubscriptions`, `connection` and `installation`. Every request, response and resource type is exported too (`Appointment`, `AppointmentsListData`, …).

`admin.client` is the underlying [hey-api](https://heyapi.dev) fetch client. Use it to add interceptors or to make a call the services don't cover.

## Pagination

Lists answer `{ data, pageInfo: { nextCursor, hasNextPage } }`. `paginate` follows `nextCursor` and sends the same filters on every page:

```ts
import { paginate } from '@opencals/admin-sdk';

for await (const appointment of paginate(admin.appointments.list, { date: '2027-01-10', limit: 100 })) {
	console.log(appointment.id, appointment.startsAt, appointment.groupKey);
}
```

- Pass the service method itself (`admin.appointments.list`). The query is typed from it.
- For lists under a record, pass the path as a third argument: `paginate(admin.metafields.listOfAppointment, { limit: 50 }, { path: { id } })`.
- `paginatePages` yields whole pages. Keep `page.pageInfo.nextCursor` from one and pass it back as `cursor` to resume later.
- Each page counts against the rate limit (an installation's bucket holds 40 and drains by 2 a second). A `429` is thrown as an `OpencalsAdminError` with `code: 'RATE_LIMITED'` and `retryAfter` in seconds.

## Errors

Every response with a status other than 2xx throws an `OpencalsAdminError`. A call never resolves with `data: undefined`.

```ts
import { OpencalsAdminError } from '@opencals/admin-sdk';

try {
	await admin.appointments.get({ path: { id } });
} catch (error) {
	if (error instanceof OpencalsAdminError) {
		error.status;    // 404
		error.code;      // 'APPOINTMENT_NOT_FOUND', stable: branch on this
		error.message;   // for people, may change
		error.details;   // null, or more (VALIDATION_FAILED: [{ field, issue }])
		error.requestId; // the X-Request-Id, quote it when asking for help
		error.retryAfter; // seconds, on 429 RATE_LIMITED; otherwise null
	}
	throw error;
}
```

When a body isn't the API's error envelope (a proxy's error page, for example), the error still is an `OpencalsAdminError`. Its code is `HTTP_<status>` and the raw body is in `details`. Network failures are rethrown unchanged.

## Webhooks

Deliveries are signed with your app's signing secret. `X-Opencals-Hmac-Sha256` is the base64 HMAC-SHA256 of the **raw body bytes**. While the secret is being rotated, `X-Opencals-Hmac-Sha256-Previous` carries the same signature under the replaced secret, for 24 hours. `verifyWebhook` accepts either header with any secret you pass, so you can deploy the new secret without dropping deliveries. It compares in constant time and returns `false` for a missing, malformed or wrong signature, odd headers, or a body that was already parsed. It throws (a `TypeError`) only when no usable secret was passed: empty strings and non-strings, such as an unset environment variable, are ignored.

Verify the bytes exactly as they arrived. A body that was parsed and serialized again won't match. In Express, use `express.raw` on the webhook route:

```ts
import express from 'express';
import { parseWebhook, verifyWebhook, WebhookVerificationError } from '@opencals/admin-sdk';

const app = express();
// Fail at startup, not on the first delivery, when the secret isn't configured.
const secret = process.env.OPENCALS_WEBHOOK_SECRET;
if (!secret) throw new Error('OPENCALS_WEBHOOK_SECRET is not set');
const secrets = [secret]; // add the old one here while rotating

app.post('/webhooks/opencals', express.raw({ type: 'application/json' }), (req, res) => {
	let payload;
	try {
		payload = parseWebhook(req.body, req.headers, secrets); // req.body is a Buffer here
	} catch (error) {
		if (error instanceof WebhookVerificationError) return res.sendStatus(401);
		throw error;
	}

	switch (payload.topic) {
		case 'appointments/rescheduled':
			// payload.data: Appointment, or { id } when the app can't see it any more
			// payload.changes?.previous?.groupKey: the group slot it moved out of
			break;
		case 'app/connection_revoked':
			// payload.data: { connectionId, userId, connectionVersion, reason }
			break;
	}

	res.sendStatus(200);
});
```

With the Fetch API (Next.js route handlers, Hono, Workers on Node), call `verifyWebhook(await request.text(), request.headers, secrets)`.

- The signature covers the body only. `X-Opencals-Triggered-At` isn't signed, and it stays the same when a delivery is retried, so don't reject old timestamps. Delivery is at least once: drop repeats by `X-Opencals-Event-Id` (the same as `payload.id`).
- Other headers: `X-Opencals-Topic`, `X-Opencals-Store-Id`, `X-Opencals-Api-Version`, `X-Opencals-Delivery-Id`, and on members' subscriptions and `app/connection_revoked`, `X-Opencals-Connection-Id` and `X-Opencals-User-Id`.
- The body is `{ id, topic, storeId, createdAt, actor: { type, id }, changes, data }`, typed as `WebhookPayload<Topic>`. On resource topics, `data` is the resource as the matching `GET` returns it, or `{ id }` alone when the app can no longer see it (deleted, or outside its access).

### Topics

`WebhookTopic` is the union of all of them. `SUBSCRIBABLE_TOPICS`, `COMPLIANCE_TOPICS` and `WEBHOOK_TOPICS` are the same lists as arrays.

| Group | Topics |
|---|---|
| Appointments | `appointments/created`, `confirmed`, `rescheduled`, `updated`, `cancelled`, `completed`, `released`, `feedback_submitted` |
| Customers | `customers/created`, `updated`, `deleted` |
| Orders | `orders/created`, `paid`, `refunded`, `cancelled` |
| Products | `products/created`, `updated`, `deleted` |
| Staff members | `staff_members/created`, `updated`, `deleted` |
| Locations | `locations/created`, `updated`, `deleted` |
| Discounts | `discounts/created`, `updated`, `deleted` |
| Pricing rules | `pricing_rules/created`, `updated`, `deleted` |
| App | `app/scopes_updated`, `app/uninstalled`, `app/connection_revoked` |
| Compliance (sent to the app's compliance URL, not subscribable) | `shop/redact`, `customers/redact` |
| Test (sent from the app's page) | `test/ping` |

`app/connection_revoked` is the one `app/*` topic a personal token may subscribe to. Its `data` is `{ connectionId, userId, connectionVersion, reason }`. `reason` is one of `disconnected`, `member_ended`, `member_suspended`, `role_changed`, `personal_access_off`, `uninstalled` or `user_deleted`. Treat `role_changed` like `member_ended`. The type also accepts any other string, since the API may add reasons: treat an unknown reason like `member_ended` (`isKnownConnectionRevokedReason` tells them apart). Ignore a `connectionVersion` older than one you already stored.

The API's OpenAPI description covers requests and responses, not webhook topics or payloads, so these types are maintained by hand in `src/webhooks`.

## Versioning

- `0.1.x` is generated from Admin API `2027-01` and calls `/admin/2027-01` (`ADMIN_API_VERSION`).
- A new API version gets a new minor release (`0.2.0` for the next one) until 1.0. Patch releases are fixes and additive spec changes within the same API version.
- A webhook subscription's `apiVersion` decides the shape of its payloads. Subscribe with the version this SDK tracks.

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Development

```bash
npm ci
npm run typecheck && npm test && npm run build
npm run generate          # regenerate src/generated from spec/ (committed)
npm run check:generated   # fails if src/generated differs from what spec/ generates
npm run check:tarball     # packs the package, checks its files and types, and installs it into an empty project
npm run scan:release      # looks for secrets and private references in the repository, its history and the tarball (needs gitleaks)
```

Generating needs Node 22.13 or later (the generator's requirement); the published package runs on Node 20. `src/generated` is generated by [`@hey-api/openapi-ts`](https://heyapi.dev) (pinned, see `openapi-ts.config.ts`) and committed; don't edit it by hand. `spec/` is a copy of the API's OpenAPI description, which Opencals maintainers update with `npm run sync-spec`.

Integration tests call a real store. They're skipped unless both variables are set, and the token needs `appointments.view` on a store with appointments:

```bash
OPENCALS_ADMIN_TEST_URL=https://api.opencals.com/admin/2027-01 OPENCALS_ADMIN_TEST_TOKEN=oca_… npm run test:integration
```

### Releasing

For maintainers. `"private": true` in `package.json` makes npm refuse to publish. It stays there until launch, and is removed in the commit that prepares the first release.

1. Update the version and `CHANGELOG.md`, and merge to `main`.
2. Run `npm run check:tarball` and `npm run scan:before-release`. The second scans the repository, its full history and the tarball, like `scan:release`, with extra terms: `RELEASE_SCAN_TERMS_FILE` names a file kept outside the repository, one term per line, and the script fails when it isn't set or holds no terms. Keep those terms out of CI, where the log would show which lines match. While the repository is private, CI scans without the history (`npm run scan:files`); once it is public, and always in the publish workflow, it scans the history too.
3. Start the **Publish to npm** workflow by hand. It repeats the checks and stages the tarball on npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers), without a token.
4. Approve the [staged version](https://docs.npmjs.com/staged-publishing) on npm with two-factor authentication. Only then can it be installed.
5. Create the GitHub release `v<version>` at the published commit.

The first version is published by hand with `npm publish`, since a trusted publisher can only be added to a package that exists. Allow that publisher `npm stage publish` only, and only from the `npm` environment. Create that environment in the repository settings on GitHub before the first run and limit its deployment branches to `main`. npm drops it if nothing is published through it within two days.

## License

[MIT](LICENSE)
