# Payments with x402

Pole Club sells two things: a cover charge at the door and a dance. Both are
[x402](https://x402.org) resources. x402 brings back HTTP status `402 Payment
Required`: a client asks for a resource, the server answers with a price, the
client pays and asks again with proof of payment.

The club uses x402 version 2 with the `exact` scheme, in USDC on Solana. The club
server verifies and settles every payment itself. There is no facilitator and no
third party between the buyer's wallet and your wallet.

## Prices

| Resource | Route | Default | Variable |
|---|---|---|---|
| A dance | `GET /api/x402/dance-tip?dancer=1&dance=rumba` | $0.001 | `CLUB_TIP_PRICE` |
| The cover | `GET /api/x402/club-cover` | $0.01 | `CLUB_COVER_PRICE` (`0` opens the door for free) |

Prices are USDC amounts with up to 6 decimals. On the wire they are integer
"atomics": $0.001 is `"1000"`.

## The flow

```
browser / agent                club server                      Solana
      │  GET /api/x402/dance-tip     │                              │
      │─────────────────────────────▶│                              │
      │  402 + PAYMENT-REQUIRED      │                              │
      │◀─────────────────────────────│                              │
      │  build + sign USDC transfer  │                              │
      │  GET + PAYMENT-SIGNATURE     │                              │
      │─────────────────────────────▶│ verify offline               │
      │                              │ simulate ───────────────────▶│
      │                              │ send + confirm ─────────────▶│
      │  200 ticket + PAYMENT-RESPONSE                              │
      │◀─────────────────────────────│ broadcast tip to the room    │
```

### 1. The price

An unpaid request gets `402` with a `PAYMENT-REQUIRED` header: base64-encoded
JSON. The body carries the same JSON.

```json
{
  "x402Version": 2,
  "error": "payment_required",
  "resource": { "url": "https://club.example.com/api/x402/dance-tip?dancer=1&dance=rumba", "mimeType": "application/json" },
  "accepts": [{
    "scheme": "exact",
    "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
    "amount": "1000",
    "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    "payTo": "<CLUB_PAY_TO>",
    "maxTimeoutSeconds": 60,
    "extra": { "name": "USDC", "decimals": 6, "selfPay": true }
  }]
}
```

`network` is a CAIP-2 id. The example is devnet; mainnet is
`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` with USDC mint
`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.

### 2. The payment

The buyer signs a Solana transaction that does exactly one thing: a USDC
`TransferChecked` of `amount` from their token account to the token account of
`payTo`. Compute budget instructions may set a compute limit and priority fee.

Who pays the network fee depends on `extra`:

- **`extra.feePayer` present** (the server has `CLUB_FEE_PAYER_KEY`): the
  transaction's fee payer is that address. The buyer signs as the transfer
  authority only and needs no SOL. This is what standard x402 Solana clients
  such as `@x402/svm` expect.
- **`extra.selfPay: true`** (no fee payer configured): the buyer is the fee
  payer and needs a little SOL, about 0.000005 SOL per payment.

The browser checkout asks the server to build the transaction
(`POST /api/x402-checkout?action=prepare`), has the wallet sign it, and wraps it
in a payment payload (`action=encode`). Agents can build it themselves; see
[examples/tip-agent.mjs](../examples/tip-agent.mjs).

The buyer then repeats the request with header
`PAYMENT-SIGNATURE: base64(PaymentPayload)` (the legacy `X-PAYMENT` header is
also accepted):

```json
{
  "x402Version": 2,
  "scheme": "exact",
  "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "resource": { "url": "…" },
  "accepted": { "…the accept you chose…": "" },
  "payload": { "transaction": "<base64 serialized transaction>" }
}
```

### 3. Verification

Before anything touches the network, the server checks the transaction offline:

- It decodes as a Solana transaction and every instruction is allowed: compute
  budget, at most one idempotent creation of the recipient's token account, and
  exactly one `TransferChecked`.
- The transfer moves the configured mint, to the associated token account of
  `CLUB_PAY_TO`, for exactly the price, with 6 decimals. Token and Token-2022
  programs are both recognised.
- Compute budget settings are under the caps, so a buyer cannot burn a
  sponsor's SOL on priority fees.
- The buyer's Ed25519 signature is valid.
- When the server sponsors the fee, its fee payer appears in no instruction, so
  the transaction cannot spend the sponsor's own funds.
- The payload's network and accepted requirements match what the server
  currently charges.
- The transaction signature has never been seen before. It is reserved in the
  store before sending, so two concurrent submissions of the same payment
  cannot both succeed.

### 4. Settlement

The server simulates the transaction, sends it, re-sends it every two seconds
and waits for `confirmed` status until the blockhash expires. Only then does it
record the payment and return the resource. If anything fails, the buyer gets
`402` with a reason code and a fresh `PAYMENT-REQUIRED` header, and nothing is
recorded as a tip.

### 5. The receipt

The `200` response carries the resource (the dance ticket or the door pass) and a
`PAYMENT-RESPONSE` header (also sent as `X-PAYMENT-RESPONSE`):

```json
{ "success": true, "transaction": "<signature>", "network": "solana:…", "payer": "<buyer address>" }
```

The tip is written to the store and broadcast to everyone in the room.

## Error codes

| Code | Meaning |
|---|---|
| `payment_required` | No payment was sent |
| `invalid_payload` | The header is not valid base64 JSON, or the transaction does not decode |
| `wrong_network` | The payment is for another network |
| `wrong_asset` | The transfer is not the configured USDC mint |
| `wrong_recipient` | The transfer does not go to the token account of `CLUB_PAY_TO` |
| `wrong_amount` | The amount is not exactly the price |
| `disallowed_instruction` | The transaction does something besides paying |
| `bad_signature` | A required signature is missing or invalid |
| `fee_payer_misuse` | The sponsored fee payer is used by an instruction |
| `replayed` | This transaction was already submitted |
| `insufficient_funds` | Not enough USDC, or not enough SOL for a self-paid fee |
| `simulation_failed` | The network rejected the transaction in simulation |
| `settlement_timeout` | The transaction did not confirm before its blockhash expired |

## The door

`/api/x402/club-cover` works like a tip. After settlement the bouncer checks the
paying wallet against the ban list and counts its earlier tips to pick a tier:
newcomer (no tips), regular (1 to 9) or VIP (10 or more). A banned wallet gets
`admitted: false`; the payment is not refunded. A pass is valid for six hours and
the browser remembers it, so a reload does not charge again.

With `CLUB_COVER_PRICE=0` the door is free: the route returns a pass with
`free: true` and no payment.

## Demo mode

With `CLUB_PAYMENTS=demo` (the default) every paid route answers `200` straight
away with `demo: true` and no payer. Nothing touches Solana. The static demo
build behaves the same way inside the browser.

## Going live on mainnet

1. Use a wallet you control for `CLUB_PAY_TO` and make sure its USDC token
   account exists: receive any amount of USDC once, or create the account in
   your wallet.
2. Set `SOLANA_RPC_URL` to your own RPC endpoint. Public endpoints rate-limit
   sending and confirming.
3. Optional: fund a separate fee-payer wallet with a little SOL and point
   `CLUB_FEE_PAYER_KEY` at its keypair file.
4. Use Postgres (`DATABASE_URL`) so the replay guard and the ledger survive
   restarts.
5. Test the whole flow on devnet first: [tutorial 2](tutorials/02-accept-real-tips-on-devnet.md).
