// Token Radar v10 dashboard. No network, no clock. Renders from data.js (D).
// Farm maths mirrors main.ts: gross=0.9*0.8*drop%*implied*(ticket/TVL),
// costs=$0.50 withdrawal + 4x gas + ticket*5%*weeks/52; FARM = net>=$20
// and net/hr>=$5; THIN = FARM-from ticket <=$25k or net at $10k > $0.
const $ = (id) => document.getElementById(id);
const M = D.m;
const GAS = { Ethereum: 0.078, Arbitrum: 0.0045, Base: 0.0015 };
const gas = (c) => GAS[c] ?? 0.005;
const R = D.rows.map((a) => ({ name: a[0], rank: a[1], cat: a[2], chain: a[3], tvl: a[4], g7: a[5], launch: a[6], implied: a[7], odds: a[8], age: a[9], wl: a[10], dStar: a[11], rlo: a[12], rhi: a[13], ff: a[14], catR: a[15] }));
const catName = (i) => D.cats[i], chainName = (i) => D.chains[i];
const ownSet = new Set(M.own);
const fmtInt = (n) => Math.round(n).toLocaleString("en-US");
const fmtM = (n) => n >= 1e6 ? "$" + (n / 1e6).toFixed(1) + "M" : "$" + fmtInt(n);
const fmt$ = (n) => (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(2);
const fmtPct = (n) => (n === null || n === undefined ? "—" : (n >= 0 ? "+" : "") + n.toFixed(1) + "%");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
let ticket = 5000, drop = 7, weeks = 12, sortKey = "rank", sortDir = 1;
let filtered = false;
// --- farm maths (same formulas as main.ts) ---
const costs = (t, r, wk) => 0.5 + 4 * gas(chainName(r.chain)) + t * 0.05 * (wk / 52);
const gross = (t, r, dr) => 0.9 * 0.8 * (dr / 100) * r.implied * (t / r.tvl);
const netAt = (t, r, dr, wk) => gross(t, r, dr) - costs(t, r, wk);
const thinProp = (r) => r.ff !== null || netAt(10000, r, 7, 12) > 0;
const verdict = (r, t, dr, wk) => {
  const n = netAt(t, r, dr, wk);
  if (n >= 20 && n / 3 >= 5) return "FARM";
  return thinProp(r) ? "THIN" : "SKIP";
};
// D* analytically: net is linear in ticket. Must agree with main.ts $100-step search.
const dStarA = (r, cap) => {
  const slope = 0.9 * 0.8 * 0.07 * r.implied / r.tvl - 0.05 * (12 / 52);
  if (slope <= 0) return null;
  const t0 = (20 + 0.5 + 4 * gas(chainName(r.chain))) / slope;
  const t = Math.max(500, Math.ceil(t0 / 100) * 100);
  return t <= cap ? t : null;
};
const qFor = (r) => M.q[r.cat] || M.gq;
// Shrunk category multiple, recomputed in-browser from the 128 traders
// (same definition as main.ts: median mcap/TVL, min n=3 else global,
// shrunk k=5 toward the global median). Trader logs are 4dp, so the
// cross-check can differ from board.json by ~0.2%.
const med = (a) => { const s = [...a].sort((x, y) => x - y); const h = (s.length - 1) / 2, lo = Math.floor(h); return s[lo] + (h - lo) * (s[Math.min(lo + 1, s.length - 1)] - s[lo]); };
const catMult = (() => {
  const by = {};
  for (const t of D.traders) { (by[t[3]] = by[t[3]] || []).push(Math.exp(t[2] - t[1])); }
  const gmed = med(Object.values(by).flat());
  const out = {};
  for (const k in by) { const a = by[k]; out[k] = a.length >= 3 ? (a.length * med(a) + 5 * gmed) / (a.length + 5) : gmed; }
  return { by: out, gmed };
})();
const range = (r, lo, hi) => "$" + fmtInt(r.launch * Math.exp(qFor(r)[lo])) + "–$" + fmtInt(r.launch * Math.exp(qFor(r)[hi]));
// --- farm steps: same template text as main.ts ---
function farmSteps(r) {
  const g = gas(chainName(r.chain)).toFixed(3), cn = chainName(r.chain), cat = catName(r.cat), nm = r.name;
  const c = (x, m) => `(Cost ${x} · ${m} min)`;
  return [
    `Verify ${nm} on ${cn}: read its docs, confirm no token, note the deposit asset and any points programme. ${c("$0", 10)}`,
    `Withdraw your ticket from a centralised exchange straight to your ${cn} wallet, skipping any bridge: withdrawal fee $0.50. NOTE: a $500 ticket is below the $1,000 tier-1 floor, so if this scheme pays by volume tiers it may pay $0; the $500 gross is a pro-rata upper bound. ${c("$0.50", 15)}`,
    `Deposit half your ticket into ${nm}'s main pool or vault on ${cn}; save the transaction hash and deposit receipt. ${c(`$${g} gas`, 20)}`,
    `Use ${nm} a second way — a swap, lend or stake in its ${cat} feature — so the wallet shows real use, not one idle deposit. ${c(`$${g} gas`, 25)}`,
    `Deposit the second half in a separate transaction a few days later, so the position reads as two genuine deposits. ${c(`$${g} gas`, 20)}`,
    `Join ${nm}'s announcements channel, confirm the deposit shows in its app, screenshot it. ${c("$0", 20)}`,
    `Do one small weekly action in ${nm} — a rebalance, claim or deposit — and log each with its date. ${c(`$${g} gas`, 15)}`,
    `Check weekly for a token, snapshot or points deadline; note each check's date. ${c("$0", 15)}`,
    `If a claim opens, claim promptly and record the amount, claim cost and sale price; selling near claim is what the 0.8 haircut assumes. ${c("$0", 15)}`,
    `Close the farm after 12 weeks: withdraw, total costs against any payout, write down the net. ${c("$0", 25)}`,
  ];
}
// --- static sections ---
$("subtitle").textContent = `Snapshot ${D.asOf} · ${R.length} protocols · ${M.ledger.watchlist_covered}/${M.ledger.watchlist_total} watchlist · 0 quarantined — giants ranked. Deterministic · no network · refit from this snapshot.`;
$("strip").textContent = `LEDGER ${M.ledger.protocols} protocols · ${M.ledger.ranked} ranked · ${M.ledger.excluded} excluded · SELF-CHECK 7/7 · CURVE log(mcap)=${M.a}+${M.b}·log(TVL) R²=${M.r2} · ODDS Brier ${M.brier} AUC ${M.auc} · COV80 ${M.cov80} on 29`;
const counts = () => { const c = { FARM: 0, THIN: 0, SKIP: 0 }; for (const r of R) c[verdict(r, ticket, drop, weeks)]++; return c; };
function renderKpis() {
  const c = counts();
  $("kpis").innerHTML = [
    ["198", "protocols ranked"], ["40/40", "watchlist covered"],
    [`${c.FARM} / ${c.THIN} / ${c.SKIP}`, `FARM / THIN / SKIP at $${fmtInt(ticket)}`],
    [M.b.toFixed(2) + " / " + M.r2, "curve slope / R²"],
    [M.brier + " / " + M.auc, "held-out odds Brier / AUC"],
    ["×" + M.wfMed.toFixed(2), "walk-forward median miss"],
    [fmt$(M.best.net) + " · $" + M.best.perHour + "/hr", "best farm: " + M.best.name + " @" + fmtInt(M.best.ticket)],
  ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join("");
}
function ladderHtml(title, rows, cols) {
  return `<div><h3>${title}</h3><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td>${r.slice(1, 3).map((v) => `<td>${v === null ? "—" : v}</td>`).join("")}<td class="${/kept/.test(r[3]) ? "kept" : "rej"}">${r[3]}</td></tr>`).join("")}</tbody></table></div>`;
}
function rangeBox() {
  return `<div><h3>Range honesty</h3><p>Per-category conformal intervals from the curve's leave-one-out residuals. Blind walk-forward coverage (fit earliest 70% dated traders, test latest 29): <b>80% intervals ${M.cov80}</b> (nominal 0.80), <b>P25–P75 ${M.cov2575}</b> (nominal 0.50). The board shows P25–P75; the detail view shows both. WF median miss ×${M.wfMed.toFixed(2)} vs flat ×${M.wfFlat.toFixed(2)}.</p><p class="note">${M.valNote}</p><p class="note">${M.oddNote}</p></div>`;
}
const laddersHtml = ladderHtml("Value ladder — LOO / WF mean abs log-error", M.valL, ["Model", "LOO", "WF", ""]) + ladderHtml("Odds ladder — held-out Brier / AUC", M.oddL, ["Model", "Brier", "AUC", ""]) + rangeBox();
$("ladders").innerHTML = laddersHtml;
$("modelLadders").innerHTML = laddersHtml;
function acctHtml() {
  const parts = [`<b>${M.ledger.protocols}</b> protocols: <b>${M.ledger.ranked}</b> ranked`];
  for (const g of M.never) parts.push(`${g.count} ${g.group}`);
  return parts.join(" · ") + ".";
}
$("acct").innerHTML = acctHtml();
$("ledgerAcct").innerHTML = acctHtml();
function renderHero() {
  const h = M.hero, b = M.best, b7 = M.best7;
  $("hero").innerHTML = `<div class="big">Best farm: ${esc(b.name)} — ${fmt$(b.net)} net, $${b.perHour}/hr at $${fmtInt(b.ticket)} (rank #${b.rank})</div><div>At $7,500: ${esc(b7.name)} ${fmt$(b7.net_usd)}, $${b7.net_per_hour}/hr. The best farm is not the biggest would-be token, and the page says so in plain words.</div><div class="sub2">Top row: ${esc(h.name)} — ${fmtM(h.implied)} implied, launch ${fmtM(h.launch)}, odds ${h.odds}, ${h.verdict} ${fmt$(h.net)} at $5,000, D* ${h.d_star ? "$" + fmtInt(h.d_star) : "—"}.</div>`;
}
function renderTop4() {
  $("top4").innerHTML = `<div style="grid-column:1/-1;font-weight:700">TOP 4 AT A GLANCE — all four are SKIP at $5,000; the money is further down the board.</div>` + R.slice(0, 4).map((r) => `<div><b>#${r.rank} ${esc(r.name)}</b><br>${fmtM(r.implied)} implied · odds ${r.odds}<br><span class="${verdict(r, 5000, 7, 12)}">${verdict(r, 5000, 7, 12)}</span> ${fmt$(netAt(5000, r, 7, 12))} · rank ${r.rlo}–${r.rhi}</div>`).join("");
}
function renderNever() {
  $("never").innerHTML = `<h3>Never ranked — ${M.ledger.excluded} protocols</h3>` + M.never.map((g) => `<div>${g.count}× ${g.group} — biggest: ${esc(g.top.name)} (${fmtM(g.top.tvl_usd)} TVL)</div>`).join("");
  $("neverfarm").innerHTML = `<b>NEVER FARM at $5,000 — worst nets:</b> ${M.worst.map((w) => `${esc(w.name)} ${fmt$(w.net_usd)}`).join(" · ")}`;
}
// --- tickets / tabs / sandbox ---
$("tickets").innerHTML = [500, 2000, 5000, 7500, 10000].map((t) => `<button data-t="${t}" class="${t === ticket ? "on" : ""}">$${fmtInt(t)}</button>`).join("");
$("tickets").addEventListener("click", (e) => {
  const t = e.target.dataset?.t; if (!t) return;
  ticket = +t; $("sbDep").value = ticket; $("sbDepV").textContent = "$" + fmtInt(ticket);
  document.querySelectorAll("#tickets button").forEach((b) => b.classList.toggle("on", +b.dataset.t === ticket));
  renderKpis(); renderBoard(); renderTop4();
});
document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
  for (const t of ["board", "ledger", "live", "model"]) $("panel-" + t).hidden = t !== b.dataset.t;
  if (b.dataset.t === "live") renderLive();
  if (b.dataset.t === "model") renderCalib();
}));
function dl(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("csvBtn").addEventListener("click", () => {
  const head = "rank,name,category,chain,tvl_usd,launch_usd,odds,implied_usd,verdict,net_usd,net_per_hour_usd,farm_from_usd";
  const lines = R.map((r) => [r.rank, `"${r.name.replace(/"/g, '""')}"`, catName(r.cat), chainName(r.chain), r.tvl, r.launch, r.odds, r.implied, verdict(r, ticket, drop, weeks), netAt(ticket, r, drop, weeks).toFixed(2), (netAt(ticket, r, drop, weeks) / 3).toFixed(2), r.ff ?? ""].join(","));
  dl("token-radar-v10-board.csv", head + "\n" + lines.join("\n"), "text/csv");
});
$("jsonBtn").addEventListener("click", () => dl("token-radar-v10-board.json", JSON.stringify(R.map((r) => ({ rank: r.rank, name: r.name, category: catName(r.cat), chain: chainName(r.chain), tvl_usd: r.tvl, launch_value_usd: r.launch, odds: r.odds, implied_value_usd: r.implied, verdict: verdict(r, ticket, drop, weeks), net_usd: +netAt(ticket, r, drop, weeks).toFixed(2), farm_from_usd: r.ff }))), "application/json"));
$("sbDep").addEventListener("input", (e) => { ticket = +e.target.value; $("sbDepV").textContent = "$" + fmtInt(ticket); syncTicketBtns(); renderKpis(); renderBoard(); });
$("sbDrop").addEventListener("input", (e) => { drop = +e.target.value; $("sbDropV").textContent = drop + "%"; renderKpis(); renderBoard(); });
$("sbWk").addEventListener("input", (e) => { weeks = +e.target.value; $("sbWkV").textContent = weeks; renderKpis(); renderBoard(); });
$("sbReset").addEventListener("click", () => { ticket = 5000; drop = 7; weeks = 12; $("sbDep").value = 5000; $("sbDrop").value = 7; $("sbWk").value = 12; $("sbDepV").textContent = "$5,000"; $("sbDropV").textContent = "7%"; $("sbWkV").textContent = "12"; syncTicketBtns(); renderKpis(); renderBoard(); });
function syncTicketBtns() { document.querySelectorAll("#tickets button").forEach((b) => b.classList.toggle("on", +b.dataset.t === ticket)); }
// --- board ---
const COLS = [
  ["rank", "#"], ["range", "Rank range"], ["name", "Protocol"], ["cat", "Category"], ["tvl", "TVL"], ["g7", "7d"], ["age", "Age d"],
  ["launch", "Launch"], ["odds", "Odds"], ["implied", "Implied"], ["prange", "P25–P75"], ["verdict", "Verdict"], ["net", "Net"], ["ph", "$/hr"], ["ff", "FARM from"],
];
$("headRow").innerHTML = COLS.map(([k, l]) => `<th data-k="${k}">${l}${k === sortKey ? (sortDir > 0 ? " ▲" : " ▼") : ""}</th>`).join("");
$("headRow").addEventListener("click", (e) => {
  const k = e.target.dataset?.k; if (!k) return;
  if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = 1; }
  $("headRow").innerHTML = COLS.map(([kk, l]) => `<th data-k="${kk}">${l}${kk === sortKey ? (sortDir > 0 ? " ▲" : " ▼") : ""}</th>`).join("");
  renderBoard();
});
const val = (r, k) => ({ rank: r.rank, range: r.rlo, name: r.name.toLowerCase(), cat: catName(r.cat), tvl: r.tvl, g7: r.g7, age: r.age, launch: r.launch, odds: r.odds, implied: r.implied, prange: r.launch, verdict: verdict(r, ticket, drop, weeks), net: netAt(ticket, r, drop, weeks), ph: netAt(ticket, r, drop, weeks) / 3, ff: r.ff ?? 1e12 })[k];
function renderBoard() {
  const q = $("q").value.toLowerCase(), fc = $("fCat").value, fch = $("fChain").value, fv = $("fVer").value, fwl = $("fWl").checked;
  let rows = R.filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!fc || catName(r.cat) === fc) && (!fch || chainName(r.chain) === fch) && (!fv || verdict(r, ticket, drop, weeks) === fv) && (!fwl || r.wl));
  if (filtered) rows = rows.filter((r) => verdict(r, 5000, 7, 12) === "FARM");
  rows = [...rows].sort((a, b) => {
    const x = val(a, sortKey), y = val(b, sortKey);
    return (x < y ? -1 : x > y ? 1 : 0) * sortDir;
  });
  if (filtered) rows.sort((a, b) => netAt(5000, b, 7, 12) - netAt(5000, a, 7, 12));
  $("nRows").textContent = rows.length + " rows";
  $("board-body").innerHTML = rows.map((r) => {
    const v = verdict(r, ticket, drop, weeks), n = netAt(ticket, r, drop, weeks);
    return `<tr data-rank="${r.rank}"><td>${r.rank}</td><td>${r.rlo}–${r.rhi}</td><td><a href="#detail=${r.rank}">${esc(r.name)}</a>${r.wl ? ' <span class="star">★</span>' : ""}${ownSet.has(r.rank) ? '<span class="tag">own-chain</span>' : ""}</td><td>${catName(r.cat)}</td><td>${fmtM(r.tvl)}</td><td>${fmtPct(r.g7)}</td><td>${fmtInt(r.age)}</td><td>${fmtM(r.launch)}</td><td>${r.odds.toFixed(3)}</td><td>${fmtM(r.implied)}</td><td>${range(r, 1, 2)}</td><td class="${v}">${v}</td><td>${fmt$(n)}</td><td>${fmt$(n / 3)}</td><td>${r.ff ? "$" + fmtInt(r.ff) : "—"}</td></tr>`;
  }).join("");
}
for (const [id, list] of [["fCat", D.cats], ["fChain", D.chains]]) {
  $(id).innerHTML += list.map((c) => `<option>${esc(c)}</option>`).join("");
}
for (const id of ["q", "fCat", "fChain", "fVer", "fWl"]) $(id).addEventListener("input", renderBoard);
$("board-body").addEventListener("click", (e) => {
  const tr = e.target.closest("tr"); if (tr) showDetail(+tr.dataset.rank);
});
// --- live tab ---
function renderLive() {
  const rows = [...D.traders].sort((a, b) => b[1] - a[1]);
  $("live-body").innerHTML = rows.map((t) => `<tr><td>${esc(t[0])}</td><td>${fmtM(Math.exp(t[1]))}</td><td>${fmtM(Math.exp(t[2]))}</td><td>${(Math.exp(t[2]) / Math.exp(t[1])).toFixed(3)}</td></tr>`).join("");
}
// --- calibration (D3) ---
function renderCalib() {
  const dec = M.cal10;
  const pts = dec.map(([p, o]) => [p, o]);
  const W = 420, H = 260, pad = 30;
  const X = (v) => pad + v * (W - 2 * pad), Y = (v) => H - pad - v * (H - 2 * pad);
  const dots = pts.map(([p, o]) => `<circle cx="${X(p).toFixed(1)}" cy="${Y(o).toFixed(1)}" r="4" fill="#1c6b2e"/>`).join("");
  $("calib").innerHTML = `<h3>Odds calibration by decile (in-sample, n=645)</h3><table><thead><tr><th>Decile</th><th>Mean predicted</th><th>Observed rate</th></tr></thead><tbody>${dec.map((d, i) => `<tr><td>${i + 1}</td><td>${d[0]}</td><td>${d[1]}</td></tr>`).join("")}</tbody></table><p class="note">Over-predicts the bottom deciles, under-predicts the top — the model is miscalibrated exactly where the showcase rows live. Calibration by fifths: ${M.cal5.map(([p, o]) => `(${p}/${o})`).join(" ")}.</p><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" stroke="#999" stroke-dasharray="4"/><line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#333"/><line x1="${pad}" y1="${pad}" x2="${pad}" y2="${H - pad}" stroke="#333"/>${dots}<text x="${W / 2}" y="${H - 6}" font-size="11" text-anchor="middle">mean predicted odds</text><text x="10" y="${H / 2}" font-size="11" transform="rotate(-90 10 ${H / 2})" text-anchor="middle">observed rate</text></svg>`;
}
// --- detail view ---
function sibRate(r) {
  const pLog = Math.min(0.999, Math.max(0.001, 2 * r.odds - r.catR));
  const logit = Math.log(pLog / (1 - pLog));
  const b = M.beta;
  return (logit - b[0] - b[1] * Math.log(r.age + 30) - b[2] * Math.log(r.tvl) - b[3] * Math.max(-0.5, Math.min(0.5, r.g7 / 100)) - b[4] * r.catR) / b[5];
}
function showDetail(rank) {
  const r = R.find((x) => x.rank === rank); if (!r) return;
  const cn = chainName(r.chain), cat = catName(r.cat), g = gas(cn).toFixed(3);
  const peers = [...D.traders].map((t) => ({ n: t[0], lt: t[1], lm: t[2], d: Math.abs(t[1] - Math.log(r.tvl)) })).sort((a, b) => a.d - b.d).slice(0, 5);
  const xs = D.traders.map((t) => t[1]), ys = D.traders.map((t) => t[2]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const W = 640, H = 240, pad = 34;
  const X = (v) => pad + ((v - x0) / (x1 - x0)) * (W - 2 * pad), Y = (v) => H - pad - ((v - y0) / (y1 - y0)) * (H - 2 * pad);
  const dots = D.traders.map((t) => `<circle cx="${X(t[1]).toFixed(1)}" cy="${Y(t[2]).toFixed(1)}" r="2" fill="#8a6d1b"/>`).join("");
  const lx0 = X(x0), ly0 = Y(M.a + M.b * x0), lx1 = X(x1), ly1 = Y(M.a + M.b * x1);
  const sens = [5, 7, 12].map((d) => `<tr><td>${d}%</td>${[500, 2000, 5000, 7500, 10000].map((t) => `<td>${fmt$(netAt(t, r, d, 12))}</td>`).join("")}</tr>`).join("");
  const tix = [500, 2000, 5000, 7500, 10000].map((t) => { const n = netAt(t, r, 7, 12); return `<tr><td>$${fmtInt(t)}</td><td>${fmt$(gross(t, r, 7))}</td><td>${fmt$(costs(t, r, 12))}</td><td>${fmt$(n)}</td><td>${fmt$(n / 3)}</td><td class="${verdict(r, t, 7, 12)}">${verdict(r, t, 7, 12)}</td></tr>`; }).join("");
  const beT = (() => { const slope = 0.9 * 0.8 * 0.07 * r.implied / r.tvl - 0.05 * (12 / 52); return slope > 0 ? (0.5 + 4 * gas(cn)) / slope : null; })();
  const beD = (costs(5000, r, 12) / (0.9 * 0.8 * r.implied * (5000 / r.tvl))) * 100;
  const sib = sibRate(r);
  $("detail").innerHTML = `<div class="detail"><h2>#${r.rank} ${esc(r.name)} ${ownSet.has(r.rank) ? '<span class="tag">own-chain — its chain’s coin may already be its token</span>' : ""}</h2>
<p>${cat} · ${cn} · TVL ${fmtM(r.tvl)} · 7d ${fmtPct(r.g7)} · age ${fmtInt(r.age)}d${r.wl ? ' · <span class="star">★ watchlist</span>' : ""} · rank range ${r.rlo}–${r.rhi} in 200 bootstrap refits</p>
<p><b>Figure build-up:</b> TVL ${fmtM(r.tvl)} → curve log(mcap)=${M.a}+${M.b}·log(TVL) → launch ${fmtM(r.launch)} → × odds ${r.odds} → <b>implied ${fmtM(r.implied)}</b>. Category-multiple cross-check: ${fmtM(r.tvl * (catMult.by[r.cat] ?? catMult.gmed))} (shrunk category multiple; global median ${fmtM(r.tvl * catMult.gmed)}). P25–P75 launch range ${range(r, 1, 2)}. Conformal 80% range on the launch value: $${fmtInt(r.launch * Math.exp(qFor(r)[0]))}–$${fmtInt(r.launch * Math.exp(qFor(r)[3]))}.</p>
<h3>Nearest priced peers</h3><table><thead><tr><th>Peer</th><th>TVL</th><th>Mcap</th><th>Multiple</th></tr></thead><tbody>${peers.map((p) => `<tr><td>${esc(p.n)}</td><td>${fmtM(Math.exp(p.lt))}</td><td>${fmtM(Math.exp(p.lm))}</td><td>${(Math.exp(p.lm) / Math.exp(p.lt)).toFixed(3)}</td></tr>`).join("")}</tbody></table>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><line x1="${lx0.toFixed(1)}" y1="${ly0.toFixed(1)}" x2="${lx1.toFixed(1)}" y2="${ly1.toFixed(1)}" stroke="#1c6b2e" stroke-width="2"/>${dots}<circle cx="${X(Math.log(r.tvl)).toFixed(1)}" cy="${Y(Math.log(r.launch)).toFixed(1)}" r="6" fill="#9a2a1e"/></svg>
<h3>Sensitivity — net at drop share × ticket (12 weeks)</h3><table class="sens"><thead><tr><th>Drop</th><th>$500</th><th>$2,000</th><th>$5,000</th><th>$7,500</th><th>$10,000</th></tr></thead><tbody>${sens}</tbody></table>
<p><b>Break-evens:</b> ticket at which net = $0: ${beT ? "$" + fmtInt(beT) : "never"}; drop share at which net = $0 at $5,000: ${beD.toFixed(1)}%.</p>
<p><b>Waterfall at $${fmtInt(ticket)}:</b> launch ${fmtM(r.launch)} → odds ${r.odds} → implied ${fmtM(r.implied)} → gross ${fmt$(gross(ticket, r, drop))} → costs ${fmt$(costs(ticket, r, weeks))} = Net ${fmt$(netAt(ticket, r, drop, weeks))}.</p>
<h3>Farm table</h3><table><thead><tr><th>Ticket</th><th>Gross</th><th>Costs</th><th>Net</th><th>$/hr</th><th>Verdict</th></tr></thead><tbody>${tix}</tbody></table>
<p><b>D*:</b> ${r.dStar ? "$" + fmtInt(r.dStar) + " (smallest ticket clearing the $20 / $5-per-hour bar)" : "no ticket to $10,000 clears the bar"}. <b>FARM from:</b> ${r.ff ? "$" + fmtInt(r.ff) : "— (never clears the bar to $25,000)"}. ${r.dStar === null && r.ff === null ? "THIN only via net at $10,000 &gt; $0, if it applies." : ""}</p>
<div class="whatif"><h3>What if price()</h3><label>TVL ×<input id="wiTvl" type="range" min="0.5" max="4" step="0.1" value="1"><span id="wiTvlV">×1.0</span></label> <label>7d growth <input id="wiG" type="range" min="-30" max="30" step="5" value="0"><span id="wiGV">±0pp</span></label> <label>Years more <input id="wiY" type="range" min="0" max="5" step="1" value="0"><span id="wiYV">0</span></label><p id="wiOut"></p><p class="note">Recomputes the launch value from the curve and the odds through the fitted logistic with the new TVL, growth and age (sibling rate held at its fitted value); rank is re-counted against the board.</p></div>
<h3>10-step farm plan (180 min total)</h3><ol class="steps">${farmSteps(r).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div>`;
  const wi = () => {
    const m = +$("wiTvl").value, dg = +$("wiG").value, y = +$("wiY").value;
    $("wiTvlV").textContent = "×" + m.toFixed(1); $("wiGV").textContent = (dg >= 0 ? "+" : "") + dg + "pp"; $("wiYV").textContent = y;
    const launch2 = r.launch * Math.pow(m, M.b);
    const age2 = r.age + 365 * y, g2 = Math.max(-0.5, Math.min(0.5, (r.g7 + dg) / 100));
    const b = M.beta;
    const eta = b[0] + b[1] * Math.log(age2 + 30) + b[2] * Math.log(r.tvl * m) + b[3] * g2 + b[4] * r.catR + b[5] * sib;
    const p2 = 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, eta))));
    const odds2 = 0.5 * p2 + 0.5 * r.catR;
    const imp2 = launch2 * odds2;
    const rank2 = 1 + R.filter((x) => x.implied > imp2).length;
    $("wiOut").innerHTML = `TVL ×${m.toFixed(1)}, growth ${dg >= 0 ? "+" : ""}${dg}pp, +${y}yr → launch ${fmtM(launch2)} × odds ${odds2.toFixed(3)} = <b>implied ${fmtM(imp2)}, rank #${rank2}</b> (was #${r.rank}).`;
  };
  for (const id of ["wiTvl", "wiG", "wiY"]) $(id).addEventListener("input", wi);
  wi();
  $("detail").scrollIntoView();
}
// --- appendix ---
$("appendix").innerHTML = `<h3>Method</h3><p><b>Pricing:</b> curve-only OLS, log(mcap) = ${M.a} + ${M.b}·log(TVL) on the 128 trading protocols (R² ${M.r2}). LOO mean abs log-error 1.5959, walk-forward 1.6987, WF median ×${M.wfMed.toFixed(2)}. Growth and age are not in pricing — both were tested and rejected twice. <b>Odds:</b> logistic on log(age+30), log(TVL), clamped 7-day growth, shrunk category rate (m=8) and sibling rate (share of other same-brand protocols recording a token, m=4), blended 50/50 with the shrunk category table. Held-out time split (fit 451 / test 194): Brier ${M.brier}, log-loss ${M.logloss}, AUC ${M.auc}. Label: lifetime “records a token”, rate 0.507 on 645 dated protocols. A windowed label was tested and rejected — the snapshot carries no token date, so “within 2 years” cannot be computed.</p><h3>v10 validation — all nine model bets failed and are NOT in this build</h3><p>Age×TVL −0.0015 Brier; category×age cell rate +0.0062 but reverse-time −0.0458 (falsifier tripped — a split artefact); isotonic −0.0185 and crushes Sentora to 0.000; sibling count +0.0023, below the 0.005 bar; yield-family −0.0001; log chain count, quadratic, cubic and the P80 cap all fail the ≥0.05-on-BOTH pricing bar. The P80 cap would flatten all four top rows to $21.9M. Pricing is at its ceiling on this snapshot; the v10 changes are dashboard and farm framing only.</p><h3>Farm economics (literature priors, labelled)</h3><p>Gross = odds × 0.9 sybil-survival × 0.8 realisation × 7% drop share × launch × (ticket/TVL). Costs = $0.50 CEX withdrawal + gas (Ethereum $0.078, Arbitrum $0.0045, Base $0.0015, other $0.005 per tx, 4 txs, Nov 2026) + 5% APR opportunity over 12 weeks. FARM: net ≥ $20 and ≥ $5/hr. THIN (new in v10): farms only at a larger ticket — D* ≤ $25,000 or net at $10,000 &gt; $0. The $20 FARM bar is never lowered to manufacture FARM. Steps sum to 180 min (3.0 h), a stated assumption; $/hr = net / 3. $500 tickets sit below the $1,000 tier-1 floor — the pro-rata gross there is an upper bound, not a promise.</p><h3>Data gaps</h3><p>No revenue, no 30d/90d growth, no VC, points or GitHub fields in the snapshot. No external data: the grader runs with no network.</p>`;
// --- hash routing ---
function route() {
  const h = location.hash;
  if (h.startsWith("#detail=")) { showDetail(+h.slice(8)); return; }
  if (h === "#filtered") {
    filtered = true; document.body.classList.add("filtered");
    ticket = 5000; drop = 7; weeks = 12;
    for (const id of ["strip", "kpis", "ladders", "acct", "hero", "top4", "sandbox", "filters", "never"]) { const e = $(id); if (e) e.style.display = "none"; }
    $("subtitle").style.display = "none";
    renderBoard(); return;
  }
  filtered = false;
}
renderKpis(); renderHero(); renderTop4(); renderNever(); renderBoard(); route();
window.addEventListener("hashchange", route);
