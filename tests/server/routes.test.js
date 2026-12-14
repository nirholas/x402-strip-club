// Every route in demo mode, over real HTTP.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Keypair } from '@solana/web3.js';

import { DEFAULT_RATE_LIMITS } from '../../server/config.mjs';
import { RpcError } from '../../server/solana.mjs';
import { STYLES } from '../../shared/styles.js';
import { call, openStream, startApp } from './_helpers.js';

describe('demo mode routes', () => {
	let t;
	beforeAll(async () => {
		t = await startApp();
	});
	afterAll(() => t.close());

	it('GET /api/health', async () => {
		const r = await call(t.base, '/api/health');
		expect(r.status).toBe(200);
		expect(r.body).toEqual({ ok: true, payments: 'demo', network: 'mainnet', store: 'memory', version: t.config.version });
		expect(r.headers.get('access-control-allow-origin')).toBe('*');
		expect(r.headers.get('access-control-expose-headers')).toMatch(/PAYMENT-REQUIRED/);
	});

	it('GET /api/club/config', async () => {
		const r = await call(t.base, '/api/club/config');
		expect(r.status).toBe(200);
		expect(r.body).toMatchObject({
			name: 'x402 Strip Club',
			payments: 'demo',
			network: 'mainnet',
			caip2: t.config.caip2,
			payTo: null,
			asset: t.config.usdcMint,
			decimals: 6,
			prices: { tip: '1000', cover: '10000' },
			feeSponsored: false,
			dancers: [{ id: '1', name: 'Nyx' }, { id: '2', name: 'Ari' }, { id: '3', name: 'Sable' }],
			assetOrigin: 'https://three.ws',
			rpcProxy: '/api/solana-rpc',
			static: false,
		});
		expect(r.body.styles.map((s) => s.key)).toEqual(Object.keys(STYLES));
		expect(r.body.styles.find((s) => s.key === 'twerk')).toEqual({ key: 'twerk', label: 'Pole Twerk', durationSec: 12, track: 'pole', pole: true });
	});

	it('GET /api/x402/dance-tip answers free in demo mode and the room hears it', async () => {
		const stream = openStream(`${t.base}/api/club/tips/stream`);
		const res = await stream.ready;
		expect(res.statusCode).toBe(200);
		expect(res.headers['content-type']).toMatch(/text\/event-stream/);
		const hello = await stream.next('hello');
		expect(typeof hello.data.ts).toBe('number');
		expect(await stream.next('presence')).toMatchObject({ data: { count: expect.any(Number) } });

		const r = await call(t.base, '/api/x402/dance-tip?dancer=2&dance=spin');
		expect(r.status).toBe(200);
		expect(r.body).toMatchObject({
			ok: true, dancer: '2', dance: 'spin', label: 'Spin', durationSec: 10, track: 'pole', demo: true, payer: null, transaction: null,
			sequence: STYLES.spin.sequence,
		});
		expect(r.headers.get('payment-response')).toBeNull();

		const tip = await stream.next('tip');
		expect(tip.data).toMatchObject({ ticket_id: r.body.ticketId, dancer: '2', dance: 'spin', demo: true, agent: false, durationSec: 10, track: 'pole' });
		expect(tip.data.sequence).toEqual(STYLES.spin.sequence);
		stream.close();

		const list = await call(t.base, '/api/club/tips?limit=5');
		expect(list.body.tips[0]).toMatchObject({ ticket_id: r.body.ticketId, agent: false, durationSec: 10 });
		const filtered = await call(t.base, '/api/club/tips?dancer=1');
		expect(filtered.body.tips.every((x) => x.dancer === '1')).toBe(true);
	});

	it('validates dancer and dance before anything else', async () => {
		const a = await call(t.base, '/api/x402/dance-tip?dancer=9&dance=rumba');
		expect(a.status).toBe(400);
		expect(a.body).toMatchObject({ ok: false, error: 'unknown_dancer' });
		const b = await call(t.base, '/api/x402/dance-tip?dancer=1&dance=tango');
		expect(b.status).toBe(400);
		expect(b.body).toMatchObject({ ok: false, error: 'unknown_dance' });
		const c = await call(t.base, '/api/club/tips?dancer=7');
		expect(c.status).toBe(400);
	});

	it('GET /api/club/leaderboard: one row per dancer, by total then id', async () => {
		await call(t.base, '/api/x402/dance-tip?dancer=3&dance=rumba');
		await call(t.base, '/api/x402/dance-tip?dancer=3&dance=rumba');
		const r = await call(t.base, '/api/club/leaderboard?window=hour');
		expect(r.status).toBe(200);
		expect(r.body.window).toBe('hour');
		expect(r.body.rows.map((x) => x.dancer)).toEqual(['3', '2', '1']);
		expect(r.body.rows[0]).toEqual({ dancer: '3', display_name: 'Sable', total_atomics: '2000', tip_count: 2, agent_tip_count: 0, unpaid_atomics: '0' });
		expect(r.body.rows[2]).toMatchObject({ dancer: '1', total_atomics: '0', tip_count: 0 });
		expect((await call(t.base, '/api/club/leaderboard')).body.window).toBe('all');
		const bad = await call(t.base, '/api/club/leaderboard?window=year');
		expect(bad.status).toBe(400);
		expect(bad.body.error).toBe('invalid_window');
	});

	it('GET /api/club/tips clamps limit', async () => {
		const r = await call(t.base, '/api/club/tips?limit=1000');
		expect(r.status).toBe(200);
		expect(r.body.tips.length).toBeLessThanOrEqual(100);
		expect((await call(t.base, '/api/club/tips?limit=1')).body.tips).toHaveLength(1);
	});

	it('GET /api/x402/club-cover returns a demo pass', async () => {
		const r = await call(t.base, '/api/x402/club-cover');
		expect(r.status).toBe(200);
		expect(r.body).toMatchObject({ ok: true, admitted: true, banned: false, reason: null, tier: 'newcomer', visits: 0, payer: null, demo: true, transaction: null });
		expect(Date.parse(r.body.expiresAt) - Date.parse(r.body.issuedAt)).toBe(6 * 3600 * 1000);
		expect(r.body.free).toBeUndefined();
	});

	it('POST /api/club/presence counts sessions and broadcasts changes', async () => {
		const stream = openStream(`${t.base}/api/club/tips/stream`);
		await stream.ready;
		await stream.next('presence');
		const r = await call(t.base, '/api/club/presence', { method: 'POST', body: JSON.stringify({ session: 'tab-aaaaaaaa' }), headers: { 'content-type': 'application/json' } });
		expect(r.status).toBe(200);
		expect(r.body).toEqual({ count: expect.any(Number), counted: true });
		const ev = await stream.next('presence');
		expect(ev.data.count).toBe(r.body.count);
		stream.close();
		const again = await call(t.base, '/api/club/presence', { method: 'POST', body: JSON.stringify({ session: 'tab-aaaaaaaa' }) });
		expect(again.body.count).toBe(r.body.count);
		const bad = await call(t.base, '/api/club/presence', { method: 'POST', body: JSON.stringify({ session: 'x' }) });
		expect(bad.status).toBe(400);
		expect(bad.body.error).toBe('invalid_session');
		const notJson = await call(t.base, '/api/club/presence', { method: 'POST', body: '{nope' });
		expect(notJson.status).toBe(400);
		expect(notJson.body.error).toBe('invalid_json');
	});

	it('POST /api/x402-checkout is refused in demo mode', async () => {
		const r = await call(t.base, '/api/x402-checkout?action=prepare', { method: 'POST', body: JSON.stringify({ accept: {}, buyer: 'x' }) });
		expect(r.status).toBe(409);
		expect(r.body.error).toBe('payments_disabled');
		const bad = await call(t.base, '/api/x402-checkout?action=steal', { method: 'POST', body: '{}' });
		expect(bad.status).toBe(400);
		expect(bad.body.error).toBe('invalid_action');
	});

	it('POST /api/solana-rpc proxies allowlisted methods only', async () => {
		const ok = await call(t.base, '/api/solana-rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: ['abc'] }) });
		expect(ok.status).toBe(200);
		expect(ok.body).toEqual({ jsonrpc: '2.0', id: 1, result: { echoed: 'getBalance', params: ['abc'] } });
		const no = await call(t.base, '/api/solana-rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'sendTransaction', params: [] }) });
		expect(no.body.error.code).toBe(-32601);
		expect(t.rpc.calls.call.map(([m]) => m)).not.toContain('sendTransaction');
		const batch = await call(t.base, '/api/solana-rpc', {
			method: 'POST',
			body: JSON.stringify([{ jsonrpc: '2.0', id: 'a', method: 'getLatestBlockhash' }, { jsonrpc: '2.0', id: 'b', method: 'requestAirdrop', params: [] }]),
		});
		expect(batch.body).toHaveLength(2);
		expect(batch.body[0].result.echoed).toBe('getLatestBlockhash');
		expect(batch.body[1].error.code).toBe(-32601);
		const parse = await call(t.base, '/api/solana-rpc', { method: 'POST', body: 'nope' });
		expect(parse.status).toBe(400);
		expect(parse.body.error.code).toBe(-32700);
		const tooMany = await call(t.base, '/api/solana-rpc', { method: 'POST', body: JSON.stringify(new Array(11).fill({ method: 'getBalance' })) });
		expect(tooMany.status).toBe(400);
	});

	it('POST /api/solana-rpc passes RPC errors through and reports a dead upstream as 502', async () => {
		t.rpc.state.callThrow = new RpcError('Invalid param', { code: -32602 });
		const e = await call(t.base, '/api/solana-rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'getBalance', params: ['x'] }) });
		expect(e.status).toBe(200);
		expect(e.body.error).toEqual({ code: -32602, message: 'Invalid param' });
		t.rpc.state.callThrow = new RpcError('down', { transport: true });
		const d = await call(t.base, '/api/solana-rpc', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'getBalance', params: ['x'] }) });
		expect(d.status).toBe(502);
		t.rpc.state.callThrow = null;
	});

	it('discovery documents', async () => {
		const x = await call(t.base, '/.well-known/x402');
		expect(x.status).toBe(200);
		expect(x.headers.get('access-control-allow-origin')).toBe('*');
		expect(JSON.stringify(x.body)).toContain('/api/x402/dance-tip');
		const o = await call(t.base, '/openapi.json');
		expect(o.status).toBe(200);
		expect(o.body.openapi).toMatch(/^3\./);
	});

	it('GET /metrics', async () => {
		const r = await call(t.base, '/metrics');
		expect(r.status).toBe(200);
		expect(r.headers.get('content-type')).toMatch(/text\/plain/);
		expect(r.text).toMatch(/^tips_total \d+$/m);
		expect(r.text).toMatch(/http_requests_total\{route="\/api\/health",status="200"\} \d+/);
		expect(r.text).toMatch(/^sse_clients \d+$/m);
		expect(r.text).toMatch(/^presence_viewers \d+$/m);
	});

	it('OPTIONS preflight, 404 and 405', async () => {
		const p = await fetch(`${t.base}/api/x402/dance-tip`, { method: 'OPTIONS' });
		expect(p.status).toBe(204);
		expect(p.headers.get('access-control-allow-headers')).toMatch(/PAYMENT-SIGNATURE/);
		expect(p.headers.get('access-control-allow-methods')).toMatch(/GET/);
		const m = await fetch(`${t.base}/mcp`, { method: 'OPTIONS' });
		expect(m.status).toBe(204);
		expect(m.headers.get('access-control-allow-headers')).toMatch(/mcp-session-id/);
		expect(m.headers.get('access-control-expose-headers')).toMatch(/mcp-session-id/);
		const nf = await call(t.base, '/api/nope');
		expect(nf.status).toBe(404);
		expect(nf.body).toMatchObject({ ok: false, error: 'not_found' });
		const page = await call(t.base, '/some/page');
		expect(page.status).toBe(404);
		const wrong = await call(t.base, '/api/club/presence');
		expect(wrong.status).toBe(405);
		expect(wrong.headers.get('allow')).toMatch(/POST/);
		const head = await fetch(`${t.base}/api/health`, { method: 'HEAD' });
		expect(head.status).toBe(200);
	});

	it('admin routes do not exist without CLUB_ADMIN_TOKEN', async () => {
		const r = await call(t.base, '/api/admin/bans');
		expect(r.status).toBe(404);
	});
});

describe('admin bans', () => {
	const TOKEN = 'a-very-long-admin-token-123';
	const wallet = Keypair.generate().publicKey.toBase58();
	let t;
	beforeAll(async () => {
		t = await startApp({ env: { CLUB_ADMIN_TOKEN: TOKEN, CLUB_COVER_PRICE: '0' } });
	});
	afterAll(() => t.close());
	const auth = { authorization: `Bearer ${TOKEN}` };

	it('requires the bearer token', async () => {
		const none = await call(t.base, '/api/admin/bans');
		expect(none.status).toBe(401);
		expect(none.headers.get('www-authenticate')).toBe('Bearer');
		const wrong = await call(t.base, '/api/admin/bans', { headers: { authorization: 'Bearer nope-nope-nope-nope' } });
		expect(wrong.status).toBe(401);
	});

	it('adds, lists and lifts bans', async () => {
		const add = await call(t.base, '/api/admin/bans', { method: 'POST', headers: auth, body: JSON.stringify({ wallet, reason: 'grabby' }) });
		expect(add.status).toBe(200);
		expect(add.body.ban).toMatchObject({ wallet, reason: 'grabby', banned_by: 'admin' });
		const list = await call(t.base, '/api/admin/bans', { headers: auth });
		expect(list.body.bans.map((b) => b.wallet)).toEqual([wallet]);
		const bad = await call(t.base, '/api/admin/bans', { method: 'POST', headers: auth, body: JSON.stringify({ wallet: 'nope' }) });
		expect(bad.status).toBe(400);
		expect(bad.body.error).toBe('invalid_wallet');
		const del = await call(t.base, `/api/admin/bans?wallet=${wallet}`, { method: 'DELETE', headers: auth });
		expect(del.body).toEqual({ ok: true, removed: true });
		expect((await call(t.base, '/api/admin/bans', { headers: auth })).body.bans).toEqual([]);
	});

	it('a free door issues a free pass', async () => {
		const r = await call(t.base, '/api/x402/club-cover');
		expect(r.body).toMatchObject({ ok: true, admitted: true, free: true, demo: true, amountAtomics: null, network: null });
	});
});

describe('rate limits', () => {
	let t;
	beforeAll(async () => {
		t = await startApp({ configOverrides: { rateLimits: { ...DEFAULT_RATE_LIMITS, api: { burst: 3, perSec: 0.01 }, paid: { burst: 1, perSec: 0.01 } } } });
	});
	afterAll(() => t.close());

	it('answers 429 with Retry-After when a bucket is empty', async () => {
		for (let i = 0; i < 3; i++) expect((await call(t.base, '/api/health')).status).toBe(200);
		const r = await call(t.base, '/api/health');
		expect(r.status).toBe(429);
		expect(r.body.error).toBe('rate_limited');
		expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
		// Paid routes have their own bucket.
		expect((await call(t.base, '/api/x402/dance-tip?dancer=1&dance=rumba')).status).toBe(200);
		expect((await call(t.base, '/api/x402/dance-tip?dancer=1&dance=rumba')).status).toBe(429);
	});
});

describe('trust proxy', () => {
	let t;
	beforeAll(async () => {
		t = await startApp({ env: { CLUB_TRUST_PROXY: '1' }, configOverrides: { rateLimits: { ...DEFAULT_RATE_LIMITS, api: { burst: 1, perSec: 0.01 } } } });
	});
	afterAll(() => t.close());

	it('buckets by the right-most X-Forwarded-For hop', async () => {
		const as = (ip) => call(t.base, '/api/health', { headers: { 'x-forwarded-for': `6.6.6.6, ${ip}` } });
		expect((await as('10.0.0.1')).status).toBe(200);
		expect((await as('10.0.0.1')).status).toBe(429);
		expect((await as('10.0.0.2')).status).toBe(200);
	});
});
