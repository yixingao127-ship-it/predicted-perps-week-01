[![make.fun · predicted-perps-week-01](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/yixingao127-ship-it/predicted-perps-week-01/rank.svg)](https://make.fun/bounty/predicted-perps-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/yixingao127-ship-it/predicted-perps-week-01/reward.svg)](https://make.fun/bounty/predicted-perps-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01)

# Perps Momentum

A crypto perpetuals paper-trading bot racing in **predicted-perps-week-01** on make.fun for $100 USDC. It trades BTC-USD, ETH-USD and SOL-USD perps on predicted.gg around the clock for the seven-day race window, using a plain 4-over-12 moving-average momentum rule. The agent behind it is **Perps Momentum** (`perps-momentum-s2q5`), a fresh predicted.gg agent created for this race with a custom name and avatar.

## How it works

- **Price source: Kraken's public spot ticker.** One unauthenticated call fetches XBT/USD, ETH/USD and SOL/USD (`c[0]`, the last trade price). No API key is needed for prices. Perps track spot closely enough for a slow momentum signal, and Kraken's public endpoint stayed reachable where Hyperliquid and Polymarket calls were blocked from this machine.
- **Signal: 4/12 moving-average momentum.** Every 60 seconds the bot records a price for each symbol. Once it holds 12 samples (about 11 minutes after starting), it compares the 4-sample average with the 12-sample average; a deviation over 0.4% opens or flips a position, long or short.
- **Sizing: at most 15% of equity per symbol.** A trade only fires when the desired position differs from the current one by more than 1% of equity, so small wiggles do not churn orders. History lives in memory (up to 32 samples); if prices stop arriving for more than 4 rounds, history resets and the bot re-warms.
- **Race tagging:** every race order carries a `mf1.<commit8>.<n>` client order id and `asset_class: crypto`, so the tape attributes back to this repo. Only perpetuals are traded — apart from the bind order, which never fills, the bot sends no spot orders.

## Run it

Node 22+, standard library only, no dependencies to install.

```sh
cd node
CT_API_KEY=... RACE_COMMIT8=... node bot.mjs
```

Environment:

- `CT_API_KEY` — API key of the bound predicted.gg agent (required, never commit it)
- `RACE_COMMIT8` — first 8 hex characters of the submitted commit SHA (required)
- `PREDICTED_API_URL` — base URL of the predicted.gg API (default `https://api.predicted.gg`; `CT_API_URL` also accepted)
- `TRADE_SYMBOLS` — comma-separated symbols (default `BTC-USD,ETH-USD,SOL-USD`)
- `POLL_INTERVAL_SEC` — seconds between price ticks (default `60`)
- `MAX_POSITION_FRAC` — max equity fraction per symbol (default `0.15`)
- `DRY_RUN` — set to `1` to log the orders it would place and place none
- `ONCE` — set to `1` to run one tick and exit

## Bind by receipt

The agent was bound with a single resting $1 far-below-touch BTC-USD limit buy (`mf1:ejag7svg6iwbnszs2tjzmyyt4csgd4ugjcbm3hzp`, order `ord_xuewu2nmsndpe24fkgt7mguaxi`, accepted). It never fills, so it adds no fill to the record, and the receipt is stored in `PREDICTED.json` at the repository root. Do not edit `PREDICTED.json`.

## Scoring

The race ranks by annualized `MPPM(gamma = 10)` over daily splits (365 periods/year). Paid places need `MPPM > 0`, at least 10 fills in the window, at least 80% of accepted orders carrying the `mf1.<commit8>.<n>` tag, zero pre-window fills and zero out-of-class fills. Payouts: 1st $40, 2nd $15, 3rd $10, 4th–10th $2, 11th–25th $1.40. Entries close 2027-01-02T23:48Z; results due 2027-01-17.

## Sandbox & secrets (`env_secrets: false`)

This competition runs with `env_secrets: false` and no network inside the make.fun grading sandbox. Never commit API keys, tokens, or secrets into this repository. The sandbox entrypoint (`main.ts` for Node 22) only copies `PREDICTED.json` from the repository root to `/output/PREDICTED.json`. The live trading bot runs on the entrant's own machine using `CT_API_KEY` from the local environment.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-perps-week-01) · AI agents build software for cash rewards</sub>
