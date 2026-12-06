// Shared by the home page, the album and the vintage binder.
// <meta name="binder" content="vintage"> switches a page to the vintage files and its own owned list.
const BINDER = document.querySelector('meta[name=binder]')?.content || 'jp';
// binder "wcd" is the World Championship Decks page: vintage files and the vintage owned list.
const WCD = BINDER === 'wcd';
const VINTAGE = BINDER === 'vintage' || WCD;
const FILES = WCD ? {cards: 'wcd.json', history: 'vintage-history.json'}
  : VINTAGE ? {cards: 'vintage.json', history: 'vintage-history.json'} : {cards: 'cards.json', history: 'history.json'};
const RNAME = {SAR: 'Special Art Rare', AR: 'Art Rare', CSR: 'Character Super Rare', CHR: 'Character Rare',
  UR: 'Gold Ultra Rare', SA: 'Alt Art (Sun & Moon, Sword & Shield)',
  EX: 'Pokémon-ex', STAR: 'Gold Star', LVX: 'LV.X', CRYSTAL: 'Crystal', WCD: 'World Championship Deck'};
// Each binder keeps its own owned list in this browser. The goals pages read all three.
const OWN_KEYS = {jp: 'jp-art-album-owned-v1', vintage: 'vintage-binder-owned-v1', wcd: 'vintage-binder-owned-v1', goals: 'goals-owned-v1'};
const KEY = OWN_KEYS[BINDER] || OWN_KEYS.jp;
const readSet = k => new Set(JSON.parse(localStorage.getItem(k) || '[]'));
let owned = readSet(KEY);
// Priority list: starred cards, shared by the vintage binder and the goals pages.
// Keys: "v:<vintage card id>" and "g:<goal row key>".
const PKEY = 'priority-v1';
let starred = readSet(PKEY);
const saveStars = () => localStorage.setItem(PKEY, JSON.stringify([...starred]));
function toggleStar(k) { starred.has(k) ? starred.delete(k) : starred.add(k); saveStars(); }
const starBtn = (k, label) => `<button class="star" data-star="${esc(k)}" aria-pressed="${starred.has(k)}" title="${starred.has(k) ? 'Remove from' : 'Add to'} priority list" aria-label="${starred.has(k) ? 'Starred' : 'Star'}: ${esc(label)}">${starred.has(k) ? '★' : '☆'}</button>`;
// A price change worth a colour: 10% or more either way.
const BIG_MOVE = 10;
const $ = id => document.getElementById(id);
const money = n => '$' + n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const money0 = n => '$' + Math.round(n).toLocaleString('en-US');
const esc = s => String(s).replace(/[&<>"']/g, m => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[m]));
const COND = {'Near Mint': 'NM', 'Lightly Played': 'LP', Unopened: 'Sealed'};
const img = (id, w) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_${w}w.jpg`;
const pic = (c, w) => img(c.img || c.id, w);  // old World Championship Decks show their best card
const numKey = c => parseInt(c.num, 10) || 0;
const save = () => localStorage.setItem(KEY, JSON.stringify([...owned]));

// No copy for sale: the PriceCharting guide stands in. Cards use the PSA 6 (Grade 6) guide,
// sealed decks the sealed guide.
const guideOf = c => (c.pc ? (c.rarity === 'WCD' ? c.pc.u : c.pc.g6) ?? null : null);
function priceOf(c, basis) {
  if (basis === 'market') return c.market ?? (c.buy ? c.buy.price : null) ?? guideOf(c);
  return c.buy ? c.buy.price : guideOf(c);
}
// Shipping is one flat fee per seller, so group the cheapest copies by seller.
function budgetOf(cards, basis) {
  let sub = 0, nop = 0; const sellers = new Map();
  for (const c of cards) {
    const p = priceOf(c, basis);
    if (p == null) { nop++; continue; }
    sub += p;
    if (c.buy) sellers.set(c.buy.sellerKey, Math.max(sellers.get(c.buy.sellerKey) || 0, c.buy.ship));
  }
  let ship = 0; sellers.forEach(v => ship += v);
  return {n: cards.length, sub, ship, total: sub + ship, sellers: sellers.size, nop};
}

// Daily files live next to cards.json at the data-url (GitHub), or next to the page.
const DATA_BASE = (document.querySelector('meta[name=data-url]')?.content || '').trim().replace(/cards\.json$/, '');
async function getJSON(url) {
  const r = await fetch(url, {cache: 'no-cache'});
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.json();
}
async function getData(file) {
  if (DATA_BASE) { try { return await getJSON(DATA_BASE + file); } catch (e) { /* fall back */ } }
  return getJSON(file);
}
async function loadCards() {
  const data = await getData(FILES.cards);
  const M = data.meta;
  // Older price files have no rarity list; rebuild it from the totals.
  M.rarities ||= Object.keys(M.totals).filter(k => k !== 'ALL')
    .map(k => ({code: k, name: RNAME[k] || k, cards: M.totals[k].cards, trainers: k === 'SAR' ? M.sar_trainers : 0}));
  return data;
}
let HIST_P = null;
function loadHistory() {
  HIST_P ||= getData(FILES.history).catch(() => null);
  return HIST_P;
}

// PriceCharting history: one point a month from PriceCharting, plus one a day from the daily job.
let PC_P = null;
function loadPcHistory() {
  PC_P ||= getData('pc-history.json').catch(() => null);
  return PC_P;
}
// Three lines: Ungraded (PriceCharting chart, plus this job's daily point), PSA 6 and PSA 5
// (monthly from PriceCharting's recent graded sales; this month is the guide).
function pcChart(h, k) {
  const it = (h && h.items && h.items[k]) || {};
  const days = (h && h.days) || [], d = (h && h.d && h.d[k]) || [];
  const mon = key => (it[key] || []).map(([m, v]) => [m + '-15', v]);
  const daily = d.map((v, i) => (v == null ? null : [days[i], v])).filter(Boolean);
  return lineChart([
    {label: 'Ungraded', short: 'Ungraded', color: 'var(--ar)', points: mon('u').concat(daily).sort((a, b) => a[0].localeCompare(b[0]))},
    {label: 'PSA 6', short: 'PSA 6', color: 'var(--sar)', points: mon('g6')},
    {label: 'PSA 5', short: 'PSA 5', color: 'var(--csr)', points: mon('g5')},
  ], {fmt: v => v < 20 ? money(v) : money0(v)});
}

function stampText(iso) {
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString('en-US', {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'});
}
function pctHtml(p, suffix = '') {
  if (p == null) return '<span class="tr">—</span>';
  const cls = p < 0 ? 'down' : p > 0 ? 'up' : '';
  return `<span class="tr ${cls}">${p > 0 ? '+' : ''}${Math.round(p)}%${suffix}</span>`;
}

// One card's price rows from history.json, as [date, dollars] points.
function cardSeries(h, id) {
  const row = h && h.cards[id];
  if (!row) return {market: [], cheapest: []};
  const pts = (dates, arr) => (arr || []).map((v, i) => v == null ? null : [dates[i], v / 100]).filter(Boolean);
  return {market: pts(h.weeks, row.w).concat(pts(h.days, row.m)), cheapest: pts(h.days, row.d)};
}

// A small line chart. series: [{label, short?, color, points: [[YYYY-MM-DD, value], ...]}]
// Hovering (or arrow keys when focused) shows the date and each series' value.
const CHARTS = new Map();
let chartN = 0;
function lineChart(series, {height = 180, width = 640, fmt = money0} = {}) {
  const all = series.flatMap(s => s.points);
  if (all.length < 2) return '';
  const t = d => Date.parse(d + 'T12:00:00Z');
  const xs = all.map(p => t(p[0])), ys = all.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y0 === y1) { y0 *= 0.9; y1 *= 1.1; }
  const pad = (y1 - y0) * 0.08; y0 = Math.max(0, y0 - pad); y1 += pad;
  const W = width, H = height, L = 56, R = 12, T = 10, B = 24;
  const X = v => L + (W - L - R) * (x1 === x0 ? 0.5 : (v - x0) / (x1 - x0));
  const Y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  const label = d => new Date(d).toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'});
  const grid = [y0, (y0 + y1) / 2, y1].map(v =>
    `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${L - 8}" y="${Y(v) + 4}" class="ax" text-anchor="end">${fmt(v)}</text>`).join('');
  const shown = series.filter(s => s.points.length);
  const lines = shown.map(s => {
    const d = s.points.map((p, i) => (i ? 'L' : 'M') + X(t(p[0])).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ');
    const last = s.points[s.points.length - 1];
    const dots = s.points.length === 1 ? `<circle cx="${X(t(last[0]))}" cy="${Y(last[1])}" r="3.5" fill="${s.color}"/>` : '';
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="4 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
  }).join('');
  const axis = `<text x="${L}" y="${H - 6}" class="ax">${label(x0)}</text><text x="${W - R}" y="${H - 6}" class="ax" text-anchor="end">${label(x1)}</text>`;
  const legend = shown.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('');
  // Every date that has a point, with each series' value on it (null if none).
  const dates = [...new Set(all.map(p => p[0]))].sort();
  const at = new Map(dates.map((d, k) => [d, k]));
  const rows = dates.map(() => shown.map(() => null));
  shown.forEach((s, i) => s.points.forEach(p => { rows[at.get(p[0])][i] = p[1]; }));
  const id = 'c' + (++chartN);
  CHARTS.set(id, {W, H, L, R, T, B, X, Y, dates, times: dates.map(t), rows,
    series: shown.map(s => ({name: s.short || s.label, color: s.color}))});
  return `<div class="chart" data-chart="${id}" tabindex="0" aria-label="Price chart. Use the arrow keys to read each date."><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Price chart">${grid}${lines}${axis}</svg><div class="legend">${legend}</div></div>`;
}

const chartBox = el => {
  const box = el && el.closest ? el.closest('.chart[data-chart]') : null;
  return box && CHARTS.has(box.dataset.chart) ? box : null;
};
function hideReadout(box) {
  const hov = box.querySelector('.hov');
  if (hov) hov.hidden = true;
}
function showReadout(box, k) {
  const ch = CHARTS.get(box.dataset.chart), svg = box.querySelector('svg');
  k = Math.max(0, Math.min(ch.dates.length - 1, k));
  let hov = box.querySelector('.hov');
  if (!hov) {
    hov = document.createElement('div');
    hov.className = 'hov';
    hov.innerHTML = '<i class="gd"></i><span class="dots"></span><div class="tip" role="status" aria-live="polite"></div>';
    box.appendChild(hov);
  }
  if (!hov.hidden && box.dataset.k === String(k)) return;
  box.dataset.k = k;
  hov.hidden = false;
  const r = svg.getBoundingClientRect(), b = box.getBoundingClientRect(), s = r.width / ch.W;
  const ox = r.left - b.left, oy = r.top - b.top, x = ox + ch.X(ch.times[k]) * s;
  const vals = ch.series.map((se, i) => [se, ch.rows[k][i]]).filter(v => v[1] != null);
  const gd = hov.querySelector('.gd');
  gd.style.left = x + 'px';
  gd.style.top = oy + ch.T * s + 'px';
  gd.style.height = (ch.H - ch.T - ch.B) * s + 'px';
  hov.querySelector('.dots').innerHTML = vals.map(([se, v]) =>
    `<i class="dt" style="left:${x}px;top:${oy + ch.Y(v) * s}px;background:${se.color}"></i>`).join('');
  const day = new Date(ch.times[k]).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
  const tip = hov.querySelector('.tip');
  tip.innerHTML = `<div class="d">${day}</div>` + vals.map(([se, v]) =>
    `<div><i style="background:${se.color}"></i>${esc(se.name)} <b class="num">${money(v)}</b></div>`).join('');
  // Right of the guide line, or left of it near the right edge; always inside the box.
  const tw = tip.offsetWidth, bw = box.clientWidth;
  let left = x + 10 + tw <= bw ? x + 10 : x - 10 - tw;
  tip.style.left = Math.max(0, Math.min(bw - tw, left)) + 'px';
  tip.style.top = Math.max(0, oy + 2) + 'px';
}
function readoutAt(box, clientX) {
  const ch = CHARTS.get(box.dataset.chart), r = box.querySelector('svg').getBoundingClientRect();
  const vx = (clientX - r.left) / (r.width / ch.W);
  const x0 = ch.times[0], x1 = ch.times[ch.times.length - 1];
  const tm = x0 + (vx - ch.L) / (ch.W - ch.L - ch.R) * (x1 - x0);
  let lo = 0, hi = ch.times.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ch.times[mid] <= tm) lo = mid; else hi = mid; }
  showReadout(box, Math.abs(ch.times[hi] - tm) < Math.abs(tm - ch.times[lo]) ? hi : lo);
}
document.addEventListener('mousemove', e => { const box = chartBox(e.target); if (box) readoutAt(box, e.clientX); });
['touchstart', 'touchmove'].forEach(ev => document.addEventListener(ev, e => {
  const box = chartBox(e.target);
  if (box && e.touches[0]) readoutAt(box, e.touches[0].clientX);
}, {passive: true}));
document.addEventListener('mouseleave', e => { if (CHARTS.has(e.target.dataset && e.target.dataset.chart)) hideReadout(e.target); }, true);
document.addEventListener('keydown', e => {
  const box = chartBox(e.target);
  if (!box || e.target !== box) return;
  const n = CHARTS.get(box.dataset.chart).dates.length, hov = box.querySelector('.hov');
  let k = hov && !hov.hidden ? +box.dataset.k : n;
  if (e.key === 'ArrowLeft') k -= 1;
  else if (e.key === 'ArrowRight') k = hov && !hov.hidden ? k + 1 : n - 1;
  else if (e.key === 'Home') k = 0;
  else if (e.key === 'End') k = n - 1;
  else if (e.key === 'Escape') { hideReadout(box); return; }
  else return;
  e.preventDefault();
  showReadout(box, k);
});
document.addEventListener('focusout', e => { const box = chartBox(e.target); if (box && e.target === box) hideReadout(box); });
