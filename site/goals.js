// The collection goals pages. Shared helpers (money, stars, charts) are in common.js.
// Cards come from goals.json (the owner's Pokemon.xlsx, priced with PriceCharting and,
// for Italian cards, CardTrader). Ex, Gold Star and Crystal rows are the vintage binder's
// own cards, so owning or starring one shows on both pages.
let G, V, vById = new Map(), ITEMS = [], byKey = new Map();
let vOwned = readSet(OWN_KEYS.vintage), jOwned = readSet(OWN_KEYS.jp);
// group: 'set' = a section per collection, 'all' = one grid of every card in the tab.
const S = {tab: 'all', show: 'all', starOnly: false, changes: false, sort: 'list', q: '',
           group: localStorage.getItem('goals-group') === 'all' ? 'all' : 'set'};

// The owner's goals, in his words. theme = checklist theme; vintage = a vintage binder group;
// album = the Japanese album (not in All collections); status = a fixed status.
const GROUPS = [
  {tab: 'sets', name: 'Vintage complete sets', goals: [
    {name: 'Team Rocket', target: 'Italian, 1st Edition', theme: 'Team Rocket'},
    {name: 'Gym Heroes', target: 'English', theme: 'Gym Heroes'},
    {name: 'Gym Challenge', target: 'English', theme: 'Gym Challenge'},
    {name: 'Neo Genesis', target: 'Italian', theme: 'Neo Genesis'},
    {name: 'Neo Discovery', target: 'Italian', theme: 'Neo Discovery'},
    {name: 'Neo Revelation', target: 'Italian', theme: 'Neo Revelation'},
    {name: 'Neo Destiny', target: 'Italian', theme: 'Neo Destiny'}]},
  {tab: 'rare', name: 'Rare Pokémon collections', goals: [
    {name: 'Neo Shining Pokémon', target: 'Unlimited English set', status: 'Owned'},
    {name: 'Crystal Pokémon', target: 'All 9', theme: 'Crystal'},
    {name: 'Pokémon ex', target: 'All original EX-era Pokémon ex', theme: 'Original Pokémon ex'},
    {name: 'Gold Star Pokémon', target: 'All 27', theme: 'Gold Star'},
    {name: 'Japanese Alternate Arts', target: 'Curated collection, about $20,000 budget', album: true}]},
  {tab: 'promos', name: 'Japanese artwork and exclusive promos', goals: [
    {name: 'Munch Scream set', target: 'All 5 cards', theme: 'Munch Scream'},
    {name: 'Van Gogh Pikachu', target: 'Pikachu with Grey Felt Hat', theme: 'Van Gogh'},
    {name: 'Masaki promos', target: 'All 5 cards', theme: 'Masaki'},
    {name: 'Japan Post stamp promos', target: 'Pikachu and Cramorant', theme: 'Japan Post stamp promos'},
    {name: 'Japanese-style promos', target: 'Kingambit, Kingdra ex, Greninja ex', theme: 'Japanese-style promos'},
    {name: 'Mega Froslass ex', target: 'Alternate artwork', theme: 'Japanese alternate art'},
    {name: 'Japanese Alternate Arts', target: 'Ongoing curated collection', album: true}]},
  {tab: 'personal', name: 'Personal and historical collections', goals: [
    {name: 'Koffing', target: 'Complete card collection, excluding Pokémon Snap', theme: 'Koffing'},
    {name: 'Weezing', target: 'Complete card collection', theme: 'Weezing'},
    {name: 'Pokémon competitive history', target: 'Reconstruct and display historically significant decks', vintage: 'WCD'},
    {name: 'Pokémon Trading Figure Game', target: 'Preserve and assess grading for the two autographed Lucca Comics 2006 cards', status: '2 owned, grading to assess'}]},
  {tab: 'packs', name: 'Vintage sealed booster packs', goals: [
    {name: 'Vintage sealed booster packs', target: 'Every Base Set artwork, then one pack per expansion, English and Italian. Unlimited preferred.', sealed: true}]},
];
// Gold Star cards still to buy, with the owner's grade and language wishes (from his sheet).
const GOLD_TARGETS = ['Suicune', 'Charizard', 'Umbreon', 'Espeon'];
const LANG = {English: 'EN', Italian: 'IT', Japanese: 'JP'};

// ---- items ----------------------------------------------------------------------------------
const graded = r => /grade/i.test(r.edition || '');
function itemFromRow(r) {
  const vc = r.v != null ? vById.get(r.v) : null;
  const it = {kind: vc ? 'v' : 'g', key: vc ? 'v:' + vc.id : 'g:' + r.key, row: r, vc, theme: r.theme,
    name: r.name, set: r.set, num: r.num, lang: r.lang, edition: r.edition, pc: r.pc || (vc && vc.pc) || null, ct: r.ct || null};
  it.img = it.pc && it.pc.img ? it.pc.img : vc ? img(vc.img || vc.id, 200) : r.j ? img(r.j, 200) : '';
  it.change = it.pc && it.pc.t30 != null ? it.pc.t30 : vc ? (vc.t30 ?? null) : null;
  // the price the budget uses: a graded guide for grade wishes, CardTrader for Italian, else the guide
  const pc = it.pc || {};
  if (graded(r) && (pc.g5 != null || pc.g6 != null)) {
    const g = [pc.g5, pc.g6].filter(x => x != null);
    it.price = g.reduce((a, b) => a + b, 0) / g.length; it.priceLabel = 'Grade 5–6 guide';
  } else if (r.lang === 'Italian' && r.ct) { it.price = r.ct.price; it.priceLabel = 'CardTrader IT'; }
  else if (pc.u != null) { it.price = pc.u; it.priceLabel = r.lang === 'Italian' ? 'Guide (English)' : 'Guide'; }
  else if (vc && vc.buy) { it.price = vc.buy.price; it.priceLabel = 'TCGplayer'; }
  else if (pc.g6 != null) { it.price = pc.g6; it.priceLabel = 'PSA 6 guide'; }
  else { it.price = null; it.priceLabel = ''; }
  return it;
}
function itemFromSealed(s) {
  const it = {kind: 'g', key: 'g:' + s.key, row: s, sealed: true, theme: 'Sealed', name: s.expansion + ' booster pack',
    set: s.art && s.art !== 'Any' ? s.art + ' artwork' : 'Any artwork', num: '', lang: s.lang, edition: s.edition, pc: s.pc || null};
  it.img = it.pc && it.pc.img ? it.pc.img : '';
  it.change = it.pc ? it.pc.t30 : null;
  it.price = s.lang === 'English' && it.pc ? it.pc.u : null;
  it.priceLabel = it.price != null ? 'Guide' : '';
  return it;
}
function itemFromVintage(c) {  // a starred vintage card that is not on the goals sheet
  return {kind: 'v', key: 'v:' + c.id, vc: c, theme: 'Vintage binder', name: c.name, set: c.set, num: c.num, lang: 'English',
    edition: '', pc: c.pc || null, img: img(c.img || c.id, 200), change: c.t30 ?? (c.pc ? c.pc.t30 : null),
    price: c.pc && c.pc.u != null ? c.pc.u : c.buy ? c.buy.price : c.pc && c.pc.g6 != null ? c.pc.g6 : null,
    priceLabel: c.pc && c.pc.u != null ? (c.rarity === 'WCD' ? 'Sealed guide' : 'Guide') : c.buy ? 'TCGplayer' : 'PSA 6 guide'};
}
const isOwned = it => it.kind === 'v' ? vOwned.has(it.vc.id) : it.row && it.row.j != null ? jOwned.has(it.row.j) : owned.has(it.row.key);
function setOwned(it, on) {
  const [set, k, id] = it.kind === 'v' ? [vOwned, OWN_KEYS.vintage, it.vc.id] : it.row.j != null ? [jOwned, OWN_KEYS.jp, it.row.j] : [owned, KEY, it.row.key];
  on ? set.add(id) : set.delete(id);
  localStorage.setItem(k, JSON.stringify([...set]));
}
const langTag = it => [LANG[it.lang] || (it.lang ? it.lang : 'Any'), it.edition === '1st Edition' ? '1st' : graded(it.row || {}) ? it.edition.replace('Grade ', 'G') : ''].filter(Boolean).join(' ');

function visible(it) {
  if (S.starOnly && !starred.has(it.key)) return false;
  if (S.show === 'missing' && isOwned(it)) return false;
  if (S.show === 'owned' && !isOwned(it)) return false;
  if (S.q && !(it.name + ' ' + it.num + ' ' + it.set + ' ' + it.theme).toLowerCase().includes(S.q)) return false;
  return true;
}
function sorted(list) {
  const pv = it => it.price ?? -1;
  switch (S.sort) {
    case 'priceDesc': return list.slice().sort((a, b) => pv(b) - pv(a));
    case 'priceAsc': return list.slice().sort((a, b) => pv(a) - pv(b));
    case 'move': return list.slice().sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0));
    case 'drop': return list.slice().sort((a, b) => (a.change ?? 999) - (b.change ?? 999));
    case 'rise': return list.slice().sort((a, b) => (b.change ?? -999) - (a.change ?? -999));
    default: return list;
  }
}

// ---- tiles and sections ---------------------------------------------------------------------
function tile(it) {
  const own = isOwned(it), t = it.change;
  const move = S.changes && t != null && Math.abs(t) >= BIG_MOVE ? (t < 0 ? ' mv-down' : ' mv-up') : '';
  const pic = it.img ? `<img loading="lazy" decoding="async" src="${esc(it.img)}" alt="">` : `<span class="noimg">${esc(it.name)}<br>${esc(it.set)}</span>`;
  const second = it.lang === 'Italian' && it.ct && it.pc && it.pc.u != null ? `Guide (English) ${money(it.pc.u)}`
    : it.pc && it.pc.p10 != null && !graded(it.row || {}) ? `PSA 10 ${money(it.pc.p10)}` : it.vc && it.vc.buy ? `TCGplayer ${money(it.vc.buy.price)}` : '';
  return `<article class="tile${own ? ' own' : ''}${move}" data-k="${esc(it.key)}">
    ${starBtn(it.key, it.name + ' ' + it.num)}
    ${S.changes ? `<div class="mvchip num">${t != null ? pctHtml(t, ' 30d') : '<span class="tr">No trend</span>'}</div>` : ''}
    <button class="pocket" aria-pressed="${own}" aria-label="${own ? 'Owned' : 'Missing'}: ${esc(it.name)} ${esc(it.num)}. Click to change.">
      ${pic}<span class="check">✓</span><span class="hint">${own ? 'Owned' : 'Mark owned'}</span>
    </button>
    <div class="meta">
      <div class="nm" title="${esc(it.name)}">${esc(it.name)}</div>
      <div class="sub"><span class="lang">${esc(langTag(it))}</span><span class="num">${it.num ? '#' + esc(it.num.replace(/^Dex /, '')) : esc(it.set)}</span></div>
      <div class="px num">${it.price != null ? `<b>${money(it.price)}</b><span class="cond">${esc(it.priceLabel)}</span>` : '<b class="flag">No price</b>'}</div>
      ${second ? `<div class="mk num">${second}</div>` : ''}
      <div class="mk num">${esc(it.set)}${t != null ? ' · ' + pctHtml(t, ' 30d') : ''}</div>
      <div class="acts"><button data-act="info">Details</button><a href="${esc(ebayFor(it, false))}" target="_blank" rel="noopener">eBay</a></div>
    </div>
  </article>`;
}
const left = list => list.filter(it => !isOwned(it) && it.price != null).reduce((s, it) => s + it.price, 0);
function section(id, title, sub, list) {
  const shown = sorted(list.filter(visible));
  const have = list.filter(isOwned).length, pct = list.length ? Math.round(100 * have / list.length) : 0;
  const l = left(list), nop = list.filter(it => !isOwned(it) && it.price == null).length;
  return `<section class="set" id="${esc(id)}">
    <div class="sethead">
      <div><h2>${esc(title)}</h2><div class="sm">${esc(sub)}</div></div>
      <div class="right num"><span>${have}/${list.length}</span><span class="mini"><i style="width:${pct}%"></i></span>
      <span>${have === list.length ? 'Complete' : l ? money0(l) + ' left' + (nop ? ` · ${nop} unpriced` : '') : 'No prices'}</span>
      <button class="link" data-ownall="${esc(id)}">${have === list.length ? 'Clear' : 'Own all'}</button></div>
    </div>
    ${shown.length ? `<div class="grid">${shown.map(tile).join('')}</div>` : '<div class="empty">No cards match.</div>'}
  </section>`;
}
const SECTIONS = new Map();  // section id -> items, for "Own all"
const themeItems = theme => ITEMS.filter(it => it.theme === theme);

// ---- goals tables ---------------------------------------------------------------------------
function goalItems(g) {
  if (g.theme) return themeItems(g.theme);
  if (g.sealed) return ITEMS.filter(it => it.sealed);
  if (g.vintage) return V.cards.filter(c => c.rarity === g.vintage).map(itemFromVintage);
  return null;
}
function goalRow(g, tab) {
  const items = goalItems(g);
  let prog = '', leftTxt = '', status = g.status || '';
  if (items) {
    const have = items.filter(isOwned).length, n = items.length, pct = n ? Math.round(100 * have / n) : 0;
    prog = `${have}/${n}<span class="mini"><i style="width:${pct}%"></i></span>`;
    const l = left(items);
    leftTxt = have === n ? '—' : l ? money0(l) : '—';
    status = have === n ? 'Complete' : have === 0 ? 'To complete' : have / n >= 0.85 ? 'Almost complete' : 'In progress';
  }
  const link = g.album ? `<a href="album.html">Open album</a>` : g.vintage === 'WCD' ? `<a href="wcd.html">Open Worlds</a>` : g.vintage ? `<a href="vintage.html?rarity=${g.vintage}">Open in Vintage</a>`
    : g.theme || g.sealed ? `<a href="#${tab}/${encodeURIComponent(g.theme || 'packs')}" data-go="${tab}" data-sec="${esc(g.theme || 'packs')}">View</a>` : '';
  return `<tr><td>${esc(g.name)}<div class="sm2 show-sm">${esc(g.target)}</div></td><td class="hide-sm">${esc(g.target)}</td><td class="num">${prog}</td><td class="num">${leftTxt}</td><td class="hide-sm">${esc(status)}</td><td>${link}</td></tr>`;
}
function goalsTable(groups, tab) {
  return `<div class="tblwrap"><table class="goaltbl"><tr><th>Collection</th><th class="hide-sm">Target</th><th>Owned</th><th>Left</th><th class="hide-sm">Status</th><th></th></tr>
    ${groups.map(gr => (groups.length > 1 ? `<tr><td colspan="6"><b>${esc(gr.name)}</b></td></tr>` : '')
      + gr.goals.filter(g => tab !== 'all' || !g.album).map(g => goalRow(g, gr.tab)).join('')).join('')}</table></div>`;
}

// ---- tabs -----------------------------------------------------------------------------------
function tabItems(tab) {
  if (tab === 'all') {
    const all = ITEMS.slice(), have = new Set(all.map(it => it.key));
    V.cards.forEach(c => { if (!have.has('v:' + c.id) && c.rarity === 'WCD') all.push(itemFromVintage(c)); });
    return all;
  }
  const themes = new Set(GROUPS.find(g => g.tab === tab).goals.map(g => g.theme).filter(Boolean));
  if (tab === 'packs') return ITEMS.filter(it => it.sealed);
  return ITEMS.filter(it => themes.has(it.theme));
}
function priorityItems() {
  const out = [];
  starred.forEach(k => {
    if (byKey.has(k)) out.push(byKey.get(k));
    else if (k.startsWith('v:') && vById.has(+k.slice(2))) out.push(itemFromVintage(vById.get(+k.slice(2))));
  });
  return out;
}
function render() {
  SECTIONS.clear();
  const main = $('main');
  const sub = it => [it.lang || 'Any language', it.edition].filter(Boolean).join(' · ');
  const sec = (id, title, list) => { SECTIONS.set(id, list); return section(id, title, list.length ? `${sub(list[0])} · ${list.length} cards` : '', list); };
  let html = '';
  if (S.tab === 'all') {
    const pri = priorityItems();
    SECTIONS.set('priority', pri);
    html = `<h2 class="tabh">All collections</h2>${goalsTable(GROUPS, 'all')}`
      + (pri.length ? section('priority', 'Priority list', `${pri.length} starred · ${money0(left(pri))} to buy the missing ones`, pri)
        : '<section class="set"><div class="sethead"><div><h2>Priority list</h2><div class="sm">Star a card (☆) in any tab or in the Vintage binder to add it here.</div></div></div></section>');
  } else if (S.group === 'all') {
    const gr = GROUPS.find(g => g.tab === S.tab);
    html = `<h2 class="tabh">${esc(gr.name)}</h2>${goalsTable([gr], S.tab)}` + section('tab-all', 'All cards', `${tabItems(S.tab).length} cards`, tabItems(S.tab));
    SECTIONS.set('tab-all', tabItems(S.tab));
  } else {
    const gr = GROUPS.find(g => g.tab === S.tab);
    html = `<h2 class="tabh">${esc(gr.name)}</h2>${goalsTable([gr], S.tab)}`;
    if (S.tab === 'packs') html += sec('packs', 'Sealed booster packs', ITEMS.filter(it => it.sealed));
    for (const g of gr.goals) {
      if (!g.theme) continue;
      let list = themeItems(g.theme);
      if (g.theme === 'Gold Star') {
        const want = list.filter(it => GOLD_TARGETS.some(n => it.name.startsWith(n)));
        html += sec('Gold Star targets', 'Gold Star: still to buy', want);
      }
      html += sec(g.theme, g.name + (g.target && !/^All|^Complete card/.test(g.target) ? ' · ' + g.target : ''), list);
    }
  }
  main.innerHTML = html;
  summary();
}
function summary() {
  const list = S.tab === 'all' ? tabItems('all') : tabItems(S.tab);
  const have = list.filter(isOwned), miss = list.filter(it => !isOwned(it));
  const priced = miss.filter(it => it.price != null);
  $('scopeK').textContent = S.tab === 'all' ? 'All collections' : GROUPS.find(g => g.tab === S.tab).name;
  $('sOwned').textContent = `${have.length} / ${list.length}`;
  $('sProg').style.width = (list.length ? 100 * have.length / list.length : 0) + '%';
  $('sBudget').textContent = money0(left(list));
  $('sBudgetSub').textContent = `${priced.length} priced missing cards` + (miss.length > priced.length ? ` · ${miss.length - priced.length} unpriced` : '');
  const pri = priorityItems(), priMiss = pri.filter(it => !isOwned(it));
  $('sStar').textContent = `${pri.length} starred`;
  $('sStarSub').textContent = `${money0(left(pri))} for the ${priMiss.length} missing`;
  $('sValue').textContent = money0(have.reduce((s, it) => s + (it.price ?? 0), 0));
}

// ---- details --------------------------------------------------------------------------------
// eBay: every listing (cheapest with shipping first), or auctions ending soonest.
// Language filter from the sheet; grade wishes search graded copies.
function ebayFor(it, auctions) {
  const r = it.row || {}, gr = graded(r);
  const words = it.sealed ? [r.expansion, 'booster pack', r.art && r.art !== 'Any' ? r.art : '', 'sealed']
    : [it.name.replace('★', 'Star').replace('δ', ''), it.num && !/^Dex/.test(it.num) ? it.num.replace(/^0+/, '') : '', it.set.replace(/…|\.\.\./g, ''),
       it.edition === '1st Edition' ? '1st edition' : '', gr ? 'PSA' : ''];
  const q = words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  return 'https://www.ebay.com/sch/i.html?_sacat=0&_from=R40' + (auctions ? '&LH_Auction=1&_sop=1' : '&_sop=15')
    + '&_nkw=' + encodeURIComponent(q) + (it.lang ? '&Language=' + encodeURIComponent(it.lang) : '') + (it.sealed ? '' : gr ? '&Graded=Yes' : '&Graded=No');
}
const CTC = {'Near Mint': 'NM', 'Slightly Played': 'SP', Mint: 'Mint'};
function details(k) {
  const it = byKey.get(k) || priorityItems().find(x => x.key === k); if (!it) return;
  const d = $('dlg'), own = isOwned(it), pc = it.pc || {}, r = it.row || {};
  const prow = (label, v) => v != null ? `<tr><td>${label}</td><td>${money(v)}</td></tr>` : '';
  const ct = it.ct ? `<h3 style="font-size:14px;margin:16px 0 4px">CardTrader copies (Italian, ungraded${r.edition === '1st Edition' ? ', 1st Edition' : ''})</h3>
      <table class="num"><tr><th>Seller</th><th>Grade</th><th>Price</th></tr>${(it.ct.top || []).map(([s, co, cd, p]) => `<tr><td>${esc(s)}${co ? ', ' + esc(co) : ''}</td><td>${CTC[cd] || esc(cd)}</td><td>${money(p)}</td></tr>`).join('')}</table>
      <p class="sm2">CardTrader shows every language first. Under Language, tick <b>IT</b> to see these copies.</p>` : '';
  const tcg = it.vc && it.vc.buy ? `<tr><td>TCGplayer cheapest NM/LP</td><td>${money(it.vc.buy.price)}</td></tr>` : '';
  d.innerHTML = `<div class="dlg" style="position:relative"><button class="x" aria-label="Close">×</button>
    ${it.img ? `<img src="${esc(it.img)}" alt="${esc(it.name)}">` : '<div></div>'}
    <div><h3>${esc(it.name)}</h3><div class="sm">${[it.num ? '#' + it.num.replace(/^Dex /, '') : '', it.set, it.lang || 'Any language', it.edition].filter(Boolean).map(esc).join(' · ')}</div>
      <table class="num">${it.price != null ? `<tr><td><b>${esc(it.priceLabel)}</b></td><td><b>${money(it.price)}</b></td></tr>` : '<tr><td>No price yet</td><td>—</td></tr>'}
        ${pc.u != null ? `<tr><td colspan="2" class="sm2">PriceCharting${it.lang === 'Italian' ? ' (English card; PriceCharting has no Italian cards)' : ''}</td></tr>` : ''}
        ${prow('Ungraded', pc.u)}${prow('Grade 5', pc.g5)}${prow('Grade 6', pc.g6)}${prow('Grade 9', pc.g9)}${prow('PSA 10', pc.p10)}${tcg}</table>
      ${r.miss && !it.pc ? `<p class="sm2">No PriceCharting match: ${esc(r.miss)}.</p>` : ''}
      ${ct}
      <div class="row"><button class="primary" data-own>${own ? 'Mark missing' : 'Mark owned'}</button>
        <button data-star2>${starred.has(it.key) ? '★ Starred' : '☆ Star'}</button>
        ${pc.url ? `<a href="${esc(pc.url)}" target="_blank" rel="noopener">PriceCharting</a>` : ''}
        <a href="${esc(ebayFor(it, false))}" target="_blank" rel="noopener">eBay listings</a>
        <a href="${esc(ebayFor(it, true))}" target="_blank" rel="noopener">eBay auctions</a>
        ${it.ct ? `<a href="${esc(it.ct.url)}" target="_blank" rel="noopener">CardTrader</a>` : ''}
        ${it.vc ? `<a href="${it.vc.rarity === 'WCD' ? 'wcd' : 'vintage'}.html?card=${it.vc.id}">Open in ${it.vc.rarity === 'WCD' ? 'Worlds' : 'Vintage'}</a>` : ''}</div>
    </div>
    <div class="trend"><h3>Price history</h3>
      <div class="kpis num"><div><span>30 days</span>${pctHtml(pc.t30 ?? it.change)}</div><div><span>1 year</span>${pctHtml(pc.t365)}</div></div>
      <div id="dlgChart"><div class="sm">Loading chart…</div></div></div></div>`;
  d.querySelector('.x').onclick = () => d.close();
  d.querySelector('[data-own]').onclick = () => { setOwned(it, !own); d.close(); render(); };
  d.querySelector('[data-star2]').onclick = () => { toggleStar(it.key); d.close(); render(); };
  d.showModal();
  loadPcHistory().then(h => {
    const el = d.querySelector('#dlgChart'); if (!el) return;
    el.innerHTML = (pc.k && pcChart(h, pc.k)) || '<div class="sm">No price history yet.</div>';
  });
}
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) $('dlg').close(); });

// ---- events ---------------------------------------------------------------------------------
$('main').addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) { e.preventDefault(); setTab(go.dataset.go, go.dataset.sec); return; }
  const st = e.target.closest('[data-star]');
  if (st) { toggleStar(st.dataset.star); if (S.starOnly || S.tab === 'all') render(); else { st.outerHTML = starBtn(st.dataset.star, ''); summary(); } return; }
  const oa = e.target.closest('[data-ownall]');
  if (oa) {
    const list = SECTIONS.get(oa.dataset.ownall) || [], all = list.every(isOwned);
    list.forEach(it => setOwned(it, !all)); render(); return;
  }
  const t = e.target.closest('.tile'); if (!t) return;
  const k = t.dataset.k;
  if (e.target.closest('[data-act=info]')) return details(k);
  if (e.target.closest('.pocket')) {
    const it = byKey.get(k) || priorityItems().find(x => x.key === k);
    if (it) { setOwned(it, !isOwned(it)); render(); }
  }
});
function setTab(tab, sec) {
  S.tab = tab;
  $('tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
  history.replaceState(null, '', '#' + tab);
  render();
  if (sec) { const el = document.getElementById(sec); if (el) el.scrollIntoView({block: 'start'}); } else window.scrollTo(0, 0);
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
[['starOnly', 'starOnly'], ['changes', 'changes']].forEach(([id, key]) => {
  $(id).onclick = () => { S[key] = !S[key]; $(id).setAttribute('aria-pressed', S[key]); render(); };
});
$('show').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.show = b.dataset.v; $('show').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); render();
});
$('sort').onchange = e => { S.sort = e.target.value; render(); };
$('group').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.group = b.dataset.v; localStorage.setItem('goals-group', S.group);
  $('group').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); render();
});
let qt; $('q').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); render(); }, 150); };
$('exp').onclick = () => {
  const blob = new Blob([JSON.stringify({goals: [...owned], stars: [...starred], saved: new Date().toISOString()}, null, 1)], {type: 'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'collection-goals.json'; a.click();
};
$('imp').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    owned = new Set(j.goals || []); save(); starred = new Set(j.stars || []); saveStars(); render();
  } catch { alert('That file could not be read.'); }
  e.target.value = '';
};
// Another tab (the vintage binder) changed what is owned or starred: show it here too.
window.addEventListener('storage', e => {
  if (![OWN_KEYS.vintage, OWN_KEYS.jp, KEY, PKEY].includes(e.key)) return;
  vOwned = readSet(OWN_KEYS.vintage); jOwned = readSet(OWN_KEYS.jp); owned = readSet(KEY); starred = readSet(PKEY); render();
});

function notes() {
  const M = G.meta;
  $('group').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === S.group));
  $('lede').textContent = `${G.cards.length} cards and ${G.sealed.length} sealed packs from your checklist. Prices from PriceCharting, updated ${stampText(M.fetched)}. Click a card to mark it owned, or ☆ to add it to your priority list.`;
  $('notes').innerHTML = [
    'Guide = PriceCharting ungraded price. Grade 5–6 wishes use the Grade 5 and Grade 6 guide. A card with no ungraded guide uses the PSA 6 guide.',
    'Price history: Ungraded, PSA 6 and PSA 5. PSA 6 and PSA 5 come from PriceCharting\'s recent graded sales (Grade 6 and Grade 5, any grader), one point a month.',
    'PriceCharting has no Italian cards. Italian cards show the cheapest Italian CardTrader copy (Near Mint or Slightly Played, ungraded; Team Rocket in 1st Edition only) and the English guide.' + (M.ct ? ` CardTrader updated ${stampText(M.ct)}.` : ''),
    'Ex, Gold Star and Crystal cards are the Vintage binder cards: owning or starring one shows on both pages.',

    'What you own and star is saved in this browser only. Use Export to keep a backup.'
  ].map(t => `<li>${esc(t)}</li>`).join('');
}

async function boot() {
  try {
    let W;
    [G, V, W] = await Promise.all([getData('goals.json'), getData('vintage.json'), getData('wcd.json').catch(() => ({cards: []}))]);
    const have = new Set(V.cards.map(c => c.id));
    V.cards = V.cards.concat(W.cards.filter(c => !have.has(c.id)));
  } catch { $('main').innerHTML = '<div class="empty">Prices could not load. Try again later.</div>'; return; }
  V.cards.forEach(c => vById.set(c.id, c));
  ITEMS = G.cards.map(itemFromRow).concat(G.sealed.map(itemFromSealed));
  ITEMS.forEach(it => byKey.set(it.key, it));
  notes();
  const [tab, sec] = decodeURIComponent(location.hash.slice(1)).split('/');
  setTab(GROUPS.some(g => g.tab === tab) || tab === 'all' ? tab : 'all', sec);
}
boot();
