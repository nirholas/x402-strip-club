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
- [docs] 1118f1b public homepage/demo links → https://three.ws/club; doc-page links → GitHub Markdown (Pages 404s); repo homepage set to three.ws/club.
- [docs] 8de9ebb AGENTS.md, .cursor rule and Copilot instructions cited the deleted CONTRACT.md; now docs/api.md + docs/payments-x402.md. Added GEMINI.md (points at AGENTS.md).
- [docs] 2e19bd6 README/skill said the paid route returns 402; a demo club answers 200 and books free. Now says "x402 mode". Found that tip-agent `--dry-run` booked in demo mode → reported, fixed by [server].
- [docs] 66399d9 YAML issue forms (mode + /api/health output), SUPPORT.md, ROADMAP.md, .devcontainer (Codespaces), .editorconfig. Repo settings: enabled private vulnerability reporting (SECURITY.md's advisory link 404'd for reporters), created `triage` label.
- [docs] b592b03 README: "Why this?", FAQ, Codespaces button, roadmap/support links.
- [docs] 8c51362, 3dcf4b2, 1af83de, 99ee818, this commit: docs follow every [server]/[client] behaviour change (USDC-only payer, caps count handed-over payments, CU limit rule, Check again / busy / wrong_network / charged:false, payment_in_progress 429, retrySamePayment, stale pending resume, 70 s shutdown + `docker stop -t 75`, memory-store and CLUB_PUBLIC_URL warnings, MCP batch cap 20/4, RPC cost per call, IPv6 /64, SSE 256 KiB). Troubleshooting used to tell operators to "ask them to tip again" after settlement_timeout (double-charge advice) — rewritten.
- [docs] db66e55 condensed READMEs in zh-CN, ja, ko, es, pt-BR + switcher; docs/launch/ kit (copy, listings with exact awesome-list entries, Show HN/PH/Reddit/X/LinkedIn drafts, article, video script); server.json → registry schema 2025-12-11; glama.json.
- [docs] 99ee818 tests/docs/drift.test.js (env vars in docs + .env.example, routes in api.md, MCP tools in mcp.md + README, llms-full.txt fresh, package/server/plugin/gemini versions agree, translation links); site: live-club CTA + footer link, explicit `<!-- description: -->` meta descriptions for six docs.
- [docs] 1008c08 skill, docs/agents.md and llms.txt: never sign a second payment; follow retrySamePayment / payment_in_progress; USDC only.
- [docs] 1866ca9 tests/docs/api-examples.test.js: docs/api.md JSON examples vs real demo-server responses. Found undocumented tip fields `agent`, `asset`, `clip`; `agent`/`agent_tip_count` are hard-coded false/0 here, now said plainly; dropped "agent or human" from the recent_tips row. ?express + paid cover, E2E_SLOW documented.
- [docs] 7d90431 drift test caught CLUB_METRICS_TOKEN (0f5c2f4) undocumented → documented; Node 22+ everywhere after engines >=22 (1e58175).
- [docs] Ran a read-only server audit (4 high, 4 medium, 10 low; 3 reproduced by PoC) and a client audit (3 high, 9 medium); forwarded to [server] and [client], who fixed them (2f725cc, 9cb93b5, 7a3e62c, 965ac66, f69764d, 11d0e59, 534e9ae, 2df87f8).

## Verified
- [docs] 2026-12-14 baseline at 1118f1b: `npx vitest run` → 25 files, 372 tests pass.
- [client] 2026-12-14 at 2df87f8: `npx vitest run` → 422 tests pass (one earlier run hit a stdio-MCP timeout under load ~40; passed alone, fixed by [server]). `npm run build` and `npm run build:static` succeed. `node scripts/check.mjs` passes.
- [client] 2026-12-14 at d5d8668: `E2E_SLOW=5 npm run test:e2e` → 19/19 (no-JS guide, 2D lite club, demo tip + feed + leaderboard, second tab live, reload persistence, presence, skip link, 3D club start, 3D demo tip, no console errors, every local request 200) at load average ~60.
- [client] Screenshots (static demo, lite mode, desktop 1366×800 and phone 390×844) looked right; header icon emoji render as boxes only because headless Chromium has no emoji font.
- [docs] Before changes (1118f1b): `npm run build`, `build:static`, `build:site` OK; `npm run test:e2e` 18/19 (FAIL: "WebGL: tip a dancer", locator timeout; Playwright chromium-headless-shell 1259 had to be installed to scratch).
- [docs] Ran the server like a new user: demo mode health/tip/leaderboard/MCP tools/list OK; x402 devnet mode returns 402 with devnet USDC mint and warns that CLUB_PAY_TO has no token account; tip-agent quote OK.
- [docs] Full suite after 99ee818: `npx vitest run --maxWorkers=2` → 30 files, 439 tests pass. `npx vitest run tests/docs` 11/11 at 7d90431; `npm run check` passes (Markdown links, CHANGELOG) after every docs commit; `npm run build:site` 17 pages, unique titles/descriptions, one h1 each, canonical + JSON-LD, 404, robots (AI crawlers allowed), sitemap.

## Failed
- [client] 3D screenshots time out under load (SwiftShader frame takes >120 s at load ~60); the 3D flow itself is verified by e2e. Retake on a quiet machine.
- [docs] Full `npx vitest run` was killed (exit 137) once while the machine ran at load ~90 with other sessions; re-run with `--maxWorkers=2` passed (see Verified).

## Skipped
- [client] App i18n → all UI copy is English and inline in templates; extracting strings is a large change for an uncertain audience. Backlog.
- [client] CSP → belongs in server response headers ([server] scope); wallet extensions, WASM decoders and the asset origin need a tested policy.
- [client] Service worker/offline → the club needs the live API and asset origin; a manifest + icons is enough for install.
- [client] Dead code flagged by audit: `wallet:changed` listener in club-gate.js (nothing dispatches it) and club-entrance switch container. Left in place: harmless, and the listener is the hook a future wallet-switch event needs.
- [docs] FUNDING.yml → owner has not said the project takes sponsorship.
- [docs] CODEOWNERS → single maintainer.
- [docs] all-contributors, welcome/stale bots, star-history chart → third-party apps/services; optional, owner's call.
- [docs] Deploy-to-Render/Railway buttons → need account-specific config; Docker + Compose already documented.
- [docs] Docs-site search, versioned docs → 17 pages, one major version.
- [docs] hreflang → translations are GitHub READMEs, not site pages.

## Awaiting owner
- [client] Real wallet signing: test the checkout with Phantom/Solflare/Backpack on devnet (needs a funded devnet wallet with devnet USDC; `CLUB_PAYMENTS=x402 SOLANA_NETWORK=devnet CLUB_PAY_TO=<your wallet> npm start`, then tip from the browser). Fakes cover the flow in tests/client/pay.test.js.
- [docs] Publish to npm (`npm publish` from clean main; needs npm login) — prerequisite for most MCP directories.
- [docs] MCP Registry: `mcp-publisher login github && mcp-publisher publish` (after npm). Steps in docs/launch/listings.md.
- [docs] Smithery (deploy from smithery.yaml), Glama (claim via glama.json), PulseMCP and mcp.so submissions; awesome-list PRs (punkpeye/awesome-mcp-servers "Gaming", xpaysh/awesome-x402 "Games & On-Chain Apps", Merit-Systems/awesome-x402) — exact entry text in docs/launch/listings.md.
- [docs] Gemini CLI gallery: `gh repo edit nirholas/x402-strip-club --add-topic gemini-cli-extension`.
- [docs] Upload `docs/media/banner.png` (1280×640) as the GitHub social preview (Settings → General; web UI only).
- [docs] Host the docs site + static demo: Pages workflow exists but Actions billing is locked; or set `SITE_URL` and deploy `_site/` elsewhere (scripts/build-site.mjs). Until then the site's canonical URLs point at nirholas.github.io and 404.
- [docs] Checked 2026-12-14: three.ws answers the club's paid routes (402 on /api/x402/dance-tip, /.well-known/x402 200), but https://three.ws/mcp is three.ws's own paid MCP server, not the club's, and /club/mcp is the page. Launch posts must not tell people to add three.ws/mcp as the club connector; a hosted club /mcp still needs a deploy (owner).
- [docs] Open the 5 good-first-issues drafted in docs/launch/listings.md; optionally enable GitHub Discussions.
- [docs] Post the launch drafts in docs/launch/posts.md (read the name/content-filter note first).

## Backlog
- [client] (M impact / M effort) Extract UI strings for i18n (es, pt-BR, ja, ko, zh-CN match the translated READMEs).
- [client] (M/S) Retake README screenshot + mobile screenshots on a quiet machine (scripts/render-media.mjs is [docs]).
- [client] (L/S) Dispatch `wallet:changed` from the checkout when the paying wallet changes, so a cover pass bound to another wallet is cleared.
- [client] (L/S) Drop three.js's duplicate Draco/Basis decoder copies from the build (~1.9 MB never fetched).
- [docs] (med/med) Demo GIF + light/dark screenshots generated by a Playwright script (`npm run media` covers stills only).
- [docs] (med/med) Run the curl examples in docs/api.md against a demo server in a test.
- [docs] (low/low) cspell + markdownlint in `npm run check`.
- [docs] (low/med) Detect translated READMEs drifting from README.md (today only links are checked).

## Ideas for other repos
- [client] "Check again with the same payment" pattern for any x402 browser checkout: keep the sent PAYMENT-SIGNATURE, treat timeouts/network errors/`retrySamePayment` as pending, never auto-sign a second transaction (src/pay/index.js).
- [client] Tiny dependency-free focus trap (src/shared/focus-trap.js) and `safeHref` for third-party links.
- [client] `E2E_SLOW` multiplier for Playwright waits on loaded/shared machines.
- [docs] tests/docs/drift.test.js pattern: parse env vars/routes/tools from source and require them in docs; assert generated llms-full.txt is fresh; assert manifest versions agree.
- [docs] `<!-- description: … -->` override for static-site meta descriptions.
- [docs] docs/launch/ layout (copy, listings with exact entries, posts, article, video script, checklist).

