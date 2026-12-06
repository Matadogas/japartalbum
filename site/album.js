// The album page. Shared helpers (money, owned, budgetOf, charts) are in common.js.
let M, CARDS, byId;
// sets: empty = every set. grades: grade of the cheapest copy. trend: any | low | fall | rise.
// group: 'set' = a section per set, 'all' = one grid of every card.
const GKEY = VINTAGE ? 'vintage-binder-group' : 'jp-art-album-group';
const KINDS = ['REG', 'EX', 'MEGA', 'V'];
const KIND_NAME = {REG: 'Regular', EX: 'ex', MEGA: 'Mega ex', V: 'V'};
// One type per card: "Mega Charizard X ex" counts as Mega.
function kindOf(name) {
  const n = name.replace(/\s*\(.*?\)\s*$/, '');
  if (/^Mega /.test(n)) return 'MEGA';
  if (/ (V|VMAX|VSTAR|V-UNION)$/.test(n)) return 'V';
  if (/ ex$/.test(n)) return 'EX';
  return 'REG';
}
// The vintage binder reads like a binder: oldest set first.
const S = {rarity:'ALL', era:'ALL', kinds: new Set(KINDS), show:'all', sets: new Set(), sort: VINTAGE ? 'albumOld' : 'album', basis:'buy', q:'',
           pmin: null, pmax: null, grades: new Set(['NM', 'LP']), trend: 'any',
           group: localStorage.getItem(GKEY) === 'all' ? 'all' : 'set', ctCheaper: false,
           starOnly: false, changes: false};
// 30-day price change: TCGplayer market, else PriceCharting (vintage ex, Gold Star, Crystal).
const chg = c => c.t30 ?? (c.pc ? c.pc.t30 : null);
const sk = c => 'v:' + c.id;   // priority list key (stars exist in the vintage binder only)
const price = (c, basis = S.basis) => priceOf(c, basis);
// CardTrader (c.ct) has the card price only. TCGplayer is compared with shipping.
const CTCOND = {'Near Mint': 'NM', 'Slightly Played': 'SP', 'Mint': 'Mint'};
// Card price against card price. Shipping is paid once per seller (TCGplayer)
// or once per box (CardTrader Zero), so it only makes sense for a whole basket:
// "Buy these" compares full baskets with shipping.
const ctSaving = c => c.ct && c.buy ? c.buy.price - c.ct.price : null;
const ctCheaper = c => ctSaving(c) > 0;
const budget = (cards, basis = S.basis) => budgetOf(cards, basis);
// Era from the TCGplayer set code: SV.. Scarlet & Violet, S1..S12a Sword & Shield,
// SM.. Sun & Moon, M1..M7 and MB.. Mega. Vintage cards carry their era (c.era).
// Vintage: the Platinum sets are their own era, apart from Diamond & Pearl.
const PT_SETS = new Set(['Platinum', 'Rising Rivals', 'Supreme Victors', 'Arceus']);
const vEra = c => (c.era === 'DP' && PT_SETS.has(c.set) ? 'PT' : c.era);
function eraKey(c) {
  if (VINTAGE) return vEra(c);
  const code = c.code;
  if (/^SV/i.test(code)) return 'SV';
  if (/^SM/i.test(code)) return 'SM';
  if (/^S(\d|-P)/i.test(code)) return 'SWSH';
  if (/^M(\d|B|C|G)/i.test(code)) return 'MEGA';
  return 'OLD';
}
function inScope(c) {
  if (S.rarity !== 'ALL' && c.rarity !== S.rarity) return false;
  if (S.era !== 'ALL' && eraKey(c) !== S.era) return false;
  if (S.kinds.size < KINDS.length && !S.kinds.has(kindOf(c.name))) return false;
  if (S.sets.size && !S.sets.has(c.set)) return false;
  if (S.q && !(c.name + ' ' + c.num + ' ' + c.set).toLowerCase().includes(S.q)) return false;
  if (S.pmin != null || S.pmax != null) {
    const p = price(c);
    if (p == null || (S.pmin != null && p < S.pmin) || (S.pmax != null && p > S.pmax)) return false;
  }
  if (S.grades.size < 2 && !(c.buy && S.grades.has(COND[c.buy.cond]))) return false;
  if (S.trend === 'low' && !c.newLow) return false;
  if (S.trend === 'fall' && !(chg(c) < 0)) return false;
  if (S.trend === 'rise' && !(chg(c) > 0)) return false;
  if (S.starOnly && !starred.has(sk(c))) return false;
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
  const cond = S.basis === 'buy' && c.buy ? COND[c.buy.cond] || c.buy.cond
    : S.basis === 'buy' && p != null ? (c.rarity === 'WCD' ? 'Sealed guide' : 'PSA 6 guide') : '';
  const t = chg(c), move = S.changes && t != null && Math.abs(t) >= BIG_MOVE ? (t < 0 ? ' mv-down' : ' mv-up') : '';
  return `<article class="tile r-${c.rarity}${own ? ' own' : ''}${move}" data-id="${c.id}">
    ${VINTAGE ? starBtn(sk(c), c.name + ' ' + c.num) : ''}
    ${S.changes ? `<div class="mvchip num">${t != null ? pctHtml(t, ' 30d') : '<span class="tr">No trend</span>'}</div>` : ''}
    <button class="pocket" aria-pressed="${own}" aria-label="${own ? 'Owned' : 'Missing'}: ${esc(c.name)} ${esc(c.num)}. Click to change.">
      <img loading="lazy" decoding="async" src="${pic(c, 200)}" srcset="${pic(c, 200)} 1x, ${pic(c, 400)} 2x" alt="">
      <span class="check">✓</span><span class="hint">${own ? 'Owned' : 'Mark owned'}</span>
    </button>
    <div class="meta">
      <div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
      <div class="sub"><span class="rb">${RSHORT[c.rarity] || c.rarity}</span><span class="num">${esc(c.num)}</span></div>
      <div class="px num">${p != null ? `<b>${money(p)}</b>` : `<b class="flag">${noPrice(c)}</b>`}<span class="cond">${cond}</span>${c.skipped ? '<span class="cond flag" title="Cheaper listings far below market were skipped">*</span>' : ''}</div>
      ${c.ct ? `<div class="ctl num${ctCheaper(c) ? ' win' : ''}">CardTrader ${money(c.ct.price)}${ctCheaper(c) ? '<span class="tag">Cheaper</span>' : ''}</div>` : ''}
      ${c.pc && c.pc.u != null ? `<div class="mk num">PriceCharting ${money(c.pc.u)}</div>` : ''}
      <div class="mk num">${alt}${t != null ? ' · ' + pctHtml(t, ' 30d') : ''}</div>
      ${c.newLow ? '<div class="nl">New low</div>' : ''}
      <div class="acts"><button data-act="info">Details</button><a href="${c.url}" target="_blank" rel="noopener">Buy</a></div>
    </div>
  </article>`;
}

// Why a card has no price: nothing for sale, only far-off asking prices, or an old
// World Championship Deck that TCGplayer sells only as single cards.
const RSHORT = {STAR: 'Gold Star', CRYSTAL: 'Crystal', WCD: 'Worlds', EX: 'ex', LVX: 'LV.X'};
function noPrice(c) {
  if (c.over) return 'No fair copy';
  if (c.id < 0) return 'Singles only';
  return 'No listings';
}

function sorted(list) {
  const pv = c => price(c) ?? -1;
  switch (S.sort) {
    case 'priceDesc': return list.sort((a, b) => pv(b) - pv(a));
    case 'priceAsc': return list.sort((a, b) => pv(a) - pv(b));
    case 'name': return list.sort((a, b) => a.name.localeCompare(b.name) || numKey(a) - numKey(b));
    case 'drop': return list.sort((a, b) => (chg(a) ?? 999) - (chg(b) ?? 999));
    case 'rise': return list.sort((a, b) => (chg(b) ?? -999) - (chg(a) ?? -999));
    case 'move': return list.sort((a, b) => Math.abs(chg(b) ?? 0) - Math.abs(chg(a) ?? 0));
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
          <span>${have === all.length ? 'Complete' : left.sub ? money0(left.sub) + ' left' : 'No prices'}</span>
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
  const filtered = S.sets.size || S.q || S.pmin != null || S.pmax != null || S.grades.size < 2 || S.trend !== 'any' || S.ctCheaper || S.era !== 'ALL' || S.kinds.size < KINDS.length || S.starOnly;
  const PLURAL = {UR: 'Gold Ultra Rares', SA: 'Alt arts', EX: 'Pokémon-ex', STAR: 'Gold Stars',
                  LVX: 'LV.X cards', CRYSTAL: 'Crystal cards', WCD: 'World Championship Decks'};
  const label = filtered ? 'Filtered cards' : S.rarity === 'ALL' ? 'All cards' : PLURAL[S.rarity] || RNAME[S.rarity] + 's';
  chips();
  $('scopeK').textContent = label;
  $('sOwned').textContent = `${have.length} / ${scope.length}`;
  $('sProg').style.width = (scope.length ? 100 * have.length / scope.length : 0) + '%';
  $('sBudget').textContent = money0(b.total);
  const guided = miss.filter(c => !c.buy && guideOf(c) != null).length;
  $('sBudgetSub').textContent = `${money0(b.sub)} cards + ${money0(b.ship)} shipping · ${b.sellers} sellers`
    + (guided ? ` · ${guided} at the ${WCD ? 'sealed' : 'PSA 6'} guide` : '') + (b.nop ? ` · ${b.nop} unpriced` : '');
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
    + rows.map(r => row(...r)).join('') + row(VINTAGE ? 'All' : 'Both', CARDS, 'grand')
    + (owned.size ? row('Still to buy', miss, 'mine') : '');
}

function staticText() {
  const T = M.totals;
  const when = new Date(M.fetched);
  const stamp = isNaN(when) ? M.fetched : when.toLocaleString('en-US', {month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short'});
  const VPL = {EX: 'Pokémon-ex', STAR: 'Gold Stars', LVX: 'LV.X', CRYSTAL: 'Crystal', WCD: 'World Championship Decks'};
  const counts = M.rarities.map(r => `${r.cards} ${VINTAGE ? VPL[r.code] || r.name : r.code}`).join(', ');
  $('lede').textContent = WCD
    ? `${T.ALL.cards} World Championship Decks, 2004 to 2025. Prices are the cheapest sealed deck on TCGplayer, or the PriceCharting sealed guide, updated ${stamp}. Click a deck to mark it owned.`
    : VINTAGE
    ? `${T.ALL.cards} English cards and decks from TCGplayer (${counts}). Prices are the cheapest English Near Mint or Lightly Played copy, or a sealed deck, updated ${stamp}. Click a card to mark it owned.`
    : `${T.ALL.cards} Japanese art cards from TCGplayer (${counts}). Pokémon only. Prices are the cheapest Japanese Near Mint or Lightly Played copy, updated ${stamp}. Click a card to mark it owned.`;
  $('ship').innerHTML = `<h3>Is shipping combined?</h3>
    <p><b>Yes, per seller.</b> Each seller charges one flat fee per order, however many cards you buy from them (<a href="https://help.tcgplayer.com/hc/en-us/articles/201996807-How-is-shipping-applied-to-marketplace-orders" target="_blank" rel="noopener">TCGplayer help</a>).</p>
    <p><b>Not across sellers.</b> The cheapest copies come from <b>${T.ALL.sellers} sellers</b>, so you pay up to ${T.ALL.sellers} fees: about <b>${money(T.ALL.ship_combined)}</b>. With no combining at all it would be ${money(T.ALL.ship_separate)}.</p>
    <p>TCGplayer Direct packs many sellers into one box and ships free over $50 (<a href="https://help.tcgplayer.com/hc/en-us/articles/201996857-Buying-from-TCGplayer-Direct" target="_blank" rel="noopener">help</a>). None of the cheapest copies here are Direct listings.</p>
    <p>Sales tax is not included.</p>`;
  const skipped = CARDS.filter(c => c.skipped).length, nop = CARDS.filter(c => priceOf(c, 'buy') == null).length;
  if (WCD) {
    $('notes').innerHTML = [
      'One entry per deck, 2004 to 2025. None were made for 2020 and 2021.',
      'Price: the cheapest sealed deck on TCGplayer. Decks with no listing use the PriceCharting sealed guide when it has one.',
      'Decks TCGplayer sells only as single cards show the deck\'s most valuable card. Use eBay in the details.',
      'Owned decks and stars are shared with the Vintage binder and the Goals page.'
    ].map(t => `<li>${esc(t)}</li>`).join('');
    return;
  }
  if (VINTAGE) {
    const over = CARDS.filter(c => c.over).length, singles = CARDS.filter(c => c.id < 0).length;
    $('notes').innerHTML = [
      'English cards only. Pokémon-ex from the EX sets, POP Series and Nintendo promos (2003 to 2007), Gold Stars, LV.X from the Diamond & Pearl and Platinum sets and promos, and the 9 Crystal cards from Aquapolis and Skyridge.',
      'World Championship Decks have their own page: Worlds.',
      'No copy for sale: the price is the PriceCharting PSA 6 (Grade 6) guide, marked "PSA 6 guide". It counts in the budget with no shipping.',
      'TCGplayer has no "Excellent" grade. Near Mint and Lightly Played count here. Lightly Played is about the same as Excellent.',
      `On cards worth $10 or more, listings under 40% of market price look like mistakes and are skipped (${skipped} ${skipped === 1 ? 'card' : 'cards'}, marked *).`,
      over ? `${over} cards have only asking prices over 3 times market price. Those copies are left out; the card uses the PSA 6 guide instead.` : '',
      'Price trend: PriceCharting Ungraded, PSA 6 and PSA 5. PSA 6 and PSA 5 come from recent graded sales (any grader), one point a month. TCGplayer prices are under the chart.',
      nop ? `${nop} cards have no copy for sale and no PriceCharting price, and are not in the budget. Market value left still counts their market price.` : '',
      M.ct ? `CardTrader: English copies only, Near Mint or Slightly Played, ungraded. Decks are not compared. Updated ${stampText(M.ct.fetched)}.` : '',
      'The cheapest price uses one copy per card from the cheapest seller. Buying more from the same sellers can cut shipping.',
      'Your binder is saved in this browser, apart from the Japanese album. Use Export to keep a backup.'
    ].filter(Boolean).map(t => `<li>${esc(t)}</li>`).join('');
    return;
  }
  $('notes').innerHTML = [
    'TCGplayer has no "Excellent" grade. Near Mint and Lightly Played count here. Lightly Played is about the same as Excellent.',
    `${M.sar_trainers} Special Art Rare trainer cards are left out.`,
    `On cards worth $10 or more, listings under 40% of market price look like mistakes and are skipped (${skipped} ${skipped === 1 ? 'card' : 'cards'}, marked *).`,
    'Listings with seller photos are left out. Many are other prints, such as Chinese cards, filed under the Japanese card.',
    'No listing: the price is the PriceCharting PSA 6 (Grade 6) guide, marked "PSA 6 guide". It counts in the budget with no shipping.',
    'Price trend: PriceCharting Ungraded, PSA 6 and PSA 5. PSA 6 and PSA 5 come from recent graded sales (any grader), one point a month. TCGplayer prices are under the chart.',
    nop ? `${nop} card${nop === 1 ? ' has' : 's have'} no listing and no PriceCharting price, and ${nop === 1 ? 'is' : 'are'} not in the totals.` : '',
    M.ct ? `CardTrader: Japanese copies only, Near Mint or Slightly Played, ungraded. Updated ${stampText(M.ct.fetched)}.` : '',
    'The cheapest price uses one copy per card from the cheapest seller. Buying more from the same sellers can cut shipping.',
    'Your collection is saved in this browser. Use Export to keep a backup.'
  ].filter(Boolean).map(t => `<li>${esc(t)}</li>`).join('');
}

const VERA = {ECARD: 'e-Card', EX: 'EX era', DP: 'Diamond & Pearl', PT: 'Platinum', WCD: 'World Championships'};
const ERAS = VINTAGE ? Object.values(VERA) : ['Mega', 'Scarlet & Violet', 'Sword & Shield', 'Sun & Moon'];
const eraOfCard = c => (VINTAGE ? VERA[vEra(c)] : eraOf(c.code));
function eraOf(code) {
  if (/^SM/i.test(code)) return 'Sun & Moon';
  if (/^SV/i.test(code)) return 'Scarlet & Violet';
  if (/^S(\d|-P)/i.test(code)) return 'Sword & Shield';
  return 'Mega';
}
// The set list in the Filters panel, grouped by era, newest first.
function options() {
  const sets = [...new Set(CARDS.map(c => c.set))].sort((a, b) => VINTAGE ? byDate(a).localeCompare(byDate(b)) : byDate(b).localeCompare(byDate(a)));
  const first = new Map(); CARDS.forEach(c => { if (!first.has(c.set)) first.set(c.set, c); });
  const count = new Map(); CARDS.forEach(c => count.set(c.set, (count.get(c.set) || 0) + 1));
  $('setList').innerHTML = ERAS.map(era => {
    const mine = sets.filter(s => eraOfCard(first.get(s)) === era);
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
  if (S.kinds.size < KINDS.length) {
    const off = KINDS.filter(k => !S.kinds.has(k)), on = KINDS.filter(k => S.kinds.has(k));
    out.push(['kinds', on.length <= off.length ? (on.length ? on.map(k => KIND_NAME[k]).join(' + ') + ' only' : 'No card type') : 'No ' + off.map(k => KIND_NAME[k]).join(', ')]);
  }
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
  if (k === 'kinds' || k === 'all') { S.kinds = new Set(KINDS); document.querySelectorAll('input.kind').forEach(x => { x.checked = true; }); }
  if (k === 'trend' || k === 'all') setSeg('trendSeg', 'any');
  if (k === 'q' || k === 'all') { S.q = ''; $('q').value = ''; }
  if (k === 'store' || k === 'all') { S.ctCheaper = false; if ($('ctCheap')) $('ctCheap').checked = false; }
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
document.querySelectorAll('input.kind').forEach(x => x.addEventListener('change', () => {
  S.kinds = new Set([...document.querySelectorAll('input.kind')].filter(y => y.checked).map(y => y.value)); render();
}));
['gNM', 'gLP'].forEach(id => $(id).addEventListener('change', () => {
  S.grades = new Set([...($('gNM').checked ? ['NM'] : []), ...($('gLP').checked ? ['LP'] : [])]); render();
}));
if ($('ctCheap')) $('ctCheap').addEventListener('change', e => { S.ctCheaper = e.target.checked; render(); });
$('trendSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setSeg('trendSeg', b.dataset.v); render(); } });
$('setList').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set) t.checked ? S.sets.add(t.dataset.set) : S.sets.delete(t.dataset.set);
  if (t.dataset.era) CARDS.filter(c => eraOfCard(c) === t.dataset.era).forEach(c => t.checked ? S.sets.add(c.set) : S.sets.delete(c.set));
  options(); render();
});
$('setsAll').onclick = () => { S.sets.clear(); options(); render(); };
$('setsNone').onclick = () => { S.sets = new Set(['(none)']); options(); render(); };
document.addEventListener('click', e => { const f = $('filters'); if (f.open && !f.contains(e.target)) f.open = false; });

function seg(id, key, after) {
  if (!$(id)) return;  // a control this page does not have
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S[key] = b.dataset.v;
    $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    if (after) after();
    render();
  });
}
seg('rarity', 'rarity'); seg('era', 'era'); seg('show', 'show'); seg('basis', 'basis');
// "Starred" shows only the priority list; "Price changes" colours 10%+ moves and shows each 30-day change.
[['starOnly', 'starOnly'], ['changes', 'changes']].forEach(([id, key]) => {
  const b = $(id); if (!b) return;
  b.onclick = () => { S[key] = !S[key]; b.setAttribute('aria-pressed', S[key]); render(); };
});
seg('group', 'group', () => localStorage.setItem(GKEY, S.group));
$('sort').onchange = e => { S.sort = e.target.value; render(); };
let qt; $('q').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); render(); }, 150); };

function toggle(id) {
  owned.has(id) ? owned.delete(id) : owned.add(id); save();
  if (S.show !== 'all' || S.group === 'set') render();
  else { const el = document.querySelector(`.tile[data-id="${id}"]`); if (el) el.outerHTML = tile(byId.get(id)); summary(); }
}
$('album').addEventListener('click', e => {
  const st = e.target.closest('[data-star]');
  if (st) {
    toggleStar(st.dataset.star);
    if (S.starOnly) render(); else { const c = byId.get(+st.closest('.tile').dataset.id); st.outerHTML = starBtn(sk(c), c.name + ' ' + c.num); summary(); }
    return;
  }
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

// eBay search: ungraded Japanese auctions (English in the vintage binder), ending soonest first.
// The query is the card name and number, without variant text like "(Jumbo)".
// World Championship Decks search by year and player, with no card filters.
// auctions = false: every listing (Buy It Now too), lowest price plus shipping first.
function ebayUrl(c, auctions = true) {
  const base = 'https://www.ebay.com/sch/i.html?_sacat=0&_from=R40' + (auctions ? '&LH_Auction=1&_sop=1' : '&_sop=15') + '&_nkw=';
  if (c.ebay) return base + encodeURIComponent(c.ebay);
  const q = `${c.name.replace(/\s*\([^)]*\)/g, '')} ${c.num}`.replace(/\s+/g, ' ').trim();
  return base + encodeURIComponent(q) + `&Graded=No&Language=${VINTAGE ? 'English' : 'Japanese'}`;
}
// TCGplayer's cheapest copy next to CardTrader's, for the details dialog.
function compare(c) {
  if (!c.ct) return '';
  const b = c.buy, t = c.ct, win = ctCheaper(c);
  const tcg = b ? `<tr${b && !win ? ' class="win"' : ''}><td><b>TCGplayer</b><div class="sm2">${COND[b.cond] || esc(b.cond)} · ${esc(b.seller)}</div></td>
      <td>${money(b.price)}<div class="sm2">${b.ship ? '+ ' + money(b.ship) + ' ship per seller' : 'Free shipping'}</div></td></tr>`
    : '<tr><td><b>TCGplayer</b><div class="sm2">No listings</div></td><td>—</td></tr>';
  const ct = `<tr${win ? ' class="win"' : ''}><td><b>CardTrader</b><div class="sm2">${CTCOND[t.cond] || esc(t.cond)} · ${esc(t.seller)}${t.country ? ', ' + esc(t.country) : ''}${t.zero ? ' <span class="tag">Zero</span>' : ''} · ${t.n} offer${t.n === 1 ? '' : 's'}</div></td>
      <td>${money(t.price)}<div class="sm2">${t.zero ? '+ one box for all CT cards' : '+ ship per seller'}</div></td></tr>`;
  // CardTrader's card page lists every language, graded copies too, so name the copies to look for.
  const lang = VINTAGE ? 'EN' : 'JP';
  const top = (t.top || [[t.seller, t.country, t.cond, t.price, t.zero]]).map(([s, co, cd, p, z]) =>
    `<tr><td>${esc(s)}${co ? ', ' + esc(co) : ''}${z ? ' <span class="tag">Zero</span>' : ''}</td><td>${CTCOND[cd] || esc(cd)}</td><td>${money(p)}</td></tr>`).join('');
  return `<h3 style="font-size:14px;margin:16px 0 4px">Compare stores</h3>
    <table class="num cmp">${tcg}${ct}</table>
    <p class="sm2">Card prices only. Shipping is shared across a basket, so Buy these compares totals with shipping.</p>
    <h3 style="font-size:14px;margin:12px 0 4px">CardTrader copies (${VINTAGE ? 'English' : 'Japanese'}, ungraded)</h3>
    <table class="num"><tr><th>Seller</th><th>Grade</th><th>Price</th></tr>${top}</table>
    <p class="sm2">CardTrader shows every language first. Under Language, tick <b>${lang}</b> to see these copies.</p>`;
}
function details(id) {
  const c = byId.get(id), own = owned.has(id), d = $('dlg');
  const rows = c.listings.map(l => `<tr${c.buy && l.sellerKey === c.buy.sellerKey && l.price === c.buy.price ? ' style="color:var(--ok)"' : ''}><td>${esc(l.seller)}</td><td>${COND[l.cond] || esc(l.cond)}</td><td>${money(l.price)}</td><td>${l.ship ? money(l.ship) : 'Free'}</td></tr>`).join('');
  d.innerHTML = `<div class="dlg" style="position:relative"><button class="x" aria-label="Close">×</button>
    <img src="${pic(c, 400)}" alt="${esc(c.name)}">
    <div><h3>${esc(c.name)}</h3><div class="sm">${esc(c.num)} · ${esc(c.set)} · ${RNAME[c.rarity] || c.rarity}</div>
      <table class="num"><tr><td>Market price</td><td>${c.market != null ? money(c.market) : '—'}</td></tr>
      <tr><td>${c.rarity === 'WCD' ? 'Cheapest sealed' : 'Cheapest NM/LP'}</td><td>${c.buy ? money(c.buy.price) : '—'}</td></tr></table>
      ${c.over ? `<p class="sm flag">The cheapest copy for sale asks ${money(c.over)}, over 3 times market price. It is left out of the budget.</p>` : ''}
      ${c.id < 0 ? `<p class="sm">TCGplayer sells this deck only as single cards (${c.singles || 'some'} listed). The picture is its most valuable card.</p>` : ''}
      ${c.pc ? `<h3 style="font-size:14px;margin:16px 0 4px">PriceCharting guide</h3>
      <table class="num"><tr><td>${c.rarity === 'WCD' ? 'Sealed' : 'Ungraded'}</td><td>${c.pc.u != null ? money(c.pc.u) : '—'}</td></tr>
      ${c.rarity === 'WCD' ? '' : `<tr><td>PSA 5</td><td>${c.pc.g5 != null ? money(c.pc.g5) : '—'}</td></tr>
      <tr><td>PSA 6</td><td>${c.pc.g6 != null ? money(c.pc.g6) : '—'}</td></tr>
      <tr><td>PSA 10</td><td>${c.pc.p10 != null ? money(c.pc.p10) : '—'}</td></tr>`}</table>` : ''}
      ${compare(c)}
      <h3 style="font-size:14px;margin:16px 0 4px">Cheapest listings</h3>
      <table class="num"><tr><th>Seller</th><th>Grade</th><th>Price</th><th>Ship</th></tr>${rows || '<tr><td colspan="4">None</td></tr>'}</table>
      ${c.skipped ? '<p class="sm flag">Listings far below market price were skipped.</p>' : ''}
      <div class="row"><button class="primary" data-own>${own ? 'Mark missing' : 'Mark owned'}</button><a href="${c.url}" target="_blank" rel="noopener">Open on TCGplayer</a>${c.ct ? `<a href="${esc(c.ct.url)}" target="_blank" rel="noopener">Open on CardTrader</a>` : ''}<a href="${esc(ebayUrl(c))}" target="_blank" rel="noopener">eBay auctions</a><a href="${esc(ebayUrl(c, false))}" target="_blank" rel="noopener">eBay listings</a>${c.pc ? `<a href="${esc(c.pc.url)}" target="_blank" rel="noopener">PriceCharting</a>` : ''}</div>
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
      ${c.pc ? '<div id="pcChart"><div class="sm">Loading chart…</div></div><details class="tcgh"><summary>TCGplayer market and cheapest copy</summary><div id="dlgChart"></div></details>'
        : '<div id="dlgChart"><div class="sm">Loading chart…</div></div>'}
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
    el.innerHTML = chart || '<div class="sm">No TCGplayer price history yet.</div>';
  });
  if (c.pc) loadPcHistory().then(h => {
    const el = d.querySelector('#pcChart'); if (!el) return;
    el.innerHTML = pcChart(h, c.pc.k) || '<div class="sm">No PriceCharting history yet.</div>';
  });
}
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

$('exp').onclick = () => {
  const blob = new Blob([JSON.stringify({owned: [...owned], saved: new Date().toISOString()}, null, 1)], {type: 'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = VINTAGE ? 'vintage-binder.json' : 'art-rare-album.json'; a.click();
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

// ---- TCGplayer vs CardTrader Zero, whole basket -----------------------------
// CardTrader Zero collects every seller's cards in its hub in Italy and ships
// them to you in one package. US rates (cheapest service per size) from
// https://www.cardtrader.com/en-US/shipping_methods/zero, read 2026-12-06:
// [most cards, price, highest content value or 0 for no limit]
const CTZ_US = [[12, 3.23, 27], [94, 13.42, 0], [194, 17.09, 0], [644, 25.63, 0], [1244, 32.95, 0],
                [1744, 36.61, 0], [2494, 57.36, 0], [3494, 70.79, 0], [4994, 114.73, 0]];
function ctZeroShip(n, value) {
  if (!n) return 0;
  for (const [max, fee, maxValue] of CTZ_US) if (n <= max && (!maxValue || value <= maxValue)) return fee;
  return CTZ_US[CTZ_US.length - 1][1] * Math.ceil(n / 4994);
}
const ctz = c => (c.ct && c.ct.z) || null;  // cheapest CardTrader Zero copy, card only

// side[i]: 'T' = buy on TCGplayer, 'C' = buy on CardTrader Zero.
function basketCost(items, side, pick) {
  let tc = 0, cc = 0, cn = 0; const fee = new Map();
  items.forEach((it, i) => {
    if (side[i] === 'C') { cn++; cc += ctz(it.c); return; }
    const o = pick[i]; tc += o.price;
    fee.set(o.sellerKey, Math.max(fee.get(o.sellerKey) || 0, o.ship));
  });
  let ts = 0; fee.forEach(v => { ts += v; });
  const cs = ctZeroShip(cn, cc);
  return {tcg: {n: items.length - cn, cards: tc, ship: ts, sellers: fee.size},
          ct: {n: cn, cards: cc, ship: cs}, total: tc + ts + cc + cs};
}
function retunePicks(items, side) {
  const idx = []; side.forEach((s, i) => { if (s === 'T') idx.push(i); });
  const r = optimizeBasket(idx.map(i => ({offers: items[i].opts.map(l => ({seller: l.sellerKey, price: l.price, ship: l.ship}))})));
  const pick = items.map(it => it.pick);
  idx.forEach((i, k) => { pick[i] = items[i].opts[r.pick[k]] || items[i].c.buy; });
  return pick;
}
// Local search over which store each card comes from. Exact totals each step.
function mixBasket(items, start) {
  let side = start.slice(), pick = retunePicks(items, side), best = basketCost(items, side, pick).total;
  const cheapestAlone = it => it.opts.reduce((a, b) => (b.price + b.ship < a.price + a.ship ? b : a), it.opts[0] || it.c.buy);
  for (let round = 0; round < 30; round++) {
    let improved = false;
    // move single cards across stores
    for (let i = 0; i < items.length; i++) {
      if (!ctz(items[i].c)) continue;
      const old = side[i], oldPick = pick[i];
      side[i] = old === 'C' ? 'T' : 'C';
      if (side[i] === 'T') {  // prefer a seller already in the basket
        const open = new Set(items.map((it, j) => side[j] === 'T' && j !== i ? pick[j].sellerKey : null));
        pick[i] = items[i].opts.filter(l => open.has(l.sellerKey)).sort((a, b) => a.price - b.price)[0] || cheapestAlone(items[i]);
      }
      const t = basketCost(items, side, pick).total;
      if (t < best - 0.004) { best = t; improved = true; } else { side[i] = old; pick[i] = oldPick; }
    }
    // move a whole TCGplayer seller to CardTrader Zero (saves that seller's fee)
    const bySeller = new Map();
    items.forEach((it, i) => { if (side[i] === 'T' && ctz(it.c)) { const k = pick[i].sellerKey; if (!bySeller.has(k)) bySeller.set(k, []); bySeller.get(k).push(i); } });
    for (const ix of bySeller.values()) {
      ix.forEach(i => { side[i] = 'C'; });
      const t = basketCost(items, side, pick).total;
      if (t < best - 0.004) { best = t; improved = true; } else ix.forEach(i => { side[i] = 'T'; });
    }
    const p2 = retunePicks(items, side), t2 = basketCost(items, side, p2).total;
    if (t2 < best - 0.004) { best = t2; pick = p2; improved = true; }
    if (!improved) break;
  }
  return {side, pick, cost: basketCost(items, side, pick)};
}
// The site has no CardTrader key, so the CardTrader cart is filled by a GitHub job
// (.github/workflows/ct-cart.yml) that reads this prefilled issue. It runs only for the owner.
// cards line: <CardTrader card id>:<CardTrader Zero copy id>, so the job adds that exact copy,
// or the cheapest one left if it has sold.
function ctCartUrl(cards, rid) {
  const ids = cards.map(c => {
    const m = ((c.ct && c.ct.url) || '').match(/cards\/(\d+)/);
    return m ? m[1] + (c.ct.zp ? ':' + c.ct.zp : '') : null;
  }).filter(Boolean);
  const body = `Fill my CardTrader cart from japartalbum (${ids.length} cards).\n\nrequest: ${rid}\nlang: ${VINTAGE ? 'en' : 'jp'}\nreplace: yes\ncards: ${ids.join(' ')}\n`;
  return 'https://github.com/Matadogas/japartalbum/issues/new?title=' + encodeURIComponent('Fill CardTrader cart') + '&body=' + encodeURIComponent(body);
}
// After GitHub opens: wait for the issue, then for the job's reply, and show it here.
// GitHub's public API allows 60 calls an hour without a sign-in; this uses about 25.
async function watchCtFill(rid, out) {
  const api = 'https://api.github.com/repos/Matadogas/japartalbum';
  const say = html => { out.innerHTML = html; };
  const get = async u => { const r = await fetch(u, {cache: 'no-store'}); if (!r.ok) throw new Error(r.status); return r.json(); };
  say('<p class="sm">On the GitHub tab, click <b>Create</b>. This box updates by itself.</p>');
  let issue = null;
  for (let i = 0; i < 30 && !issue; i++) {
    await new Promise(r => setTimeout(r, 8000));
    try { issue = (await get(api + '/issues?state=all&sort=created&direction=desc&per_page=10')).find(x => (x.body || '').includes(rid)); } catch (e) { /* try again */ }
  }
  if (!issue) { say('<p class="sm flag">No GitHub request seen after 4 minutes. Click <b>Fill my CardTrader cart</b> again, then <b>Create</b> on GitHub.</p>'); return; }
  say(`<p class="sm">Filling your CardTrader cart (<a href="${esc(issue.html_url)}" target="_blank" rel="noopener">request #${issue.number}</a>). This takes 1 to 4 minutes.</p>`);
  for (let i = 0; i < 24; i++) {
    await new Promise(r => setTimeout(r, 15000));
    let cs = [];
    try { cs = await get(issue.comments_url); } catch (e) { continue; }
    const done = cs.find(c => /Added \d+ of \d+|not filled/.test(c.body || ''));
    if (done) {
      const m = (done.body || '').match(/Added (\d+) of (\d+)/), t = (done.body || '').match(/Cart total before shipping: ([^.\n]+)/);
      say(m ? `<p class="sm"><b>Done.</b> ${m[1]} of ${m[2]} cards are in your CardTrader cart${t ? ', ' + esc(t[1]) + ' before shipping' : ''}.</p>
        <div class="row"><a class="primary" href="https://www.cardtrader.com/en/cart/edit" target="_blank" rel="noopener">Check out on CardTrader</a>
        <a href="${esc(issue.html_url)}" target="_blank" rel="noopener">What was added</a></div>`
        : `<p class="sm flag">The cart was not filled. <a href="${esc(issue.html_url)}" target="_blank" rel="noopener">GitHub says why</a>.</p>`);
      return;
    }
  }
  say(`<p class="sm flag">Still running after 6 minutes. <a href="${esc(issue.html_url)}" target="_blank" rel="noopener">Check the request on GitHub</a>.</p>`);
}
function comparePlans(items) {
  const allT = items.map(() => 'T');
  const tcgOnly = {side: allT, pick: items.map(it => it.pick), cost: basketCost(items, allT, items.map(it => it.pick))};
  const ctSide = items.map(it => (ctz(it.c) ? 'C' : 'T'));
  const ctPick = retunePicks(items, ctSide);
  const ctMost = {side: ctSide, pick: ctPick, cost: basketCost(items, ctSide, ctPick)};
  const cheaperAlone = items.map(it => (ctz(it.c) && ctz(it.c) < it.pick.price + it.pick.ship ? 'C' : 'T'));
  const mixes = [mixBasket(items, allT), mixBasket(items, ctSide), mixBasket(items, cheaperAlone)];
  const mix = mixes.reduce((a, b) => (b.cost.total < a.cost.total ? b : a));
  return {tcgOnly, ctMost, mix};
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
  return {optimize, replace, lang: VINTAGE ? 'English' : 'Japanese', cards: items.map(it => ({
    id: it.c.id, n: `${it.c.name} ${it.c.num}`, m: it.c.market ?? 0, s: it.c.rarity === 'WCD',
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
let CT_RID = '';
function buyDialog() {
  CT_RID = 'jpa-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const cards = CARDS.filter(c => inScope(c) && !owned.has(c.id));
  const priced = cards.filter(c => c.buy);
  const ctOnly = cards.filter(c => !c.buy && ctz(c));  // no TCGplayer copy, but CardTrader has one
  const d = $('buyDlg');
  const ext = document.documentElement.dataset.jpaExt;
  let fillItems = null, ctCards = [];
  if (!priced.length) {
    d.innerHTML = `<div class="bd"><button class="x" aria-label="Close">×</button><h3>Nothing to buy</h3><p class="sm">No missing cards with a price in this view.</p></div>`;
  } else {
    const cheap = planCost(priced.map(c => ({pick: c.buy})));
    const items = bestPlan(priced);
    const best = planCost(items);
    // Whole-basket comparison with CardTrader Zero, when the data has it.
    const P = priced.some(c => ctz(c)) ? comparePlans(items) : null;
    fillItems = P ? items.map((it, i) => ({...it, pick: P.mix.pick[i]})).filter((it, i) => P.mix.side[i] === 'T') : items;
    ctCards = P ? items.filter((it, i) => P.mix.side[i] === 'C').map(it => it.c) : [];
    const fillCost = planCost(fillItems);
    const by = new Map();
    fillItems.forEach(it => { const k = it.pick.sellerKey; if (!by.has(k)) by.set(k, {name: it.pick.seller, n: 0, sum: 0, ship: 0}); const s = by.get(k); s.n++; s.sum += it.pick.price; s.ship = Math.max(s.ship, it.pick.ship); });
    const sellers = [...by.values()].sort((a, b) => b.n - a.n || b.sum - a.sum);
    const row = (label, p, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${money(p.cards)}</td><td>${money(p.ship)}</td><td>${p.sellers}</td><td><b>${money(p.total)}</b></td></tr>`;
    const part = (x, what) => (x.n ? `${money(x.cards + x.ship)}<span class="pn"> ${x.n} cards · ${what}</span>` : '—');
    const srow = (label, p, cls = '') => `<tr class="${cls}"><td>${label}</td><td>${part(p.cost.tcg, p.cost.tcg.sellers + ' sellers')}</td>
      <td>${part(p.cost.ct, '1 box')}</td><td><b>${money(p.cost.total)}</b></td></tr>`;
    const storeHtml = P ? (() => {
      const save = P.tcgOnly.cost.total - P.mix.cost.total, ct = P.mix.cost.ct;
      return `<table class="num cmp"><tr><th>Plan</th><th>TCGplayer</th><th>CardTrader Zero</th><th>Total</th></tr>
          ${srow('TCGplayer only', P.tcgOnly)}${srow('CardTrader first', P.ctMost)}${srow('Best mix', P.mix, 'best')}</table>
        ${ctOnly.length ? `<p class="sm">Not on TCGplayer now: ${ctOnly.length} card${ctOnly.length === 1 ? '' : 's'}, ${money(ctOnly.reduce((s, c) => s + ctz(c), 0))} on CardTrader (${ctOnly.slice(0, 3).map(c => esc(c.name + ' ' + c.num)).join(', ')}${ctOnly.length > 3 ? '…' : ''}). Not in the totals.</p>` : ''}
        <p class="sm">${save > 0.5 ? `Best mix saves ${money(save)} over TCGplayer only.` : 'TCGplayer only is the cheapest.'}
          Totals include shipping. CardTrader Zero ships all its cards in one box from Italy${ct.n ? `: ${money(ct.ship)} for ${ct.n} cards` : ''}.
          US import fees may apply and are not included.</p>
        ${ct.n ? `<details><summary>Cards for CardTrader (${ct.n}, ${money(ct.cards)})</summary>
          <table class="num">${ctCards.map(c => `<tr><td>${esc(c.name)} ${esc(c.num)}</td><td>${esc(c.set.replace(/:.*/, ''))}</td><td>${money(ctz(c))}</td><td><a href="${c.ct.url}" target="_blank" rel="noopener">Open</a></td></tr>`).join('')}</table>
          <div class="row"><button type="button" id="ctCopy">Copy list</button></div></details>
        <h4>Fill your CardTrader cart (${ct.n} cards)</h4>
        <ol class="steps">
          <li>Click <b>Fill my CardTrader cart</b>. A GitHub tab opens with the card list.</li>
          <li>On GitHub, click <b>Create</b>. Then come back here.</li>
          <li>When this box says <b>Done</b>, click <b>Check out on CardTrader</b>.</li>
        </ol>
        <div class="row"><a class="primary" id="ctFill" href="${esc(ctCartUrl(ctCards, CT_RID))}" target="_blank" rel="noopener">Fill my CardTrader cart</a></div>
        <div id="ctFillOut" class="fillout" aria-live="polite"></div>
        <p class="sm">It empties your CardTrader cart first. A copy that sold since this morning is swapped for the cheapest CardTrader Zero copy left.</p>` : ''}`;
    })() : `<table class="num"><tr><th>Plan</th><th>Cards</th><th>Shipping</th><th>Sellers</th><th>Total</th></tr>
        ${row('Cheapest copies', cheap)}${row('Lowest total', best, 'best')}</table>
      <p class="sm">Shipping is one fee per seller. Sales tax not included.</p>`;
    const n = fillItems.length;
    const bookmark = `<ol class="steps">
        <li>Once: drag <a class="bm" href="${BOOKMARKLET}" title="Drag me to your bookmarks bar">Fill TCGplayer cart</a> to your bookmarks bar.</li>
        <li>Click <b>Open TCGplayer cart</b>.</li>
        <li>On that page, click the <b>Fill TCGplayer cart</b> bookmark. The link alone adds nothing.</li>
        <li>If your cart already has cards, click <b>OK</b> to replace them.</li>
        <li>Check out on TCGplayer.</li>
      </ol>
      <p class="sm">The TCGplayer total can differ a little. Prices move, and some sellers ship free over a set amount. If a copy has sold, the bookmark adds the next cheapest one.</p>
      <div class="row"><a class="primary" href="${n ? cartUrl(fillItems, fillCost.total) : '#'}" target="_blank" rel="noopener">Open TCGplayer cart</a></div>`;
    const fill = !n ? '' : ext ? `<h4>Fill your TCGplayer cart (${n} cards)</h4>
      <label class="ck"><input type="checkbox" id="fOpt" checked> Find the cheapest sellers with live prices</label>
      <label class="ck"><input type="checkbox" id="fRep" checked> Replace what is in my cart</label>
      <div class="row"><button class="primary" id="fillBtn" type="button">Fill my TCGplayer cart</button></div>
      <div id="fillOut" class="fillout" aria-live="polite"></div>`
      : `<h4>Fill your TCGplayer cart (${n} cards)</h4>
      <p class="sm">One-time setup: add the japartalbum cart extension to Chrome.</p>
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
      ${storeHtml}
      ${n ? `<details><summary>TCGplayer sellers (${sellers.length}, ${money(fillCost.total)})</summary>
        <table class="num">${sellers.map(s => `<tr><td>${esc(s.name)}</td><td>${s.n} card${s.n === 1 ? '' : 's'}</td><td>${money(s.sum)}</td><td>${s.ship ? money(s.ship) : 'Free'}</td></tr>`).join('')}</table>
      </details>` : ''}
      ${fill}
    </div>`;
  }
  d.querySelector('.x').onclick = () => d.close();
  if (ext && fillItems && fillItems.length) $('fillBtn').onclick = () => fillCart(fillItems);
  const cf = d.querySelector('#ctFill');
  if (cf) cf.addEventListener('click', () => { cf.textContent = 'GitHub opened: click Create there'; watchCtFill(CT_RID, $('ctFillOut')); }, {once: true});
  const cp = d.querySelector('#ctCopy');
  if (cp) cp.onclick = async () => {
    const text = ctCards.map(c => `1 ${c.name} ${c.num} ${c.set.replace(/^[^:]*:\s*/, '')}`).join('\n');
    try { await navigator.clipboard.writeText(text); cp.textContent = 'Copied'; } catch { cp.textContent = 'Copy failed'; }
  };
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
  pick('era', 'era', p.get('era'));
  if (p.get('type')) {  // ?type=ex,v or ?type=-mega
    const v = p.get('type').toUpperCase().split(',').map(s => s.trim()).filter(Boolean);
    S.kinds = v[0] && v[0].startsWith('-') ? new Set(KINDS.filter(k => !v.includes('-' + k))) : new Set(v.filter(k => KINDS.includes(k)));
    document.querySelectorAll('input.kind').forEach(x => { x.checked = S.kinds.has(x.value); });
  }
  pick('show', 'show', p.get('show'));
  pick('group', 'group', p.get('group'));
  p.getAll('set').forEach(s => S.sets.add(s));
  if (p.get('max')) { S.pmax = +p.get('max'); $('pmax').value = S.pmax; }
  if (p.get('min')) { S.pmin = +p.get('min'); $('pmin').value = S.pmin; }
  if (p.get('trend')) setSeg('trendSeg', p.get('trend'));
  if (p.get('q')) { $('q').value = p.get('q'); S.q = p.get('q').trim().toLowerCase(); }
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
  if (!CARDS.some(c => c.ct)) { if ($('storeGroup')) $('storeGroup').hidden = true; $('sort').querySelector('[value=ctSave]').remove(); }
  const card = applyParams();
  staticText(); options(); render();
  if (card && byId.has(card)) details(card);
  loadHistory();  // warm the cache for the details chart
}
boot();
