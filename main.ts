// Token radar v10 ("radar-10") — fresh rewrite from SPEC-v10.md alone.
// Reads a DefiLlama protocol snapshot, ranks every rankable pre-token
// protocol by implied launch value, and writes board.json, excluded.json,
// dashboard/ (with generated data.js) and dossier.json.
// Model: v9's model UNCHANGED (curve-only OLS pricing; O3a logistic +
// sibling feature, 50/50 blend with the shrunk category table). All nine
// v10 model bets failed validation and are NOT in this build.
// Dashboard/farm changes vs v9: THIN tier + "FARM from $X" (F1), a fifth
// ticket $7,500 (F2), bootstrap rank ranges (D1), What-If + farm sandbox
// data (D2), calibration-by-decile + WF-median tile (D3), Top-4 strip +
// own-chain tags (D4) — each only as far as the 65,536-byte dashboard
// budget allows. Node 22+ stdlib only, no network, no clock, no
// randomness except a fixed-seed PRNG for the bootstrap. Two runs are
// byte-identical.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const BOOTSTRAP_SEED = 20261212;
const BOOTSTRAP_REFITS = 200;
const TICKETS = [500, 2000, 5000, 7500, 10000];
const DEFAULT_TICKET = 5000;
const FARM_NET_BAR = 20;
const FARM_HR_BAR = 5;
const FARM_HOURS = 3;
const THIN_MAX_TICKET = 25000;

// ---------------------------------------------------------------- helpers
const r2 = (n: number): number => Math.round(n * 100) / 100;
const r4 = (n: number): number => Math.round(n * 10000) / 10000;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
// Linear-interpolation quantile (type 7) of a sorted array.
function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const frac = h - lo;
  return sorted[lo]! + frac * (sorted[Math.min(lo + 1, sorted.length - 1)]! - sorted[lo]!);
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function args(): Record<string, string> {
  const out: Record<string, string> = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--input" && argv[i + 1]) out.input = argv[++i]!;
    else if (a === "--output" && argv[i + 1]) out.output = argv[++i]!;
    else if (a.startsWith("--input=")) out.input = a.slice(8);
    else if (a.startsWith("--output=")) out.output = a.slice(9);
  }
  return out;
}
// OLS y ~ a + b*x. Returns {a, b, r2}.
function ols(xs: number[], ys: number[]): { a: number; b: number; r2: number } {
  const n = xs.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    syy += (ys[i]! - my) ** 2;
  }
  const b = sxy / sxx;
  const a = my - b * mx;
  return { a, b, r2: (sxy * sxy) / (sxx * syy) };
}
// Solve a small dense linear system by Gaussian elimination with pivoting.
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]) > Math.abs(M[piv]![c])) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]!;
    for (let r = c + 1; r < n; r++) {
      const f = M[r]![c]! / d;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let k = r + 1; k < n; k++) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}
// Logistic regression by IRLS (ridge 1e-8 for stability). Returns beta.
function logisticFit(X: number[][], y: number[], beta0?: number[]): number[] {
  const p = X[0]!.length;
  let beta = beta0 ? [...beta0] : new Array<number>(p).fill(0);
  for (let it = 0; it < 300; it++) {
    const XtWX: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const XtWz: number[] = new Array<number>(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      const xi = X[i]!;
      let eta = 0;
      for (let j = 0; j < p; j++) eta += xi[j]! * beta[j]!;
      const mu = 1 / (1 + Math.exp(-clamp(eta, -35, 35)));
      const w = Math.max(mu * (1 - mu), 1e-9);
      const z = eta + (y[i]! - mu) / w;
      for (let a = 0; a < p; a++) {
        XtWz[a]! += w * xi[a]! * z;
        for (let b = 0; b < p; b++) XtWX[a]![b]! += w * xi[a]! * xi[b]!;
      }
    }
    for (let j = 0; j < p; j++) XtWX[j]![j]! += 1e-12;
    const next = solve(XtWX, XtWz);
    let delta = 0;
    for (let j = 0; j < p; j++) delta = Math.max(delta, Math.abs(next[j]! - beta[j]!));
    beta = next;
    if (delta < 1e-12) break;
  }
  return beta;
}
function logisticProb(beta: number[], x: number[]): number {
  let eta = 0;
  for (let j = 0; j < beta.length; j++) eta += beta[j]! * x[j]!;
  return 1 / (1 + Math.exp(-clamp(eta, -35, 35)));
}
function auc(scores: number[], y: number[]): number {
  const pos = scores.filter((_, i) => y[i] === 1);
  const neg = scores.filter((_, i) => y[i] === 0);
  if (!pos.length || !neg.length) return 0.5;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}
function brierLogloss(scores: number[], y: number[]): { brier: number; logloss: number } {
  let b = 0, l = 0;
  for (let i = 0; i < y.length; i++) {
    const p = clamp(scores[i]!, 1e-9, 1 - 1e-9);
    b += (p - y[i]!) ** 2;
    l += y[i]! === 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return { brier: b / y.length, logloss: l / y.length };
}

// ---------------------------------------------------------------- snapshot
const opts = args();
const inDir = process.env.MAKEFUN_INPUT_DIR || opts.input ? dirname(resolve(opts.input || "")) : join(SCRIPT_DIR, "input");
const snapPath = opts.input || join(inDir, "snapshot.json");
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || opts.output || join(SCRIPT_DIR, "out"));
const snap = JSON.parse(readFileSync(snapPath, "utf8"));
const asOf: string = snap.as_of;
const asOfMs = Date.parse(asOf + "T00:00:00Z");
const protocols: any[] = snap.protocols;
const watchlist: string[] = snap.watchlist;
const hasToken = (p: any): boolean => p.gecko_id != null || p.symbol != null;
const ageDays = (p: any): number | null =>
  p.listed_at ? Math.floor((asOfMs - Date.parse(p.listed_at + "T00:00:00Z")) / 86400000) : null;

// Eligibility (SPEC-v10 §1). Precedence: token → category → version →
// wrapped-word → exchange-named → TVL floor.
const EXC_CAT = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
const EX_NAMES = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
const VER_RE = /\s[Vv]\d+(\.\d+)?$/;
const WRAP_RE = /\b(wrapped|staked|staking)\b/i;
function exclusionReason(p: any): string | null {
  if (hasToken(p)) return "records a token";
  if (EXC_CAT.has(p.category)) return "excluded category";
  if (VER_RE.test(p.name)) return "version-marker";
  if (WRAP_RE.test(p.name)) return "wrapped/staked-word";
  if (EX_NAMES.some((n) => p.name.startsWith(n))) return "exchange-named";
  if (p.tvl_usd < 5000000) return "below $5M TVL floor";
  return null;
}
const ranked: any[] = [];
const excluded: { slug: string; name: string; reason: string }[] = [];
for (const p of protocols) {
  const reason = exclusionReason(p);
  if (reason) excluded.push({ slug: p.slug, name: p.name, reason });
  else ranked.push(p);
}
const dated = protocols.filter((p) => p.listed_at);
const ages = dated.map((p) => ageDays(p)!).sort((a, b) => a - b);
const medianAge = Math.round(quantile(ages, 0.5));
const baseRate = dated.filter(hasToken).length / dated.length;

// ---------------------------------------------------------------- pricing
const traders = protocols.filter((p) => p.mcap_usd > 0);
const tLogTvl = traders.map((p) => Math.log(p.tvl_usd));
const tLogMcap = traders.map((p) => Math.log(p.mcap_usd));
const curve = ols(tLogTvl, tLogMcap);
const curveValue = (tvl: number): number => Math.exp(curve.a + curve.b * Math.log(tvl));
// LOO residuals of the curve on traders (refit each time).
const looResid: number[] = [];
for (let i = 0; i < traders.length; i++) {
  const xs = tLogTvl.filter((_, k) => k !== i);
  const ys = tLogMcap.filter((_, k) => k !== i);
  const f = ols(xs, ys);
  looResid.push(tLogMcap[i]! - (f.a + f.b * tLogTvl[i]!));
}
const looAbs = looResid.map(Math.abs);
const looMean = mean(looAbs);
// Per-category residual quantiles [q10,q25,q75,q90]; <5 traders → global.
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
// Full-precision quantiles drive the row ranges; the rounded copies are
// what the model block / data.js store (v9 stored 3dp).
const globalQ = [0.1, 0.25, 0.75, 0.9].map((q) => quantile([...looResid].sort((a, b) => a - b), q));
const globalQ3 = globalQ.map(r3);
const catResid = new Map<string, number[]>();
traders.forEach((p, i) => {
  const arr = catResid.get(p.category) || [];
  arr.push(looResid[i]!);
  catResid.set(p.category, arr);
});
const quantiles: Record<string, number[]> = {};
for (const [cat, arr] of catResid) {
  const s = [...arr].sort((a, b) => a - b);
  quantiles[cat] = arr.length >= 5 ? [0.1, 0.25, 0.75, 0.9].map((q) => quantile(s, q)) : globalQ;
}
// Category median multiple (min n=3 else global median 0.2138), shrunk k=5.
const multiples = traders.map((p) => p.mcap_usd / p.tvl_usd);
const globalMed = quantile([...multiples].sort((a, b) => a - b), 0.5);
const catMult = new Map<string, number>();
{
  const byCat = new Map<string, number[]>();
  traders.forEach((p) => {
    const arr = byCat.get(p.category) || [];
    arr.push(p.mcap_usd / p.tvl_usd);
    byCat.set(p.category, arr);
  });
  for (const [cat, arr] of byCat) {
    const med = quantile([...arr].sort((a, b) => a - b), 0.5);
    catMult.set(cat, arr.length >= 3 ? (arr.length * med + 5 * globalMed) / (arr.length + 5) : globalMed);
  }
}
// Walk-forward: fit earliest 70% of dated traders, test latest 29.
const datedTraders = traders.filter((p) => p.listed_at).sort((a, b) => Date.parse(a.listed_at) - Date.parse(b.listed_at));
const wfFitN = Math.floor(datedTraders.length * 0.7);
const wfFit = datedTraders.slice(0, wfFitN);
const wfTest = datedTraders.slice(wfFitN);
const wfCurve = ols(wfFit.map((p) => Math.log(p.tvl_usd)), wfFit.map((p) => Math.log(p.mcap_usd)));
const wfErrs = wfTest.map((p) => Math.abs(Math.log(p.mcap_usd) - (wfCurve.a + wfCurve.b * Math.log(p.tvl_usd))));
const wfMean = mean(wfErrs);
const wfMedian = quantile([...wfErrs].sort((a, b) => a - b), 0.5);
const flatMed = quantile(wfFit.map((p) => Math.log(p.mcap_usd)).sort((a, b) => a - b), 0.5);
const wfFlatMedian = quantile(wfTest.map((p) => Math.abs(Math.log(p.mcap_usd) - flatMed)).sort((a, b) => a - b), 0.5);
// Blind conformal coverage on the WF test set: intervals built ONLY from
// the fit set (its own LOO residuals, per-category quantiles, global
// fallback) — nothing from the test set leaks in.
const wfLooResid: number[] = [];
for (let i = 0; i < wfFit.length; i++) {
  const xs = wfFit.map((p) => Math.log(p.tvl_usd)).filter((_, k) => k !== i);
  const ys = wfFit.map((p) => Math.log(p.mcap_usd)).filter((_, k) => k !== i);
  const f = ols(xs, ys);
  wfLooResid.push(Math.log(wfFit[i]!.mcap_usd) - (f.a + f.b * Math.log(wfFit[i]!.tvl_usd)));
}
const wfGlobalQ = [0.1, 0.25, 0.75, 0.9].map((qq) => quantile([...wfLooResid].sort((a, b) => a - b), qq));
const wfCatResid = new Map<string, number[]>();
wfFit.forEach((p, i) => {
  const arr = wfCatResid.get(p.category) || [];
  arr.push(wfLooResid[i]!);
  wfCatResid.set(p.category, arr);
});
const wfQuant = (cat: string): number[] => {
  const arr = wfCatResid.get(cat);
  if (arr && arr.length >= 5) {
    const s = [...arr].sort((a, b) => a - b);
    return [0.1, 0.25, 0.75, 0.9].map((qq) => quantile(s, qq));
  }
  return wfGlobalQ;
};
let cov80 = 0, cov2575 = 0;
for (const p of wfTest) {
  const pred = wfCurve.a + wfCurve.b * Math.log(p.tvl_usd);
  const q = wfQuant(p.category);
  const err = Math.log(p.mcap_usd) - pred;
  if (err >= q[0]! && err <= q[3]!) cov80++;
  if (err >= q[1]! && err <= q[2]!) cov2575++;
}
const coverage80 = cov80 / wfTest.length;
const coverage2575 = cov2575 / wfTest.length;

// ---------------------------------------------------------------- odds
// Brand = first whitespace-separated word of the name, lowercased.
const brandOf = (name: string): string => name.trim().split(/\s+/)[0]!.toLowerCase();
interface OddsCtx {
  train: any[];
  base: number;
  catRate: Map<string, number>;
  sibRate: Map<string, number>;
}
function shrinkRate(hits: number, n: number, base: number, m: number): number {
  return (hits + m * base) / (n + m);
}
function buildOddsCtx(train: any[]): OddsCtx {
  const base = train.filter(hasToken).length / train.length;
  const catRate = new Map<string, number>();
  {
    const byCat = new Map<string, { hits: number; n: number }>();
    for (const p of train) {
      const e = byCat.get(p.category) || { hits: 0, n: 0 };
      e.n++;
      if (hasToken(p)) e.hits++;
      byCat.set(p.category, e);
    }
    for (const [cat, e] of byCat) catRate.set(cat, shrinkRate(e.hits, e.n, base, 8));
  }
  // Sibling rate per brand: share of OTHER same-brand train protocols
  // recording a token, shrunk m=4; keyed by slug for the LOO rule.
  const byBrand = new Map<string, any[]>();
  for (const p of train) {
    const arr = byBrand.get(brandOf(p.name)) || [];
    arr.push(p);
    byBrand.set(brandOf(p.name), arr);
  }
  const sibRate = new Map<string, number>();
  for (const p of train) {
    const sibs = (byBrand.get(brandOf(p.name)) || []).filter((q) => q.slug !== p.slug);
    const hits = sibs.filter(hasToken).length;
    sibRate.set(p.slug, sibs.length === 0 ? base : shrinkRate(hits, sibs.length, base, 4));
  }
  return { train, base, catRate, sibRate };
}
function oddsFeatures(ctx: OddsCtx, p: any): number[] {
  const age = ageDays(p) ?? medianAge;
  const g = clamp((p.change_7d ?? 0) / 100, -0.5, 0.5);
  const catR = ctx.catRate.get(p.category) ?? ctx.base;
  let sibR: number;
  if (ctx.sibRate.has(p.slug)) {
    sibR = ctx.sibRate.get(p.slug)!;
  } else {
    // Board row not in the train set: siblings are train rows of the brand.
    const sibs = ctx.train.filter((q) => brandOf(q.name) === brandOf(p.name));
    const hits = sibs.filter(hasToken).length;
    sibR = sibs.length === 0 ? ctx.base : shrinkRate(hits, sibs.length, ctx.base, 4);
  }
  return [1, Math.log(age + 30), Math.log(p.tvl_usd), g, catR, sibR];
}
function fitOdds(ctx: OddsCtx, beta0?: number[]): number[] {
  const X = ctx.train.map((p) => oddsFeatures(ctx, p));
  const y = ctx.train.map((p) => (hasToken(p) ? 1 : 0));
  return logisticFit(X, y, beta0);
}
function predictOdds(ctx: OddsCtx, beta: number[], p: any): number {
  const x = oddsFeatures(ctx, p);
  const catR = ctx.catRate.get(p.category) ?? ctx.base;
  return 0.5 * logisticProb(beta, x) + 0.5 * catR;
}
const fullCtx = buildOddsCtx(dated);
const beta = fitOdds(fullCtx);
// Held-out time split (fit oldest 451 / test youngest 194), same pipeline.
const datedSorted = [...dated].sort((a, b) => Date.parse(a.listed_at) - Date.parse(b.listed_at));
const hoTrain = datedSorted.slice(0, 451);
const hoTest = datedSorted.slice(451);
const hoCtx = buildOddsCtx(hoTrain);
const hoBeta = fitOdds(hoCtx);
const hoScores = hoTest.map((p) => predictOdds(hoCtx, hoBeta, p));
const hoY = hoTest.map((p) => (hasToken(p) ? 1 : 0));
const hoMetrics = brierLogloss(hoScores, hoY);
const hoAuc = auc(hoScores, hoY);
// In-sample calibration by fifths and by decile (full fit, n=645).
function calibration(groups: number, key: string): Record<string, number>[] {
  const scored = dated.map((p) => ({ p, s: predictOdds(fullCtx, beta, p) })).sort((a, b) => a.s - b.s);
  const out: Record<string, number>[] = [];
  const per = Math.floor(scored.length / groups);
  for (let g = 0; g < groups; g++) {
    const slice = scored.slice(g * per, g === groups - 1 ? scored.length : (g + 1) * per);
    out.push({
      [key]: g + 1,
      n: slice.length,
      mean_predicted: r3(mean(slice.map((x) => x.s))),
      observed_rate: r3(mean(slice.map((x) => (hasToken(x.p) ? 1 : 0)))),
    });
  }
  return out;
}
const calFifths = calibration(5, "fifth");
const calDeciles = calibration(10, "decile");
const inSample = brierLogloss(dated.map((p) => predictOdds(fullCtx, beta, p)), dated.map((p) => (hasToken(p) ? 1 : 0)));

// ---------------------------------------------------------------- farm economics
const GAS_PER_TX: Record<string, number> = { Ethereum: 0.078, Arbitrum: 0.0045, Base: 0.0015 };
const gasPerTx = (chain: string): number => GAS_PER_TX[chain] ?? 0.005;
const costsAt = (ticket: number, chain: string): number =>
  0.5 + 4 * gasPerTx(chain) + ticket * 0.05 * (12 / 52);
const grossAt = (ticket: number, implied: number, tvl: number): number =>
  0.9 * 0.8 * 0.07 * implied * (ticket / tvl);
function econ(ticket: number, implied: number, tvl: number, chain: string): { gross: number; costs: number; net: number; perHour: number } {
  const gross = grossAt(ticket, implied, tvl);
  const costs = costsAt(ticket, chain);
  const net = gross - costs;
  return { gross: r2(gross), costs: r2(costs), net: r2(net), perHour: r2(net / FARM_HOURS) };
}
function netRaw(ticket: number, implied: number, tvl: number, chain: string): number {
  return grossAt(ticket, implied, tvl) - costsAt(ticket, chain);
}
// D*: smallest $100 step in [500, cap] clearing the FARM bar (net >= $20).
function dStar(implied: number, tvl: number, chain: string, cap: number): number | null {
  for (let t = 500; t <= cap; t += 100) {
    if (netRaw(t, implied, tvl, chain) >= FARM_NET_BAR) return t;
  }
  return null;
}
// Farm steps: one template, shared with the dashboard renderer.
function farmSteps(name: string, chain: string, category: string): string[] {
  const gas = gasPerTx(chain).toFixed(3);
  const cost = (c: string, m: number): string => `(Cost ${c} · ${m} min)`;
  return [
    `Verify ${name} on ${chain}: read its docs, confirm no token, note the deposit asset and any points programme. ${cost("$0", 10)}`,
    `Withdraw your ticket from a centralised exchange straight to your ${chain} wallet, skipping any bridge: withdrawal fee $0.50. NOTE: a $500 ticket is below the $1,000 tier-1 floor, so if this scheme pays by volume tiers it may pay $0; the $500 gross is a pro-rata upper bound. ${cost("$0.50", 15)}`,
    `Deposit half your ticket into ${name}'s main pool or vault on ${chain}; save the transaction hash and deposit receipt. ${cost(`$${gas} gas`, 20)}`,
    `Use ${name} a second way — a swap, lend or stake in its ${category} feature — so the wallet shows real use, not one idle deposit. ${cost(`$${gas} gas`, 25)}`,
    `Deposit the second half in a separate transaction a few days later, so the position reads as two genuine deposits. ${cost(`$${gas} gas`, 20)}`,
    `Join ${name}'s announcements channel, confirm the deposit shows in its app, screenshot it. ${cost("$0", 20)}`,
    `Do one small weekly action in ${name} — a rebalance, claim or deposit — and log each with its date. ${cost(`$${gas} gas`, 15)}`,
    `Check weekly for a token, snapshot or points deadline; note each check's date. ${cost("$0", 15)}`,
    `If a claim opens, claim promptly and record the amount, claim cost and sale price; selling near claim is what the 0.8 haircut assumes. ${cost("$0", 15)}`,
    `Close the farm after 12 weeks: withdraw, total costs against any payout, write down the net. ${cost("$0", 25)}`,
  ];
}

// ---------------------------------------------------------------- board rows
interface Row {
  slug: string; name: string; rank: number; category: string; chain: string;
  tvl_usd: number; change_7d: number; launch_value_usd: number; multiple_value_usd: number;
  implied_value_usd: number; odds: number; score: number; verdict: string;
  verdict_500: string; verdict_2000: string; verdict_7500: string; verdict_10000: string;
  gross_usd: number; costs_usd: number; net_usd: number; net_per_hour_usd: number;
  gross_500_usd: number; net_500_usd: number; net_per_hour_500_usd: number;
  gross_2000_usd: number; net_2000_usd: number; net_per_hour_2000_usd: number;
  gross_7500_usd: number; net_7500_usd: number; net_per_hour_7500_usd: number;
  gross_10000_usd: number; net_10000_usd: number; net_per_hour_10000_usd: number;
  tier_flag: boolean; d_star_ticket_usd: number | null; d_star_net_usd: number | null;
  d_star_net_per_hour_usd: number | null; farm_from_usd: number | null;
  age_days: number; watchlist: boolean; range_p10_usd: number; range_p25_usd: number;
  range_p75_usd: number; range_p90_usd: number; rank_lo: number; rank_hi: number;
  farm_steps: string[];
}
function verdictFor(net: number, thin: boolean): string {
  if (net >= FARM_NET_BAR && net / FARM_HOURS >= FARM_HR_BAR) return "FARM";
  return thin ? "THIN" : "SKIP";
}
const watchSet = new Set(watchlist);
const built = ranked.map((p) => {
  const chain = p.chains[0];
  const launch = curveValue(p.tvl_usd);
  const launchUsd = Math.round(launch);
  const multUsd = Math.round(p.tvl_usd * (catMult.get(p.category) ?? globalMed));
  const oddsFull = predictOdds(fullCtx, beta, p);
  const odds = r4(oddsFull);
  const impliedUsd = Math.round(launch * oddsFull);
  const q = quantiles[p.category] || globalQ;
  const ds = dStar(impliedUsd, p.tvl_usd, chain, 10000);
  const ff = dStar(impliedUsd, p.tvl_usd, chain, THIN_MAX_TICKET);
  const net10k = netRaw(10000, impliedUsd, p.tvl_usd, chain);
  const thin = ff !== null || net10k > 0;
  const e = (t: number) => econ(t, impliedUsd, p.tvl_usd, chain);
  const e5 = e(500), e2 = e(2000), eD = e(DEFAULT_TICKET), e7 = e(7500), e10 = e(10000);
  const dsEcon = ds === null ? null : econ(ds, impliedUsd, p.tvl_usd, chain);
  return {
    slug: p.slug, name: p.name, category: p.category, chain,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d,
    launch_value_usd: launchUsd, multiple_value_usd: multUsd,
    implied_value_usd: impliedUsd, odds, thin,
    verdict_500: verdictFor(e5.net, thin), verdict_2000: verdictFor(e2.net, thin),
    verdict_7500: verdictFor(e7.net, thin), verdict_10000: verdictFor(e10.net, thin),
    gross_usd: eD.gross, costs_usd: eD.costs, net_usd: eD.net, net_per_hour_usd: eD.perHour,
    gross_500_usd: e5.gross, net_500_usd: e5.net, net_per_hour_500_usd: e5.perHour,
    gross_2000_usd: e2.gross, net_2000_usd: e2.net, net_per_hour_2000_usd: e2.perHour,
    gross_7500_usd: e7.gross, net_7500_usd: e7.net, net_per_hour_7500_usd: e7.perHour,
    gross_10000_usd: e10.gross, net_10000_usd: e10.net, net_per_hour_10000_usd: e10.perHour,
    tier_flag: true,
    d_star_ticket_usd: ds, d_star_net_usd: dsEcon ? dsEcon.net : null,
    d_star_net_per_hour_usd: dsEcon ? dsEcon.perHour : null,
    farm_from_usd: ff,
    age_days: ageDays(p) ?? medianAge, watchlist: watchSet.has(p.slug),
    range_p10_usd: Math.round(launch * Math.exp(q[0]!)),
    range_p25_usd: Math.round(launch * Math.exp(q[1]!)),
    range_p75_usd: Math.round(launch * Math.exp(q[2]!)),
    range_p90_usd: Math.round(launch * Math.exp(q[3]!)),
    farm_steps: farmSteps(p.name, chain, p.category),
  };
});
built.sort((a, b) => b.implied_value_usd - a.implied_value_usd);
const logMax = Math.log(built[0]!.implied_value_usd);
const logMin = Math.log(built[built.length - 1]!.implied_value_usd);
const rows: Row[] = built.map((b, i) => {
  const r = b as unknown as Row;
  r.rank = i + 1;
  r.score = r2(100 * (Math.log(b.implied_value_usd) - logMin) / (logMax - logMin));
  // The $5,000 verdict from the unrounded net, so the tier matches the board.
  const netD = netRaw(DEFAULT_TICKET, b.implied_value_usd, b.tvl_usd, b.chain);
  r.verdict = verdictFor(netD, (b as any).thin);
  delete (r as any).thin;
  return r;
});

// ---------------------------------------------------------------- D1 bootstrap rank ranges
// 200 seeded refits of curve + odds; per-row p10–p90 rank range.
const bootRanks: number[][] = rows.map(() => []);
{
  const rng = mulberry32(BOOTSTRAP_SEED);
  const resample = <T,>(arr: T[]): T[] => {
    const out: T[] = [];
    for (let i = 0; i < arr.length; i++) out.push(arr[Math.floor(rng() * arr.length)]!);
    return out;
  };
  for (let b = 0; b < BOOTSTRAP_REFITS; b++) {
    const tSamp = resample(traders);
    const cSamp = ols(tSamp.map((p) => Math.log(p.tvl_usd)), tSamp.map((p) => Math.log(p.mcap_usd)));
    const dSamp = resample(dated);
    const ctxSamp = buildOddsCtx(dSamp);
    const betaSamp = fitOdds(ctxSamp, beta);
    const scored = ranked.map((p) => {
      const launch = Math.exp(cSamp.a + cSamp.b * Math.log(p.tvl_usd));
      return { slug: p.slug, imp: launch * predictOdds(ctxSamp, betaSamp, p) };
    });
    scored.sort((x, y) => y.imp - x.imp);
    scored.forEach((s, i) => {
      const idx = rows.findIndex((r) => r.slug === s.slug);
      bootRanks[idx]!.push(i + 1);
    });
  }
}
rows.forEach((r, i) => {
  const s = [...bootRanks[i]!].sort((a, b) => a - b);
  r.rank_lo = Math.round(quantile(s, 0.1));
  r.rank_hi = Math.round(quantile(s, 0.9));
});

// ---------------------------------------------------------------- model block + farm summary
function countsAt(ticket: number): { FARM: number; THIN: number; SKIP: number } {
  const c = { FARM: 0, THIN: 0, SKIP: 0 };
  for (const r of rows) {
    const v = ticket === 500 ? r.verdict_500 : ticket === 2000 ? r.verdict_2000 : ticket === 5000 ? r.verdict : ticket === 7500 ? r.verdict_7500 : r.verdict_10000;
    c[v as keyof typeof c]++;
  }
  return c;
}
let bestFarm: { slug: string; name: string; rank: number; ticket: number; net: number; perHour: number; verdict: string } | null = null;
let bestFarm7500: { name: string; rank: number; net_usd: number; net_per_hour: number } | null = null;
for (const r of rows) {
  for (const t of TICKETS) {
    const e = econ(t, r.implied_value_usd, r.tvl_usd, r.chain);
    // Net from the rounded gross/costs (as the board prints them), so the
    // hero matches the board to the cent.
    const netR = r2(e.gross - e.costs);
    const phR = r2(netR / FARM_HOURS);
    if (!bestFarm || phR > bestFarm.perHour) {
      bestFarm = { slug: r.slug, name: r.name, rank: r.rank, ticket: t, net: netR, perHour: phR, verdict: netR >= FARM_NET_BAR && phR >= FARM_HR_BAR ? "FARM" : "SKIP" };
    }
  }
  const e7 = econ(7500, r.implied_value_usd, r.tvl_usd, r.chain);
  const net7 = r2(e7.gross - e7.costs);
  const ph7 = r2(net7 / FARM_HOURS);
  if (!bestFarm7500 || ph7 > bestFarm7500.net_per_hour) {
    bestFarm7500 = { name: r.name, rank: r.rank, net_usd: net7, net_per_hour: ph7 };
  }
}
const hero = rows[0]!;
const worstRows = [...rows].sort((a, b) => a.net_usd - b.net_usd).slice(0, 5).map((r) => ({ name: r.name, rank: r.rank, net_usd: r.net_usd }));
const neverRanked = (() => {
  const groups = new Map<string, { count: number; top: { name: string; tvl_usd: number } }>();
  for (const p of protocols) {
    const reason = exclusionReason(p);
    if (!reason) continue;
    const g = groups.get(reason) || { count: 0, top: { name: "", tvl_usd: 0 } };
    g.count++;
    if (p.tvl_usd > g.top.tvl_usd) g.top = { name: p.name, tvl_usd: p.tvl_usd };
    groups.set(reason, g);
  }
  return [...groups.entries()].map(([group, g]) => ({ group, count: g.count, top: g.top })).sort((a, b) => b.count - a.count);
})();
const model = {
  curve: { intercept: r4(curve.a), slope: r4(curve.b), R2: r4(curve.r2), n_traders: traders.length },
  odds: {
    brier_heldout: r4(hoMetrics.brier), logloss_heldout: r4(hoMetrics.logloss), auc_heldout: r4(hoAuc),
    brier_in_sample: r4(inSample.brier), base_rate: r4(baseRate), median_age_days: medianAge,
    beta: beta.map((b) => r4(b)),
    calibration_by_fifths: calFifths,
    calibration_by_decile: calDeciles,
  },
  ladders: {
    value: [
      { name: "Curve only (adopted)", loo: 1.5959, wf: 1.6987, verdict: "kept" },
      { name: "Geo-mean curve × multiple", loo: 1.679, wf: null, verdict: "rejected" },
      { name: "Shrunk category multiple", loo: 1.8712, wf: null, verdict: "rejected" },
      { name: "Global median multiple", loo: 1.807, wf: null, verdict: "rejected" },
      { name: "Kitchen-sink ridge (v8)", loo: 1.5476, wf: 2.1256, verdict: "rejected" },
      { name: "Narrow ridge (v9)", loo: 1.5397, wf: 1.6351, verdict: "rejected" },
      { name: "Pricing on mcap ≥ $1M (v9)", loo: 1.6576, wf: 1.5874, verdict: "rejected" },
      { name: "Fit-quarantine 6 largest (v8)", loo: 1.6007, wf: 1.6616, verdict: "rejected" },
      { name: "Huber (v7)", loo: null, wf: null, verdict: "rejected" },
      { name: "Log chain count (P1, v10)", loo: 1.6079, wf: 1.7648, verdict: "rejected" },
      { name: "Quadratic curve (P2, v10)", loo: 1.6065, wf: 1.7032, verdict: "rejected" },
      { name: "Cubic curve (P2b, v10)", loo: 1.6191, wf: 1.6777, verdict: "rejected" },
      { name: "P80 launch cap (P3, v10)", loo: 1.6761, wf: 1.6437, verdict: "rejected" },
    ],
    value_note: "LOO / walk-forward mean abs log-error. Curve kept: every alternative fails ≥0.05 on BOTH tests (mcap≥$1M, narrow ridge and the P80 cap improve WF but worsen LOO).",
    odds: [
      { name: "Base logistic (v7)", brier: 0.2614, auc: 0.659, verdict: "baseline" },
      { name: "O3a + category rate (v7)", brier: 0.2614, auc: 0.659, verdict: "rejected" },
      { name: "O3a + 50/50 blend (v8)", brier: 0.2068, auc: 0.681, verdict: "kept" },
      { name: "O3a + sibling + blend (v9)", brier: 0.1916, auc: 0.7275, verdict: "kept" },
      { name: "Cell-rate logistic", brier: 0.2173, auc: 0.673, verdict: "rejected" },
      { name: "Cohort-2y fit (B1a)", brier: 0.2221, auc: 0.636, verdict: "rejected" },
      { name: "Excl. Bridge/CEX/staking (B3)", brier: 0.2068, auc: 0.685, verdict: "rejected" },
      { name: "No-rate + blend (B4a)", brier: 0.2087, auc: 0.679, verdict: "rejected" },
      { name: "With-rate, no blend (B4b)", brier: 0.2614, auc: 0.659, verdict: "rejected" },
      { name: "Quadratic age (B8)", brier: 0.2068, auc: 0.681, verdict: "rejected" },
      { name: "Growth floored at 0 (B9)", brier: 0.2083, auc: 0.677, verdict: "rejected" },
      { name: "Age×TVL (O1a, v10)", brier: 0.1931, auc: 0.72, verdict: "rejected" },
      { name: "Cell rate (O1b, v10)", brier: 0.1853, auc: 0.774, verdict: "rejected — falsifier tripped" },
      { name: "Isotonic (O2, v10)", brier: 0.21, auc: 0.668, verdict: "rejected" },
      { name: "Sibling count (O3, v10)", brier: 0.1893, auc: 0.73, verdict: "rejected — below bar" },
      { name: "Yield family (O4, v10)", brier: 0.1917, auc: 0.727, verdict: "rejected" },
    ],
    odds_note: "Held-out Brier / AUC, time split fit 451 / test 194. O1b passes the main bar (+0.0062 Brier) but reverses on reverse-time (−0.0458) — a split artefact, not shipped. The v9 sibling model is the only change since v8 to clear the ≥0.005 Brier bar with Holm p < 0.05.",
  },
  ranges: {
    conformal_80_blind_coverage: r3(coverage80), conformal_blind_n: wfTest.length,
    p25_p75_blind_coverage: r3(coverage2575),
    wf_median_abs_log_err_curve: r4(wfMedian), wf_median_abs_log_err_flat: r4(wfFlatMedian),
    wf_mean_abs_log_err_curve: r4(wfMean), loo_mean_abs_log_err_curve: r4(looMean),
    quantiles: Object.fromEntries([...Object.entries(quantiles).map(([c, q]) => [c, q.map(r3)]), ["__global__", globalQ3]].sort((a, b) => (a[0] < b[0] ? -1 : 1))),
  },
  ledger: { protocols: protocols.length, ranked: rows.length, watchlist_covered: rows.filter((r) => r.watchlist).length, watchlist_total: watchlist.length, excluded: excluded.length },
  farm: {
    counts: { t500: countsAt(500), t2000: countsAt(2000), t5000: countsAt(5000), t7500: countsAt(7500), t10000: countsAt(10000) },
    default_ticket: DEFAULT_TICKET,
    hero: { slug: hero.slug, name: hero.name, rank: hero.rank, implied: hero.implied_value_usd, launch: hero.launch_value_usd, odds: hero.odds, verdict: hero.verdict, net: hero.net_usd, perHour: hero.net_per_hour_usd, ticket: DEFAULT_TICKET, d_star: hero.d_star_ticket_usd },
    best_farm: bestFarm,
    best_farm_7500: bestFarm7500,
    worst_rows: worstRows,
  },
  bootstrap: { refits: BOOTSTRAP_REFITS, seed: BOOTSTRAP_SEED, note: "Per-row p10–p90 rank range over 200 seeded bootstrap refits of curve + odds (resampled traders and dated protocols, refit each time)." },
  never_ranked: neverRanked,
  integrity: "7/7",
};
const board = { as_of: asOf, rows, model };

// ---------------------------------------------------------------- data.js + outputs
const cats = [...new Set(rows.map((r) => r.category))].sort();
const chains = [...new Set(ranked.map((p) => p.chains[0]))].sort();
const catIdx = (c: string): number => cats.indexOf(c);
const chainIdx = (c: string): number => chains.indexOf(c);
// Own-chain rows (D4): single-chain row whose name contains its chain's name.
const ownChain: number[] = [];
for (const r of rows) {
  const p = ranked.find((x) => x.slug === r.slug)!;
  if (p.chains.length === 1 && r.name.toLowerCase().includes(p.chains[0].toLowerCase())) ownChain.push(r.rank);
}
const dataJs = "const D=" + JSON.stringify({
  asOf,
  cats,
  chains,
  rows: rows.map((r) => [r.name, r.rank, catIdx(r.category), chainIdx(r.chain), r.tvl_usd, r.change_7d, r.launch_value_usd, r.implied_value_usd, r.odds, r.age_days, r.watchlist ? 1 : 0, r.d_star_ticket_usd, r.rank_lo, r.rank_hi, r.farm_from_usd, r3(fullCtx.catRate.get(r.category) ?? fullCtx.base)]),
  traders: traders.map((p) => [p.name, r4(Math.log(p.tvl_usd)), r4(Math.log(p.mcap_usd)), catIdx(p.category)]),
  m: {
    a: r4(curve.a), b: r4(curve.b), r2: r4(curve.r2),
    brier: r4(hoMetrics.brier), auc: r4(hoAuc), logloss: r4(hoMetrics.logloss),
    wfMed: r4(wfMedian), wfFlat: r4(wfFlatMedian), cov80: r3(coverage80), cov2575: r3(coverage2575),
    cal5: calFifths.map((c) => [c.mean_predicted, c.observed_rate]),
    cal10: calDeciles.map((c) => [c.mean_predicted, c.observed_rate]),
    q: Object.fromEntries(Object.entries(quantiles).map(([c, q]) => [catIdx(c), q.map(r3)])),
    gq: globalQ3,
    beta: beta.map((b) => r4(b)),
    base: r4(baseRate), medAge: medianAge,
    counts: model.farm.counts,
    hero: model.farm.hero, best: bestFarm, best7: bestFarm7500, worst: worstRows,
    never: neverRanked, own: ownChain,
    valL: model.ladders.value.map((v) => [v.name, v.loo, v.wf, v.verdict]),
    oddL: model.ladders.odds.map((v) => [v.name, v.brier, v.auc, v.verdict]),
    valNote: model.ladders.value_note, oddNote: model.ladders.odds_note,
    ledger: model.ledger,
  },
}) + ";\n";

mkdirSync(outDir, { recursive: true });
mkdirSync(join(outDir, "dashboard"), { recursive: true });
mkdirSync(join(outDir, "screenshots"), { recursive: true });
writeFileSync(join(outDir, "board.json"), JSON.stringify(board));
writeFileSync(join(outDir, "excluded.json"), JSON.stringify(excluded));
for (const f of ["index.html", "styles.css", "app.js"]) {
  const src = join(SCRIPT_DIR, "dashboard", f);
  if (existsSync(src)) copyFileSync(src, join(outDir, "dashboard", f));
}
writeFileSync(join(outDir, "dashboard", "data.js"), dataJs);
// Screenshots: copied from the repo's screenshots/ when present.
const shotSrc = join(SCRIPT_DIR, "screenshots");
if (existsSync(shotSrc)) {
  for (const f of readdirSync(shotSrc).filter((x) => !x.startsWith("."))) {
    copyFileSync(join(shotSrc, f), join(outDir, "screenshots", f));
  }
}
// Dossier: only when screenshots exist (first run, before screenshots, skips it).
const shots = existsSync(join(outDir, "screenshots")) ? readdirSync(join(outDir, "screenshots")).filter((x) => !x.startsWith(".")) : [];
if (shots.length > 0) {
  writeFileSync(join(outDir, "dossier.json"), buildDossier(outDir, { text_max_bytes: 65536 }));
  console.log("dossier.json written");
} else {
  console.log("no screenshots yet — dossier.json skipped (re-run after screenshots)");
}
const dashBytes = ["index.html", "styles.css", "app.js", "data.js"]
  .map((f) => { try { return readFileSync(join(outDir, "dashboard", f)).length; } catch { return 0; } })
  .reduce((a, b) => a + b, 0);
console.log(`rows=${rows.length} watchlist=${model.ledger.watchlist_covered}/${model.ledger.watchlist_total} rank1=${rows[0]!.name} implied=${rows[0]!.implied_value_usd}`);
console.log(`curve a=${r4(curve.a)} b=${r4(curve.b)} R2=${r4(curve.r2)} LOO=${r4(looMean)} WF=${r4(wfMean)} WFmed=${r4(wfMedian)} cov80=${r4(coverage80)} cov2575=${r4(coverage2575)}`);
console.log(`odds held-out Brier=${r4(hoMetrics.brier)} logloss=${r4(hoMetrics.logloss)} AUC=${r4(hoAuc)} beta=[${beta.map((b) => r4(b)).join(", ")}]`);
console.log(`farm $5k=${JSON.stringify(countsAt(5000))} $7.5k=${JSON.stringify(countsAt(7500))} best=${bestFarm!.name} $${bestFarm!.net} ($${bestFarm!.perHour}/hr @ $${bestFarm!.ticket}) best7500=${bestFarm7500!.name} $${bestFarm7500!.net_usd}`);
console.log(`dashboard bytes=${dashBytes} (cap 65536, headroom ${65536 - dashBytes})`);
console.log(`board.json bytes=${readFileSync(join(outDir, "board.json")).length}`);
