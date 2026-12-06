// The home page: collection summary, budget trend, new lows, movers and sets.
let M, CARDS;
let lowsScope = 'missing';
const albumLink = c => `album.html?card=${c.id}`;

function miniTile(c, priceHtml, extra = '') {
  return `<a class="mt r-${c.rarity}" href="${albumLink(c)}">
    <img loading="lazy" decoding="async" src="${img(c.id, 200)}" srcset="${img(c.id, 200)} 1x, ${img(c.id, 400)} 2x" alt="">
    <div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
    <div class="sub"><span class="rb">${c.rarity}</span><span class="num">${esc(c.num)}</span></div>
    <div class="pp num">${priceHtml}</div>${extra}
  </a>`;
}

function stats() {
  const have = CARDS.filter(c => owned.has(c.id)), miss = CARDS.filter(c => !owned.has(c.id));
  const b = budgetOf(miss, 'buy');
  $('hOwned').textContent = `${have.length} / ${CARDS.length}`;
  $('hProg').style.width = (100 * have.length / CARDS.length) + '%';
  $('hBudget').textContent = money0(b.total);
  $('hBudgetSub').textContent = `${money0(b.sub)} cards + ${money0(b.ship)} shipping · ${b.sellers} sellers`;
  $('hMarket').textContent = money0(budgetOf(miss, 'market').sub);
  $('hMarketSub').textContent = `${miss.length} missing cards`;
  $('hValue').textContent = money0(have.reduce((s, c) => s + (c.market ?? 0), 0));
}

function lows() {
  const list = CARDS.filter(c => c.newLow && (lowsScope === 'all' || !owned.has(c.id)))
    .sort((a, b) => (b.newLow - b.buy.price) - (a.newLow - a.buy.price));
  const days = M.history ? M.history.days : 0;
  $('lowsSub').textContent = list.length
    ? `${list.length} card${list.length === 1 ? '' : 's'} at the lowest price we've seen.`
    : 'No new lows today.';
  $('lows').innerHTML = list.slice(0, 24).map(c => {
    const drop = Math.round((c.newLow - c.buy.price) / c.newLow * 100);
    return miniTile(c, `<b>${money(c.buy.price)}</b><s>${money(c.newLow)}</s><span class="tr down">-${drop}%</span>`,
      `<div class="mk">${COND[c.buy.cond] || ''} · old low</div>`);
  }).join('') || (days < 2 ? '<p class="sub2">Daily lows start tomorrow.</p>' : '');
}

function movers() {
  const miss = CARDS.filter(c => !owned.has(c.id) && c.t30 != null && c.market >= 1);
  const tile = c => miniTile(c, `<b>${money(c.market)}</b>${pctHtml(c.t30)}`);
  $('falling').innerHTML = miss.filter(c => c.t30 < 0).sort((a, b) => a.t30 - b.t30).slice(0, 8).map(tile).join('') || '<p class="sub2">None.</p>';
  $('rising').innerHTML = miss.filter(c => c.t30 > 0).sort((a, b) => b.t30 - a.t30).slice(0, 8).map(tile).join('') || '<p class="sub2">None.</p>';
}

function sets() {
  const by = new Map();
  for (const c of CARDS) { if (!by.has(c.set)) by.set(c.set, []); by.get(c.set).push(c); }
  const order = [...by.keys()].sort((a, b) => by.get(b)[0].date.localeCompare(by.get(a)[0].date) || a.localeCompare(b));
  $('sets').innerHTML = order.map(name => {
    const all = by.get(name), have = all.filter(c => owned.has(c.id)).length;
    const left = budgetOf(all.filter(c => !owned.has(c.id)), 'buy').sub;
    const kinds = [...new Set(all.map(c => c.rarity))].join(' · ');
    return `<a href="album.html?set=${encodeURIComponent(name)}">
      <div class="sn">${esc(name)}</div>
      <div class="sm num"><span>${have}/${all.length} · ${kinds}</span><span>${left ? money0(left) + ' left' : 'Complete'}</span></div>
      <div class="mini2"><i style="width:${Math.round(100 * have / all.length)}%"></i></div>
    </a>`;
  }).join('');
}

// Sum one price row over a fixed set of cards. Every card counts on every date:
// before its first known price (not released yet, or no sales history) it counts
// at that first price, so new sets and newly added cards don't show as jumps.
function sumRow(h, ids, dates, rowOf) {
  const out = new Array(dates.length).fill(0);
  let any = false;
  for (const id of ids) {
    const arr = h.cards[id] ? rowOf(h.cards[id]) : null; if (!arr) continue;
    let last = arr.find(v => v != null); if (last == null) continue;
    any = true;
    for (let i = 0; i < dates.length; i++) { if (arr[i] != null) last = arr[i]; out[i] += last; }
  }
  return any ? dates.map((d, i) => [d, out[i] / 100]) : [];
}
const pad = (arr, n) => Array.from({length: n}, (_, i) => (arr && arr[i] != null ? arr[i] : null));

async function trend() {
  const h = await loadHistory();
  const el = $('trend');
  if (!h) { el.innerHTML = '<div class="sm">No price history yet.</div>'; return; }
  const ids = CARDS.filter(c => !owned.has(c.id)).map(c => String(c.id));
  // One row per card: weekly sales history, then the daily market price (or the
  // cheapest copy on days with no market price), the same rule as "Market value left".
  const dates = h.weeks.concat(h.days);
  const daily = r => pad(r.m, h.days.length).map((v, i) => (v != null ? v : pad(r.d, h.days.length)[i]));
  const valued = CARDS.filter(c => !owned.has(c.id) && (c.market != null || c.buy)).map(c => String(c.id));
  const market = sumRow(h, valued, dates, r => pad(r.w, h.weeks.length).concat(daily(r)));
  const cheapest = sumRow(h, ids, h.days, r => r.d);
  el.innerHTML = lineChart([
    {label: 'Market price', short: 'Market', color: 'var(--ar)', points: market},
    {label: 'Cheapest copies', short: 'Cheapest', color: 'var(--ok)', points: cheapest},
  ], {height: 300, width: 1100}) || '<div class="sm">No price history yet.</div>';
}

function footer() {
  const h = M.history || {};
  const from = h.first_week ? new Date(h.first_week + 'T12:00:00Z').toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'}) : null;
  $('foot').innerHTML = `
    <p>Prices from TCGplayer, updated ${esc(stampText(M.fetched))}. Cheapest = cheapest Japanese Near Mint or Lightly Played copy.</p>
    <p>Shipping is one fee per seller. Sales tax not included.</p>
    <p>${from ? `Weekly sales history from ${from}. ` : ''}Daily prices from ${esc(h.first_day || 'today')}. New lows are emailed every morning.</p>`;
}

function renderAll() { stats(); lows(); movers(); sets(); trend(); }

$('lowsScope').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  lowsScope = b.dataset.v;
  $('lowsScope').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  lows();
});

(async function boot() {
  try { const data = await loadCards(); M = data.meta; CARDS = data.cards; }
  catch { $('lede').textContent = 'Prices could not load. Try again later.'; return; }
  const counts = M.rarities.map(r => `${r.cards} ${r.code}`).join(', ');
  $('lede').textContent = `${CARDS.length} Japanese art cards (${counts}). Updated ${stampText(M.fetched)}.`;
  footer();
  renderAll();
})();
