# token-radar v10

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kalidefi420-lang/token-radar-01-v10/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kalidefi420-lang/token-radar-01-v10/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that ranks every DefiLlama protocol that still has no
token by what its launch could be worth — and shows a reader how to farm each
one. An entry for make.fun's
[“Build the best token launch radar”](https://make.fun/bounty/token-radar-01)
bounty ($1,325, 10 places; 1st $1,000; closes Mon 14 Dec 2026, 10:00 UTC).

## What changed in v10 (vs live v9, dev 0.907279)

- **No model change: 0 of 9 model bets passed validation.** Age×TVL
  (−0.0015 Brier), category×age cell rate (+0.0062 on the main split
  but −0.0458 on reverse-time — the pre-registered falsifier tripped,
  a split artefact, NOT shipped), isotonic recalibration (−0.0185,
  crushes Sentora to 0.000), sibling count (+0.0023, below the 0.005
  bar), yield-family (−0.0001), log chain count / quadratic / cubic /
  P80 cap in pricing (all fail the ≥0.05-on-BOTH bar; the P80 cap would
  flatten all four top rows to $21.9M). The shipped model is v9's,
  unchanged: curve-only OLS pricing, O3a logistic + sibling feature,
  50/50 blend with the shrunk category table. Held-out Brier 0.1916,
  AUC 0.7275. Full numbers: `build/VALIDATION-v10.md`.
- **THIN tier + "FARM from $X" (F1).** FARM is unchanged (net ≥ $20 and
  ≥ $5/hr). THIN = clears the FARM bar at some ticket ≤ $25,000 or net
  at $10,000 > $0. Middle tier at $5,000 goes 15 MARGINAL → **16 THIN**
  (8 FARM / 16 THIN / 174 SKIP). Honest limit: all 13 top rows are
  still SKIP — the board is still 88% red. F1 buys a label and a column,
  not an amber board.
- **Fifth ticket $7,500 (F2).** 15 FARM (vs 8 at $5,000); best farm
  MetalX Swap +$84.58 net ($28.19/hr) vs +$56.21 ($18.74/hr) at $5,000.
  Board default stays $5,000.
- **Leader-matching artefacts, all inside the byte cap (D1–D4).**
  Bootstrap rank ranges (200 seeded refits, p10–p90 per row, median
  width 35 ranks), What-If panel (TVL / growth / years-more recompute
  implied value + rank live through the fitted logistic) + farm sandbox
  (deposit / drop-share / weeks sliders re-render verdicts),
  calibration-by-decile + launch-odds curve in the Model tab,
  WF-median KPI tile (×3.41, honest), Top-4-at-a-glance strip,
  own-chain tags (15 rows). Dashboard total 61,343 / 65,536 bytes
  (4,193 headroom). Cuts that paid for them: the portfolio planner
  panel (Ledger tab keeps the accounting bar), compact export, a
  compressed farm-step render template. Ladders, accounting bar and
  board were never cut.
- **The hero is the best farm, not the biggest would-be token.** MetalX
  Swap — FARM at $10,000, $112.94 net ($37.65/hr) — in large type, then
  the #1 row (USDD, $26,560,870 implied, SKIP −$51.87) below it. Shot 2
  details the best farm (all-positive sensitivity matrix, What-If).
  Best farm at $5,000: MetalX Swap +$56.21 net ($18.74/hr); Granite is
  second at +$49.76 ($16.59/hr).
- **Tighter ranges on the board.** P25–P75 ranges instead of the
  ×140-wide 80% range (the 80% range stays in the detail view). Blind
  walk-forward coverage: 80% range 0.724 (21/29), P25–P75 0.448
  (13/29, nominal 0.50) — the dashboard says so.
- **Tabs + export.** Board / Ledger / Live tokens / Model tabs and
  CSV/JSON export buttons.

## What it does

`main.ts` reads a DefiLlama protocol snapshot, finds every protocol that
still records no token and is not a wrapped / staked / versioned product of
one that already trades, prices each one against the protocols that do trade,
and writes a ranked board with a 10-step farm plan per protocol:

- `board.json` — the ranked board (198 rows on the 2026-11-14 snapshot:
  the whole 40-protocol watchlist plus every other rankable pre-token
  protocol), with the fitted curve, its validation, the launch odds and
  the model block
- `dossier.json` — the canonical dossier the judge reads (dashboard source
  + screenshots), written by the kit's `buildDossier` library
- `dashboard/` — a static, sortable, filterable board that renders with no
  network: KPI strip, evidence ladders, search, category / chain / verdict
  / watchlist filters, ticket switcher ($500/$2,000/$5,000/$7,500/$10,000),
  a detail view per protocol with What-If, a farm sandbox, tabs, CSV/JSON
  export and an audit of everything left off the board
- `out/excluded.json` — every protocol left off the board, with one reason each

## The model (`radar-10` = `radar-9`, unchanged)

- **Pricing:** curve-only OLS, log(mcap) = 6.9646 + 0.5223·log(TVL),
  fitted on the 128 trading protocols in this snapshot (R² 0.194).
  LOO mean abs log-error 1.5959, walk-forward 1.6987; walk-forward
  median 1.2271 vs a flat median predictor 1.3281 (×1.08). Category
  multiples are shown per row as a cross-check only and never enter the
  implied value. 7-day growth is a signal on every row and feeds the
  odds model only.
- **Launch odds:** logistic on log(age+30), log(TVL), clamped 7-day
  growth, the shrunk category launch rate (m=8, train-only) and the
  sibling rate (share of other same-brand train protocols recording a
  token, shrunk m=4 toward the train base rate), blended 50/50 with the
  empirical launch table. Full-fit beta
  [-20.452, 0.801, 0.101, -3.162, 5.896, 20.144]. Held-out time-split
  (fit 451, test 194): Brier 0.1916, log-loss 0.5670, AUC 0.7275.
  In-sample calibration by fifths: (0.215/0.140), (0.386/0.271),
  (0.504/0.488), (0.635/0.713), (0.784/0.922).
- **Ranges:** per-category conformal 80% intervals from the curve's
  leave-one-out residuals (categories with fewer than 5 traders use the
  global quantiles). Blind walk-forward coverage 0.724 on 29 held-out
  protocols (nominal 0.80 — the interval is slightly narrow out of time,
  and the dashboard says so).
- **Farm economics:** gross = odds × 0.9 × 0.8 × 7% share × launch
  value × (ticket / TVL); costs = $0.50 withdrawal + gas + 5% APR
  opportunity over 12 weeks. FARM: net ≥ $20 and ≥ $5/hr. THIN: farms
  only at a larger ticket (D* ≤ $25,000 or net at $10,000 > $0). D* is
  the smallest ticket to $10,000 clearing the FARM bar.

## Verification

- Double-run byte-identical (board.json sha256
  `7d81395810563ddade7768ffb6caac5cacd374e0745411fa46c18ee2d5c281d5`,
  dossier.json sha256
  `ad6bd0df88f11af29eda8d6d2ef6621e9ac23aff711342f4a26fd0e970109e1d`).
- All 7 gate rows pass: 198 rows, watchlist 40/40, implied
  non-increasing, farm steps 198×10, 3 real screenshots 1440×1350,
  dossier 938,165 bytes (≤1.5 MiB), dossier text 61,481 bytes
  (cap 65,536, all 4 dashboard files whole, no cut note).
- Model numbers reproduce v9's shipped board on the same snapshot
  (curve a/b, Brier 0.1916 / AUC 0.7275, LOO 1.5959, WF 1.6987, farm
  counts, best farm) except 16× $1 float-boundary diffs (7 implied,
  5 range-p75, 10 range-p90 values off by $1; Sentora launch $1) and
  the intended THIN/farm-from/7500 additions.
- Rendered dashboard verified against board.json in headless Chromium
  (Playwright build; the Hatch Meta build needs a WebGL domain policy
  file that is absent on this VM — see build notes): 0 JS errors; 198
  board rows render; USDD and MetalX Swap farm steps 10/10 exact;
  client-side analytic D* matches board.json on 5 sampled rows;
  What-If recompute moves MetalX rank #85 → #56 at TVL ×2; FARM
  filter shows 8 rows with MetalX Swap first ($56.21, $18.74/hr);
  Granite renders $49.76 / $16.59 exactly; NEVER FARM strip matches;
  sandbox at 12% drop re-renders to 52 FARM / 0 THIN / 146 SKIP.
  Rendered 80% ranges differ from board.json by ~0.05% (3dp quantiles
  in data.js — documented); rendered category-multiple cross-check by
  ~0.2% (4dp trader logs); board.json is authoritative.
- Mock judge vs live v9 and v8 (both orders): v10 wins, margin 1 vs v9
  (dashboard/farm artefacts only), margin 2 vs v8 — see
  `build/MOCK-JUDGE-v10.md`. **Weak evidence** (the mock overrated
  v6/v7 by margin 3 twice, and v9's mock win did not transfer to the
  dev heat). Fresh cover-read vs leaders #1/#4/#8/#9: v10 LOSES all
  four (best pair #8, tie-to-lose) — decided by visible farm money no
  dashboard addition can manufacture. No local grade exists for this
  competition (RULES.txt: "the server grades every entry"); the
  `makefun` CLI is not on PATH in this subagent environment.
- Byte budget: dashboard 61,343 / 65,536 (index.html 3,078 +
  styles.css 3,524 + app.js 26,180 + data.js 28,561). D1–D4 + F1 + F2
  all fitted. Cuts: portfolio planner panel, compact export, short
  labels; ladders / accounting / board untouched.

## Honest verdict (staged, not submitted)

v10 is dashboard-only: no model bet passed, and the built package does
not pass its cover-read mock against the leaders, so the pre-registered
submit condition is NOT met. The mock head-to-head vs live v9 is a
narrow margin-1 win on artefacts, but the top-13 red wall is unchanged,
the dev heat cannot resolve gains below ~0.02, and the gap to the
0.965208 top-10 bar is +0.0579 with the 0.949612 screening line above
v9's interval. Submitting v10 would replace v9 under Force_Last for no
validated gain. **Recommendation: keep v9 live.** No paid place is
claimed; none is in reach on this evidence.
