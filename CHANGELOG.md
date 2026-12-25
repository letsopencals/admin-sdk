# Changelog

## 0.1.0

First release, for Admin API version `2027-01`.

- `createAdminClient`: a typed client with one service per API resource, generated from the API's OpenAPI description. Every request and response type is exported.
- `OpencalsAdminError`: thrown for every response other than 2xx, with the API's error code, details and request id.
- `paginate` and `paginatePages`: follow a list's cursor.
- `verifyWebhook` and `parseWebhook`: check a delivery's signature, also while the signing secret is being rotated, and give a payload typed by topic.
