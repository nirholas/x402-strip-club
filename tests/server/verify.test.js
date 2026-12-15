import { describe, expect, it } from 'vitest';
import { findAssociatedTokenPda } from '@solana-program/token';
import {
	AddressLookupTableAccount,
	PublicKey,
	SystemProgram,
	VersionedTransaction,
} from '@solana/web3.js';

import { decodeBase58, encodeBase58 } from '../../server/base58.mjs';
import { signEd25519, verifyEd25519 } from '../../server/x402/ed25519.mjs';
import { acceptFor, encodeHeader } from '../../server/x402/requirements.mjs';
import {
	ataOf,
	decodePaymentPayload,
	MAX_COMPUTE_UNIT_LIMIT,
	PaymentError,
	TOKEN_2022_PROGRAM,
	verifyPayment,
	verifyTransaction,
} from '../../server/x402/verify.mjs';
import { NETWORKS } from '../../shared/networks.js';
import { FEE_PAYER, TOKEN_2022_PROGRAM_ID, ata, buildPaymentTx, createAtaIx, makeConfig, paymentPayload, testKeypair, transferCheckedIx, x402Env } from './_helpers.js';

const selfPay = makeConfig(x402Env());
const sponsored = makeConfig(x402Env({ sponsored: true }));
const tipAccept = acceptFor(selfPay, 'tip');
const sponsoredAccept = acceptFor(sponsored, 'tip');

function verify(tx, { config = selfPay, accept = acceptFor(config, 'tip'), payload } = {}) {
	return verifyPayment({ payload: payload ?? paymentPayload(tx, accept), accept, feePayer: config.feePayer });
}

function reason(fn) {
	try {
		fn();
	} catch (err) {
		expect(err).toBeInstanceOf(PaymentError);
		return err.code;
	}
	throw new Error('expected a PaymentError');
}

describe('ataOf', () => {
	it('matches @solana-program/token for Token and Token-2022', async () => {
		for (let i = 0; i < 8; i++) {
			const owner = testKeypair().publicKey.toBase58();
			const mint = tipAccept.asset;
			const [classic] = await findAssociatedTokenPda({ owner, mint, tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' });
			const [t22] = await findAssociatedTokenPda({ owner, mint, tokenProgram: TOKEN_2022_PROGRAM });
			expect(ataOf(owner, mint)).toBe(classic);
			expect(ataOf(owner, mint, TOKEN_2022_PROGRAM)).toBe(t22);
		}
	});

	it('matches addresses computed by @solana/spl-token (web3.js 1.x era)', () => {
		const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
		expect(ataOf('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', USDC)).toBe('F4YA4H7HeXLCvjLRKdh56FgE4cyHpPqLP1VCM6fEqEmX');
		expect(ataOf('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', USDC, TOKEN_2022_PROGRAM)).toBe('D8jEyFGKCYMSSieSQykhVgbZRZunSditY2PQa7oJt1tu');
		// an off-curve owner (the system program id) still derives
		expect(ataOf('11111111111111111111111111111111', USDC)).toBe('HJt8Tjdsc9ms9i4WCZEzhzr4oyf3ANcdzXrNdLPFqm3M');
		expect(ataOf('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')).toBe('5JJHixCXVUApUBMhh5KRJsWL3qmmNATq4vCDWwGEvDzQ');
		expect(ataOf('not-an-address', USDC)).toBe('');
	});
});

describe('decodePaymentPayload', () => {
	it('decodes base64 JSON and rejects anything else', () => {
		expect(decodePaymentPayload(encodeHeader({ a: 1 }))).toEqual({ a: 1 });
		expect(reason(() => decodePaymentPayload('%%%'))).toBe('invalid_payload');
		expect(reason(() => decodePaymentPayload(Buffer.from('not json').toString('base64')))).toBe('invalid_payload');
		expect(reason(() => decodePaymentPayload(encodeHeader([1, 2])))).toBe('invalid_payload');
	});
});

describe('verifyPayment: self-paid', () => {
	const buyer = testKeypair();

	it('accepts an exact USDC payment and keys replay on the buyer signature', () => {
		const tx = buildPaymentTx({ buyer, accept: tipAccept });
		const v = verify(tx);
		expect(v.payer).toBe(buyer.publicKey.toBase58());
		expect(v.feePayer).toBe(buyer.publicKey.toBase58());
		expect(v.sponsored).toBe(false);
		expect(v.amount).toBe('1000');
		expect(v.signature).toBe(encodeBase58(tx.signatures[0]));
		expect(v.txBase64).toBe(Buffer.from(tx.serialize()).toString('base64'));
	});

	it('accepts the idempotent creation of the club wallet token account', () => {
		const mint = new PublicKey(tipAccept.asset);
		const payTo = new PublicKey(tipAccept.payTo);
		const payToAta = ata(payTo, mint);
		const tx = buildPaymentTx({
			buyer, accept: tipAccept,
			preIxs: [createAtaIx({ payer: buyer.publicKey, ata: payToAta, owner: payTo, mint })],
		});
		expect(verify(tx).payer).toBe(buyer.publicKey.toBase58());
	});

	it('accepts a Token-2022 transfer to the Token-2022 account of payTo', () => {
		const tx = buildPaymentTx({ buyer, accept: tipAccept, program: TOKEN_2022_PROGRAM_ID });
		expect(verify(tx).tokenProgram).toBe(TOKEN_2022_PROGRAM);
	});

	it('accepts a payment with no compute budget instructions', () => {
		expect(verify(buildPaymentTx({ buyer, accept: tipAccept, cuLimit: null, cuPrice: null })).amount).toBe('1000');
	});

	it('rejects the wrong amount', () => {
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, amount: '999' })))).toBe('wrong_amount');
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, amount: '1001' })))).toBe('wrong_amount');
		// An accept for the cheaper price does not buy the dearer resource.
		const coverAccept = acceptFor(selfPay, 'cover');
		const tx = buildPaymentTx({ buyer, accept: tipAccept });
		expect(reason(() => verifyPayment({ payload: paymentPayload(tx, tipAccept), accept: coverAccept, feePayer: null }))).toBe('wrong_amount');
	});

	it('rejects the wrong decimals', () => {
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, decimals: 9 })))).toBe('wrong_amount');
	});

	it('rejects the wrong mint', () => {
		const otherMint = NETWORKS.mainnet.usdcMint;
		const tx = buildPaymentTx({ buyer, accept: tipAccept, mint: otherMint });
		expect(reason(() => verify(tx))).toBe('wrong_asset');
	});

	it('rejects a transfer to another account', () => {
		const thief = testKeypair().publicKey;
		const dest = ata(thief, new PublicKey(tipAccept.asset));
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, destination: dest })))).toBe('wrong_recipient');
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, payTo: thief.toBase58() })))).toBe('wrong_recipient');
	});

	it('rejects any extra instruction', () => {
		const extra = SystemProgram.transfer({ fromPubkey: buyer.publicKey, toPubkey: testKeypair().publicKey, lamports: 1 });
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, extraIxs: [extra] })))).toBe('disallowed_instruction');
	});

	it('rejects a second transfer', () => {
		const mint = new PublicKey(tipAccept.asset);
		const payTo = new PublicKey(tipAccept.payTo);
		const second = transferCheckedIx({ source: ata(buyer.publicKey, mint), mint, destination: ata(payTo, mint), authority: buyer.publicKey, amount: 1000n, decimals: 6 });
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, extraIxs: [second] })))).toBe('disallowed_instruction');
	});

	it('rejects two token account creations', () => {
		const mint = new PublicKey(tipAccept.asset);
		const payTo = new PublicKey(tipAccept.payTo);
		const create = () => createAtaIx({ payer: buyer.publicKey, ata: ata(payTo, mint), owner: payTo, mint: mint });
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, preIxs: [create(), create()] })))).toBe('disallowed_instruction');
	});

	it('rejects a non-idempotent token account creation', () => {
		const mint = new PublicKey(tipAccept.asset);
		const payTo = new PublicKey(tipAccept.payTo);
		const tx = buildPaymentTx({
			buyer, accept: tipAccept,
			preIxs: [createAtaIx({ payer: buyer.publicKey, ata: ata(payTo, mint), owner: payTo, mint: mint, idempotent: false })],
		});
		expect(reason(() => verify(tx))).toBe('disallowed_instruction');
	});

	it('rejects a token account creation for someone else', () => {
		const mint = new PublicKey(tipAccept.asset);
		const other = testKeypair().publicKey;
		const tx = buildPaymentTx({
			buyer, accept: tipAccept,
			preIxs: [createAtaIx({ payer: buyer.publicKey, ata: ata(other, mint), owner: other, mint: mint })],
		});
		expect(reason(() => verify(tx))).toBe('disallowed_instruction');
	});

	it('rejects a missing signature', () => {
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, signers: [] })))).toBe('bad_signature');
	});

	it('rejects a bad signature', () => {
		const tx = buildPaymentTx({ buyer, accept: tipAccept });
		tx.signatures[0][5] ^= 0xff;
		expect(reason(() => verify(tx))).toBe('bad_signature');
	});

	it('rejects a signature by the wrong key', () => {
		const tx = buildPaymentTx({ buyer, accept: tipAccept });
		const imposter = testKeypair();
		tx.signatures[0] = signEd25519(tx.message.serialize(), imposter.secretKey.slice(0, 32));
		expect(reason(() => verify(tx))).toBe('bad_signature');
	});

	it('caps compute unit limit and price', () => {
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, cuLimit: MAX_COMPUTE_UNIT_LIMIT + 1 })))).toBe('compute_budget_exceeded');
		expect(reason(() => verify(buildPaymentTx({ buyer, accept: tipAccept, cuPrice: 50_001 })))).toBe('compute_budget_exceeded');
		expect(verify(buildPaymentTx({ buyer, accept: tipAccept, cuLimit: MAX_COMPUTE_UNIT_LIMIT, cuPrice: 50_000 })).amount).toBe('1000');
	});

	it('rejects a different fee payer when the club does not sponsor', () => {
		const other = testKeypair();
		const tx = buildPaymentTx({ buyer, accept: tipAccept, feePayer: other.publicKey, signers: [other, buyer] });
		expect(reason(() => verify(tx))).toBe('fee_payer_misuse');
	});

	it('rejects address lookup tables', () => {
		const payTo = new PublicKey(tipAccept.payTo);
		const dest = ata(payTo, new PublicKey(tipAccept.asset));
		const table = new AddressLookupTableAccount({
			key: testKeypair().publicKey,
			state: { deactivationSlot: BigInt('18446744073709551615'), lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, authority: undefined, addresses: [dest] },
		});
		const tx = buildPaymentTx({ buyer, accept: tipAccept, lookupTables: [table] });
		expect(tx.message.addressTableLookups.length).toBe(1);
		expect(reason(() => verify(tx))).toBe('disallowed_instruction');
	});

	it('rejects garbage and truncated transactions', () => {
		const tx = buildPaymentTx({ buyer, accept: tipAccept });
		const raw = tx.serialize();
		expect(reason(() => verify(null, { payload: paymentPayload(Buffer.from(raw.slice(0, 50)).toString('base64'), tipAccept) }))).toBe('invalid_payload');
		expect(reason(() => verify(null, { payload: paymentPayload('AAAA', tipAccept) }))).toBe('invalid_payload');
		expect(reason(() => verify(null, { payload: paymentPayload('', tipAccept) }))).toBe('invalid_payload');
	});

	it('checks the payload envelope against the current requirements', () => {
		const tx = buildPaymentTx({ buyer, accept: tipAccept });
		const base = paymentPayload(tx, tipAccept);
		expect(reason(() => verify(null, { payload: { ...base, x402Version: 1 } }))).toBe('invalid_payload');
		expect(reason(() => verify(null, { payload: { ...base, accepted: undefined } }))).toBe('invalid_payload');
		expect(reason(() => verify(null, { payload: { ...base, accepted: { ...tipAccept, scheme: 'upto' } } }))).toBe('invalid_payload');
		expect(reason(() => verify(null, { payload: { ...base, network: NETWORKS.mainnet.caip2 } }))).toBe('wrong_network');
		expect(reason(() => verify(null, { payload: { ...base, accepted: { ...tipAccept, network: NETWORKS.mainnet.caip2 } } }))).toBe('wrong_network');
		expect(reason(() => verify(null, { payload: { ...base, accepted: { ...tipAccept, asset: NETWORKS.mainnet.usdcMint } } }))).toBe('wrong_asset');
		expect(reason(() => verify(null, { payload: { ...base, accepted: { ...tipAccept, payTo: testKeypair().publicKey.toBase58() } } }))).toBe('wrong_recipient');
		expect(reason(() => verify(null, { payload: { ...base, accepted: { ...tipAccept, amount: '1' } } }))).toBe('wrong_amount');
		expect(reason(() => verify(null, { payload: { ...base, accepted: { ...tipAccept, extra: { ...tipAccept.extra, feePayer: FEE_PAYER.publicKey.toBase58() } } } }))).toBe('fee_payer_misuse');
	});
});

describe('verifyPayment: sponsored fee payer', () => {
	const buyer = testKeypair();

	it('accepts a buyer-signed transaction and co-signs as fee payer', () => {
		const tx = buildPaymentTx({ buyer, accept: sponsoredAccept });
		expect(tx.message.staticAccountKeys[0].toBase58()).toBe(FEE_PAYER.publicKey.toBase58());
		const v = verify(tx, { config: sponsored });
		expect(v.sponsored).toBe(true);
		expect(v.payer).toBe(buyer.publicKey.toBase58());
		expect(v.feePayer).toBe(FEE_PAYER.publicKey.toBase58());
		const signed = VersionedTransaction.deserialize(Buffer.from(v.txBase64, 'base64'));
		const msg = signed.message.serialize();
		expect(verifyEd25519(msg, signed.signatures[0], FEE_PAYER.publicKey.toBytes())).toBe(true);
		expect(verifyEd25519(msg, signed.signatures[1], buyer.publicKey.toBytes())).toBe(true);
		expect(v.signature).toBe(encodeBase58(signed.signatures[0]));
		// Deterministic: the same message always maps to the same id (replay key).
		expect(verify(tx, { config: sponsored }).signature).toBe(v.signature);
	});

	it('rejects a buyer paying their own fee when the accept named a sponsor', () => {
		const tx = buildPaymentTx({ buyer, accept: sponsoredAccept, feePayer: buyer.publicKey });
		expect(reason(() => verify(tx, { config: sponsored }))).toBe('fee_payer_misuse');
	});

	it('rejects a transaction that uses the sponsor in an instruction', () => {
		const mint = new PublicKey(sponsoredAccept.asset);
		const payTo = new PublicKey(sponsoredAccept.payTo);
		// The sponsor would pay rent for the account creation.
		const tx = buildPaymentTx({
			buyer, accept: sponsoredAccept,
			preIxs: [createAtaIx({ payer: FEE_PAYER.publicKey, ata: ata(payTo, mint), owner: payTo, mint: mint })],
		});
		expect(reason(() => verify(tx, { config: sponsored }))).toBe('fee_payer_misuse');
	});

	it('rejects the sponsor as transfer authority', () => {
		const tx = buildPaymentTx({ buyer: FEE_PAYER, accept: sponsoredAccept, signers: [FEE_PAYER] });
		expect(reason(() => verify(tx, { config: sponsored }))).toBe('fee_payer_misuse');
	});

	it('still requires the buyer signature', () => {
		const tx = buildPaymentTx({ buyer, accept: sponsoredAccept, signers: [] });
		expect(reason(() => verify(tx, { config: sponsored }))).toBe('bad_signature');
	});

	it('requires a compute unit limit when a sponsored payment sets a price', () => {
		const tx = buildPaymentTx({ buyer, accept: sponsoredAccept, cuLimit: null });
		expect(reason(() => verify(tx, { config: sponsored }))).toBe('compute_budget_exceeded');
		// no price, no priority fee: the base fee alone is bounded
		expect(verify(buildPaymentTx({ buyer, accept: sponsoredAccept, cuLimit: null, cuPrice: null }), { config: sponsored }).sponsored).toBe(true);
	});

	it('checks without co-signing when given only the sponsor public key (buyer-side inspection)', () => {
		const tx = buildPaymentTx({ buyer, accept: sponsoredAccept });
		const raw = tx.serialize();
		const v = verifyTransaction(raw, { accept: sponsoredAccept, feePayer: { publicKey: FEE_PAYER.publicKey.toBase58() } });
		expect(v.payer).toBe(buyer.publicKey.toBase58());
		expect(Buffer.from(v.txBase64, 'base64').equals(Buffer.from(raw))).toBe(true);
		// a prepared transaction with something extra in it fails the same rules
		const evil = buildPaymentTx({ buyer, accept: sponsoredAccept, extraIxs: [SystemProgram.transfer({ fromPubkey: buyer.publicKey, toPubkey: FEE_PAYER.publicKey, lamports: 1 })] });
		expect(reason(() => verifyTransaction(evil.serialize(), { accept: sponsoredAccept, feePayer: { publicKey: FEE_PAYER.publicKey.toBase58() } }))).toBe('disallowed_instruction');
	});

	it('verifyTransaction is usable alone', () => {
		const tx = buildPaymentTx({ buyer, accept: sponsoredAccept });
		const v = verifyTransaction(tx.serialize(), { accept: sponsoredAccept, feePayer: sponsored.feePayer });
		expect(decodeBase58(v.signature)).toHaveLength(64);
	});
});
