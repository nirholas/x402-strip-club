# Build contract (internal, delete before release)

Standalone "Pole Club" (three.ws-club): three.js nightclub, tips are x402 v2 `exact`
USDC payments on Solana. Repo: /home/nich/three-ws-club. node_modules, dist, dist-static
are symlinks into a scratch dir; never write large files into /home (disk ~60 MB free).
Node 26, ESM everywhere (`"type": "module"`). Tabs for indentation, single quotes.
Commit identity is configured; do NOT commit or push, the lead does that.

## Layout

```
shared/            isomorphic (no Node/DOM APIs). EXISTS: styles.js, networks.js, money.js, door.js
server/            Node server (node:http, no framework)   -> server agent
  index.mjs        entry: loadConfig(process.env) → createServer → listen; serves dist/ in prod
  app.mjs          createApp({ config, store, solana? }) → { handle(req,res), close() }; testable, no listen
  config.mjs       env parsing + validation (throws readable errors)
  ...              routes/, x402/, store/, sse, presence, rate-limit, discovery, metrics as you see fit
  migrations/*.sql + migrate.mjs (`npm run db:migrate`)
src/               browser client (Vite)                    -> client agent
  main.js          NEW entry: load config, install checkout, then import club-entrance/club-gate/club
  config.js        NEW runtime config (window.CLUB_CONFIG)
  pay/             NEW checkout implementing window.X402.pay
  static-api/      NEW in-browser API for the static demo build (CLUB_STATIC=1)
index.html         NEW, adapted from three.ws pages/club.html  -> client agent
vite.config.js     NEW; dev server mounts server/app.mjs as middleware (demo mode) -> client agent
tests/             vitest. tests/server/*.test.js -> server agent; tests/client/*.test.js -> client agent
examples/tip-agent.mjs  Node script that pays a tip from a keypair file -> server agent
```

## Environment (server/config.mjs)

| var | default | meaning |
|---|---|---|
| PORT | 8787 | |
| HOST | 0.0.0.0 | |
| CLUB_PAYMENTS | demo | `demo` (paid routes free, ticket.demo=true) or `x402` |
| SOLANA_NETWORK | mainnet | `mainnet` or `devnet` (shared/networks.js) |
| SOLANA_RPC_URL | network default | server-side RPC (simulate/send/confirm/blockhash) |
| CLUB_PAY_TO | — | required when x402: base58 wallet that receives USDC (its USDC ATA must exist) |
| CLUB_TIP_PRICE | 0.001 | USDC per dance |
| CLUB_COVER_PRICE | 0.01 | USDC cover; `0` = free door (no payment, pass still issued) |
| CLUB_FEE_PAYER_KEY | — | optional: path to a Solana keypair JSON (or base58 secret). When set, the server sponsors tx fees (accept.extra.feePayer = its pubkey) and co-signs at settle, which is what standard @x402/svm clients expect. When unset, buyers pay their own fee (accept.extra.feePayer omitted, extra.selfPay = true) |
| DATABASE_URL | — | Postgres; when set the store is Postgres, else memory |
| CLUB_ASSET_ORIGIN | https://three.ws | where avatars/animations/explore load from (CORS `*`) |
| CLUB_NAME | Pole Club | shown in checkout + discovery |
| CLUB_PUBLIC_URL | — | absolute base URL for discovery docs (else derived from Host) |
| CLUB_TRUST_PROXY | 0 | `1` = take client IP from X-Forwarded-For |
| CLUB_ADMIN_TOKEN | — | enables admin routes (bans) with `Authorization: Bearer <token>` |
| LOG_LEVEL | info | |

## HTTP API (same paths in server, dev middleware and static-api)

All JSON. Errors: `{ ok:false, error:'<code>', message:'<human text>' }` with proper status.
CORS: `Access-Control-Allow-Origin: *` on /api/*, expose `PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE`.

- `GET /api/health` → `{ ok:true, payments:'demo'|'x402', network, store:'memory'|'postgres', version }`
- `GET /api/club/config` → ClubConfig:
  ```
  { name, payments:'demo'|'x402', network:'mainnet'|'devnet', caip2, payTo|null, asset (USDC mint),
    decimals:6, prices:{ tip:'1000', cover:'10000' } (atomics strings), feeSponsored:boolean,
    dancers:[{id:'1',name:'Dylan'},{id:'2',name:'Nich'},{id:'3',name:'Boss Vernington'}],
    styles:[{key,label,durationSec,track,pole?}], assetOrigin, rpcProxy:'/api/solana-rpc', static:false }
  ```
- `GET /api/club/tips?limit=1..100&dancer=` → `{ tips: TipRow[] }` newest first
- `GET /api/club/tips/stream` SSE. events: `hello {ts}`, `tip TipRow`, `presence {count}`; `:hb` comment every 15s
- `GET /api/club/leaderboard?window=hour|day|week|all` → `{ window, rows:[{dancer, display_name, total_atomics:'…', tip_count, agent_tip_count:0, unpaid_atomics:'0'}] }` one row per dancer, sorted by total desc then dancer asc
- `POST /api/club/presence {session}` → `{ count, counted }` (TTL 30s, 12 sessions/IP, 5000 max)
- `GET /api/x402/dance-tip?dancer=1..3&dance=<style>` PAID (tip price) → Ticket (shared/styles.js buildTicket) 
- `GET /api/x402/club-cover` PAID (cover price; free when price 0) → Pass `{ ok, admitted, banned, reason, tier, visits, passId, issuedAt, expiresAt, payer, network, amountAtomics, asset, transaction, free?:true, demo?:true }`
- `POST /api/x402-checkout?action=prepare {accept, buyer}` → `{ tx_base64, self_pay:boolean, blockhash, lastValidBlockHeight }` unsigned (or fee-payer-unsigned) v0 tx: ComputeBudget setComputeUnitLimit + setComputeUnitPrice, (createAssociatedTokenAccountIdempotent for payTo ATA is NOT included), TransferChecked buyerATA→payTo ATA, amount=accept.amount, decimals 6, authority=buyer. feePayer = server fee payer if sponsored else buyer.
- `POST /api/x402-checkout?action=encode {accept, signed_tx_base64, resource_url}` → `{ x_payment }` base64(JSON PaymentPayload)
- `POST /api/solana-rpc` JSON-RPC proxy to SOLANA_RPC_URL, allowlist: getLatestBlockhash, getBalance, getTokenAccountBalance, getTokenAccountsByOwner, getAccountInfo, getSignatureStatuses, getMinimumBalanceForRentExemption. Rate limited.
- `GET /.well-known/x402` discovery doc (x402 v2 resources list with accepts), `GET /openapi.json`, `GET /llms.txt` (serve repo llms.txt)
- `GET /metrics` Prometheus text (tips_total, payments_settled_total, payments_failed_total{reason}, sse_clients, presence_viewers, http_requests_total{route,status})
- Admin (only when CLUB_ADMIN_TOKEN): `GET/POST/DELETE /api/admin/bans` `{wallet, reason}`

TipRow: `{ ticket_id, dancer, dance, clip, label, payer, network, amount_atomics, asset, transaction, started_at, ends_at, created_at, agent:false, demo:boolean, durationSec, track, pole?, sequence? }` (snake_case, choreography merged via styleChoreography).

### x402 v2 flow (exact scheme, SVM)

1. Unpaid request → `402`, header `PAYMENT-REQUIRED: base64(JSON PaymentRequired)`, body same JSON:
   ```
   { x402Version:2, error:'payment_required', resource:{ url, description, mimeType:'application/json' },
     accepts:[{ scheme:'exact', network:caip2, amount:'1000', asset:usdcMint, payTo, maxTimeoutSeconds:60,
                extra:{ name:'USDC', decimals:6, feePayer?:<server fee payer>, selfPay?:true } }] }
   ```
2. Client builds + signs tx, sends the same request with header `PAYMENT-SIGNATURE: base64(JSON PaymentPayload)`
   (also accept legacy `X-PAYMENT`). PaymentPayload:
   `{ x402Version:2, scheme:'exact', network, resource:{url}, accepted:<the accept>, payload:{ transaction:<base64 v0 tx> } }`
3. Server verifies offline: decodes tx; instructions are only ComputeBudget (limit ≤ 200_000 CU... cap price ≤ 50_000 microlamports/CU) + exactly one TransferChecked (Token or Token-2022 program) with mint = asset, destination = ATA(payTo, mint), amount = required amount exactly, decimals 6; optional createIdempotent ATA for payTo allowed; no other instructions. Buyer (transfer authority) signature present and valid (Ed25519 via node:crypto). When sponsored: fee payer = server key, fee payer not referenced by any instruction account, server signs. When self-pay: fee payer = authority. Network + accepted must match current requirements. Replay: tx signature (first signature) recorded in the store with a unique key; a reused signature → 402 `replayed`.
4. Settle: simulateTransaction (sigVerify true, replaceRecentBlockhash false) → sendRawTransaction (skipPreflight true, maxRetries 0, resend every 2s) → confirm at `confirmed` within blockhash validity (≤ 60s) → record payment. Failure at any stage → 402 with `error` reason code and `message`; nothing recorded as a tip.
5. Success → 200 JSON resource with `PAYMENT-RESPONSE` and `X-PAYMENT-RESPONSE` headers = base64(JSON `{ success:true, transaction:<sig>, network, payer }`).

Demo mode: paid routes skip 1-4 and return the resource with `demo:true`, payer null.

## window.X402.pay (client checkout, src/pay/)

`X402.pay({ endpoint, method='GET', merchant, action, autoConnect, autoClose }) → Promise<{ ok:true, result, payment }>`
rejects with `Error` whose `.code === 'cancelled'` when the user closes the modal. In demo mode
it just fetches the endpoint (short "demo tip" toast, no wallet). In x402 mode: fetch → 402 → pick
the Solana accept for config.network → detect wallet (Wallet Standard via @wallet-standard/app
getWallets() with `solana:signTransaction`, then injected window.phantom?.solana / window.solflare /
window.backpack) → POST prepare → wallet signs → POST encode → re-request with PAYMENT-SIGNATURE.
Modal in a shadow root, accessible (focus trap, Esc closes, aria-live progress), shows price,
merchant, network, fee note when self_pay, explorer link on success, clear errors (no wallet,
insufficient USDC, rejected, expired blockhash, settlement failed).

## Static demo (CLUB_STATIC=1 → dist-static/, served from any sub-path, e.g. GitHub Pages /three-ws-club/demo/)

src/static-api/ intercepts same-origin `fetch` for `/api/*` (relative to import.meta.env.BASE_URL)
and `EventSource` for the tips stream, implementing the API above in memory (payments = demo)
using shared/. Tabs of the same origin share the room through BroadcastChannel('pole-club').
Leaderboard/tips persist in localStorage. Vite `base: './'` so it works under any sub-path;
every root-absolute asset path in src/ (/club/..., /three/...) must resolve against BASE_URL.
