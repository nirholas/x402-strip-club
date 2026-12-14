# API reference

<!-- description: Every HTTP route of an x402 Strip Club server: the paid x402 routes, checkout helpers, the live room (tips, SSE stream, leaderboard), discovery, admin and rate limits. -->

All routes return JSON unless noted. Errors look like this:

```json
{ "ok": false, "error": "unknown_dance", "message": "Unknown dance \"tango\". Pick one of: hiphop, rumba, …" }
```

Every `/api/*` route sends `Access-Control-Allow-Origin: *` and exposes the
`PAYMENT-REQUIRED`, `PAYMENT-RESPONSE` and `X-PAYMENT-RESPONSE` headers, so you
can call the club from any origin.

## Paid routes

Paid routes follow the x402 flow described in [payments-x402.md](payments-x402.md).
In demo mode they answer directly.

### `GET /api/x402/dance-tip`

Books one routine.

| Query | Values |
|---|---|
| `dancer` | `1`, `2` or `3` |
| `dance` | `hiphop`, `rumba`, `silly`, `thriller`, `capoeira`, `offabean`, `twerk`, `spin`, `climb`, `combo` |

Response, a ticket:

```json
{
  "ok": true,
  "ticketId": "a3f3d6c2-1f1b-4f10-9b6c-1b1f5e0c9c34",
  "dancer": "1",
  "dance": "spin",
  "clip": "capoeira",
  "label": "Spin",
  "loop": false,
  "durationSec": 10,
  "track": "pole",
  "sequence": [{ "clip": "capoeira", "durationSec": 6 }, { "clip": "dance", "durationSec": 4 }],
  "startsAt": "2026-12-14T18:42:09.000Z",
  "endsAt": "2026-12-14T18:42:19.000Z",
  "payer": "<buyer address>",
  "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "amountAtomics": "1000",
  "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  "transaction": "<signature>"
}
```

`pole: true` marks pole routines, `sequence` lists the steps of chained routines
and `demo: true` marks simulated tips.

### `GET /api/x402/club-cover`

Pays the cover and returns a door pass.

```json
{
  "ok": true,
  "admitted": true,
  "banned": false,
  "reason": null,
  "tier": "regular",
  "visits": 4,
  "passId": "…",
  "issuedAt": "2026-12-14T18:42:09.000Z",
  "expiresAt": "2026-12-15T00:42:09.000Z",
  "payer": "<buyer address>",
  "network": "solana:…",
  "amountAtomics": "10000",
  "asset": "…",
  "transaction": "<signature>"
}
```

`tier` is `newcomer`, `regular`, `vip` or `banned`. A free door adds `free: true`.
A banned wallet gets `admitted: false` and `transaction: null`: the bouncer checks
the ban list before settling, so a banned wallet is never charged.

## Checkout helpers

Used by the browser checkout. Agents that can build Solana transactions do not
need them.

### `POST /api/x402-checkout?action=prepare`

Body: `{ "accept": <one entry of accepts>, "buyer": "<wallet address>" }`

Returns an unsigned transaction for the buyer's wallet to sign:

```json
{ "tx_base64": "…", "self_pay": true, "fee_payer": "<address>", "network": "solana:…", "blockhash": "…", "lastValidBlockHeight": 123456 }
```

`accept` must be one of the club's current accepts (`400 invalid_accept`
otherwise), so the route cannot be used to build arbitrary transactions. Each
call returns a unique transaction (the compute budget is jittered), so two
identical tips in the same second are two payments, not one. In demo mode the
route answers `409 payments_disabled`.

### `POST /api/x402-checkout?action=encode`

Body: `{ "accept": …, "signed_tx_base64": "…", "resource_url": "…" }`

Returns `{ "x_payment": "<base64 PaymentPayload>" }`, the value for the
`PAYMENT-SIGNATURE` header. The signed transaction is verified first, so a wrong
signature or a modified transfer fails here with the same reason codes as the
paid route (`bad_signature`, `wrong_amount`, ...) and status `400`.

### `POST /api/solana-rpc`

A JSON-RPC proxy to the server's RPC, limited to the read methods the checkout
needs (`getLatestBlockhash`, `getBalance`, `getTokenAccountBalance`,
`getTokenAccountsByOwner`, `getAccountInfo`, `getSignatureStatuses`,
`getMinimumBalanceForRentExemption`) and rate limited. Batches of up to 10
calls are accepted. Other methods get JSON-RPC error `-32601`; an unreachable
upstream RPC answers `502`.

## The room

### `GET /api/club/config`

What the browser needs to render prices and take payments:

```json
{
  "name": "x402 Strip Club",
  "payments": "x402",
  "network": "devnet",
  "caip2": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "payTo": "…",
  "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  "decimals": 6,
  "prices": { "tip": "1000", "cover": "10000" },
  "feeSponsored": false,
  "dancers": [{ "id": "1", "name": "Nyx" }, { "id": "2", "name": "Ari" }, { "id": "3", "name": "Sable" }],
  "styles": [{ "key": "twerk", "label": "Pole Twerk", "durationSec": 12, "track": "pole", "pole": true }],
  "assetOrigin": "https://three.ws",
  "rpcProxy": "/api/solana-rpc",
  "static": false
}
```

### `GET /api/club/tips`

Recent tips, newest first. Query: `limit` (1 to 100, default 20), `dancer`.

```json
{ "tips": [{ "ticket_id": "…", "dancer": "2", "dance": "rumba", "label": "Rumba", "clip": "rumba",
            "payer": "…", "agent": false, "amount_atomics": "1000", "asset": "<USDC mint>",
            "network": "solana:…", "transaction": "…",
            "started_at": "…", "ends_at": "…", "created_at": "…", "demo": false,
            "durationSec": 14, "track": "rumba" }] }
```

`clip` is the animation clip the dancer plays and `asset` the token mint that was
paid. `agent` (and the leaderboard's `agent_tip_count`) keep the original club's
response shape; this server does not tell agents from humans, so they are always
`false` and `0`.

### `GET /api/club/tips/stream`

Server-Sent Events. Events:

| Event | Data |
|---|---|
| `hello` | `{ "ts": 1765737729000 }` on connect |
| `tip` | A tip row, as in `/api/club/tips` |
| `presence` | `{ "count": 12 }` when the number of viewers changes |

A `:hb` comment every 15 seconds keeps proxies from closing the connection. A
client that stops reading is disconnected once more than 256 KiB is waiting to
be sent; `EventSource` reconnects on its own.
Browsers reconnect automatically.

### `GET /api/club/leaderboard`

Query: `window` = `hour`, `day`, `week` or `all` (default `all`). One row per
dancer, highest total first.

```json
{ "window": "day", "rows": [{ "dancer": "2", "display_name": "Ari", "total_atomics": "5000", "tip_count": 5, "agent_tip_count": 0, "unpaid_atomics": "0" }] }
```

### `POST /api/club/presence`

Body: `{ "session": "<random id per tab>" }`. Returns `{ "count": 12, "counted": true }`.
Tabs send this every 15 seconds; a tab that stops is dropped after 30 seconds.
`counted: false` means the per-address or global cap was reached.

## Discovery and operations

| Route | Returns |
|---|---|
| `GET /api/health` | `{ "ok": true, "payments": "x402", "network": "devnet", "store": "postgres", "version": "1.0.0" }` |
| `GET /.well-known/x402` | The paid resources and their current `accepts`, for x402 clients and agent directories |
| `GET /openapi.json` | OpenAPI 3.1 description of the API |
| `GET /llms.txt` | A plain-text guide for language models |
| `GET /metrics` | Prometheus metrics: tips, settled and failed payments by reason, landed-but-uncollected payments, SSE clients, viewers, requests by route and status. Needs `Authorization: Bearer <CLUB_METRICS_TOKEN>` when that is set |

## Admin

Enabled when `CLUB_ADMIN_TOKEN` is set. Send `Authorization: Bearer <token>`.

| Route | Effect |
|---|---|
| `GET /api/admin/bans` | List bans |
| `POST /api/admin/bans` | Body `{ "wallet": "…", "reason": "…" }`. Bans a wallet at the door |
| `DELETE /api/admin/bans?wallet=…` | Lifts a ban |

## Rate limits

Requests are limited per client IP with token buckets. Over the limit you get
`429` with `Retry-After`. Set `CLUB_TRUST_PROXY=1` behind a reverse proxy, or
every visitor shares the proxy's address. IPv6 clients are counted per `/64`
network, since one host usually controls a whole `/64`.

`POST /api/solana-rpc` spends one token of its `rpc` bucket per call in a batch
(burst 60, refilling 5 per second), so a batch of ten costs ten.
