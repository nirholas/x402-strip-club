# Troubleshooting

## The page stays on "Loading the night…"

- Open the browser console. A WebGL error means the browser or GPU cannot run
  WebGL 2; try another browser or enable hardware acceleration.
- Avatars and clips load from `CLUB_ASSET_ORIGIN` (three.ws by default). If that
  origin is blocked on your network, the dancers cannot load. Host the assets
  yourself ([assets](assets.md)).

## "Payments are unavailable" or the Tip buttons stay disabled

The client could not read `/api/club/config`. Check that the server is running
and that a proxy is not rewriting `/api/*`.

## No wallet found

The checkout looks for Wallet Standard wallets and injected Phantom, Solflare and
Backpack. Install one, unlock it, and reload. On a phone, use the checkout's
**Open in Phantom** button to load the club inside the wallet's browser.

## `insufficient_funds`

The wallet needs USDC on the club's network for the price. Without a fee sponsor
(`CLUB_FEE_PAYER_KEY`) it also needs a little SOL for the network fee. On devnet,
get SOL from <https://faucet.solana.com> and USDC from <https://faucet.circle.com>.

## `wrong_recipient` or `simulation_failed` on every payment

The recipient's USDC token account probably does not exist. Send any amount of
USDC to `CLUB_PAY_TO` once, on the same network, to create it.

## `settlement_timeout`

The transaction did not confirm in time, usually because the RPC is rate limited
or congested. Use your own `SOLANA_RPC_URL`. The buyer was not charged unless
the transaction later appears on Solscan; the same signed payment cannot be
replayed, so ask them to tip again.

## The live feed does not update behind a proxy

The proxy is buffering Server-Sent Events. See the proxy settings in
[deploy](deploy.md#reverse-proxy).

## Everyone shares one rate limit

Behind a proxy every request comes from the proxy's address. Set
`CLUB_TRUST_PROXY=1`.

## Tests

`npm test` runs everything that needs no external service. The Postgres store
tests run when `CLUB_TEST_DATABASE_URL` points at a database they may write to:

```sh
CLUB_TEST_DATABASE_URL=postgres://club:club@localhost:5432/club_test npm test
```
