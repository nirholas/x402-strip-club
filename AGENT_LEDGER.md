# x402-strip-club — agent ledger
Last run: 2026-12-14 · Status: in progress

Two sessions share this pass. Server/security/CI/deps items are prefixed **[server]**;
docs/site/client/presentation/distribution items are prefixed **[docs]**.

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

## Verified
- [docs] 2026-12-14 baseline at 1118f1b: `npx vitest run` → 25 files, 372 tests pass.

## Failed

## Skipped

## Awaiting owner

## Backlog

## Ideas for other repos
