// Shared fixtures for the server tests: configs, real signed Solana payment
// transactions (built with @solana/web3.js and the @solana-program/token
// instruction builders, independent of the server's own transaction code), a
// fake RPC and an app on a real port.

import { createPrivateKey, createPublicKey, randomBytes, sign as edSign } from 'node:crypto';
import { createServer, request } from 'node:http';

import { createNoopSigner } from '@solana/kit';
import {
	getCreateAssociatedTokenIdempotentInstruction,
	getCreateAssociatedTokenInstruction,
	getTransferCheckedInstruction,
} from '@solana-program/token';
import {
	ComputeBudgetProgram,
	PublicKey,
	TransactionInstruction,
	TransactionMessage,
	VersionedTransaction,
} from '@solana/web3.js';

import { createApp } from '../../server/app.mjs';
import { loadConfig } from '../../server/config.mjs';
import { createMemoryStore } from '../../server/store/memory.mjs';
import { acceptFor, encodeHeader } from '../../server/x402/requirements.mjs';
import { ataOf } from '../../server/x402/verify.mjs';

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');

const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

/**
 * A synchronous Ed25519 test keypair over node:crypto, shaped like web3.js's
 * Keypair ({ publicKey, secretKey }). web3.js 3.x only creates keypairs
 * asynchronously, which does not fit describe-level fixtures.
 * @param {Uint8Array} [seed] 32 bytes; random when omitted
 */
export function testKeypair(seed = randomBytes(32)) {
	const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, Buffer.from(seed)]), format: 'der', type: 'pkcs8' });
	const pub = new Uint8Array(createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).subarray(-32));
	const secretKey = new Uint8Array(64);
	secretKey.set(seed, 0);
	secretKey.set(pub, 32);
	return { publicKey: new PublicKey(pub), secretKey, privateKey };
}

/** Sign a VersionedTransaction in place with test keypairs (synchronous). */
export function signTx(tx, signers) {
	const message = tx.message.serialize();
	for (const kp of signers) tx.addSignature(kp.publicKey, new Uint8Array(edSign(null, Buffer.from(message), kp.privateKey)));
	return tx;
}

/** A @solana-program/token (Kit) instruction as a web3.js TransactionInstruction. */
export function web3Ix(ix) {
	return new TransactionInstruction({
		programId: new PublicKey(ix.programAddress),
		// Kit AccountRole: bit 1 = signer, bit 0 = writable.
		keys: ix.accounts.map((a) => ({ pubkey: new PublicKey(a.address), isSigner: (a.role & 2) === 2, isWritable: (a.role & 1) === 1 })),
		data: Buffer.from(ix.data),
	});
}

const addr = (k) => (typeof k === 'string' ? k : k.toBase58());

/** Associated token account (checked against @solana-program/token in verify.test.js). */
export function ata(owner, mint, program = TOKEN_PROGRAM_ID) {
	return new PublicKey(ataOf(addr(owner), addr(mint), addr(program)));
}

export function transferCheckedIx({ source, mint, destination, authority, amount, decimals, program = TOKEN_PROGRAM_ID }) {
	return web3Ix(getTransferCheckedInstruction(
		{ source: addr(source), mint: addr(mint), destination: addr(destination), authority: createNoopSigner(addr(authority)), amount: BigInt(amount), decimals },
		{ programAddress: addr(program) },
	));
}

/** Associated Token Account create (idempotent unless `idempotent: false`). */
export function createAtaIx({ payer, ata: account, owner, mint, program = TOKEN_PROGRAM_ID, idempotent = true }) {
	const build = idempotent ? getCreateAssociatedTokenIdempotentInstruction : getCreateAssociatedTokenInstruction;
	return web3Ix(build({ payer: createNoopSigner(addr(payer)), ata: addr(account), owner: addr(owner), mint: addr(mint), tokenProgram: addr(program) }));
}

export const BLOCKHASH = new PublicKey(new Uint8Array(32).fill(7)).toBase58();
export const PAY_TO = testKeypair(new Uint8Array(32).fill(1));
export const FEE_PAYER = testKeypair(new Uint8Array(32).fill(2));

/** Frozen config from env, with rate limits overridable. */
export function makeConfig(env = {}, overrides = {}) {
	return { ...loadConfig({ LOG_LEVEL: 'silent', ...env }), ...overrides };
}

export function x402Env({ sponsored = false, ...extra } = {}) {
	const env = {
		CLUB_PAYMENTS: 'x402',
		SOLANA_NETWORK: 'devnet',
		CLUB_PAY_TO: PAY_TO.publicKey.toBase58(),
		...extra,
	};
	if (sponsored) env.CLUB_FEE_PAYER_KEY = JSON.stringify([...FEE_PAYER.secretKey]);
	return env;
}

/**
 * A payment transaction. Defaults to a valid one for `accept`; every knob
 * exists so a test can break exactly one rule.
 */
export function buildPaymentTx({
	buyer,
	accept,
	amount = accept.amount,
	mint = accept.asset,
	payTo = accept.payTo,
	decimals = 6,
	program = TOKEN_PROGRAM_ID,
	destination = null,
	feePayer = accept.extra.feePayer ? new PublicKey(accept.extra.feePayer) : buyer.publicKey,
	cuLimit = 20_000,
	cuPrice = 1_000,
	preIxs = [],
	extraIxs = [],
	signers = [buyer],
	blockhash = BLOCKHASH,
	lookupTables = undefined,
}) {
	const mintKey = new PublicKey(mint);
	const source = ata(buyer.publicKey, mintKey, program);
	const dest = destination ?? ata(payTo, mintKey, program);
	const ixs = [...preIxs];
	if (cuLimit != null) ixs.push(ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }));
	if (cuPrice != null) ixs.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: cuPrice }));
	ixs.push(transferCheckedIx({ source, mint: mintKey, destination: dest, authority: buyer.publicKey, amount, decimals, program }));
	ixs.push(...extraIxs);
	const message = new TransactionMessage({ payerKey: feePayer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(lookupTables);
	const tx = new VersionedTransaction(message);
	if (signers.length) signTx(tx, signers);
	return tx;
}

export function txBase64(tx) {
	return Buffer.from(tx.serialize()).toString('base64');
}

export function paymentPayload(tx, accept, url = 'http://club.test/api/x402/dance-tip?dancer=1&dance=rumba', overrides = {}) {
	return {
		x402Version: 2,
		scheme: 'exact',
		network: accept.network,
		resource: { url },
		accepted: accept,
		payload: { transaction: typeof tx === 'string' ? tx : txBase64(tx) },
		...overrides,
	};
}

export function paymentHeader(tx, accept, url) {
	return encodeHeader(paymentPayload(tx, accept, url));
}

/** A scriptable stand-in for server/solana.mjs. */
export function fakeRpc() {
	const calls = { simulate: [], sendRaw: [], statuses: [], call: [], blockhashChecks: 0 };
	const state = {
		simErr: null,
		simLogs: [],
		simThrow: null,
		// statuses: null until this many sends happened, then `status`
		confirmAfterSends: 1,
		status: { slot: 42, confirmations: 1, err: null, confirmationStatus: 'confirmed' },
		blockhashValid: true,
		callThrow: null,
	};
	return {
		calls,
		state,
		async getLatestBlockhash() {
			return { blockhash: BLOCKHASH, lastValidBlockHeight: 1_000 };
		},
		async simulate(b64) {
			calls.simulate.push(b64);
			if (state.simThrow) throw state.simThrow;
			return { err: state.simErr, logs: state.simLogs, unitsConsumed: 6_000 };
		},
		async sendRaw(b64) {
			calls.sendRaw.push(b64);
			return 'ignored';
		},
		async getSignatureStatuses(sigs) {
			calls.statuses.push(sigs);
			if (state.confirmAfterSends == null || calls.sendRaw.length < state.confirmAfterSends) return sigs.map(() => null);
			return sigs.map(() => state.status);
		},
		async isBlockhashValid() {
			calls.blockhashChecks++;
			return state.blockhashValid;
		},
		async call(method, params) {
			calls.call.push([method, params]);
			if (state.callThrow) throw state.callThrow;
			return { echoed: method, params };
		},
		async getAccountInfo() {
			return null;
		},
		async getBalance() {
			return 0;
		},
	};
}

export const FAST_SETTLE = { pollMs: 1, resendMs: 5, timeoutMs: 300 };

/**
 * createApp on 127.0.0.1:0 with an in-memory store.
 * @returns {Promise<{ base: string, app: any, store: any, rpc: any, config: any, close: () => Promise<void> }>}
 */
export async function startApp({ env = {}, configOverrides = {}, rpc = fakeRpc(), settle = FAST_SETTLE, serveStatic = false, store = createMemoryStore() } = {}) {
	const config = makeConfig(env, configOverrides);
	await store.init();
	const app = createApp({ config, store, solana: rpc, settle, serveStatic });
	const server = createServer((req, res) => app.handle(req, res));
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const base = `http://127.0.0.1:${server.address().port}`;
	return {
		base, app, store, rpc, config, server,
		accept: (kind = 'tip') => acceptFor(config, kind),
		async close() {
			app.close();
			server.closeAllConnections?.();
			await new Promise((r) => server.close(r));
			await store.close();
		},
	};
}

/** fetch → { status, headers, body (parsed JSON when possible), text } */
export async function call(base, path, init = {}) {
	const res = await fetch(base + path, init);
	const text = await res.text();
	let body = null;
	try {
		body = JSON.parse(text);
	} catch {
		/* not JSON */
	}
	return { status: res.status, headers: res.headers, body, text };
}

/**
 * Open an SSE stream with node:http (no EventSource in Node) and collect
 * parsed events.
 */
export function openStream(url) {
	const events = [];
	const waiters = [];
	let buffer = '';
	let req;
	const ready = new Promise((resolve, reject) => {
		req = request(url, (res) => {
			res.setEncoding('utf8');
			res.on('data', (chunk) => {
				buffer += chunk;
				let i;
				while ((i = buffer.indexOf('\n\n')) >= 0) {
					const frame = buffer.slice(0, i);
					buffer = buffer.slice(i + 2);
					const ev = /^event: (.+)$/m.exec(frame)?.[1];
					const data = /^data: (.+)$/m.exec(frame)?.[1];
					if (ev) {
						events.push({ event: ev, data: data ? JSON.parse(data) : null });
						for (const w of [...waiters]) w();
					}
				}
			});
			resolve(res);
		});
		req.on('error', reject);
		req.end();
	});
	return {
		events,
		ready,
		/** Resolves with the first event named `name` (already seen or future). */
		next(name, timeoutMs = 2_000) {
			return new Promise((resolve, reject) => {
				const t = setTimeout(() => reject(new Error(`no ${name} event within ${timeoutMs}ms`)), timeoutMs);
				const check = () => {
					const hit = events.find((e) => e.event === name && !e.taken);
					if (hit) {
						hit.taken = true;
						clearTimeout(t);
						waiters.splice(waiters.indexOf(check), 1);
						resolve(hit);
					}
				};
				waiters.push(check);
				check();
			});
		},
		close() {
			req.destroy();
		},
	};
}
