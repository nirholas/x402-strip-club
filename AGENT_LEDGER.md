# x402-strip-club — agent ledger
Last run: 2026-12-14 · Status: in progress

Three sessions share this pass. Server/security/CI/deps items are prefixed **[server]**;
docs/site/presentation/distribution items **[docs]**; browser client/UX/e2e items **[client]**.

## Project
x402 Strip Club is a self-hostable browser 3D nightclub (three.js + Vite client, dependency-light
`node:http` server) where avatar dancers perform when someone tips $0.001 USDC over the x402 v2
HTTP payment protocol (`exact` scheme) on Solana. Humans pay with a browser wallet; AI agents pay
the HTTP 402 directly or through the bundled MCP server (stdio `bin/mcp.mjs`, Streamable HTTP
`/mcp`). Demo mode needs no wallet; a static build runs the API in the page. Build/test:
`npm install`, `npm test` (vitest, 372 tests at 1118f1b), `npm run check`, `npm run build`,
`npm run build:static`, `npm run test:e2e` (Playwright), `npm start` (server on :8787,
`CLUB_PAYMENTS=demo` by default). Node 20+ (developed on 26). Kind: app + HTTP API + MCP server.

## Done
- [client] 965ac66 Tip feed, leaderboard and dancer name/bio text HTML-escaped before innerHTML in src/club.js (defence in depth; lite view already escaped). Test: tests/client/escaping.test.js.
- [client] 0a39b18 PNG app icons (180/192/512/maskable) from favicon.svg via scripts/build-icons.mjs; manifest + apple-touch-icon wired.
- [client] f69764d Checkout never double-charges: after the signed payment is sent, timeouts/network drops/settlement_timeout "may still land"/replayed "being settled" offer **Check again** (same PAYMENT-SIGNATURE); one checkout at a time (`busy`); no "Paid" without a receipt; server messages shown; no cross-network accept fallback; `wrong_network` for a wallet on the wrong cluster; "Use another wallet". Tests: tests/client/pay.test.js.
- [client] 430084e Agent profile links http(s) only (safeHref, blocks javascript:); stage tag uses configured tip price; style selects 16px on phones (no iOS zoom). Test: tests/client/hardening.test.js.
- [client] 11d0e59 Denied door gets "Back to the alley" + Escape + focus; avatar and agent pickers trap and restore focus (src/shared/focus-trap.js); Escape in a picker no longer resets the camera. Test: tests/client/focus-trap.test.js.
- [client] 534e9ae ?demo/?express skip only the alley (not the cover) on x402 clubs with a paid cover (coverEnforced); exact BigInt USD formatting in the 3D club; late-registering wallets continue the checkout; lite leaderboard refresh debounced. Tests: tests/client/gate.test.js, pay.test.js.
- [client] 2df87f8 Checkout follows the server's `retrySamePayment` flag (message regex kept as fallback for older clubs like three.ws) and waits out 429 `payment_in_progress` (Retry-After, up to 5 resends of the same payment).
- [client] d5d8668 e2e waits scale with `E2E_SLOW` (the SwiftShader 3D club needs ~53 s to start at load ~60).
- [client] ef4f3f7 CHANGELOG Unreleased: Fixed/Added entries for all client changes.

## Verified
- [docs] 2026-12-14 baseline at 1118f1b: `npx vitest run` → 25 files, 372 tests pass.
- [client] 2026-12-14 at 2df87f8: `npx vitest run` → 422 tests pass (one earlier run hit a stdio-MCP timeout under load ~40; passed alone, fixed by [server]). `npm run build` and `npm run build:static` succeed. `node scripts/check.mjs` passes.
- [client] 2026-12-14 at d5d8668: `E2E_SLOW=5 npm run test:e2e` → 19/19 (no-JS guide, 2D lite club, demo tip + feed + leaderboard, second tab live, reload persistence, presence, skip link, 3D club start, 3D demo tip, no console errors, every local request 200) at load average ~60.
- [client] Screenshots (static demo, lite mode, desktop 1366×800 and phone 390×844) looked right; header icon emoji render as boxes only because headless Chromium has no emoji font.

## Failed
- [client] 3D screenshots time out under load (SwiftShader frame takes >120 s at load ~60); the 3D flow itself is verified by e2e. Retake on a quiet machine.

## Skipped
- [client] App i18n → all UI copy is English and inline in templates; extracting strings is a large change for an uncertain audience. Backlog.
- [client] CSP → belongs in server response headers ([server] scope); wallet extensions, WASM decoders and the asset origin need a tested policy.
- [client] Service worker/offline → the club needs the live API and asset origin; a manifest + icons is enough for install.
- [client] Dead code flagged by audit: `wallet:changed` listener in club-gate.js (nothing dispatches it) and club-entrance switch container. Left in place: harmless, and the listener is the hook a future wallet-switch event needs.

## Awaiting owner
- [client] Real wallet signing: test the checkout with Phantom/Solflare/Backpack on devnet (needs a funded devnet wallet with devnet USDC; `CLUB_PAYMENTS=x402 SOLANA_NETWORK=devnet CLUB_PAY_TO=<your wallet> npm start`, then tip from the browser). Fakes cover the flow in tests/client/pay.test.js.

## Backlog
- [client] (M impact / M effort) Extract UI strings for i18n (es, pt-BR, ja, ko, zh-CN match the translated READMEs).
- [client] (M/S) Retake README screenshot + mobile screenshots on a quiet machine (scripts/render-media.mjs is [docs]).
- [client] (L/S) Dispatch `wallet:changed` from the checkout when the paying wallet changes, so a cover pass bound to another wallet is cleared.
- [client] (L/S) Drop three.js's duplicate Draco/Basis decoder copies from the build (~1.9 MB never fetched).

## Ideas for other repos
- [client] "Check again with the same payment" pattern for any x402 browser checkout: keep the sent PAYMENT-SIGNATURE, treat timeouts/network errors/`retrySamePayment` as pending, never auto-sign a second transaction (src/pay/index.js).
- [client] Tiny dependency-free focus trap (src/shared/focus-trap.js) and `safeHref` for third-party links.
- [client] `E2E_SLOW` multiplier for Playwright waits on loaded/shared machines.
