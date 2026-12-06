// japartalbum cart: the background worker.
// The site sends a plan (cards with their TCGplayer product ids and fallback
// copies). This worker finds or opens a TCGplayer tab and runs runOnTcgplayer
// there, in the page itself, so the calls carry the owner's TCGplayer cookies.
// Then it reads the job's progress every second and passes it back to the site.

const CART = 'https://www.tcgplayer.com/cart';
const SITES = ['https://matadogas.github.io', 'http://127.0.0.1:8787'];
let running = false;

chrome.runtime.onConnect.addListener(port => {
  const from = port.sender && port.sender.url ? new URL(port.sender.url) : null;
  const ok = from && SITES.includes(from.origin) && (from.origin !== SITES[0] || from.pathname.startsWith('/japartalbum/'));
  if (port.name !== 'jpa-fill' || !ok) { port.disconnect(); return; }
  let open = true;
  port.onDisconnect.addListener(() => { open = false; });
  const send = m => { if (open) try { port.postMessage(m); } catch (e) { open = false; } };
  port.onMessage.addListener(async m => {
    if (!m || m.type !== 'fill') return;
    if (running) { send({type: 'result', result: {error: 'A fill is already running. Wait for it to finish.'}}); return; }
    running = true;
    try {
      send({type: 'result', result: await fill(clean(m.payload), send)});
    } catch (e) {
      send({type: 'result', result: {error: String(e && e.message || e)}});
    } finally {
      running = false;
    }
  });
});

// Keep only the fields we use, with the types we expect.
function clean(p) {
  if (!p || !Array.isArray(p.cards)) throw new Error('No cards to add.');
  const cards = p.cards.slice(0, 2000).map(c => ({
    id: Math.trunc(Number(c && c.id)) || 0,
    n: String(c && c.n || '').slice(0, 120),
    m: Number(c && c.m) || 0,
    s: !!(c && c.s),   // sealed product (World Championship Deck): Unopened listings
    o: (Array.isArray(c && c.o) ? c.o : []).slice(0, 25)
      .filter(o => Array.isArray(o) && Number(o[0]) > 0 && /^[0-9a-z]{1,16}$/i.test(String(o[1])) && Number(o[2]) >= 0)
      .map(o => [Math.trunc(Number(o[0])), String(o[1]), Number(o[2]), Number(o[3]) || 0, String(o[4] || '').slice(0, 80)]),
  })).filter(c => c.id > 0);
  if (!cards.length) throw new Error('No cards to add.');
  // Japanese album or English vintage binder. Older site pages send no lang.
  const lang = p.lang === 'English' ? 'English' : 'Japanese';
  return {optimize: !!p.optimize, replace: !!p.replace, lang, cards};
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function tcgTab() {
  const tabs = await chrome.tabs.query({url: 'https://www.tcgplayer.com/*'});
  let t = tabs.find(x => /^https:\/\/www\.tcgplayer\.com\/cart/.test(x.url || '')) || tabs[0];
  if (!t) return chrome.tabs.create({url: CART, active: false});
  if (t.discarded) await chrome.tabs.reload(t.id);
  return t;
}

async function loaded(tabId) {
  await new Promise(resolve => {
    const done = () => { chrome.tabs.onUpdated.removeListener(f); clearTimeout(timer); resolve(); };
    const f = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const timer = setTimeout(done, 45000);
    chrome.tabs.onUpdated.addListener(f);
    chrome.tabs.get(tabId).then(t => { if (t.status === 'complete') done(); }, done);
  });
}

async function fill(payload, send) {
  send({type: 'progress', text: 'Opening TCGplayer'});
  const tab = await tcgTab();
  await loaded(tab.id);
  const job = crypto.randomUUID();
  await chrome.scripting.executeScript({
    target: {tabId: tab.id}, world: 'MAIN', func: runOnTcgplayer,
    args: [Object.assign({}, payload, {job, detach: true})],
  });
  // The job runs in the page. Read its state until it is done.
  let last = '', misses = 0;
  const until = Date.now() + 20 * 60 * 1000;
  while (Date.now() < until) {
    await sleep(1000);
    let s = null;
    try {
      const [r] = await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', func: readJob, args: [job]});
      s = r && r.result;
    } catch (e) {
      try { await chrome.tabs.get(tab.id); } catch (gone) { throw new Error('The TCGplayer tab was closed.'); }
    }
    if (!s || s.missing) {
      if (++misses > 30) throw new Error('Lost track of the TCGplayer tab. Check your cart there.');
      continue;
    }
    misses = 0;
    if (s.done) return s.result || {error: 'No result.'};
    if (s.text !== last) { last = s.text; send({type: 'progress', text: s.text, i: s.i, n: s.n}); }
  }
  throw new Error('This took too long. Check your cart on TCGplayer.');
}

// Runs in the TCGplayer page. Self-contained: no outside names.
function readJob(job) {
  const j = window.__jpaJob;
  if (j && j.job === job) return {text: j.text, i: j.i, n: j.n, done: j.done, result: j.result};
  try {
    const s = JSON.parse(sessionStorage.getItem('jpa-result') || 'null');
    if (s && s.job === job) return {done: true, result: s.result};
  } catch (e) { /* none saved */ }
  return {missing: true};
}

// Runs in the TCGplayer page (world MAIN). Self-contained: no outside names.
// payload: {optimize, replace, cards: [{id, n, m, o: [[sku, sellerKey, price, ship, sellerName], ...]}],
//           job?, detach?, noReload?}
// Returns {added, total, live, sold, plan: {cards, ship, total, sellers}, cart: {items, packages, itemTotal, shipping, subtotal}}.
async function runOnTcgplayer(payload) {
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

  const job = payload.job || String(Date.now());
  const cards = payload.cards || [];
  const state = {job, text: 'Starting', i: 0, n: cards.length, done: false, result: null};
  window.__jpaJob = state;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const r2 = v => Math.round(v * 100) / 100;
  let box = document.getElementById('jpa-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'jpa-box';
    box.style.cssText = 'position:fixed;z-index:2147483647;top:16px;right:16px;max-width:380px;background:#15171d;color:#ecebe7;'
      + 'border:1px solid #383d4a;padding:14px 18px;border-radius:10px;font:14px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.45)';
    (document.body || document.documentElement).appendChild(box);
  }
  const say = (text, i) => {
    state.text = text;
    if (i != null) state.i = i;
    box.textContent = 'japartalbum: ' + text;
  };

  const work = async () => {
    let ck = null;
    for (let t = 0; t < 20 && !ck; t++) {
      ck = (document.cookie.match(/StoreCart_PRODUCTION=CK=([0-9a-f]{32})/i) || [])[1];
      if (!ck) await sleep(500);
    }
    if (!ck) throw new Error('TCGplayer cart not found. Open tcgplayer.com once, then try again.');
    const api = 'https://mpgateway.tcgplayer.com/v1/cart/' + ck;
    const fallback = c => c.o.map(o => ({sku: o[0], seller: o[1], price: o[2], ship: o[3], name: o[4] || ''}));

    // (a) Offers for every card: live listings, or the site's copies.
    const offers = cards.map(fallback);
    let live = 0;
    if (payload.optimize) {
      const bodyFor = c => JSON.stringify({
        filters: {term: {sellerStatus: 'Live', channelId: 0, condition: c.s ? ['Unopened'] : ['Near Mint', 'Lightly Played'],
                         language: [payload.lang || 'Japanese'], listingType: ['standard']},
                  range: {quantity: {gte: 1}}, exclude: {channelExclusion: 0}},
        from: 0, size: 50, sort: {field: 'price+shipping', order: 'asc'},
        context: {shippingCountry: 'US', cart: {}}, aggregations: ['listingType'],
      });
      const listings = async c => {
        const body = bodyFor(c);
        for (let a = 0; a < 3; a++) {
          try {
            const r = await fetch('https://mp-search-api.tcgplayer.com/v1/product/' + c.id + '/listings',
              {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'}, body});
            if (r.status === 429 || r.status >= 500) throw new Error('busy');
            if (!r.ok) return null;
            const j = await r.json();
            const L = ((j.results || [])[0] || {}).results || [];
            return L.filter(l => String(l.listingType || 'standard').toLowerCase() === 'standard' && !l.directListing
                && l.quantity >= 1 && l.productConditionId && l.sellerKey && l.price > 0
                && !(c.m >= 10 && l.price < 0.4 * c.m))
              .map(l => ({sku: l.productConditionId, seller: l.sellerKey, price: Number(l.price), ship: Number(l.shippingPrice) || 0, name: l.sellerName || ''}));
          } catch (e) {
            await sleep(1000 * (a + 1));
          }
        }
        return null;
      };
      let next = 0, finished = 0;
      const worker = async () => {
        while (next < cards.length) {
          const k = next++;
          const L = await listings(cards[k]);
          if (L && L.length) { offers[k] = L; live++; }
          finished++;
          say('Checking live prices: ' + finished + ' of ' + cards.length, finished);
          await sleep(120);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    }

    // (b) The cheapest plan.
    say('Finding the cheapest sellers');
    await sleep(20);
    const plan = optimizeBasket(offers.map(L => ({offers: L})));
    const fee = new Map();
    plan.pick.forEach((j, k) => {
      if (j < 0) return;
      const o = offers[k][j];
      fee.set(o.seller, Math.max(fee.get(o.seller) || 0, o.ship));
    });

    // (c) Empty the cart first if asked.
    if (payload.replace && plan.pick.some(j => j >= 0)) {
      say('Emptying your cart');
      // An empty cart answers 400 CAPI-6 (CartItemNotFound); the summary confirms it is empty.
      let ok = false;
      for (let a = 0; a < 3 && !ok; a++) {
        try {
          const r = await fetch(api + '/items/all', {method: 'DELETE', credentials: 'include'});
          ok = r.ok;
          if (!ok) {
            const s = await (await fetch(api + '/summary', {credentials: 'include'})).json();
            ok = !!(s.results && s.results[0] && s.results[0].itemCount === 0);
          }
        } catch (e) { /* retry */ }
        if (!ok) await sleep(1000 * (a + 1));
      }
      if (!ok) throw new Error('Could not empty your cart. Nothing was added.');
    }

    // (d) Add each card. If its copy has sold, try the next cheapest,
    // counting shipping as free from sellers already in the plan.
    const add = async o => {
      for (let a = 0; a < 3; a++) {
        try {
          const r = await fetch(api + '/item/add', {
            method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({sku: o.sku, sellerKey: o.seller, channelId: 0, requestedQuantity: 1, price: o.price, isDirect: false, countryCode: 'US'}),
          });
          if (r.status === 429 || r.status >= 500) { await sleep(1000 * (a + 1)); continue; }
          const j = await r.json().catch(() => ({}));
          return r.ok && !(j.errors || []).length && !!(j.results && j.results[0] && j.results[0].status === 0);
        } catch (e) {
          await sleep(1000 * (a + 1));
        }
      }
      return false;
    };
    let added = 0;
    const sold = [];
    for (let k = 0; k < cards.length; k++) {
      say('Adding ' + (k + 1) + ' of ' + cards.length, k + 1);
      const L = offers[k], first = plan.pick[k] >= 0 ? L[plan.pick[k]] : null;
      const extra = o => o.price + (fee.has(o.seller) ? Math.max(0, o.ship - fee.get(o.seller)) : o.ship);
      const rest = L.filter(o => o !== first).sort((x, y) => extra(x) - extra(y));
      let done = false;
      for (const o of (first ? [first] : []).concat(rest).slice(0, 10)) {
        if (await add(o)) {
          done = true;
          fee.set(o.seller, Math.max(fee.get(o.seller) || 0, o.ship));
          break;
        }
      }
      if (done) added++; else sold.push(cards[k].n);
    }

    // (e) What the cart holds now.
    say('Reading your cart');
    let cart = null;
    try {
      const s = await (await fetch(api + '/summary', {credentials: 'include'})).json();
      const c = ((s && s.results) || [])[0] || {};
      const sellers = c.sellers || [];
      const itemTotal = sellers.length ? sellers.reduce((v, x) => v + (Number(x.productTotalCost) || 0), 0) : Number(c.itemSubtotal) || 0;
      const shipping = sellers.length ? sellers.reduce((v, x) => v + (Number(x.shippingCost) || 0), 0) : Number(c.estimatedShippingCost) || 0;
      cart = {items: c.itemCount, packages: c.packageCount != null ? c.packageCount : c.fulfillerCount,
        itemTotal: r2(itemTotal), shipping: r2(shipping), subtotal: r2(itemTotal + shipping),
        raw: {itemCount: c.itemCount, fulfillerCount: c.fulfillerCount, packageCount: c.packageCount, itemSubtotal: c.itemSubtotal,
          requestedTotalCost: c.requestedTotalCost, estimatedShippingCost: c.estimatedShippingCost}};
    } catch (e) { /* summary missing; the cart page still shows it */ }
    return {added, total: cards.length, live, sold,
      plan: {cards: r2(plan.cards), ship: r2(plan.ship), total: r2(plan.total), sellers: plan.sellers}, cart};
  };

  const p = work().then(result => result, e => ({error: String(e && e.message || e)})).then(result => {
    state.result = result;
    state.done = true;
    try { sessionStorage.setItem('jpa-result', JSON.stringify({job, result})); } catch (e) { /* full */ }
    if (result.error) {
      say(result.error);
    } else {
      say('Added ' + result.added + ' of ' + result.total + ' cards.'
        + (result.cart ? ' Cart total $' + result.cart.subtotal.toFixed(2) + '.' : '')
        + (result.sold.length ? ' Sold out: ' + result.sold.join(', ') + '.' : '') + ' Reloading the cart…');
      if (!payload.noReload) {
        setTimeout(() => {
          if (location.pathname.startsWith('/cart')) location.reload();
          else location.assign('https://www.tcgplayer.com/cart');
        }, 3000);
      }
    }
    return result;
  });
  if (payload.detach) return {started: true, job};
  return p;
}
