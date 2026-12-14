// Small HTTP helpers shared by every route: JSON responses, bounded body
// reads, error type, client IP and CORS. node:http only.

export class HttpError extends Error {
	/**
	 * @param {number} status
	 * @param {string} code machine-readable, goes to `error`
	 * @param {string} message human-readable, goes to `message`
	 * @param {Record<string,string>} [headers]
	 */
	constructor(status, code, message, headers) {
		super(message);
		this.name = 'HttpError';
		this.status = status;
		this.code = code;
		this.headers = headers;
	}
}

export const CORS_HEADERS = Object.freeze({
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, Retry-After',
});

export const PREFLIGHT_HEADERS = Object.freeze({
	...CORS_HEADERS,
	'Access-Control-Allow-Methods': 'GET, HEAD, POST, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization, PAYMENT-SIGNATURE, X-PAYMENT',
	'Access-Control-Max-Age': '86400',
});

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {Record<string,string>} [headers]
 */
export function sendJson(req, res, status, body, headers = {}) {
	const payload = Buffer.from(JSON.stringify(body));
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Content-Length': payload.length,
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff',
		...CORS_HEADERS,
		...headers,
	});
	res.end(req.method === 'HEAD' ? undefined : payload);
}

export function sendError(req, res, status, code, message, headers) {
	sendJson(req, res, status, { ok: false, error: code, message }, headers);
}

/**
 * Read a request body up to `limit` bytes. Rejects early on Content-Length so
 * an oversized upload is refused before a single chunk is buffered.
 * @returns {Promise<Buffer>}
 */
export function readBody(req, limit) {
	// Connect-style hosts (Express + body-parser) may have consumed the stream
	// already; reuse what they parsed.
	if (req.body !== undefined) {
		const b = req.body;
		return Promise.resolve(Buffer.isBuffer(b) ? b : Buffer.from(typeof b === 'string' ? b : JSON.stringify(b)));
	}
	const declared = Number(req.headers['content-length']);
	if (Number.isFinite(declared) && declared > limit) {
		return Promise.reject(new HttpError(413, 'payload_too_large', `Request body exceeds ${limit} bytes.`));
	}
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		let done = false;
		req.on('data', (chunk) => {
			if (done) return;
			size += chunk.length;
			if (size > limit) {
				done = true;
				// Stop buffering but keep draining so the 413 can still be written
				// on a keep-alive socket.
				req.resume();
				reject(new HttpError(413, 'payload_too_large', `Request body exceeds ${limit} bytes.`));
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => {
			if (!done) {
				done = true;
				resolve(Buffer.concat(chunks));
			}
		});
		req.on('error', (err) => {
			if (!done) {
				done = true;
				reject(err);
			}
		});
	});
}

/** Parse a JSON object body; anything else is a 400. */
export async function readJson(req, limit) {
	const buf = await readBody(req, limit);
	if (!buf.length) return {};
	let parsed;
	try {
		parsed = JSON.parse(buf.toString('utf8'));
	} catch {
		throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON.');
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object.');
	}
	return parsed;
}

/**
 * The client address used for rate limits and presence caps. X-Forwarded-For
 * is attacker-controlled unless a proxy we trust overwrites it, so it is only
 * read when CLUB_TRUST_PROXY=1; then the right-most hop is the one our proxy
 * appended (left-most entries are whatever the client sent).
 */
export function clientIp(req, trustProxy) {
	if (trustProxy) {
		const xff = String(req.headers['x-forwarded-for'] ?? '');
		const hops = xff.split(',').map((s) => s.trim()).filter(Boolean);
		if (hops.length) return hops[hops.length - 1];
		const real = String(req.headers['x-real-ip'] ?? '').trim();
		if (real) return real;
	}
	const addr = req.socket?.remoteAddress ?? 'unknown';
	return addr.startsWith('::ffff:') ? addr.slice(7) : addr;
}

/** Absolute origin for links in 402s and discovery docs. */
export function originFor(req, config) {
	if (config.publicUrl) return config.publicUrl;
	const host = String(req.headers.host ?? `localhost:${config.port}`);
	let proto = req.socket?.encrypted ? 'https' : 'http';
	if (config.trustProxy) {
		const fwd = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim();
		if (fwd === 'https' || fwd === 'http') proto = fwd;
	}
	return `${proto}://${host}`;
}
