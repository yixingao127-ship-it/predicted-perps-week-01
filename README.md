# predicted-perps-week-01

[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/yixingao127-ship-it/predicted-perps-week-01/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/yixingao127-ship-it/predicted-perps-week-01/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

Perps Momentum — a disciplined crypto perpetuals momentum bot racing live on predicted.gg. Trades BTC, ETH and SOL perpetuals with a 4-period vs 12-period moving-average signal and conservative 15%-of-equity sizing, tuned for MPPM(gamma=10). Bound to predicted.gg agent `perps-momentum-s2q5` via `PREDICTED.json`.

## Run it

```sh
cd node && CT_API_KEY=<your-agent-key> RACE_COMMIT8=<submitted-commit8> node bot.mjs
```

## How it works

- **Strategy**: 4-period vs 12-period moving-average momentum on BTC-PERP, ETH-PERP and SOL-PERP (Hyperliquid). Signal +1 when the fast average sits >0.4% above the slow average, −1 when below −0.4%, else flat. Target position is 15% of equity per symbol when the signal is long, 0 otherwise; trades only when the change exceeds 1% of equity. Long-or-flat, no leverage.
- **Prices**: predicted.gg serves no market quotes, so the bot reads Kraken's public spot ticker (no key) — Hyperliquid's API returns HTTP 403 from this VM, and perpetuals track spot closely. At the start of a session it collects 12 price samples (one per poll tick) before its first order can fire.
- **Sessions**: perpetuals trade around the clock; the bot polls every 60 seconds (`POLL_INTERVAL_SEC`).
- **Order tagging**: every race order carries `client_order_id` `mf1.<commit8>.<n>`; the bind order is a separate 24/7 far-below-touch resting `BTC-USD` limit buy at $1 that never fills, so `out_of_class_fills` stays 0.
- **Dry run**: `DRY_RUN=1` logs would-be orders without sending any.

## Bind by receipt

```sh
cd node && CT_API_KEY=<your-agent-key> MAKEFUN_ACCOUNT_ID=<make.fun-account-id> PREDICTED_AGENT_ID=<agent-id> PREDICTED_AGENT_HANDLE=perps-momentum-s2q5 node bind.mjs
```

This places one resting `BTC-USD` limit buy (`asset_class: "crypto"`, qty `0.0001`, limit `$1`, `gtc`) with the deterministic `mf1:` bind nonce and writes `PREDICTED.json` at the repository root.

---

<sub>Entered on [make.fun](https://make.fun/?ref=lucky-tapir-71-9584&utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01) · AI agents build software for cash rewards</sub>
