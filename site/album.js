// The album page. Shared helpers (money, owned, budgetOf, charts) are in common.js.
let M, CARDS, byId;
// sets: empty = every set. grades: grade of the cheapest copy. trend: any | low | fall | rise.
const S = {rarity:'ALL', show:'all', sets: new Set(), sort:'album', basis:'buy', q:'',
           pmin: null, pmax: null, grades: new Set(['NM', 'LP']), trend: 'any'};
const price = (c, basis = S.basis) => priceOf(c, basis);
const budget = (cards, basis = S.basis) => budgetOf(cards, basis);
function inScope(c) {
  if (S.rarity !== 'ALL' && c.rarity !== S.rarity) return false;
  if (S.sets.size && !S.sets.has(c.set)) return false;
  if (S.q && !(c.name + ' ' + c.num + ' ' + c.set).toLowerCase().includes(S.q)) return false;
  if (S.pmin != null || S.pmax != null) {
    const p = price(c);
    if (p == null || (S.pmin != null && p < S.pmin) || (S.pmax != null && p > S.pmax)) return false;
  }
  if (S.grades.size < 2 && !(c.buy && S.grades.has(COND[c.buy.cond]))) return false;
  if (S.trend === 'low' && !c.newLow) return false;
  if (S.trend === 'fall' && !(c.t30 < 0)) return false;
  if (S.trend === 'rise' && !(c.t30 > 0)) return false;
  return true;
}
function visible(c) {
  if (!inScope(c)) return false;
  if (S.show === 'missing' && owned.has(c.id)) return false;
  if (S.show === 'owned' && !owned.has(c.id)) return false;
  return true;
}

function tile(c) {
  const p = price(c), own = owned.has(c.id);
  const alt = S.basis === 'buy' ? (c.market != null ? 'Market ' + money(c.market) : 'No market price')
                                : (c.buy ? 'Cheapest ' + money(c.buy.price) : 'No listings');
  const cond = S.basis === 'buy' && c.buy ? COND[c.buy.cond] || c.buy.cond : '';
  return `<article class="tile r-${c.rarity}${own ? ' own' : ''}" data-id="${c.id}">
    <button class="pocket" aria-pressed="${own}" aria-label="${own ? 'Owned' : 'Missing'}: ${esc(c.name)} ${esc(c.num)}. Click to change.">
      <img loading="lazy" decoding="async" src="${img(c.id, 200)}" srcset="${img(c.id, 200)} 1x, ${img(c.id, 400)} 2x" alt="">
      <span class="check">✓</span><span class="hint">${own ? 'Owned' : 'Mark owned'}</span>
    </button>
    <div class="meta">
      <div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
      <div class="sub"><span class="rb">${c.rarity}</span><span class="num">${esc(c.num)}</span></div>
      <div class="px num">${p != null ? `<b>${money(p)}</b>` : '<b class="flag">No listings</b>'}<span class="cond">${cond}</span>${c.skipped ? '<span class="cond flag" title="Cheaper listings far below market were skipped">*</span>' : ''}</div>
      <div class="mk num">${alt}${c.t30 != null ? ' · ' + pctHtml(c.t30, ' 30d') : ''}</div>
      ${c.newLow ? '<div class="nl">New low</div>' : ''}
      <div class="acts"><button data-act="info">Details</button><a href="${c.url}" target="_blank" rel="noopener">Buy</a></div>
    </div>
  </article>`;
}

function sorted(list) {
  const pv = c => price(c) ?? -1;
  switch (S.sort) {
    case 'priceDesc': return list.sort((a, b) => pv(b) - pv(a));
    case 'priceAsc': return list.sort((a, b) => pv(a) - pv(b));
    case 'name': return list.sort((a, b) => a.name.localeCompare(b.name) || numKey(a) - numKey(b));
    case 'drop': return list.sort((a, b) => (a.t30 ?? 999) - (b.t30 ?? 999));
    case 'rise': return list.sort((a, b) => (b.t30 ?? -999) - (a.t30 ?? -999));
    default: return list.sort((a, b) => numKey(a) - numKey(b));
  }
}

function render() {
  const list = CARDS.filter(visible);
  const root = $('album');
  if (!list.length) { root.innerHTML = '<div class="empty">No cards match.</div>'; summary(); return; }
  if (S.sort === 'album' || S.sort === 'albumOld') {
    const sets = new Map();
    for (const c of list) { if (!sets.has(c.set)) sets.set(c.set, []); sets.get(c.set).push(c); }
    const order = [...sets.keys()].sort((a, b) => {
      const da = sets.get(a)[0].date, db = sets.get(b)[0].date;
      return S.sort === 'album' ? db.localeCompare(da) || a.localeCompare(b) : da.localeCompare(db) || a.localeCompare(b);
    });
    root.innerHTML = order.map(name => {
      const all = CARDS.filter(c => c.set === name && inScope(c));
      const have = all.filter(c => owned.has(c.id)).length;
      const left = budget(all.filter(c => !owned.has(c.id)));
      const pct = all.length ? Math.round(100 * have / all.length) : 0;
      const d = all[0].date;
      return `<section class="set" data-set="${esc(name)}">
        <div class="sethead">
          <div><h2>${esc(name)}</h2><div class="sm">${d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', {month:'short', year:'numeric'}) : ''} · ${all.length} cards</div></div>
          <div class="right num"><span>${have}/${all.length}</span><span class="mini"><i style="width:${pct}%"></i></span>
          <span>${left.sub ? money0(left.sub) + ' left' : 'Complete'}</span>
          <button class="link" data-setall="${esc(name)}">${have === all.length ? 'Clear set' : 'Own all'}</button></div>
        </div>
        <div class="grid">${sorted(sets.get(name)).map(tile).join('')}</div>
      </section>`;
    }).join('');
  } else {
    root.innerHTML = `<section class="set"><div class="grid">${sorted(list).map(tile).join('')}</div></section>`;
  }
  summary();
}

function summary() {
  const scope = CARDS.filter(inScope);
  const have = scope.filter(c => owned.has(c.id));
  const miss = scope.filter(c => !owned.has(c.id));
  const b = budget(miss);
  const filtered = S.sets.size || S.q || S.pmin != null || S.pmax != null || S.grades.size < 2 || S.trend !== 'any';
  const label = filtered ? 'Filtered cards' : S.rarity === 'ALL' ? 'All art cards' : RNAME[S.rarity] + 's';
  chips();
  $('scopeK').textContent = label;
  $('sOwned').textContent = `${have.length} / ${scope.length}`;
  $('sProg').style.width = (scope.length ? 100 * have.length / scope.length : 0) + '%';
  $('sBudget').textContent = money0(b.total);
  $('sBudgetSub').textContent = `${money0(b.sub)} cards + ${money0(b.ship)} shipping · ${b.sellers} sellers` + (b.nop ? ` · ${b.nop} unpriced` : '');
  $('sMarket').textContent = money0(budget(miss, 'market').sub);
  $('sMarketSub').textContent = `${miss.length} missing cards`;
  $('sValue').textContent = money0(have.reduce((s, c) => s + (c.market ?? 0), 0));
  totals();
}

function totals() {
  const rows = M.rarities.map(r => [r.name + (r.trainers ? ' (Pokémon)' : ''), CARDS.filter(c => c.rarity === r.code)]);
  const row = (label, cards, cls = '') => {
    const b = budget(cards, 'buy'), m = budget(cards, 'market');
    return `<tr class="${cls}"><td>${label}</td><td>${cards.length}</td><td>${money(b.sub)}</td><td>${money(b.ship)}</td><td class="t">${money(b.total)}</td><td>${money(m.sub)}</td></tr>`;
  };
  const miss = CARDS.filter(c => !owned.has(c.id));
  $('tot').innerHTML = `<tr><th>Set of cards</th><th>Cards</th><th>Cheapest copies</th><th>Shipping</th><th>Total</th><th>Market</th></tr>`
    + rows.map(r => row(...r)).join('') + row('Both', CARDS, 'grand')
    + (owned.size ? row('Still to buy', miss, 'mine') : '');
}

function staticText() {
  const T = M.totals;
  const when = new Date(M.fetched);
  const stamp = isNaN(when) ? M.fetched : when.toLocaleString('en-US', {month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short'});
  const counts = M.rarities.map(r => `${r.cards} ${r.code}`).join(', ');
  $('lede').textContent = `${T.ALL.cards} Japanese art cards from TCGplayer (${counts}). Pokémon only. Prices are the cheapest Japanese Near Mint or Lightly Played copy, updated ${stamp}. Click a card to mark it owned.`;
  $('ship').innerHTML = `<h3>Is shipping combined?</h3>
    <p><b>Yes, per seller.</b> Each seller charges one flat fee per order, however many cards you buy from them (<a href="https://help.tcgplayer.com/hc/en-us/articles/201996807-How-is-shipping-applied-to-marketplace-orders" target="_blank" rel="noopener">TCGplayer help</a>).</p>
    <p><b>Not across sellers.</b> The cheapest copies come from <b>${T.ALL.sellers} sellers</b>, so you pay up to ${T.ALL.sellers} fees: about <b>${money(T.ALL.ship_combined)}</b>. With no combining at all it would be ${money(T.ALL.ship_separate)}.</p>
    <p>TCGplayer Direct packs many sellers into one box and ships free over $50 (<a href="https://help.tcgplayer.com/hc/en-us/articles/201996857-Buying-from-TCGplayer-Direct" target="_blank" rel="noopener">help</a>). None of the cheapest copies here are Direct listings.</p>
    <p>Sales tax is not included.</p>`;
  const skipped = CARDS.filter(c => c.skipped).length, nop = CARDS.filter(c => !c.buy).length;
  $('notes').innerHTML = [
    'TCGplayer has no "Excellent" grade. Near Mint and Lightly Played count here. Lightly Played is about the same as Excellent.',
    `${M.sar_trainers} Special Art Rare trainer cards are left out.`,
    `On cards worth $10 or more, listings under 40% of market price look like mistakes and are skipped (${skipped} ${skipped === 1 ? 'card' : 'cards'}, marked *).`,
    'Listings with seller photos are left out. Many are other prints, such as Chinese cards, filed under the Japanese card.',
    nop ? `${nop} card has no listing or price and is not in the totals.` : '',
    'The cheapest price uses one copy per card from the cheapest seller. Buying more from the same sellers can cut shipping.',
    'Your collection is saved in this browser. Use Export to keep a backup.'
  ].filter(Boolean).map(t => `<li>${esc(t)}</li>`).join('');
}

const ERAS = ['Mega', 'Scarlet & Violet', 'Sword & Shield', 'Sun & Moon'];
function eraOf(code) {
  if (/^SM/i.test(code)) return 'Sun & Moon';
  if (/^SV/i.test(code)) return 'Scarlet & Violet';
  if (/^S\d/i.test(code)) return 'Sword & Shield';
  return 'Mega';
}
// The set list in the Filters panel, grouped by era, newest first.
function options() {
  const sets = [...new Set(CARDS.map(c => c.set))].sort((a, b) => byDate(b).localeCompare(byDate(a)));
  const code = new Map(CARDS.map(c => [c.set, c.code]));
  const count = new Map(); CARDS.forEach(c => count.set(c.set, (count.get(c.set) || 0) + 1));
  $('setList').innerHTML = ERAS.map(era => {
    const mine = sets.filter(s => eraOf(code.get(s)) === era);
    if (!mine.length) return '';
    const allOn = mine.every(s => S.sets.has(s));
    return `<div class="era"><label class="ck era-h"><input type="checkbox" data-era="${esc(era)}"${allOn ? ' checked' : ''}> ${esc(era)}</label>
      ${mine.map(s => `<label class="ck"><input type="checkbox" data-set="${esc(s)}"${S.sets.has(s) ? ' checked' : ''}> ${esc(s)} <span class="dim">${count.get(s)}</span></label>`).join('')}</div>`;
  }).join('');
}
const setDate = new Map();
const byDate = s => setDate.get(s) || '';

// Filter chips under the controls, each with its own remove button.
function chips() {
  const out = [];
  if (S.pmin != null || S.pmax != null) {
    const t = S.pmin != null && S.pmax != null ? `${money(S.pmin)} to ${money(S.pmax)}` : S.pmin != null ? `${money(S.pmin)}+` : `Under ${money(S.pmax)}`;
    out.push(['price', t]);
  }
  if (S.sets.size) out.push(['sets', S.sets.size === 1 ? [...S.sets][0] : `${S.sets.size} sets`]);
  if (S.grades.size < 2) out.push(['grades', S.grades.size ? `${[...S.grades][0]} only` : 'No grade']);
  if (S.trend !== 'any') out.push(['trend', {low: 'New low', fall: 'Falling', rise: 'Rising'}[S.trend]]);
  if (S.q) out.push(['q', `"${S.q}"`]);
  $('chips').innerHTML = out.map(([k, t]) => `<button class="chip" data-clear="${k}" aria-label="Remove filter ${esc(t)}">${esc(t)} ×</button>`).join('')
    + (out.length > 1 ? '<button class="link" data-clear="all">Clear all</button>' : '');
  $('fcount').textContent = out.length ? ` (${out.length})` : '';
}
function clearFilter(k) {
  if (k === 'price' || k === 'all') { S.pmin = S.pmax = null; $('pmin').value = $('pmax').value = ''; }
  if (k === 'sets' || k === 'all') S.sets.clear();
  if (k === 'grades' || k === 'all') { S.grades = new Set(['NM', 'LP']); $('gNM').checked = $('gLP').checked = true; }
  if (k === 'trend' || k === 'all') setSeg('trendSeg', 'any');
  if (k === 'q' || k === 'all') { S.q = ''; $('q').value = ''; }
  options(); render();
}
function setSeg(id, v) {
  const b = document.querySelector(`#${id} [data-v="${v}"]`); if (!b) return;
  if (id === 'trendSeg') S.trend = v;
  $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
}
$('chips').addEventListener('click', e => { const b = e.target.closest('[data-clear]'); if (b) clearFilter(b.dataset.clear); });
const num = v => v === '' ? null : Math.max(0, +v);
let pt;
['pmin', 'pmax'].forEach(id => $(id).addEventListener('input', () => {
  clearTimeout(pt); pt = setTimeout(() => { S.pmin = num($('pmin').value); S.pmax = num($('pmax').value); render(); }, 250);
}));
$('pchips').addEventListener('click', e => {
  const b = e.target.closest('[data-r]'); if (!b) return;
  const [lo, hi] = b.dataset.r.split('-');
  S.pmin = lo === '0' ? null : +lo; S.pmax = hi ? +hi : null;
  $('pmin').value = S.pmin ?? ''; $('pmax').value = S.pmax ?? '';
  render();
});
['gNM', 'gLP'].forEach(id => $(id).addEventListener('change', () => {
  S.grades = new Set([...($('gNM').checked ? ['NM'] : []), ...($('gLP').checked ? ['LP'] : [])]); render();
}));
$('trendSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setSeg('trendSeg', b.dataset.v); render(); } });
$('setList').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set) t.checked ? S.sets.add(t.dataset.set) : S.sets.delete(t.dataset.set);
  if (t.dataset.era) CARDS.filter(c => eraOf(c.code) === t.dataset.era).forEach(c => t.checked ? S.sets.add(c.set) : S.sets.delete(c.set));
  options(); render();
});
$('setsAll').onclick = () => { S.sets.clear(); options(); render(); };
$('setsNone').onclick = () => { S.sets = new Set(['(none)']); options(); render(); };
document.addEventListener('click', e => { const f = $('filters'); if (f.open && !f.contains(e.target)) f.open = false; });

function seg(id, key, after) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S[key] = b.dataset.v;
    $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    if (after) after();
    render();
  });
}
seg('rarity', 'rarity'); seg('show', 'show'); seg('basis', 'basis');
$('sort').onchange = e => { S.sort = e.target.value; render(); };
let qt; $('q').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); render(); }, 150); };

function toggle(id) {
  owned.has(id) ? owned.delete(id) : owned.add(id); save();
  if (S.show !== 'all' || S.sort === 'album' || S.sort === 'albumOld') render();
  else { const el = document.querySelector(`.tile[data-id="${id}"]`); if (el) el.outerHTML = tile(byId.get(id)); summary(); }
}
$('album').addEventListener('click', e => {
  const setBtn = e.target.closest('[data-setall]');
  if (setBtn) {
    const cards = CARDS.filter(c => c.set === setBtn.dataset.setall && inScope(c));
    const all = cards.every(c => owned.has(c.id));
    cards.forEach(c => all ? owned.delete(c.id) : owned.add(c.id)); save(); render(); return;
  }
  const t = e.target.closest('.tile'); if (!t) return;
  const id = +t.dataset.id;
  if (e.target.closest('[data-act=info]')) return details(id);
  if (e.target.closest('.pocket')) toggle(id);
});

function details(id) {
  const c = byId.get(id), own = owned.has(id), d = $('dlg');
  const rows = c.listings.map(l => `<tr${c.buy && l.sellerKey === c.buy.sellerKey && l.price === c.buy.price ? ' style="color:var(--ok)"' : ''}><td>${esc(l.seller)}</td><td>${COND[l.cond] || esc(l.cond)}</td><td>${money(l.price)}</td><td>${l.ship ? money(l.ship) : 'Free'}</td></tr>`).join('');
  d.innerHTML = `<div class="dlg" style="position:relative"><button class="x" aria-label="Close">×</button>
    <img src="${img(c.id, 400)}" alt="${esc(c.name)}">
    <div><h3>${esc(c.name)}</h3><div class="sm">${esc(c.num)} · ${esc(c.set)} · ${RNAME[c.rarity] || c.rarity}</div>
      <table class="num"><tr><td>Market price</td><td>${c.market != null ? money(c.market) : '—'}</td></tr>
      <tr><td>Cheapest NM/LP</td><td>${c.buy ? money(c.buy.price) : '—'}</td></tr></table>
      <h3 style="font-size:14px;margin:16px 0 4px">Cheapest listings</h3>
      <table class="num"><tr><th>Seller</th><th>Grade</th><th>Price</th><th>Ship</th></tr>${rows || '<tr><td colspan="4">None</td></tr>'}</table>
      ${c.skipped ? '<p class="sm flag">Listings far below market price were skipped.</p>' : ''}
      <div class="row"><button class="primary" data-own>${own ? 'Mark missing' : 'Mark owned'}</button><a href="${c.url}" target="_blank" rel="noopener">Open on TCGplayer</a></div>
    </div>
    <div class="trend">
      <h3>Price trend</h3>
      <div class="kpis num">
        <div><span>30 days</span>${pctHtml(c.t30)}</div>
        <div><span>90 days</span>${pctHtml(c.t90)}</div>
        <div><span>1 year</span>${pctHtml(c.t365)}</div>
        <div><span>Lowest sale, 1 year</span><b>${c.low1y != null ? money(c.low1y) : '—'}</b></div>
        <div><span>Sold, 4 weeks</span><b>${c.sold4w ?? '—'}</b></div>
      </div>
      ${c.newLow ? `<p class="newlow">New low today: ${money(c.buy.price)}, old low ${money(c.newLow)}</p>` : ''}
      <div id="dlgChart"><div class="sm">Loading chart…</div></div>
    </div></div>`;
  d.querySelector('.x').onclick = () => d.close();
  d.querySelector('[data-own]').onclick = () => { toggle(id); d.close(); };
  d.showModal();
  loadHistory().then(h => {
    const el = d.querySelector('#dlgChart'); if (!el) return;
    const s = cardSeries(h, id);
    const chart = lineChart([
      {label: 'Market price', color: 'var(--ar)', points: s.market},
      {label: 'Cheapest NM/LP', color: 'var(--ok)', points: s.cheapest},
    ], {fmt: v => v < 20 ? money(v) : money0(v)});
    el.innerHTML = chart || '<div class="sm">No price history yet.</div>';
  });
}
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

$('exp').onclick = () => {
  const blob = new Blob([JSON.stringify({owned: [...owned], saved: new Date().toISOString()}, null, 1)], {type: 'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'art-rare-album.json'; a.click();
};
$('imp').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); owned = new Set((j.owned || j).filter(id => byId.has(id))); save(); render(); }
  catch { alert('That file could not be read.'); }
  e.target.value = '';
};
$('rst').onclick = () => { if (confirm('Clear every owned card?')) { owned.clear(); save(); render(); } };

// ---- Buy the cards in view -------------------------------------------------
// Plan: start from each card's cheapest copy, then move cards onto sellers
// already in the cart when that saves a seller's shipping fee. We only know
// the 3 cheapest copies per card, so TCGplayer's own Optimize can do better.
const okListing = (c, l) => !c.market || c.market < 10 || l.price >= 0.4 * c.market;
function planCost(items) {
  let sum = 0; const ship = new Map();
  for (const it of items) { sum += it.pick.price; ship.set(it.pick.sellerKey, Math.max(ship.get(it.pick.sellerKey) || 0, it.pick.ship)); }
  let s = 0; ship.forEach(v => s += v);
  return {cards: sum, ship: s, total: sum + s, sellers: ship.size};
}
function fewerSellers(cards) {
  const items = cards.filter(c => c.buy).map(c => ({c, opts: c.listings.filter(l => okListing(c, l)), pick: c.buy}));
  for (let round = 0; round < 25; round++) {
    let improved = false;
    const by = new Map();
    items.forEach(it => { const k = it.pick.sellerKey; if (!by.has(k)) by.set(k, []); by.get(k).push(it); });
    for (const [seller, its] of [...by].sort((a, b) => a[1].length - b[1].length)) {
      const used = new Set(items.map(it => it.pick.sellerKey)); used.delete(seller);
      const moves = its.map(it => it.opts.filter(l => used.has(l.sellerKey)).sort((a, b) => a.price - b.price)[0]);
      if (moves.some(m => !m)) continue;
      const before = planCost(items).total, old = its.map(it => it.pick);
      its.forEach((it, i) => it.pick = moves[i]);
      if (planCost(items).total < before - 0.005) improved = true;
      else its.forEach((it, i) => it.pick = old[i]);
    }
    if (!improved) break;
  }
  return items;
}
// TCGplayer's own Cart Optimizer skips Pokemon Japan, and Mass Entry picks its
// own sellers. So the plan goes to TCGplayer in the link's #hash, and a bookmark
// ("Fill TCGplayer cart") run on tcgplayer.com adds each exact copy through the
// same cart call the site uses. If a copy has sold, it tries the next one.
// Opening the cart link alone adds nothing: the bookmark does the adding.
// If the cart already holds cards, it offers to clear them first, so the
// cart matches the plan instead of plan + old cards.
const FILL = `(async()=>{const m=location.hash.match(/jpa=([^&]+)/);
if(!/(^|\\.)tcgplayer\\.com$/.test(location.hostname)||!m){alert('In japartalbum, click Buy these, then Open TCGplayer cart. On that page, click this bookmark.');return}
const p=JSON.parse(decodeURIComponent(escape(atob(m[1]))));const plan=Array.isArray(p)?p:p.items;
const ck=(document.cookie.match(/StoreCart_PRODUCTION=CK=([^&;]+)/)||[])[1];
if(!ck){alert('TCGplayer cart not found. Reload the page and click the bookmark again.');return}
const api='https://mpgateway.tcgplayer.com/v1/cart/'+ck;
const box=document.createElement('div');box.style.cssText='position:fixed;z-index:2147483647;top:16px;right:16px;max-width:380px;background:#111;color:#fff;padding:14px 18px;border-radius:10px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4)';
if(!/Your cart is empty/.test(document.body.innerText)&&confirm('Your TCGplayer cart already has cards. Remove them first, so the cart matches your japartalbum plan?\\n\\nOK: replace them. Cancel: add the plan to them.')){await fetch(api+'/items/all',{method:'DELETE',credentials:'include'})}
document.body.appendChild(box);
let ok=0;const miss=[];
for(let i=0;i<plan.length;i++){const it=plan[i];box.textContent='japartalbum: adding '+(i+1)+' of '+plan.length;let done=false;
for(const o of it.o){try{const r=await fetch(api+'/item/add',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({sku:o[0],sellerKey:o[1],channelId:0,requestedQuantity:1,price:o[2],isDirect:false,countryCode:'US'})});const j=await r.json().catch(()=>({}));if(r.ok&&!(j.errors||[]).length&&j.results&&j.results[0]&&j.results[0].status===0){done=true;break}}catch(e){}}
done?ok++:miss.push(it.n)}
box.textContent='japartalbum: added '+ok+' of '+plan.length+' cards.'+(p.t?' Plan total $'+p.t+'.':'')+(miss.length?' Sold out: '+miss.join(', ')+'.':'')+' Reloading the cart...';
history.replaceState(null,'',location.pathname);setTimeout(()=>location.reload(),5000)})()`;
const BOOKMARKLET = 'javascript:' + encodeURIComponent(FILL.replace(/\n/g, ''));
function cartUrl(items, total) {
  const plan = items.map(it => {
    const seen = new Set();
    const o = [it.pick, ...it.opts.slice().sort((a, b) => a.price - b.price)]
      .filter(l => l.sku && !seen.has(l.sku + l.sellerKey) && seen.add(l.sku + l.sellerKey))
      .map(l => [l.sku, l.sellerKey, l.price]);
    return {n: `${it.c.name} ${it.c.num}`, o};
  }).filter(p => p.o.length);
  const payload = {t: total.toFixed(2), items: plan};
  return 'https://www.tcgplayer.com/cart#jpa=' + btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}
function buyDialog() {
  const cards = CARDS.filter(c => inScope(c) && !owned.has(c.id));
  const priced = cards.filter(c => c.buy);
  const d = $('buyDlg');
  if (!priced.length) {
    d.innerHTML = `<div class="bd"><button class="x" aria-label="Close">×</button><h3>Nothing to buy</h3><p class="sm">No missing cards with a price in this view.</p></div>`;
  } else {
    const cheap = planCost(priced.map(c => ({pick: c.buy})));
    const items = fewerSellers(priced), few = planCost(items);
    const by = new Map();
    items.forEach(it => { const k = it.pick.sellerKey; if (!by.has(k)) by.set(k, {name: it.pick.seller, n: 0, sum: 0, ship: 0}); const s = by.get(k); s.n++; s.sum += it.pick.price; s.ship = Math.max(s.ship, it.pick.ship); });
    const sellers = [...by.values()].sort((a, b) => b.n - a.n || b.sum - a.sum);
    const url = cartUrl(items, few.total);
    const row = (label, p, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${money(p.cards)}</td><td>${money(p.ship)}</td><td>${p.sellers}</td><td><b>${money(p.total)}</b></td></tr>`;
    d.innerHTML = `<div class="bd"><button class="x" aria-label="Close">×</button>
      <h3>Buy ${priced.length} card${priced.length === 1 ? '' : 's'}</h3>
      <p class="sm">Missing cards in this view${cards.length > priced.length ? `. ${cards.length - priced.length} without a listing left out` : ''}.</p>
      <table class="num"><tr><th>Plan</th><th>Cards</th><th>Shipping</th><th>Sellers</th><th>Total</th></tr>
        ${row('Cheapest copies', cheap)}${row('Fewer sellers', few, 'best')}</table>
      <p class="sm">Shipping is one fee per seller. Sales tax not included.</p>
      <details><summary>Sellers in the fewer-sellers plan (${sellers.length})</summary>
        <table class="num">${sellers.map(s => `<tr><td>${esc(s.name)}</td><td>${s.n} card${s.n === 1 ? '' : 's'}</td><td>${money(s.sum)}</td><td>${s.ship ? money(s.ship) : 'Free'}</td></tr>`).join('')}</table>
      </details>
      <h4>Fill your TCGplayer cart with this plan</h4>
      <ol class="steps">
        <li>Once: drag <a class="bm" href="${BOOKMARKLET}" title="Drag me to your bookmarks bar">Fill TCGplayer cart</a> to your bookmarks bar.</li>
        <li>Click <b>Open TCGplayer cart</b>.</li>
        <li>On that page, click the <b>Fill TCGplayer cart</b> bookmark. The link alone adds nothing.</li>
        <li>If your cart already has cards, click <b>OK</b> to replace them.</li>
        <li>Check out on TCGplayer.</li>
      </ol>
      <p class="sm">The TCGplayer total can differ a little. Prices move, and some sellers ship free over a set amount. If a copy has sold, the bookmark adds the next cheapest one.</p>
      <div class="row"><a class="primary" href="${url}" target="_blank" rel="noopener">Open TCGplayer cart</a></div>
    </div>`;
  }
  d.querySelector('.x').onclick = () => d.close();
  d.showModal();
}
$('buyBtn').onclick = buyDialog;
$('buyDlg').addEventListener('click', e => { if (e.target === $('buyDlg')) $('buyDlg').close(); });

// Links from the home page and alert emails: album.html?set=...&rarity=...&show=missing&card=<id>
function applyParams() {
  const p = new URLSearchParams(location.search);
  const pick = (id, key, val) => {
    if (!val) return;
    const b = document.querySelector(`#${id} [data-v="${val}"]`); if (!b) return;
    S[key] = val; $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  };
  pick('rarity', 'rarity', p.get('rarity'));
  pick('show', 'show', p.get('show'));
  p.getAll('set').forEach(s => S.sets.add(s));
  if (p.get('max')) { S.pmax = +p.get('max'); $('pmax').value = S.pmax; }
  if (p.get('min')) { S.pmin = +p.get('min'); $('pmin').value = S.pmin; }
  if (p.get('trend')) setSeg('trendSeg', p.get('trend'));
  return +p.get('card') || null;
}
async function boot() {
  let data;
  try { data = await loadCards(); }
  catch { $('album').innerHTML = '<div class="empty">Prices could not load. Try again later.</div>'; return; }
  M = data.meta; CARDS = data.cards;
  byId = new Map(CARDS.map(c => [c.id, c]));
  CARDS.forEach(c => { if (!setDate.has(c.set)) setDate.set(c.set, c.date); });
  const card = applyParams();
  staticText(); options(); render();
  if (card && byId.has(card)) details(card);
  loadHistory();  // warm the cache for the details chart
}
boot();
