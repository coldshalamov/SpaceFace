// The fourteen faction crests (src/ui/orrery/crests.js).
//
// A crest is worn at 14–38 px: a comms trace, the comms deck, a contract row, the factions orbit.
// So the set is held to what that asks. Every power has one. Each is cut in the instrument hand.
// Each keeps enough ink to be seen at the size it is drawn, and no two read as one shape. And
// there is ONE set: the hand-typed thin lines and the kit's hex shields this replaces were a second
// and a third drawing of the same fourteen powers, and neither survived the size a crest is worn at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { FACTION_META } from '../src/data/factions.js';
import { CREST_KEYS, crestKey, crestParts, crestSvg } from '../src/ui/orrery/crests.js';
import { LINE } from '../src/ui/orrery/insignia.js';
import { factionSealUrl } from '../src/ui/orrery/crestOrbit.js';

const IDS = FACTION_META.map((f) => f.id);
const KEYS = IDS.map((id) => String(id).replace(/^faction_/, ''));

test('each selectable faction has its own full-size seal in the shipped art', async () => {
  const designs = new Set();
  for (const id of IDS) {
    const url = new URL(factionSealUrl(id));
    assert.match(url.pathname, /\/assets\/ui\/kit\/.*\.svg$/, id);
    const file = new URL('..' + url.pathname.slice(url.pathname.indexOf('/assets/')), import.meta.url);
    const art = await readFile(file, 'utf8');
    assert.match(art, /<svg\b/, id);
    assert.ok(!designs.has(art), id + ' duplicates another seal');
    designs.add(art);
  }
});

test('every power has one crest, and no crest speaks for two powers', () => {
  assert.equal(IDS.length, 14, 'the fourteen powers');
  assert.deepEqual(IDS.map(crestKey), KEYS);
  assert.equal(new Set(KEYS).size, IDS.length);
  assert.deepEqual([...CREST_KEYS].sort(), [...KEYS].sort(), 'a crest exists that no power wears');
});

test('a crest answers to its id as every screen writes it, and to nothing else', () => {
  for (const [id, key] of Array.from(IDS, (id, i) => [id, KEYS[i]])) {
    // the data's id, the bare key, the deckplate's old mark name in both of its spellings, any case
    for (const form of [id, key, `crest-${key}`, `crest-${key.replace(/_/g, '-')}`, id.toUpperCase(), ` ${id} `]) {
      assert.equal(crestKey(form), key, `${form} should be the ${key} crest`);
      assert.match(crestSvg(form, 22), new RegExp(`^<svg [^>]*data-faction="${key}"`));
    }
  }
  for (const stray of ['', null, undefined, 'nobody', 'faction_nobody', 'crest-nobody', 'the_vael', 'xvael']) {
    assert.equal(crestKey(stray), '', `${stray} is not a power`);
    assert.equal(crestSvg(stray, 22), '', `${stray} draws no crest`);
  }
});

test('every stroke is one of the hand\'s three weights, and every solid is solid', () => {
  const weights = new Set(Object.values(LINE));
  for (const key of CREST_KEYS) {
    const parts = crestParts(key);
    assert.ok(parts.length >= 2, `${key} has a frame and a device`);
    for (const part of parts) {
      if (part.fill === 'currentColor') assert.equal(part.stroke, 'none', `${key}: a solid is not also stroked`);
      else assert.ok(weights.has(part['stroke-width']), `${key}: a stroke of ${part['stroke-width']} is not a weight of the hand`);
    }
  }
});

test('below 20 px the hairlines go; at 20 px and above every part is drawn', () => {
  for (const key of CREST_KEYS) {
    const hairlines = crestParts(key).filter((part) => part['stroke-width'] === LINE.hairline).length;
    // one <svg>, one </svg>, and then one element per part
    const count = (size) => crestSvg(key, size).split('<').length - 3;
    assert.equal(count(38), crestParts(key).length, `${key} at 38 px`);
    assert.equal(count(22), crestParts(key).length, `${key} at 22 px`);
    assert.equal(count(14), crestParts(key).length - hairlines, `${key} at 14 px`);
  }
});

test('there is one set: nothing else in src/ui draws a faction crest', async () => {
  const root = new URL('../src/ui/', import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((name) => name.endsWith('.js') && name.replaceAll('\\', '/') !== 'orrery/crests.js');
  const offenders = [];
  for (const name of files) {
    const source = await readFile(new URL(name, root), 'utf8');
    if (/data-faction=|sx-ico--crest|FACTION_RAW|factionIcon\b|crest-\$\{/.test(source)) offenders.push(name);
  }
  assert.deepEqual(offenders, [], 'a second crest set');
  const marks = await readFile(new URL('../src/ui/deckplate/markPaths.js', import.meta.url), 'utf8');
  assert.doesNotMatch(marks, /"crest-[a-z_]+":/, 'the kit\'s hex-shield crests are wired again');
});

// Pixel truth at the sizes a crest is worn, with colour thrown away. Optional because it needs
// `sharp`; skipped (not passed) without it.
test('each crest keeps ink at the size it is worn, and no two read as one silhouette at 22 and 38 px', async (t) => {
  let sharp;
  try { sharp = createRequire(import.meta.url)('sharp'); } catch { t.skip('sharp is not installed'); return; }
  const silhouette = async (key, size) => {
    const svg = crestSvg(key, size).replace(/currentColor/g, 'white');
    const { data } = await sharp(Buffer.from(svg), { density: 72 }).flatten({ background: '#000' }).greyscale().resize(size, size).raw().toBuffer({ resolveWithObject: true });
    const mask = Array.from(data, (v) => (v > 60 ? 1 : 0));
    return { mask, ink: mask.reduce((a, b) => a + b, 0) };
  };
  for (const size of [38, 22, 14]) {
    for (const key of CREST_KEYS) {
      const { ink } = await silhouette(key, size);
      assert.ok(ink >= 20, `${key} draws something visible at ${size} px (${ink} px)`);
    }
  }
  for (const size of [38, 22]) {
    const masks = new Map();
    for (const key of CREST_KEYS) masks.set(key, (await silhouette(key, size)).mask);
    let worst = { iou: 0, pair: '' };
    for (let i = 0; i < CREST_KEYS.length; i++) {
      for (let j = i + 1; j < CREST_KEYS.length; j++) {
        const a = masks.get(CREST_KEYS[i]), b = masks.get(CREST_KEYS[j]);
        let inter = 0, union = 0;
        for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) inter++; if (a[k] || b[k]) union++; }
        const iou = inter / (union || 1);
        if (iou > worst.iou) worst = { iou, pair: `${CREST_KEYS[i]} / ${CREST_KEYS[j]}` };
      }
    }
    assert.ok(worst.iou < 0.7, `at ${size} px the closest pair, ${worst.pair}, overlaps ${worst.iou.toFixed(2)} as a silhouette`);
  }
});
