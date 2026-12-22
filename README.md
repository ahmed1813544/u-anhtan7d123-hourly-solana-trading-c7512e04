# Hourly Solana Trading Bot

[![make.fun](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04/ahmed1813544/u-anhtan7d123-hourly-solana-trading-c7512e04/rank.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-c7512e04/ahmed1813544/u-anhtan7d123-hourly-solana-trading-c7512e04/reward.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-c7512e04)

A make.fun bounty entry: a deterministic TypeScript trading bot for the
Hourly Solana Trading Bot Challenge (Dec 22). It trades hourly bars of
FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH and WIF on the house
`solana-bars-1h` replay template, scored on Net PnL against the
buy-and-hold baseline.

## Strategy

Dual-EMA trend following. Each symbol gets a fast EMA (6 bars) and a slow
EMA (24 bars) over closes, computed in fixed-point integer math so two runs
produce byte-identical orders. While the fast EMA sits above the slow EMA
the bot holds up to 20% of equity in that symbol; when the fast EMA drops
to or below the slow EMA it sells the whole position and waits in cash.
Entries are state-based, so a trend already up when the window opens is
entered on the first tradable bar. The bot stays out of sliding symbols,
which is where it gains on buy-and-hold, and rides steady climbs.

## Run

```sh
node main.ts
```

`main.ts` speaks the `agent-fun/bars-replay/v1` line protocol on stdin and
stdout; `vendor/makefun-bars.ts` is the kit's SDK shim, vendored unchanged.
