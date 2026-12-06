// The album page. Shared helpers (money, owned, budgetOf, charts) are in common.js.
let M, CARDS, byId;
// sets: empty = every set. grades: grade of the cheapest copy. trend: any | low | fall | rise.
// group: 'set' = a section per set, 'all' = one grid of every card.
const GKEY = 'jp-art-album-group';
const S = {rarity:'ALL', show:'all', sets: new Set(), sort:'album', basis:'buy', q:'',
           pmin: null, pmax: null, grades: new Set(['NM', 'LP']), trend: 'any',
           group: localStorage.getItem(GKEY) === 'all' ? 'all' : 'set', ctCheaper: false};
const price = (c, basis = S.basis) => priceOf(c, basis);
// CardTrader (c.ct) has the card price only. TCGplayer is compared with shipping.
const CTCOND = {'Near Mint': 'NM', 'Slightly Played': 'SP', 'Mint': 'Mint'};
const ctSaving = c => c.ct && c.buy ? c.buy.price + c.buy.ship - c.ct.price : null;
const ctCheaper = c => ctSaving(c) > 0;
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
  if (S.ctCheaper && !ctCheaper(c)) return false;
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
      ${c.ct ? `<div class="ctl num${ctCheaper(c) ? ' win' : ''}">CardTrader ${money(c.ct.price)}${ctCheaper(c) ? '<span class="tag">Cheaper</span>' : ''}</div>` : ''}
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
    case 'ctSave': return list.sort((a, b) => (ctSaving(b) ?? -1e9) - (ctSaving(a) ?? -1e9));
    case 'albumOld': return list.sort((a, b) => a.date.localeCompare(b.date) || a.set.localeCompare(b.set) || numKey(a) - numKey(b));
    default: return list.sort((a, b) => b.date.localeCompare(a.date) || a.set.localeCompare(b.set) || numKey(a) - numKey(b));
  }
}

function render() {
  const list = CARDS.filter(visible);
  const root = $('album');
  if (!list.length) { root.innerHTML = '<div class="empty">No cards match.</div>'; summary(); return; }
  if (S.group === 'set') {
    const sets = new Map();
    for (const c of list) { if (!sets.has(c.set)) sets.set(c.set, []); sets.get(c.set).push(c); }
    const order = [...sets.keys()].sort((a, b) => {
      const da = sets.get(a)[0].date, db = sets.get(b)[0].date;
      return S.sort === 'albumOld' ? da.localeCompare(db) || a.localeCompare(b) : db.localeCompare(da) || a.localeCompare(b);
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
  const filtered = S.sets.size || S.q || S.pmin != null || S.pmax != null || S.grades.size < 2 || S.trend !== 'any' || S.ctCheaper;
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
    M.ct ? `CardTrader: Japanese copies only, Near Mint or Slightly Played, ungraded. Updated ${stampText(M.ct.fetched)}.` : '',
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
  if (S.ctCheaper) out.push(['store', 'Cheaper on CardTrader']);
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
  if (k === 'store' || k === 'all') { S.ctCheaper = false; $('ctCheap').checked = false; }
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
$('ctCheap').addEventListener('change', e => { S.ctCheaper = e.target.checked; render(); });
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
seg('group', 'group', () => localStorage.setItem(GKEY, S.group));
$('sort').onchange = e => { S.sort = e.target.value; render(); };
let qt; $('q').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); render(); }, 150); };

function toggle(id) {
  owned.has(id) ? owned.delete(id) : owned.add(id); save();
  if (S.show !== 'all' || S.group === 'set') render();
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

// eBay search: ungraded Japanese auctions, ending soonest first.
// The query is the card name and number, without variant text like "(Jumbo)".
function ebayUrl(c) {
  const q = `${c.name.replace(/\s*\([^)]*\)/g, '')} ${c.num}`.replace(/\s+/g, ' ').trim();
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&_sacat=0&_from=R40&LH_Auction=1&Graded=No&Language=Japanese&_sop=1`;
}
// TCGplayer's cheapest copy next to CardTrader's, for the details dialog.
function compare(c) {
  if (!c.ct) return '';
  const b = c.buy, t = c.ct, win = ctCheaper(c);
  const tcg = b ? `<tr${b && !win ? ' class="win"' : ''}><td><b>TCGplayer</b><div class="sm2">${COND[b.cond] || esc(b.cond)} · ${esc(b.seller)}</div></td>
      <td>${money(b.price + b.ship)}<div class="sm2">${b.ship ? money(b.price) + ' + ' + money(b.ship) + ' ship' : 'Free shipping'}</div></td></tr>`
    : '<tr><td><b>TCGplayer</b><div class="sm2">No listings</div></td><td>—</td></tr>';
  const ct = `<tr${win ? ' class="win"' : ''}><td><b>CardTrader</b><div class="sm2">${CTCOND[t.cond] || esc(t.cond)} · ${esc(t.seller)}${t.country ? ', ' + esc(t.country) : ''}${t.zero ? ' <span class="tag">Zero</span>' : ''} · ${t.n} offer${t.n === 1 ? '' : 's'}</div></td>
      <td>${money(t.price)}<div class="sm2">Card only</div></td></tr>`;
  return `<h3 style="font-size:14px;margin:16px 0 4px">Compare stores</h3>
    <table class="num cmp">${tcg}${ct}</table>
    <p class="sm2">CardTrader price is the card only. Shipping and fees are extra.</p>
    <p class="sm2"><a href="${esc(t.url)}" target="_blank" rel="noopener">Open on CardTrader</a></p>`;
}
function details(id) {
  const c = byId.get(id), own = owned.has(id), d = $('dlg');
  const rows = c.listings.map(l => `<tr${c.buy && l.sellerKey === c.buy.sellerKey && l.price === c.buy.price ? ' style="color:var(--ok)"' : ''}><td>${esc(l.seller)}</td><td>${COND[l.cond] || esc(l.cond)}</td><td>${money(l.price)}</td><td>${l.ship ? money(l.ship) : 'Free'}</td></tr>`).join('');
  d.innerHTML = `<div class="dlg" style="position:relative"><button class="x" aria-label="Close">×</button>
    <img src="${img(c.id, 400)}" alt="${esc(c.name)}">
    <div><h3>${esc(c.name)}</h3><div class="sm">${esc(c.num)} · ${esc(c.set)} · ${RNAME[c.rarity] || c.rarity}</div>
      <table class="num"><tr><td>Market price</td><td>${c.market != null ? money(c.market) : '—'}</td></tr>
      <tr><td>Cheapest NM/LP</td><td>${c.buy ? money(c.buy.price) : '—'}</td></tr></table>
      ${compare(c)}
      <h3 style="font-size:14px;margin:16px 0 4px">Cheapest listings</h3>
      <table class="num"><tr><th>Seller</th><th>Grade</th><th>Price</th><th>Ship</th></tr>${rows || '<tr><td colspan="4">None</td></tr>'}</table>
      ${c.skipped ? '<p class="sm flag">Listings far below market price were skipped.</p>' : ''}
      <div class="row"><button class="primary" data-own>${own ? 'Mark missing' : 'Mark owned'}</button><a href="${c.url}" target="_blank" rel="noopener">Open on TCGplayer</a><a href="${esc(ebayUrl(c))}" target="_blank" rel="noopener">eBay auctions</a></div>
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
      {label: 'Market price', short: 'Market', color: 'var(--ar)', points: s.market},
      {label: 'Cheapest NM/LP', short: 'Cheapest', color: 'var(--ok)', points: s.cheapest},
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
// Plan: the lowest total of card prices plus one shipping fee per seller.
// The site knows only the 3 cheapest copies per card. The japartalbum cart
// extension runs the same optimizer on about 50 live listings per card.
const okListing = (c, l) => !c.market || c.market < 10 || l.price >= 0.4 * c.market;
function planCost(items) {
  let sum = 0; const ship = new Map();
  for (const it of items) { sum += it.pick.price; ship.set(it.pick.sellerKey, Math.max(ship.get(it.pick.sellerKey) || 0, it.pick.ship)); }
  let s = 0; ship.forEach(v => s += v);
  return {cards: sum, ship: s, total: sum + s, sellers: ship.size};
}
// OPTIMIZER START
// Cheapest basket: card prices plus one shipping fee per seller. A seller's
// fee is the highest ship price among the copies picked from that seller.
// cards: [{offers: [{seller, price, ship}, ...]}, ...]
// Returns {pick: offer index per card (-1 = no offer), cards, ship, total, sellers}.
function optimizeBasket(cards) {
  const N = cards.length, EPS = 0.004;
  const O = i => cards[i].offers;
  let pick = cards.map(c => {
    let b = -1;
    c.offers.forEach((o, j) => {
      const q = b < 0 ? null : c.offers[b];
      if (!q || o.price + o.ship < q.price + q.ship - 1e-9 || (o.price + o.ship <= q.price + q.ship + 1e-9 && o.price < q.price)) b = j;
    });
    return b;
  });
  const cost = p => {
    let sum = 0;
    const fee = new Map();
    for (let i = 0; i < N; i++) {
      if (p[i] < 0) continue;
      const o = O(i)[p[i]];
      sum += o.price;
      fee.set(o.seller, Math.max(fee.get(o.seller) || 0, o.ship));
    }
    let ship = 0;
    fee.forEach(v => { ship += v; });
    return {cards: sum, ship, total: sum + ship, sellers: fee.size};
  };
  const groups = p => {
    const g = new Map();
    for (let i = 0; i < N; i++) {
      if (p[i] < 0) continue;
      const s = O(i)[p[i]].seller;
      if (!g.has(s)) g.set(s, []);
      g.get(s).push(i);
    }
    return g;
  };
  const fees = (p, g) => {
    const f = new Map();
    g.forEach((ix, s) => { let m = 0; for (const i of ix) m = Math.max(m, O(i)[p[i]].ship); f.set(s, m); });
    return f;
  };
  // Move each card in idx to its cheapest offer among the sellers in ok,
  // counting the extra shipping it adds. Changes p. False if a card can't move.
  const moveAll = (p, idx, ok) => {
    const fee = fees(p, groups(p));
    for (const i of idx) {
      let bj = -1, bc = Infinity;
      O(i).forEach((o, j) => {
        if (!ok.has(o.seller)) return;
        const c = o.price + Math.max(0, o.ship - (fee.get(o.seller) || 0));
        if (c < bc - 1e-9) { bc = c; bj = j; }
      });
      if (bj < 0) return false;
      p[i] = bj;
      const o = O(i)[bj];
      fee.set(o.seller, Math.max(fee.get(o.seller) || 0, o.ship));
    }
    return true;
  };
  let best = cost(pick).total;
  // (1) Move single cards to cheaper offers from sellers already used.
  const step1 = () => {
    let moved = false;
    const g = groups(pick), fee = fees(pick, g);
    for (let i = 0; i < N; i++) {
      if (pick[i] < 0) continue;
      const cur = O(i)[pick[i]], a = cur.seller, ixA = g.get(a), feeA = fee.get(a);
      let feeA2 = 0;
      for (const k of ixA) if (k !== i) feeA2 = Math.max(feeA2, O(k)[pick[k]].ship);
      let bd = -EPS, bj = -1;
      O(i).forEach((o, j) => {
        if (j === pick[i] || !fee.has(o.seller)) return;
        const d = o.seller === a
          ? o.price - cur.price + Math.max(feeA2, o.ship) - feeA
          : o.price - cur.price + feeA2 - feeA + Math.max(fee.get(o.seller), o.ship) - fee.get(o.seller);
        if (d < bd) { bd = d; bj = j; }
      });
      if (bj < 0) continue;
      const o = O(i)[bj];
      pick[i] = bj;
      moved = true;
      if (o.seller === a) { fee.set(a, Math.max(feeA2, o.ship)); continue; }
      ixA.splice(ixA.indexOf(i), 1);
      if (ixA.length) fee.set(a, feeA2); else { g.delete(a); fee.delete(a); }
      g.get(o.seller).push(i);
      fee.set(o.seller, Math.max(fee.get(o.seller), o.ship));
    }
    if (moved) best = cost(pick).total;
    return moved;
  };
  // (2) Close a seller: move all its cards to the other sellers in use.
  const step2 = () => {
    let moved = false;
    const g0 = groups(pick);
    const order = [...g0.keys()].sort((x, y) => g0.get(x).length - g0.get(y).length);
    for (const s of order) {
      const g = groups(pick);
      if (!g.has(s) || g.size < 2) continue;
      const ok = new Set(g.keys());
      ok.delete(s);
      const p = pick.slice();
      if (!moveAll(p, g.get(s), ok)) continue;
      const t = cost(p).total;
      if (t < best - EPS) { pick = p; best = t; moved = true; }
    }
    return moved;
  };
  // (3) Open a new seller: move the cards it sells cheaper (or every card it
  // sells), then close the sellers that lost cards if that saves more.
  // Keep the best new seller if the exact total drops.
  const step3 = () => {
    const g = groups(pick), fee = fees(pick, g);
    const cand = new Map();
    for (let i = 0; i < N; i++) {
      O(i).forEach((o, j) => {
        if (g.has(o.seller)) return;
        if (!cand.has(o.seller)) cand.set(o.seller, new Map());
        const m = cand.get(o.seller), q = m.get(i);
        if (q == null || o.price < O(i)[q].price || (o.price === O(i)[q].price && o.ship < O(i)[q].ship)) m.set(i, j);
      });
    }
    let bestP = null, bestT = best;
    cand.forEach(m => {
      // Upper bound on the saving: cheaper prices plus every touched seller's fee.
      let gain = 0, minShip = Infinity;
      const touchedAll = new Set();
      m.forEach((j, i) => {
        const o = O(i)[j], cur = O(i)[pick[i]];
        gain += Math.max(0, cur.price - o.price);
        minShip = Math.min(minShip, o.ship);
        touchedAll.add(cur.seller);
      });
      touchedAll.forEach(s => { gain += fee.get(s); });
      if (gain - minShip <= EPS) return;
      for (const all of [false, true]) {
        const p = pick.slice(), touched = new Set();
        m.forEach((j, i) => {
          const o = O(i)[j], cur = O(i)[p[i]];
          if (all || o.price <= cur.price + 1e-9) { touched.add(cur.seller); p[i] = j; }
        });
        if (!touched.size) continue;
        let t = cost(p).total;
        for (const s of touched) {
          const gp = groups(p);
          if (!gp.has(s)) continue;
          const ok = new Set(gp.keys());
          ok.delete(s);
          const q = p.slice();
          if (!moveAll(q, gp.get(s), ok)) continue;
          const tq = cost(q).total;
          if (tq < t - EPS) { for (let i = 0; i < N; i++) p[i] = q[i]; t = tq; }
        }
        if (t < bestT - EPS) { bestT = t; bestP = p; }
      }
    });
    if (!bestP) return false;
    pick = bestP;
    best = bestT;
    return true;
  };
  for (let round = 0; round < 1000; round++) {
    const a = step1(), b = step2();
    if (!a && !b && !step3()) break;
  }
  return Object.assign({pick}, cost(pick));
}
// OPTIMIZER END
// Each card's copies from the site data: the cheapest one, then the other listings.
function siteOffers(c) {
  const seen = new Set();
  return [c.buy, ...c.listings.filter(l => okListing(c, l))]
    .filter(l => l && l.sku && !seen.has(l.sku + '|' + l.sellerKey) && seen.add(l.sku + '|' + l.sellerKey));
}
function bestPlan(cards) {
  const items = cards.filter(c => c.buy).map(c => ({c, opts: siteOffers(c)}));
  const r = optimizeBasket(items.map(it => ({offers: it.opts.map(l => ({seller: l.sellerKey, price: l.price, ship: l.ship}))})));
  items.forEach((it, i) => { it.pick = it.opts[r.pick[i]] || it.c.buy; });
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
// The japartalbum cart extension (folder extension/ in the repo) marks the page
// with data-jpa-ext and fills the cart in one click. The daily job publishes only
// html, js and css, so the zip downloads from the repo.
const EXT_ZIP = 'https://github.com/Matadogas/japartalbum/raw/main/site/japartalbum-cart.zip';
function fillPayload(items, optimize, replace) {
  return {optimize, replace, cards: items.map(it => ({
    id: it.c.id, n: `${it.c.name} ${it.c.num}`, m: it.c.market ?? 0,
    o: [it.pick, ...it.opts.filter(l => l !== it.pick)].filter(l => l.sku).map(l => [l.sku, l.sellerKey, l.price, l.ship, l.seller]),
  })).filter(c => c.o.length)};
}
function fillCart(items) {
  const btn = $('fillBtn'), out = $('fillOut');
  btn.disabled = true; btn.textContent = 'Filling your cart…';
  out.innerHTML = '<p class="sm">Starting…</p>';
  const msg = out.firstChild;
  const onMsg = e => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.source !== 'jpa-ext') return;
    const m = e.data;
    if (m.type === 'progress') { msg.textContent = m.text + '…'; return; }
    if (m.type !== 'result') return;
    window.removeEventListener('message', onMsg);
    btn.disabled = false; btn.textContent = 'Fill my TCGplayer cart';
    const r = m.result || {};
    if (r.error) { out.innerHTML = `<p class="sm flag">${esc(r.error)}</p>`; return; }
    const c = r.cart;
    out.innerHTML = `<p class="sm">Added ${r.added} of ${r.total} cards.${r.live ? ` Live prices for ${r.live}.` : ''}</p>`
      + (c ? `<table class="num"><tr><th>Items</th><th>Packages</th><th>Cards</th><th>Shipping</th><th>Total</th></tr>
          <tr class="best"><td>${c.items}</td><td>${c.packages}</td><td>${money(c.itemTotal)}</td><td>${money(c.shipping)}</td><td><b>${money(c.subtotal)}</b></td></tr></table>` : '')
      + (r.sold.length ? `<p class="sm flag">Sold out: ${esc(r.sold.join(', '))}.</p>` : '')
      + '<p class="sm">Sales tax not included.</p>'
      + '<div class="row"><a href="https://www.tcgplayer.com/cart" target="_blank" rel="noopener">Check out on TCGplayer</a></div>';
  };
  window.addEventListener('message', onMsg);
  window.postMessage({source: 'jpa-site', type: 'fill', payload: fillPayload(items, $('fOpt').checked, $('fRep').checked)}, location.origin);
}
function buyDialog() {
  const cards = CARDS.filter(c => inScope(c) && !owned.has(c.id));
  const priced = cards.filter(c => c.buy);
  const d = $('buyDlg');
  const ext = document.documentElement.dataset.jpaExt;
  let items = null;
  if (!priced.length) {
    d.innerHTML = `<div class="bd"><button class="x" aria-label="Close">×</button><h3>Nothing to buy</h3><p class="sm">No missing cards with a price in this view.</p></div>`;
  } else {
    const cheap = planCost(priced.map(c => ({pick: c.buy})));
    items = bestPlan(priced);
    const best = planCost(items);
    const by = new Map();
    items.forEach(it => { const k = it.pick.sellerKey; if (!by.has(k)) by.set(k, {name: it.pick.seller, n: 0, sum: 0, ship: 0}); const s = by.get(k); s.n++; s.sum += it.pick.price; s.ship = Math.max(s.ship, it.pick.ship); });
    const sellers = [...by.values()].sort((a, b) => b.n - a.n || b.sum - a.sum);
    const row = (label, p, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${money(p.cards)}</td><td>${money(p.ship)}</td><td>${p.sellers}</td><td><b>${money(p.total)}</b></td></tr>`;
    const bookmark = `<ol class="steps">
        <li>Once: drag <a class="bm" href="${BOOKMARKLET}" title="Drag me to your bookmarks bar">Fill TCGplayer cart</a> to your bookmarks bar.</li>
        <li>Click <b>Open TCGplayer cart</b>.</li>
        <li>On that page, click the <b>Fill TCGplayer cart</b> bookmark. The link alone adds nothing.</li>
        <li>If your cart already has cards, click <b>OK</b> to replace them.</li>
        <li>Check out on TCGplayer.</li>
      </ol>
      <p class="sm">The TCGplayer total can differ a little. Prices move, and some sellers ship free over a set amount. If a copy has sold, the bookmark adds the next cheapest one.</p>
      <div class="row"><a class="primary" href="${cartUrl(items, best.total)}" target="_blank" rel="noopener">Open TCGplayer cart</a></div>`;
    const fill = ext ? `<h4>Fill your TCGplayer cart</h4>
      <label class="ck"><input type="checkbox" id="fOpt" checked> Find the cheapest sellers with live prices</label>
      <label class="ck"><input type="checkbox" id="fRep" checked> Replace what is in my cart</label>
      <div class="row"><button class="primary" id="fillBtn" type="button">Fill my TCGplayer cart</button></div>
      <div id="fillOut" class="fillout" aria-live="polite"></div>`
      : `<h4>One-time setup</h4>
      <p class="sm">Add the japartalbum cart extension to Chrome. Then one click fills your cart.</p>
      <ol class="steps">
        <li><a href="${EXT_ZIP}">Download the extension</a>, then open the zip.</li>
        <li>Go to <b>chrome://extensions</b> and turn on <b>Developer mode</b>.</li>
        <li>Click <b>Load unpacked</b> and pick the <b>japartalbum-cart</b> folder.</li>
      </ol>
      <p class="sm">Keep the folder. Then reload this page.</p>
      <details><summary>Or use the bookmark</summary>${bookmark}</details>`;
    d.innerHTML = `<div class="bd"><button class="x" aria-label="Close">×</button>
      <h3>Buy ${priced.length} card${priced.length === 1 ? '' : 's'}</h3>
      <p class="sm">Missing cards in this view${cards.length > priced.length ? `. ${cards.length - priced.length} without a listing left out` : ''}.</p>
      <table class="num"><tr><th>Plan</th><th>Cards</th><th>Shipping</th><th>Sellers</th><th>Total</th></tr>
        ${row('Cheapest copies', cheap)}${row('Lowest total', best, 'best')}</table>
      <p class="sm">Shipping is one fee per seller. Sales tax not included.</p>
      <details><summary>Sellers in the lowest-total plan (${sellers.length})</summary>
        <table class="num">${sellers.map(s => `<tr><td>${esc(s.name)}</td><td>${s.n} card${s.n === 1 ? '' : 's'}</td><td>${money(s.sum)}</td><td>${s.ship ? money(s.ship) : 'Free'}</td></tr>`).join('')}</table>
      </details>
      ${fill}
    </div>`;
  }
  d.querySelector('.x').onclick = () => d.close();
  if (ext && items) $('fillBtn').onclick = () => fillCart(items);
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
  pick('group', 'group', p.get('group'));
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
  $('group').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === S.group));
  if (!CARDS.some(c => c.ct)) { $('storeGroup').hidden = true; $('sort').querySelector('[value=ctSave]').remove(); }
  const card = applyParams();
  staticText(); options(); render();
  if (card && byId.has(card)) details(card);
  loadHistory();  // warm the cache for the details chart
}
boot();
