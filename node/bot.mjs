// Perps Momentum — live crypto perps bot for predicted-perps-week-01.
// Trades BTC-USD, ETH-USD and SOL-USD perps on predicted.gg with a plain
// 4-over-12 moving-average momentum rule. Prices come from Kraken's public
// spot ticker (no key); perps track spot closely enough for a slow momentum
// signal. Every race order is tagged mf1.<commit8>.<n> so the tape can be
// attributed back to this repo. Node 22+, standard library only.
//
// Environment (never commit keys):
//   CT_API_KEY         API key of the bound predicted.gg agent (required)
//   RACE_COMMIT8       First 8 hex chars of the submitted commit SHA (required)
//   PREDICTED_API_URL  Base URL of the predicted.gg API (default https://api.predicted.gg)
//   CT_API_URL         Same as PREDICTED_API_URL, kept for compatibility
//   TRADE_SYMBOLS      Comma-separated symbols (default BTC-USD,ETH-USD,SOL-USD)
//   POLL_INTERVAL_SEC  Seconds between ticks (default 60)
//   MAX_POSITION_FRAC  Max equity fraction per symbol (default 0.15)
//   DRY_RUN            Set to "1" to log the orders it would place and place none
//   ONCE               Set to "1" to run one tick and exit

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Kraken pair names for our three symbols. Kraken calls bitcoin XBT.
const KRAKEN_PAIRS = { 'BTC-USD': 'XXBTZUSD', 'ETH-USD': 'XETHZUSD', 'SOL-USD': 'SOLUSD' };
const KRAKEN_URL = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD';
const DEFAULT_SYMBOLS = 'BTC-USD,ETH-USD,SOL-USD';
const ORDER_TAG = 'mf1';

// A perp order needs this much of a signal before the bot moves: the fast
// average must sit at least 0.4% away from the slow one.
const SIGNAL_BAND = 0.004;
// How many closing prices make a signal trustworthy.
const WARMUP_SAMPLES = 12;
// The bot keeps at most this many prices per symbol in memory.
const HISTORY_CAP = 32;
// Prices older than this many polls are stale; the warmup starts over.
const STALE_POLLS = 4;
// Do not bother trading when the move is smaller than this share of equity.
const MIN_MOVE_FRAC = 0.01;

function mustHaveEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function firstEnv(names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return '';
}

async function callPredicted(baseUrl, apiKey, path, body) {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    method: body ? 'POST' : 'GET',
    signal: AbortSignal.timeout(30_000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`predicted.gg ${res.status} on ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// One Kraken ticker call returns the last traded price (field "c") for all
// three pairs. Returns a Map of symbol -> price, skipping any pair Kraken
// did not return.
async function fetchKrakenPrices(symbols) {
  const res = await fetch(KRAKEN_URL, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Kraken ${res.status}`);
  const doc = await res.json();
  const out = new Map();
  for (const symbol of symbols) {
    const pair = KRAKEN_PAIRS[symbol];
    if (!pair) continue;
    const last = Number(doc?.result?.[pair]?.c?.[0]);
    if (Number.isFinite(last) && last > 0) out.set(symbol, last);
  }
  return out;
}

// Momentum direction from the last few closes: +1 when the fast average is
// clearly above the slow one, -1 when clearly below, 0 when they are close,
// null until enough prices have been collected.
function momentumDirection(closes) {
  if (closes.length < WARMUP_SAMPLES) return null;
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const fast = avg(closes.slice(-4));
  const slow = avg(closes.slice(-WARMUP_SAMPLES));
  const gap = (fast - slow) / slow;
  if (gap > SIGNAL_BAND) return 1;
  if (gap < -SIGNAL_BAND) return -1;
  return 0;
}

// Round a sell quantity down to two decimals, as an order quantity string.
function sellQtyText(qty) {
  return (Math.floor(qty * 100 + 1e-9) / 100).toFixed(2);
}

async function tick(cfg) {
  const [account, positionsDoc] = await Promise.all([
    callPredicted(cfg.baseUrl, cfg.apiKey, '/v1/account'),
    callPredicted(cfg.baseUrl, cfg.apiKey, '/v1/positions'),
  ]);
  const equity = Number(account.equity ?? 0);
  if (!Number.isFinite(equity) || equity <= 0) {
    throw new Error('Account equity is missing or not positive');
  }
  const held = new Map(
    (positionsDoc.items ?? []).map((p) => [String(p.symbol), { qty: Number(p.qty ?? 0), qtyText: String(p.qty ?? '0') }]),
  );

  let prices;
  try {
    prices = await fetchKrakenPrices(cfg.symbols);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Kraken price fetch failed, tick skipped: ${err.message}`);
    return;
  }

  for (const symbol of cfg.symbols) {
    const price = prices.get(symbol);
    if (!price) {
      console.warn(`[${new Date().toISOString()}] ${symbol} skipped this tick: no Kraken price`);
      continue;
    }
    const current = held.get(symbol) ?? { qty: 0, qtyText: '0' };

    // Record the price, restarting the warmup if the last sample is stale.
    const prev = cfg.history.get(symbol);
    const samples = prev && Date.now() - prev.at <= STALE_POLLS * cfg.pollSec * 1000 ? prev.prices : [];
    samples.push(price);
    if (samples.length > HISTORY_CAP) samples.shift();
    cfg.history.set(symbol, { at: Date.now(), prices: samples });
    console.log(`[${new Date().toISOString()}] ${symbol} $${price} history=${samples.length}/${WARMUP_SAMPLES}`);

    const direction = momentumDirection(samples);
    if (direction === null) continue;

    // Long 15% of equity on an up signal, flat otherwise.
    const targetValue = direction > 0 ? equity * cfg.maxPosFrac : 0;
    const heldValue = current.qty * price;
    const move = targetValue - heldValue;
    if (Math.abs(move) < equity * MIN_MOVE_FRAC) continue;

    cfg.seq += 1;
    const tag = `${ORDER_TAG}.${cfg.commit8}.${cfg.seq}`;
    let order;
    if (move > 0) {
      order = {
        client_order_id: tag,
        symbol,
        asset_class: 'crypto',
        side: 'buy',
        type: 'market',
        notional: move.toFixed(2),
        time_in_force: 'gtc',
      };
    } else {
      const qty = targetValue === 0 ? current.qtyText : sellQtyText(Math.min(current.qty, Math.abs(move) / price));
      if (!(Number(qty) > 0)) continue;
      order = {
        client_order_id: tag,
        symbol,
        asset_class: 'crypto',
        side: 'sell',
        type: 'market',
        qty,
        time_in_force: 'gtc',
      };
    }

    if (cfg.dryRun) {
      const size = order.notional ? `$${order.notional}` : `${order.qty} ${symbol}`;
      console.log(`[${new Date().toISOString()}] DRY_RUN would ${order.side} ${size} id=${tag}`);
      continue;
    }

    let filled;
    try {
      filled = await callPredicted(cfg.baseUrl, cfg.apiKey, '/v1/orders', order);
    } catch (err) {
      console.error(`[${new Date().toISOString()}] ${symbol} order refused: ${err.message}`);
      continue;
    }
    const size = order.notional ? `$${order.notional}` : order.qty;
    console.log(
      `[${new Date().toISOString()}] ${order.side} ${size} ${symbol} id=${tag} order=${filled.receipt?.order_id ?? filled.order?.id ?? ''} status=${filled.order?.status ?? 'accepted'}`,
    );
  }
}

async function main() {
  const baseUrl = firstEnv(['PREDICTED_API_URL', 'CT_API_URL']) || 'https://api.predicted.gg';
  const apiKey = mustHaveEnv('CT_API_KEY');
  const commit8 = mustHaveEnv('RACE_COMMIT8').toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(commit8)) {
    throw new Error('RACE_COMMIT8 must be exactly 8 hex characters from the submitted commit SHA');
  }
  const symbols = (process.env.TRADE_SYMBOLS ?? DEFAULT_SYMBOLS)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const cfg = {
    baseUrl,
    apiKey,
    commit8,
    symbols,
    pollSec: Math.max(10, Number(process.env.POLL_INTERVAL_SEC) || 60),
    maxPosFrac: Math.min(0.25, Math.max(0.01, Number(process.env.MAX_POSITION_FRAC ?? '0.15'))),
    dryRun: process.env.DRY_RUN === '1',
    // Clock-based sequence so a restart never reuses a client_order_id.
    seq: Math.floor(Date.now() / 1000),
    history: new Map(),
  };
  console.log(
    `Starting Perps Momentum (symbols=${symbols.join(',')}, commit8=${commit8}, maxPosFrac=${cfg.maxPosFrac}, dryRun=${cfg.dryRun})`,
  );

  while (true) {
    try {
      await tick(cfg);
    } catch (err) {
      console.error(`[${new Date().toISOString()}] tick error: ${err.message}`);
    }
    if (process.env.ONCE === '1') break;
    await new Promise((r) => setTimeout(r, cfg.pollSec * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
