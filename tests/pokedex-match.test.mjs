// Checks the Pokédex name matcher in site/pokedex.js.
// Run: node tests/pokedex-match.test.mjs
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const {dexMatcher, DEX_GENS} = require(join(root, 'site/pokedex.js'));
const species = JSON.parse(readFileSync(join(root, 'site/species.json'), 'utf8'));
const cards = JSON.parse(readFileSync(join(root, 'site/cards.json'), 'utf8')).cards;

assert.equal(species.length, 1025);
species.forEach((sp, i) => assert.equal(sp.id, i + 1));
for (const [g, , lo, hi] of DEX_GENS) {
  assert.ok(species.slice(lo - 1, hi).every(sp => sp.gen === g), `gen ${g}`);
}

const match = dexMatcher(species);
const nameOf = new Map(species.map(sp => [sp.id, sp.name]));
const CASES = [
  ["Team Rocket's Mewtwo ex", [150]],
  ['Mewtwo & Mew GX', [150, 151]],
  ['Mew ex', [151]],
  ['Mega Charizard X ex', [6]],
  ['Origin Forme Dialga VSTAR', [483]],
  ['Hisuian Zorua', [570]],
  ['Galarian Meowth', [52]],
  ["Lillie's Clefairy ex", [35]],
  ['Iron Bundle', [991]],
  ['Tapu Bulu', [787]],
  ['Mr. Mime', [122]],
  ['Mr Mime', [122]],
  ['Galarian Mr. Rime', [866]],
  ['Mime Jr.', [439]],
  ['Morpeko V-UNION (Top Left)', [877]],
  ["Arven's Greedent", [820]],
  ["Cynthia's Garchomp ex", [445]],
  ['Pikachu & Zekrom GX', [25, 644]],
  ['Reshiram & Charizard GX', [643, 6]],
  ['Porygon-Z', [474]],
  ['Porygon Z', [474]],
  ['Porygon2', [233]],
  ['Porygon', [137]],
  ["Ethan's Ho-Oh ex", [250]],
  ['Ho-Oh EX', [250]],
  ['Kommo-o', [784]],
  ['Hakamo-o', [783]],
  ['Type: Null', [772]],
  ['Nidoran♀', [29]],
  ['Nidoran♂', [32]],
  ['Nidoran F', [29]],
  ['Flabébé', [669]],
  ['Flabebe', [669]],
  ["Farfetch'd", [83]],
  ['Galarian Farfetch’d', [83]],
  ["Sirfetch'd V", [865]],
  ["N's Zoroark ex", [571]],
  ["Iono's Bellibolt ex", [939]],
  ["Hop's Zacian ex", [888]],
  ["Misty's Psyduck", [54]],
  ["Steven's Metagross ex", [376]],
  ["Larry's Staraptor", [398]],
  ['Chi-Yu ex', [1004]],
  ['Wo-Chien ex', [1001]],
  ['Bloodmoon Ursaluna ex', [901]],
  ['Rapid Strike Urshifu VMAX', [892]],
  ['Single Strike Urshifu V', [892]],
  ['Ice Rider Calyrex VMAX', [898]],
  ['Teal Mask Ogerpon ex', [1017]],
  ['Fan Rotom', [479]],
  ['Castform Sunny Form', [351]],
  ['Latias (Jumbo)', [380]],
  ['Radiant Charizard', [6]],
  ['Mega Absol Z ex', [359]],
  ['Gigantamax Pikachu VMAX', [25]],
  ['Dark Arbok LV.X', [24]],
  ['Kingdra BREAK', [230]],
  ['Slowking Prime', [199]],
];
let fails = 0;
for (const [name, want] of CASES) {
  const got = match(name);
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`FAIL ${name}: got [${got.map(i => nameOf.get(i))}] want [${want.map(i => nameOf.get(i))}]`); }
}
console.log(`${CASES.length - fails}/${CASES.length} tricky names ok`);

// Every card in the real cards.json.
const zero = cards.filter(c => !match(c.name).length);
const multi = cards.filter(c => match(c.name).length > 1);
console.log(`cards.json: ${cards.length} cards, ${zero.length} map to no species, ${multi.length} map to more than one`);
zero.forEach(c => console.log(`  UNMAPPED ${c.id} ${c.name} (${c.num}, ${c.set})`));
multi.forEach(c => console.log(`  MULTI ${c.name}: ${match(c.name).map(i => nameOf.get(i)).join(', ')}`));

const has = new Set(cards.flatMap(c => match(c.name)));
console.log(`species with a card: ${has.size} / ${species.length}`);
for (const [g, region, lo, hi] of DEX_GENS) {
  const n = species.slice(lo - 1, hi).filter(sp => has.has(sp.id)).length;
  console.log(`  Gen ${g} ${region}: ${n} / ${hi - lo + 1}`);
}

assert.equal(fails, 0, `${fails} tricky names failed`);
assert.equal(zero.length, 0, `${zero.length} cards map to no species`);
console.log('PASS');
