// The Pokédex page: every species in National Pokédex order, by generation,
// with the album's cards for each one. Shared helpers are in common.js.

// ---- Card name -> species ---------------------------------------------------
// Card names add owners ("Team Rocket's"), forms ("Hisuian", "Mega",
// "Origin Forme") and suffixes ("ex", "VMAX") around the species name. The
// matcher normalizes both sides to plain words, drops those extras, then reads
// the card name left to right, taking the longest species name at each word,
// so "Mewtwo" beats "Mew" and "Porygon-Z" beats "Porygon". Tag teams
// ("Pikachu & Zekrom GX") map to every species named.
const DEX_GENS = [
  [1, 'Kanto', 1, 151], [2, 'Johto', 152, 251], [3, 'Hoenn', 252, 386],
  [4, 'Sinnoh', 387, 493], [5, 'Unova', 494, 649], [6, 'Kalos', 650, 721],
  [7, 'Alola', 722, 809], [8, 'Galar', 810, 905], [9, 'Paldea', 906, 1025],
];
// Owner prefixes: "Team Rocket's", "Lillie's", "N's", any "<Name>'s ".
const DEX_OWNER = /(^|\s)(?:team\s+)?[^\s'’`]+['’`]s(?=\s)/gi;
// Words that are never part of a species name, removed before matching.
const DEX_DROP = [
  'alolan', 'galarian', 'hisuian', 'paldean', 'mega', 'origin forme', 'altered forme', 'radiant',
  'dynamax', 'gigantamax', 'single strike', 'rapid strike', 'bloodmoon', 'ice rider', 'shadow rider',
  'ex', 'gx', 'v', 'vmax', 'vstar', 'v union', 'break', 'lv x', 'prime', 'tag team',
];
// Other spellings seen on cards.
const DEX_ALIAS = {29: ['nidoran female'], 32: ['nidoran male'], 233: ['porygon 2']};

function dexNorm(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/♀/g, ' f ').replace(/♂/g, ' m ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// species: [{id, name}]. Returns cardName -> [species id, ...].
function dexMatcher(species) {
  const phrases = new Map();
  let longest = 1;
  const add = (text, id) => {
    const words = dexNorm(text).split(' ').filter(Boolean);
    if (!words.length) return;
    const key = words.join(' ');
    if (!phrases.has(key)) phrases.set(key, id);
    longest = Math.max(longest, words.length);
  };
  for (const sp of species) {
    add(sp.name, sp.id);
    if (/[\s.:-]/.test(sp.name)) add(dexNorm(sp.name).replace(/ /g, ''), sp.id);  // "Ho-Oh" as "Hooh"
    (DEX_ALIAS[sp.id] || []).forEach(a => add(a, sp.id));
  }
  const drop = new RegExp(`(^| )(?:${DEX_DROP.slice().sort((a, b) => b.length - a.length).join('|')})(?= |$)`, 'g');
  return function match(cardName) {
    const text = dexNorm(String(cardName).replace(DEX_OWNER, ' '));
    const words = (' ' + text + ' ').replace(drop, ' ').replace(drop, ' ').trim().split(' ').filter(Boolean);
    const ids = [];
    for (let i = 0; i < words.length;) {
      let hit = 0;
      for (let n = Math.min(longest, words.length - i); n > 0 && !hit; n--) {
        const id = phrases.get(words.slice(i, i + n).join(' '));
        if (id) { hit = n; if (!ids.includes(id)) ids.push(id); }
      }
      i += hit || 1;
    }
    return ids;
  };
}

if (typeof module === 'object' && module.exports) module.exports = {dexNorm, dexMatcher, DEX_GENS};

// ---- The page ---------------------------------------------------------------
let SPECIES, DCARDS, bySpecies, speciesOf, dexById;
const D = {gen: 'all', show: 'all'};
const pad3 = n => String(n).padStart(3, '0');
const cheapest = c => c.buy ? c.buy.price : (c.market ?? Infinity);
const genOf = id => DEX_GENS.find(g => id >= g[2] && id <= g[3]);
const cardsFor = id => bySpecies.get(id) || [];
const ownedOf = id => cardsFor(id).filter(c => owned.has(c.id));
// The card a species shows: an owned card first, otherwise the cheapest one.
function bestCard(id) {
  return cardsFor(id).slice().sort((a, b) =>
    (owned.has(b.id) - owned.has(a.id)) || cheapest(a) - cheapest(b) || a.id - b.id)[0];
}
function stateOf(id) {
  if (!cardsFor(id).length) return 'none';
  return ownedOf(id).length ? 'own' : 'miss';
}
function shown(sp) {
  if (D.gen !== 'all' && sp.gen !== +D.gen) return false;
  const st = stateOf(sp.id);
  if (D.show === 'has') return st !== 'none';
  if (D.show === 'missing') return st === 'miss';
  if (D.show === 'owned') return st === 'own';
  return true;
}

function dexTile(sp) {
  const st = stateOf(sp.id), n = cardsFor(sp.id).length;
  const label = `<span class="dn num">#${pad3(sp.id)}</span><span class="dname" title="${esc(sp.name)}">${esc(sp.name)}</span>`;
  if (st === 'none') {
    return `<div class="dt none" data-sp="${sp.id}"><span class="dslot"></span>${label}</div>`;
  }
  const c = bestCard(sp.id);
  return `<button class="dt ${st}" data-sp="${sp.id}" aria-label="#${pad3(sp.id)} ${esc(sp.name)}: ${n} card${n === 1 ? '' : 's'}${st === 'own' ? ', owned' : ''}">
    <span class="dslot"><img loading="lazy" decoding="async" src="${img(c.id, 200)}" srcset="${img(c.id, 200)} 1x, ${img(c.id, 400)} 2x" alt="">
      ${n > 1 ? `<span class="dcount num" title="${n} cards">${n}</span>` : ''}<span class="check">✓</span></span>
    ${label}
  </button>`;
}

function counts(list) {
  let has = 0, own = 0;
  for (const sp of list) { const st = stateOf(sp.id); if (st !== 'none') has++; if (st === 'own') own++; }
  return {has, own, n: list.length};
}

function genHead(g) {
  const k = counts(SPECIES.filter(sp => sp.gen === g[0]));
  return `<div><h2>Gen ${g[0]} · ${g[1]}</h2><div class="sm num">#${pad3(g[2])} to #${pad3(g[3])}</div></div>
    <div class="right num"><span>Has card ${k.has}/${k.n}</span><span>Owned ${k.own}</span>
      <span class="dbar" title="${k.has} with a card, ${k.own} owned"><i class="h" style="width:${100 * k.has / k.n}%"></i><i class="o" style="width:${100 * k.own / k.n}%"></i></span></div>`;
}

function dexSummary() {
  const k = counts(SPECIES);
  const cardsOwned = DCARDS.filter(c => owned.has(c.id)).length;
  const toGet = SPECIES.filter(sp => stateOf(sp.id) === 'miss');
  const cost = toGet.reduce((s, sp) => { const p = cheapest(bestCard(sp.id)); return s + (isFinite(p) ? p : 0); }, 0);
  $('dHas').textContent = `${k.has} / ${k.n}`;
  $('dHasBar').style.width = (100 * k.has / k.n) + '%';
  $('dHasSub').textContent = `${DCARDS.length} cards`;
  $('dOwn').textContent = `${k.own} / ${k.has}`;
  $('dOwnBar').style.width = (k.has ? 100 * k.own / k.has : 0) + '%';
  $('dOwnSub').textContent = `${cardsOwned} card${cardsOwned === 1 ? '' : 's'}`;
  $('dLeft').textContent = String(toGet.length);
  $('dLeftSub').textContent = toGet.length ? `${money0(cost)} for one of each` : 'All collected';
}

function dexRender() {
  const root = $('dex');
  const out = DEX_GENS.map(g => {
    if (D.gen !== 'all' && +D.gen !== g[0]) return '';
    const list = SPECIES.filter(sp => sp.gen === g[0] && shown(sp));
    if (!list.length) return '';
    return `<section class="set dgen" data-gen="${g[0]}"><div class="sethead">${genHead(g)}</div>
      <div class="dgrid">${list.map(dexTile).join('')}</div></section>`;
  }).join('');
  root.innerHTML = out || '<div class="empty">No Pokémon match.</div>';
  dexSummary();
}

// After an owned change: redraw the touched tiles and the counts.
function refresh(ids) {
  if (D.show !== 'all' && D.show !== 'has') { dexRender(); return; }
  ids.forEach(id => {
    const el = document.querySelector(`.dt[data-sp="${id}"]`);
    if (el) el.outerHTML = dexTile(dexById.get(id));
  });
  document.querySelectorAll('.dgen').forEach(s => {
    s.querySelector('.sethead').innerHTML = genHead(DEX_GENS[+s.dataset.gen - 1]);
  });
  dexSummary();
}

function dexRow(c) {
  const own = owned.has(c.id);
  const p = c.buy ? money(c.buy.price) : c.market != null ? money(c.market) + ' market' : 'No listings';
  return `<li class="drow r-${esc(c.rarity)}${own ? ' own' : ''}" data-id="${c.id}">
    <img loading="lazy" decoding="async" src="${img(c.id, 200)}" alt="">
    <div class="di">
      <div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
      <div class="sub"><span class="rb" title="${esc(RNAME[c.rarity] || c.rarity)}">${esc(c.rarity)}</span><span class="num">${esc(c.num)}</span></div>
      <div class="sm2">${esc(c.set)}</div>
      <div class="dp num"><b>${p}</b></div>
    </div>
    <div class="da">
      <button class="down" data-own aria-pressed="${own}">${own ? '✓ Owned' : 'Mark owned'}</button>
      <a href="album.html?q=${encodeURIComponent(c.name)}">Album</a>
    </div>
  </li>`;
}

function openSpecies(id) {
  const sp = dexById.get(id), d = $('dexDlg');
  const list = cardsFor(id).slice().sort((a, b) => cheapest(a) - cheapest(b) || a.id - b.id);
  const n = list.length, o = ownedOf(id).length, g = genOf(id);
  d.innerHTML = `<div class="dd"><button class="x" aria-label="Close">×</button>
    <h3><span class="num">#${pad3(id)}</span> ${esc(sp.name)}</h3>
    <div class="sm">${sp.ja ? esc(sp.ja) + ' · ' : ''}Gen ${g[0]} ${g[1]} · ${n} card${n === 1 ? '' : 's'} · ${o} owned</div>
    <ul class="dlist">${list.map(dexRow).join('')}</ul></div>`;
  d.querySelector('.x').onclick = () => d.close();
  d.dataset.sp = id;
  if (!d.open) d.showModal();
}

function dexToggle(cardId) {
  owned.has(cardId) ? owned.delete(cardId) : owned.add(cardId); save();
  const d = $('dexDlg');
  if (d.open) {
    const keep = d.querySelector('.dlist').scrollTop;
    openSpecies(+d.dataset.sp);
    d.querySelector('.dlist').scrollTop = keep;
  }
  refresh(speciesOf.get(cardId) || []);
}

function dexSeg(id, key) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    D[key] = b.dataset.v;
    $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    dexRender();
  });
}
// pokedex.html?gen=3&show=missing
function dexParams() {
  const p = new URLSearchParams(location.search);
  [['gens', 'gen'], ['dshow', 'show']].forEach(([id, key]) => {
    const v = p.get(key), b = v && document.querySelector(`#${id} [data-v="${v}"]`);
    if (!b) return;
    D[key] = v;
    $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  });
}

async function dexBoot() {
  dexSeg('gens', 'gen'); dexSeg('dshow', 'show');
  $('dex').addEventListener('click', e => { const t = e.target.closest('button.dt'); if (t) openSpecies(+t.dataset.sp); });
  $('dexDlg').addEventListener('click', e => {
    if (e.target === $('dexDlg')) { $('dexDlg').close(); return; }
    const b = e.target.closest('[data-own]');
    if (b) dexToggle(+b.closest('.drow').dataset.id);
  });
  let data;
  try { [data, SPECIES] = await Promise.all([loadCards(), getJSON('species.json')]); }
  catch { $('dex').innerHTML = '<div class="empty">The Pokédex could not load. Try again later.</div>'; return; }
  DCARDS = data.cards;
  dexById = new Map(SPECIES.map(sp => [sp.id, sp]));
  const match = dexMatcher(SPECIES);
  bySpecies = new Map(); speciesOf = new Map();
  for (const c of DCARDS) {
    const ids = match(c.name);
    speciesOf.set(c.id, ids);
    ids.forEach(id => { if (!bySpecies.has(id)) bySpecies.set(id, []); bySpecies.get(id).push(c); });
  }
  dexParams();
  dexRender();
}
if (typeof document !== 'undefined') dexBoot();
