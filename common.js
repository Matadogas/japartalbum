// Shared by the home page and the album.
const RNAME = {SAR: 'Special Art Rare', AR: 'Art Rare', CSR: 'Character Super Rare', CHR: 'Character Rare'};
const KEY = 'jp-art-album-owned-v1';
let owned = new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));
const $ = id => document.getElementById(id);
const money = n => '$' + n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const money0 = n => '$' + Math.round(n).toLocaleString('en-US');
const esc = s => String(s).replace(/[&<>"']/g, m => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[m]));
const COND = {'Near Mint': 'NM', 'Lightly Played': 'LP'};
const img = (id, w) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_${w}w.jpg`;
const numKey = c => parseInt(c.num, 10) || 0;
const save = () => localStorage.setItem(KEY, JSON.stringify([...owned]));

function priceOf(c, basis) {
  if (basis === 'market') return c.market ?? (c.buy ? c.buy.price : null);
  return c.buy ? c.buy.price : null;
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
  const data = await getData('cards.json');
  const M = data.meta;
  // Older price files have no rarity list; rebuild it from the totals.
  M.rarities ||= Object.keys(M.totals).filter(k => k !== 'ALL')
    .map(k => ({code: k, name: RNAME[k] || k, cards: M.totals[k].cards, trainers: k === 'SAR' ? M.sar_trainers : 0}));
  return data;
}
let HIST_P = null;
function loadHistory() {
  HIST_P ||= getData('history.json').catch(() => null);
  return HIST_P;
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

// A small line chart. series: [{label, color, points: [[YYYY-MM-DD, value], ...]}]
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
  const lines = series.filter(s => s.points.length).map(s => {
    const d = s.points.map((p, i) => (i ? 'L' : 'M') + X(t(p[0])).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ');
    const last = s.points[s.points.length - 1];
    const dots = s.points.length === 1 ? `<circle cx="${X(t(last[0]))}" cy="${Y(last[1])}" r="3.5" fill="${s.color}"/>` : '';
    const tips = s.points.map(p => `<circle cx="${X(t(p[0])).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="6" class="hit"><title>${s.label} ${p[0]}: ${money(p[1])}</title></circle>`).join('');
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="4 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>${dots}${tips}`;
  }).join('');
  const axis = `<text x="${L}" y="${H - 6}" class="ax">${label(x0)}</text><text x="${W - R}" y="${H - 6}" class="ax" text-anchor="end">${label(x1)}</text>`;
  const legend = series.filter(s => s.points.length).map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Price chart">${grid}${lines}${axis}</svg><div class="legend">${legend}</div></div>`;
}
