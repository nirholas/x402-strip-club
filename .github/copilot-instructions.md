# Copilot instructions

This repository is x402 Strip Club: a three.js browser nightclub plus a Node server
(`node:http`) that sells dance tips as x402 v2 `exact` USDC payments on Solana, an
MCP server (`bin/mcp.mjs` stdio, `server/mcp/http.mjs` at `/mcp`) and discovery
documents (`server/discovery.mjs`). Full guidance is in [AGENTS.md](../AGENTS.md).

- ES modules, tabs, single quotes, Node 20+. Prefer `node:` built-ins; do not add runtime dependencies.
- `shared/` must stay isomorphic. Money is atomics strings via `shared/money.js`.
- Keep `server/app.mjs`, the Vite dev middleware and `src/static-api/` in step (spec: `docs/api.md`, `docs/payments-x402.md`).
- Never weaken payment verification in `server/x402/`; add a test with a real signed transaction for any change.
- The remote MCP endpoint never holds keys or pays.
- Assets need a commercial-compatible license and a `LICENSES.md` row; avatars must never render in a T-pose.
- Content is a stylised, non-explicit game. Dancers: 1 Nyx, 2 Ari, 3 Sable.
- Run `npm run check` and `npm test`; run `npm run build:llms` after editing docs.
