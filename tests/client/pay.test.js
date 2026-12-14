// src/pay/: window.X402.pay. The header codec and error mapping are pure; the
// flow runs end to end against a fake club server, a fake wallet and a fake
// dialog, so every step of the x402 exchange is checked without a browser.

import { describe, it, expect, vi, afterEach } from 'vitest';
import {
	classifyError, decodeHeader, encodeHeader, pickAccept, acceptPrice, isSelfPay, walletChain,
} from '../../src/pay/core.js';
import { createCheckout } from '../../src/pay/index.js';
import { normalizeConfig } from '../../src/config.js';

const BASE = 'http://club.test/';
const MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const DEVNET = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';

const accept = (network = MAINNET, extra = {}) => ({
	scheme: 'exact', network, amount: '1000', asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
	payTo: 'Club1111111111111111111111111111111111111', maxTimeoutSeconds: 60, extra: { name: 'USDC', decimals: 6, ...extra },
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	// The checkout remembers the last wallet for the session.
	try { globalThis.sessionStorage?.clear(); } catch {}
});

describe('x402 header codec', () => {
	it('round-trips base64 JSON, including non-ASCII text', () => {
		const obj = { x402Version: 2, note: 'Nyx · 💸' };
		expect(decodeHeader(encodeHeader(obj))).toEqual(obj);
		expect(decodeHeader('not base64 json')).toBeNull();
		expect(decodeHeader(null)).toBeNull();
	});
});

describe('accept selection', () => {
	it('picks the Solana exact accept of the configured network', () => {
		const pr = { accepts: [{ scheme: 'exact', network: 'eip155:8453' }, accept(DEVNET), accept(MAINNET)] };
		expect(pickAccept(pr, MAINNET).network).toBe(MAINNET);
		expect(pickAccept(pr, DEVNET).network).toBe(DEVNET);
		expect(pickAccept({ accepts: [{ scheme: 'exact', network: 'eip155:8453' }] }, MAINNET)).toBeNull();
		expect(acceptPrice(accept())).toBe('0.001 USDC');
		expect(walletChain(DEVNET)).toBe('solana:devnet');
		expect(isSelfPay(accept())).toBe(true);
		expect(isSelfPay(accept(MAINNET, { feePayer: 'Fee111' }))).toBe(false);
	});
});

describe('classifyError', () => {
	it.each([
		[{ code: 4001, message: 'User rejected the request.' }, 'rejected'],
		[new Error('WalletSignTransactionError: User rejected the request'), 'rejected'],
		[{ code: 'blockhash_expired', message: 'Blockhash not found' }, 'expired'],
		[{ code: 'insufficient_funds', message: 'x' }, 'insufficient_funds'],
		[{ code: 'simulation_failed', message: 'Transaction simulation failed: insufficient lamports' }, 'insufficient_sol'],
		[{ code: 'replayed', message: 'signature already used' }, 'replayed'],
		[{ code: 'settle_failed', message: 'send failed' }, 'settlement_failed'],
		[new TypeError('Failed to fetch'), 'network'],
		[{ code: 'cancelled' }, 'cancelled'],
	])('%o → %s', (err, code) => {
		expect(classifyError(err).code).toBe(code);
		expect(classifyError(err).message).toBeTruthy();
	});
});

/** A fake club: demo or x402 tip route plus the checkout helpers. */
function fakeClub({ mode = 'x402', settle = 'ok', balance = '5000000' } = {}) {
	const calls = [];
	const fetchImpl = async (url, init = {}) => {
		const u = new URL(url);
		const headers = new Headers(init.headers);
		calls.push({ path: u.pathname + u.search, method: init.method || 'GET', headers });
		if (u.pathname === '/api/x402/dance-tip') {
			const ticket = { ok: true, ticketId: 't1', dancer: '1', dance: 'hiphop', label: 'Hip Hop' };
			if (mode === 'demo') return Response.json({ ...ticket, demo: true });
			const sig = headers.get('payment-signature');
			if (!sig) {
				const pr = { x402Version: 2, error: 'payment_required', resource: { url }, accepts: [accept()] };
				return Response.json(pr, { status: 402, headers: { 'PAYMENT-REQUIRED': encodeHeader(pr) } });
			}
			expect(decodeHeader(sig)).toMatchObject({ x402Version: 2, scheme: 'exact', payload: { transaction: 'c2lnbmVk' } });
			if (settle === 'expired') return Response.json({ ok: false, x402Version: 2, error: 'blockhash_expired', message: 'Blockhash expired before the payment confirmed', accepts: [accept()] }, { status: 402 });
			const receipt = { success: true, transaction: '5igSig', network: MAINNET, payer: 'Buyer111' };
			return Response.json({ ...ticket, payer: 'Buyer111' }, { headers: { 'PAYMENT-RESPONSE': encodeHeader(receipt) } });
		}
		if (u.pathname === '/api/x402-checkout' && u.searchParams.get('action') === 'prepare') {
			const body = JSON.parse(init.body);
			expect(body.buyer).toBe('Buyer111');
			expect(body.accept.network).toBe(MAINNET);
			return Response.json({ tx_base64: 'dW5zaWduZWQ=', self_pay: true, blockhash: 'bh', lastValidBlockHeight: 1 });
		}
		if (u.pathname === '/api/x402-checkout' && u.searchParams.get('action') === 'encode') {
			const body = JSON.parse(init.body);
			expect(body.signed_tx_base64).toBe('c2lnbmVk');
			expect(body.resource_url).toBe(`${BASE}api/x402/dance-tip?dancer=1&dance=hiphop`);
			return Response.json({ x_payment: encodeHeader({ x402Version: 2, scheme: 'exact', network: MAINNET, accepted: body.accept, payload: { transaction: body.signed_tx_base64 } }) });
		}
		if (u.pathname === '/api/solana-rpc') {
			return Response.json({ jsonrpc: '2.0', id: 1, result: { value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: balance } } } } } }] } });
		}
		return Response.json({ ok: false, error: 'not_found' }, { status: 404 });
	};
	return { calls, fetchImpl };
}

function fakeWallet() {
	return {
		id: 'std:Test', name: 'Test Wallet', icon: '',
		connect: vi.fn(async () => 'Buyer111'),
		signTransaction: vi.fn(async (bytes, chain) => {
			expect(new TextDecoder().decode(bytes)).toBe('unsigned');
			expect(chain).toBe('solana:mainnet');
			return new TextEncoder().encode('signed');
		}),
	};
}

/** Records what the dialog was asked to show; `act` lets a test click. */
function fakeUi() {
	const log = [];
	let onClose = null;
	const ui = {
		log,
		toasts: [],
		close: () => onClose?.(),
		openCheckout(opts) {
			onClose = opts.onClose;
			log.push(['open', opts.price, opts.network, opts.merchant]);
			return {
				setClosable: (v) => log.push(['closable', v]),
				showWallets: (ws, pick) => { log.push(['wallets', ws.length]); pick(ws[0]); },
				showNoWallet: () => log.push(['no-wallet']),
				progress: (step) => log.push(['step', step]),
				success: () => log.push(['success']),
				error: ({ message }) => log.push(['error', message]),
				close: () => log.push(['closed']),
			};
		},
		showToast: (text) => ui.toasts.push(text),
	};
	return ui;
}

async function checkout({ club, wallets = [fakeWallet()], payments = 'x402' } = {}) {
	vi.stubEnv('BASE_URL', '/');
	vi.stubGlobal('document', { baseURI: BASE });
	const ui = fakeUi();
	const cfg = normalizeConfig({ payments, rpcProxy: '/api/solana-rpc' });
	const { pay } = createCheckout({ fetchImpl: club.fetchImpl, detect: () => wallets, config: () => cfg, ui, win: {} });
	return { pay, ui };
}

describe('X402.pay', () => {
	it('demo mode: one request, a toast, no wallet', async () => {
		const club = fakeClub({ mode: 'demo' });
		const wallet = fakeWallet();
		const { pay, ui } = await checkout({ club, wallets: [wallet], payments: 'demo' });
		const out = await pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop', action: 'Tip Nyx' });
		expect(out.ok).toBe(true);
		expect(out.result.demo).toBe(true);
		expect(out.payment.demo).toBe(true);
		expect(club.calls).toHaveLength(1);
		expect(ui.toasts[0]).toMatch(/Demo mode.*No real money moved/);
		expect(wallet.connect).not.toHaveBeenCalled();
	});

	it('x402 mode: 402 → connect → prepare → sign → encode → paid retry', async () => {
		const club = fakeClub();
		const { pay, ui } = await checkout({ club });
		const out = await pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop', action: 'Tip Nyx: Hip Hop' });
		expect(out).toMatchObject({ ok: true, result: { ok: true, ticketId: 't1' }, payment: { success: true, transaction: '5igSig' } });
		expect(club.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual([
			'GET /api/x402/dance-tip',
			'POST /api/solana-rpc',
			'POST /api/x402-checkout',
			'POST /api/x402-checkout',
			'GET /api/x402/dance-tip',
		]);
		expect(ui.log[0]).toEqual(['open', '0.001 USDC', 'Solana', 'x402 Strip Club']);
		expect(ui.log.filter(([k]) => k === 'step').map(([, s]) => s)).toEqual(['connect', 'prepare', 'sign', 'settle']);
		expect(ui.log).toContainEqual(['closable', false]);
		expect(ui.toasts[0]).toMatch(/Paid 0\.001 USDC/);
	});

	it('stops before signing when the wallet lacks USDC', async () => {
		const club = fakeClub({ balance: '10' });
		const wallet = fakeWallet();
		const { pay, ui } = await checkout({ club, wallets: [wallet] });
		const p = pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop' });
		await vi.waitFor(() => expect(ui.log.some(([k]) => k === 'error')).toBe(true));
		expect(ui.log.find(([k]) => k === 'error')[1]).toMatch(/Not enough USDC/);
		expect(wallet.signTransaction).not.toHaveBeenCalled();
		ui.close();
		await expect(p).rejects.toMatchObject({ code: 'cancelled' });
	});

	it('shows an expired blockhash as a retryable error', async () => {
		const club = fakeClub({ settle: 'expired' });
		const { pay, ui } = await checkout({ club });
		const p = pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop' });
		await vi.waitFor(() => expect(ui.log.some(([k]) => k === 'error')).toBe(true));
		expect(ui.log.find(([k]) => k === 'error')[1]).toMatch(/expired/i);
		ui.close();
		await expect(p).rejects.toMatchObject({ code: 'cancelled' });
	});

	it('offers install links when no wallet is present', async () => {
		const club = fakeClub();
		const { pay, ui } = await checkout({ club, wallets: [] });
		const p = pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop' });
		await vi.waitFor(() => expect(ui.log).toContainEqual(['no-wallet']));
		ui.close();
		await expect(p).rejects.toMatchObject({ code: 'cancelled' });
	});

	it('reuses the wallet picked earlier in the session', async () => {
		const club = fakeClub();
		const second = { ...fakeWallet(), id: 'std:Other', name: 'Other' };
		const { pay } = await checkout({ club, wallets: [fakeWallet(), second] });
		globalThis.sessionStorage?.setItem('x402:wallet', 'std:Other');
		if (!globalThis.sessionStorage) return;
		await pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop', autoConnect: false });
		expect(second.connect).toHaveBeenCalled();
	});

	it('asks which wallet when several are installed and autoConnect is off', async () => {
		const club = fakeClub();
		const { pay, ui } = await checkout({ club, wallets: [fakeWallet(), { ...fakeWallet(), id: 'std:Other', name: 'Other' }] });
		const out = await pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop', autoConnect: false });
		expect(out.ok).toBe(true);
		expect(ui.log).toContainEqual(['wallets', 2]);
	});

	it('reports server errors on the first request without opening the dialog', async () => {
		const { pay, ui } = await checkout({ club: { fetchImpl: async () => Response.json({ ok: false, error: 'unknown_dancer', message: 'dancer must be one of 1, 2, 3' }, { status: 400 }) } });
		await expect(pay({ endpoint: '/api/x402/dance-tip?dancer=9&dance=hiphop' })).rejects.toMatchObject({ code: 'unknown_dancer', message: 'dancer must be one of 1, 2, 3' });
		expect(ui.log).toEqual([]);
	});

	it('reports a network failure', async () => {
		const { pay } = await checkout({ club: { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } } });
		await expect(pay({ endpoint: '/api/x402/dance-tip?dancer=1&dance=hiphop' })).rejects.toMatchObject({ code: 'network' });
	});
});
