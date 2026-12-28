/**
 * An Admin API answer with a status of 400 or more. Every such answer has the body
 * `{ "error": { "code", "message", "details", "requestId" } }`; `code` is stable, `message` is for people.
 *
 * A body that isn't that envelope (a proxy's HTML page, an empty 502) still becomes an `OpencalsAdminError`, with the
 * code `HTTP_<status>` and the raw text in `details`, so callers handle one error type.
 */
export class OpencalsAdminError extends Error {
	override readonly name = 'OpencalsAdminError';
	/** Stable error code, e.g. `VALIDATION_FAILED`, `APPOINTMENT_NOT_FOUND`. */
	readonly code: string;
	/** More about the error, or null. `VALIDATION_FAILED` lists each invalid field as `{ field, issue }`. */
	readonly details: unknown;
	/** The response's `X-Request-Id`; quote it when asking Opencals for help. */
	readonly requestId: string | null;
	/** The HTTP status. */
	readonly status: number;
	/** Seconds to wait before retrying, from `Retry-After` (sent with `429 RATE_LIMITED`); null without one. */
	readonly retryAfter: number | null;

	constructor(input: {
		code: string;
		message: string;
		details?: unknown;
		requestId?: string | null;
		status: number;
		retryAfter?: number | null;
	}) {
		super(input.message);
		this.code = input.code;
		this.details = input.details ?? null;
		this.requestId = input.requestId ?? null;
		this.status = input.status;
		this.retryAfter = input.retryAfter ?? null;
	}

	/** Builds the error from a failed response and its parsed body (JSON, or the raw text when it wasn't JSON). */
	static fromResponse(response: Response, body: unknown): OpencalsAdminError {
		const headerRequestId = response.headers.get('x-request-id');
		const retryAfter = readRetryAfter(response.headers.get('retry-after'));
		const envelope = readEnvelope(body);

		if (envelope) {
			return new OpencalsAdminError({
				...envelope,
				requestId: envelope.requestId ?? headerRequestId,
				status: response.status,
				retryAfter,
			});
		}

		return new OpencalsAdminError({
			code: `HTTP_${response.status}`,
			message: response.statusText || `Request failed with status ${response.status}`,
			details: body === '' || body === undefined ? null : body,
			requestId: headerRequestId,
			status: response.status,
			retryAfter,
		});
	}
}

export function isOpencalsAdminError(value: unknown): value is OpencalsAdminError {
	return value instanceof OpencalsAdminError;
}

function readEnvelope(
	body: unknown,
): { code: string; message: string; details: unknown; requestId: string | null } | null {
	if (!isRecord(body) || !isRecord(body.error)) {
		return null;
	}

	const { code, message, details, requestId } = body.error;

	if (typeof code !== 'string') {
		return null;
	}

	return {
		code,
		message: typeof message === 'string' ? message : code,
		details: details ?? null,
		requestId: typeof requestId === 'string' ? requestId : null,
	};
}

/** The API sends whole seconds; an HTTP date or anything else is left out. */
function readRetryAfter(value: string | null): number | null {
	if (!value || !/^\d+$/.test(value.trim())) {
		return null;
	}

	return Number(value.trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
