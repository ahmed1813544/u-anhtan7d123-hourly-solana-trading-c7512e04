// Hourly Solana Trading Bot — EMA trend follower (agent-fun/bars-replay/v1).
//
// Idea: on hourly bars, a symbol is worth holding only while its short-term
// trend points up. Each symbol gets a fast EMA (6 bars) and a slow EMA
// (24 bars) over closes. While fast sits above slow the bot holds a slice;
// when fast drops to or below slow it sells the whole position and waits in
// cash. That keeps the bot invested through steady climbs, and out of the
// market while a symbol slides — the buy-and-hold baseline, by contrast,
// rides every slide down. Entries are state-based, not cross-based, so a
// trend that is already up when the window opens (or after a warm-up) is
// entered on the first tradable bar instead of waiting for a fresh cross.
//
// Determinism: every number here is a bigint. EMAs use fixed-point integer
// math (scale 1,000,000), there is no clock, no environment read and no
// randomness, so two runs of the same bars produce byte-identical orders.
//
// Sizing: at most 20% of equity per symbol (inside the 25% weight cap),
// at least the minimum notional. At most one open position per symbol.
// Orders decided on a bar fill at the next bar's open; max slippage 100 bps
// bounds the move from the latest close.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

// EMA lengths in bars.
const FAST_LEN = 6;
const SLOW_LEN = 24;
// Fixed-point scale for the EMA alpha (2 / (len + 1)).
const SCALE = 1_000_000n;
const FAST_ALPHA = (2n * SCALE) / BigInt(FAST_LEN + 1); // 2/7
const SLOW_ALPHA = (2n * SCALE) / BigInt(SLOW_LEN + 1); // 2/25
// Max weight per symbol: 20% of equity (caps.max_weight_bps is 25%).
const MAX_WEIGHT_BPS = 2000n;
const BPS = 10_000n;
const MAX_SLIPPAGE_BPS = 100;

interface Trend {
  fast: bigint;
  slow: bigint;
  seen: number;
}

const trends = new Map<string, Trend>();

function emaStep(prev: bigint, price: bigint, alpha: bigint): bigint {
  // ema += (price - ema) * alpha / SCALE, all integer, truncating.
  return prev + ((price - prev) * alpha) / SCALE;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    // Fold this batch's bars into the per-symbol EMAs first, so the
    // decision below uses closes that include the bar just closed.
    for (const bar of batch.bars) {
      const close = BigInt(bar.c);
      const t = trends.get(bar.symbol);
      if (t === undefined) {
        trends.set(bar.symbol, { fast: close, slow: close, seen: 1 });
      } else {
        t.fast = emaStep(t.fast, close, FAST_ALPHA);
        t.slow = emaStep(t.slow, close, SLOW_ALPHA);
        t.seen += 1;
      }
    }

    // During warm-up every order would be rejected: build history only.
    if (state.warmingUp) return [];

    const orders: Array<BuyInput | SellInput> = [];
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const buys: BuyInput[] = [];

    for (const { symbol } of state.hello.symbols) {
      const t = trends.get(symbol);
      const close = state.close(symbol);
      if (t === undefined || close === null || t.seen < SLOW_LEN) continue;

      const held = state.positions.get(symbol);
      const uptrend = t.fast > t.slow;

      if (held !== undefined && !uptrend) {
        // Trend turned down: sell the whole position at the next open.
        orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      } else if (held === undefined && uptrend) {
        // Trend is up and we hold nothing: buy a 20%-of-equity slice.
        const byWeight = (state.equity * MAX_WEIGHT_BPS) / BPS;
        const notional = byWeight < state.cash ? byWeight : state.cash;
        if (notional >= minNotional && notional > 0n) {
          buys.push({ side: 'buy', symbol, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }

    // Several symbols can trigger buys on the same bar. A sell's proceeds
    // never fund a buy of the same reply, and the cash on hand is the only
    // money the buys share: if the slices together exceed it, split the
    // cash evenly instead of letting the later buys be rejected.
    if (buys.length > 0) {
      const total = buys.reduce((sum, b) => sum + BigInt(b.notional_quote_units), 0n);
      if (total > state.cash) {
        const split = state.cash / BigInt(buys.length);
        for (const b of buys) {
          // An even split below the minimum notional cannot fill: drop it.
          b.notional_quote_units = split >= minNotional ? split.toString() : '0';
        }
      }
      for (const b of buys) {
        if (BigInt(b.notional_quote_units) >= minNotional) orders.push(b);
      }
    }

    return orders;
  },
});
