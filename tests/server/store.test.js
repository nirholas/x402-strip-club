// The store contract (server/store/index.mjs), run against the memory store
// and, when TEST_DATABASE_URL points at a scratch Postgres database, the
// Postgres store too. Both must answer identically.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createMemoryStore } from '../../server/store/memory.mjs';

const tip = (n, extra = {}) => ({
	ticket_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
	dancer: '1',
	dance: 'rumba',
	clip: 'rumba',
	label: 'Rumba',
	payer: 'Payer1111111111111111111111111111111111111',
	network: 'solana:test',
	amount_atomics: '1000',
	asset: 'Mint',
	transaction: `sig${n}-${Math.random()}`,
	started_at: new Date(),
	ends_at: new Date(Date.now() + 14_000),
	demo: false,
	...extra,
});

const targets = [['memory', async () => createMemoryStore()]];
if (process.env.TEST_DATABASE_URL) {
	targets.push(['postgres', async () => {
		const { createPostgresStore } = await import('../../server/store/postgres.mjs');
		return createPostgresStore({ url: process.env.TEST_DATABASE_URL });
	}]);
}

describe.each(targets)('%s store', (_kind, make) => {
	let store;
	beforeAll(async () => {
		store = await make();
		await store.init();
	});
	afterAll(() => store.close());

	it('records tips, lists newest first and notifies listeners', async () => {
		const seen = [];
		const off = store.onTip((t) => seen.push(t.ticket_id));
		const a = await store.insertTip(tip(1));
		const b = await store.insertTip(tip(2, { dancer: '2', amount_atomics: '3000' }));
		await new Promise((r) => setTimeout(r, 50));
		off();
		expect(a.ticket_id).toBe(tip(1).ticket_id);
		expect(typeof a.created_at).toBe('string');
		expect(seen).toEqual(expect.arrayContaining([a.ticket_id, b.ticket_id]));
		const list = await store.listTips({ limit: 2 });
		expect(list.map((t) => t.ticket_id)).toEqual([b.ticket_id, a.ticket_id]);
		expect((await store.listTips({ dancer: '2' })).every((t) => t.dancer === '2')).toBe(true);
	});

	it('totals per dancer, all time and windowed', async () => {
		const all = await store.tipTotals();
		const two = all.find((r) => r.dancer === '2');
		expect(BigInt(two.total_atomics)).toBeGreaterThanOrEqual(3000n);
		const future = await store.tipTotals({ since: new Date(Date.now() + 60_000) });
		expect(future).toEqual([]);
		expect(await store.countTipsByPayer(tip(1).payer)).toBeGreaterThanOrEqual(2);
	});

	it('reserves a payment exactly once and moves it through its states', async () => {
		const signature = `res-${Math.random()}`;
		const [r1, r2] = await Promise.all([
			store.reservePayment({ signature, route: 'tip', payer: 'p', amount_atomics: '1000', network: 'n' }),
			store.reservePayment({ signature, route: 'tip', payer: 'p', amount_atomics: '1000', network: 'n' }),
		]);
		expect([r1.reserved, r2.reserved].filter(Boolean)).toHaveLength(1);
		expect((await store.getPayment(signature)).status).toBe('pending');
		expect(await store.updatePaymentStatus(signature, 'settled', 'failed')).toBe(false);
		expect(await store.updatePaymentStatus(signature, 'pending', 'timeout')).toBe(true);
		expect(await store.updatePaymentStatus(signature, ['pending', 'timeout'], 'settled')).toBe(true);
		expect(await store.releasePayment(signature)).toBe(false);
		const other = `rel-${Math.random()}`;
		await store.reservePayment({ signature: other, route: 'cover' });
		expect(await store.releasePayment(other)).toBe(true);
		expect(await store.getPayment(other)).toBeNull();
	});

	it('bans', async () => {
		const wallet = `W${Math.random()}`;
		await store.addBan({ wallet, reason: 'r1' });
		await store.addBan({ wallet, reason: 'r2' });
		expect((await store.findBan(wallet)).reason).toBe('r2');
		expect((await store.listBans()).filter((b) => b.wallet === wallet)).toHaveLength(1);
		expect(await store.removeBan(wallet)).toBe(true);
		expect(await store.findBan(wallet)).toBeNull();
	});
});
