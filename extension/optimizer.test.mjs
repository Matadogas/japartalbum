// Tests for optimizeBasket. Run: node extension/optimizer.test.mjs
// The function lives twice: inside runOnTcgplayer (extension/background.js)
// and in site/album.js. This test checks both copies are the same code,
// then runs the extension copy.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const block = file => {
  const src = readFileSync(join(here, file), 'utf8');
  const m = src.match(/\/\/ OPTIMIZER START\n([\s\S]*?)\n\s*\/\/ OPTIMIZER END/);
  assert.ok(m, 'optimizer block not found in ' + file);
  return m[1].split('\n').map(l => l.trim()).join('\n');
};
const ext = block('background.js'), site = block('../site/album.js');
assert.equal(site, ext, 'site/album.js and extension/background.js must have the same optimizeBasket');
const optimizeBasket = new Function(ext + '\nreturn optimizeBasket;')();

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };
const offer = (seller, price, ship) => ({seller, price, ship});
const near = (a, b) => Math.abs(a - b) < 0.005;
const exact = (cards, pick) => {
  let sum = 0; const fee = new Map();
  pick.forEach((j, i) => { if (j < 0) return; const o = cards[i].offers[j]; sum += o.price; fee.set(o.seller, Math.max(fee.get(o.seller) || 0, o.ship)); });
  let ship = 0; fee.forEach(v => ship += v);
  return sum + ship;
};
const greedy = cards => exact(cards, cards.map(c => {
  let b = -1;
  c.offers.forEach((o, j) => { if (b < 0 || o.price + o.ship < c.offers[b].price + c.offers[b].ship) b = j; });
  return b;
}));
const brute = cards => {
  let best = Infinity;
  const pick = new Array(cards.length).fill(0);
  const go = i => {
    if (i === cards.length) { best = Math.min(best, exact(cards, pick)); return; }
    for (let j = 0; j < cards[i].offers.length; j++) { pick[i] = j; go(i + 1); }
  };
  go(0);
  return best;
};

test('consolidation wins: one seller has every card', () => {
  // Each card is $1.00 + $4 shipping from its own seller, or $1.10 from A.
  const cards = [1, 2, 3, 4, 5].map(k => ({offers: [offer('A', 1.10, 4), offer('B' + k, 1.00, 4)]}));
  assert.ok(near(greedy(cards), 25));
  const r = optimizeBasket(cards);
  assert.ok(near(r.total, 9.5), 'total ' + r.total);
  assert.equal(r.sellers, 1);
  assert.ok(r.pick.every(j => cards[0].offers[j].seller === 'A'));
  console.log(`    cheapest copies $${greedy(cards).toFixed(2)} -> plan $${r.total.toFixed(2)}, ${r.sellers} seller`);
});

test('splitting wins: two cheap sellers beat one big seller', () => {
  // X has all 4 cards at $5 + $1 ship. Y has cards 1-2 at $1, Z has 3-4 at $1.
  const cards = [0, 1, 2, 3].map(k => ({offers: [offer('X', 5, 1), offer(k < 2 ? 'Y' : 'Z', 1, 1)]}));
  const r = optimizeBasket(cards);
  assert.ok(near(r.total, 6), 'total ' + r.total);
  assert.equal(r.sellers, 2);
  assert.ok(!r.pick.some((j, i) => cards[i].offers[j].seller === 'X'));
  console.log(`    one seller would be $21.00 -> plan $${r.total.toFixed(2)}, ${r.sellers} sellers`);
});

test('a card moves to a seller already in the cart', () => {
  // Card 1 is only at A. Card 2 is $0.50 dearer at A, but that saves B's $3 fee.
  const cards = [
    {offers: [offer('A', 5.00, 3)]},
    {offers: [offer('B', 1.00, 3), offer('A', 1.50, 3)]},
  ];
  assert.ok(near(greedy(cards), 12));
  const r = optimizeBasket(cards);
  assert.ok(near(r.total, 9.5), 'total ' + r.total);
  assert.equal(r.sellers, 1);
});

test('cards with no offers are left out', () => {
  const cards = [{offers: []}, {offers: [offer('A', 2, 1)]}];
  const r = optimizeBasket(cards);
  assert.deepEqual(r.pick, [-1, 0]);
  assert.ok(near(r.total, 3));
});

test('totals are exact and never worse than cheapest copies (300 random cases)', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let optimal = 0, worst = 0;
  for (let t = 0; t < 300; t++) {
    const nSell = 3 + Math.floor(rnd() * 5), nCard = 3 + Math.floor(rnd() * 4);
    const ship = Array.from({length: nSell}, () => [0, 0.99, 1.31, 1.99, 3.99][Math.floor(rnd() * 5)]);
    const cards = Array.from({length: nCard}, () => {
      const s = new Set();
      while (s.size < 1 + Math.floor(rnd() * 3)) s.add(Math.floor(rnd() * nSell));
      return {offers: [...s].map(k => offer('S' + k, Math.round((0.5 + rnd() * 6) * 100) / 100, ship[k]))};
    });
    const r = optimizeBasket(cards);
    assert.ok(near(r.total, exact(cards, r.pick)), 'reported total matches the picks');
    assert.ok(r.total <= greedy(cards) + 0.005, 'never worse than cheapest copies');
    const b = brute(cards);
    if (near(r.total, b)) optimal++;
    worst = Math.max(worst, r.total - b);
  }
  console.log(`    matched the best possible total in ${optimal} of 300 cases; worst gap $${worst.toFixed(2)}`);
  assert.ok(optimal >= 285, 'optimal in ' + optimal + ' of 300');
});

test('speed: 200 cards x 50 offers from 1,000 sellers', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const ship = Array.from({length: 1000}, () => [0, 0.99, 1.31, 1.99, 2.99, 3.99, 4.99][Math.floor(rnd() * 7)]);
  const cards = Array.from({length: 200}, () => {
    const base = 1 + rnd() * 4, s = new Set();
    while (s.size < 50) s.add(Math.floor(Math.pow(rnd(), 2) * 1000));
    return {offers: [...s].map(k => offer('S' + k, Math.round(base * (0.8 + rnd() * 0.6) * 100) / 100, ship[k]))};
  });
  const t0 = Date.now(), r = optimizeBasket(cards), ms = Date.now() - t0;
  assert.ok(near(r.total, exact(cards, r.pick)));
  console.log(`    cheapest copies $${greedy(cards).toFixed(2)} -> plan $${r.total.toFixed(2)}, ${r.sellers} sellers, ${ms} ms`);
  assert.ok(r.total < greedy(cards));
  assert.ok(ms < 20000, ms + ' ms');
});

console.log(`\n${passed} tests passed`);
