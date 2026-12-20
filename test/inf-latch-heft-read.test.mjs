// inf-latch-heft-read (WF-12): the Line's bite reads what it caught. The anchor end of the latch
// used to fire one white spark disc for every body; it wore the caught body's substance
// (grit / glitter / glints / sparks, via the shared impact classifier) and its heft (the HUD F4
// bridle share, on the HUD's own thresholds): loose bodies spray more and faster with no ring,
// heavy ones throw fewer, bigger, slower chunks and roll a ring sized to their own radius.
//
// FX-34 landing migration: the live latch handler no longer consumes this planner — the disc,
// paired flashes, travelling streak and anchor/seating mark are deliberately retired, and
// _onTetherLatch now only resets apex/chain/arc/swing/blade and feeds one shield bite. The
// planner module is retained (see the FX34-migration report for the grep evidence: its only
// remaining src reference is the generated preload list in src/ui/gameGraphModules.js, outside
// this job's write set), so the pure planner unit tests below stay; the live-latch picture tests
// are replaced with the new latch contract (reset + one shield bite, no sprite burst).
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LATCH_DISC_C0,
  LATCH_HEFT_SPRAY,
  latchBodyMass,
  latchHeftBand,
  latchHeftPlan,
  latchHeftShare,
  latchHeftSprayKey,
} from '../src/render/vfx/latchHeftRead.js';
import { createTetherCableEventMethods } from '../src/render/vfx/tetherCableEventMethods.js';
import {
  clearShieldContacts,
  hasShieldContact,
  readShieldContacts,
} from '../src/render/weapons/shieldContacts.js';
import { massPreviewRead } from '../src/ui/line/model.js';

const SHIP_MASS = 100;

function rock(id, mass, data = {}, extra = {}) {
  return { id, type: 'asteroid', alive: true, pos: { x: 200, z: 0 }, radius: 12, mass, data, ...extra };
}

test('heft bands sit on the HUD F4 thresholds, so the picture and the words agree', () => {
  const words = { anchor: "WON'T BUDGE", heavy: 'HEAVY HAUL', even: 'EVEN PULL', loose: 'SWINGS LOOSE' };
  for (const mass of [10, 40, 60, 99, 150, 300, 500, 2000]) {
    const band = latchHeftBand(latchHeftShare(mass, SHIP_MASS));
    const hud = massPreviewRead({ mass }, SHIP_MASS);
    assert.ok(hud.word.endsWith(words[band]), `mass ${mass}: band ${band} vs HUD '${hud.word}'`);
  }
  assert.equal(latchHeftBand(NaN), null, 'no mass, no band');
  assert.equal(latchHeftShare(50, 0), NaN);
  assert.equal(latchBodyMass({ physicsBody: { mass: 70 }, mass: 5 }), 70, 'the coupled physics mass wins');
  assert.equal(latchBodyMass({ mass: 5 }), 5);
  assert.ok(Number.isNaN(latchBodyMass({})));
});

test('substance comes from the shared impact classifier', () => {
  assert.equal(latchHeftSprayKey(rock(1, 50, { substance: 'silicate' })), 'rock');
  assert.equal(latchHeftSprayKey(rock(1, 50, { substance: 'ice' })), 'ice');
  assert.equal(latchHeftSprayKey(rock(1, 50, { material: 'cryo' })), 'ice');
  assert.equal(latchHeftSprayKey(rock(1, 50, { material: 'crystal' })), 'ceramic');
  assert.equal(latchHeftSprayKey(rock(1, 50, { material: 'metal' })), 'metal');
  assert.equal(latchHeftSprayKey(rock(1, 50)), 'rock', 'a bare rock is rock');
  assert.equal(latchHeftSprayKey({ id: 2, type: 'ship', pos: { x: 0, z: 0 } }), 'metal', 'a hull sheds sparks');
  assert.equal(latchHeftSprayKey({ id: 3, type: 'pickup', pos: { x: 0, z: 0 } }), null, 'unknown claims nothing');
});

test('plan: loose bodies spray more and faster with no ring; heavy ones roll a radius-sized ring', () => {
  const ship = { mass: SHIP_MASS };
  const loose = latchHeftPlan(rock(1, 20, { substance: 'ice' }), ship, false, {});
  const heavy = latchHeftPlan(rock(2, 200, { substance: 'ice' }), ship, false, {});
  const anchor = latchHeftPlan(rock(3, 2000, { substance: 'ice' }), ship, false, {});
  assert.equal(loose.band, 'loose');
  assert.equal(loose.ringLive, false, 'a body that swings loose seats no load');
  assert.ok(loose.countMul > heavy.countMul && heavy.countMul > anchor.countMul, 'heavier throws fewer');
  assert.ok(loose.speedMul > heavy.speedMul && heavy.speedMul > anchor.speedMul, 'heavier throws slower');
  assert.ok(anchor.sizeMul > heavy.sizeMul && heavy.sizeMul > loose.sizeMul, 'heavier throws bigger chunks');
  assert.ok(heavy.ringLive && anchor.ringLive);
  assert.equal(heavy.ringSize0, 24, 'the ring leaves the hull edge (full width = 2 × radius)');
  assert.ok(anchor.ringSize1 > heavy.ringSize1 && anchor.ringLife > heavy.ringLife, 'won\'t budge rolls widest and slowest');
  const big = latchHeftPlan(rock(4, 200, { substance: 'ice' }, { radius: 40 }), ship, false, {});
  assert.ok(big.ringSize1 > heavy.ringSize1 * 3, 'a big body reads big');
  const mountain = latchHeftPlan(rock(5, 1e6, {}, { radius: 900 }), ship, false, {});
  assert.ok(mountain.ringSize1 <= 2 * 90 * 2.0 + 1e-9, 'the ring reach is clamped');
});

test('plan: substance owns the palette; unknown surface with a mass keeps the white disc', () => {
  const ship = { mass: SHIP_MASS };
  const ice = latchHeftPlan(rock(1, 100, { substance: 'ice' }), ship, false, {});
  const grit = latchHeftPlan(rock(2, 100, { substance: 'silicate' }), ship, false, {});
  assert.equal(ice.c0, LATCH_HEFT_SPRAY.ice.c0);
  assert.equal(grit.c0, LATCH_HEFT_SPRAY.rock.c0);
  assert.ok(ice.speedMul > grit.speedMul, 'ice glitters faster than grit');
  assert.ok(grit.lifeMul > ice.lifeMul, 'grit hangs longer than glitter');
  const pod = latchHeftPlan({ id: 9, type: 'pickup', pos: { x: 0, z: 0 }, radius: 3, mass: 300 }, ship, false, {});
  assert.equal(pod.live, true);
  assert.equal(pod.c0, LATCH_DISC_C0, 'unknown surface keeps today\'s disc colour');
  assert.equal(pod.c1, null);
  assert.equal(pod.ringLive, true, 'but its mass still seats a ring');
  const nothing = latchHeftPlan({ id: 10, type: 'pickup', pos: { x: 0, z: 0 } }, ship, false, {});
  assert.equal(nothing.live, false, 'no surface and no mass claims nothing');
  const noMass = latchHeftPlan(rock(11, undefined, { substance: 'ice' }), ship, false, {});
  assert.equal(noMass.live, true);
  assert.equal(noMass.ringLive, false, 'no ring without a mass to justify it');
});

test('plan: reduced motion stretches the read, never silences it', () => {
  const ship = { mass: SHIP_MASS };
  const full = latchHeftPlan(rock(1, 400, { substance: 'ice' }), ship, false, {});
  const calm = latchHeftPlan(rock(1, 400, { substance: 'ice' }), ship, true, {});
  assert.ok(calm.countMul > 0 && calm.countMul < full.countMul);
  assert.ok(calm.speedMul < full.speedMul);
  assert.ok(calm.lifeMul > full.lifeMul, 'spray lives longer');
  assert.ok(calm.ringLive && calm.ringLife > full.ringLife && calm.ringOp < full.ringOp && calm.ringOp > 0);
});

// ---- the live latch handler (FX-34 contract) --------------------------------------------
// Retired behaviours these tests replace: the substance/heft spark disc at the anchor, the
// paired endpoint flashes, the travelling streak, the seating bite sprite, and the captured-
// point flash for a delayed latch whose target id was recycled. FX-34 deliberately retires
// every sprite of the latch picture: _onTetherLatch now resets apex/chain/arc/swing/blade and
// feeds exactly one shield bite (the ribbon supplies the travelling light). These tests drive
// the real handler with a stub host carrying the real resets the production host has.

function latchHost(entities, { reduced = false } = {}) {
  const methods = createTetherCableEventMethods({
    clearMasslineReleaseTarget: () => {},
    clamp01Finite: (v) => (Number.isFinite(v) ? v : 0),
    masslineChainNoteRelease: () => {},
    releaseClassification: (c) => c ?? null,
    sameTetherIdentity: (a, b) => a === b,
  });
  const resets = [];
  const particles = [];
  const sprites = [];
  const host = Object.assign({}, methods, {
    _scene: {},
    state: { playerId: 'p', render: {} },
    helpers: { player: () => entities.get('p') || null },
    _ent: (id) => entities.get(id) || null,
    _resetApexFlare: () => resets.push('apex'),
    _resetMasslineChainReadout: () => resets.push('chain'),
    _resetMasslineReleaseArc: () => resets.push('arc'),
    _resetMasslineSwingTrace: () => resets.push('swing'),
    _resetMonofilamentBlade: () => resets.push('blade'),
    _emitJuiceCue: () => {},
    _causeNow: () => 0,
    _isReduced: () => reduced,
    _spawnParticle: (...args) => particles.push(args),
    _spawnSprite: (...args) => sprites.push(args),
    _eventLight: (...args) => sprites.push(args),
    _spawnProjectileTrailStreak: (...args) => sprites.push(args),
  });
  return { host, resets, particles, sprites };
}

function world(target) {
  return new Map([
    ['p', { id: 'p', type: 'ship', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 6, mass: SHIP_MASS }],
    [target.id, target],
  ]);
}

function litSlots(id) {
  const wire = readShieldContacts(id, new Float32Array(16));
  if (!wire) return [];
  const lit = [];
  for (let i = 0; i < 4; i++) if (wire[i * 4 + 3] > 0.01) lit.push(i);
  return lit;
}

test('FX-34 live latch: a shielded hull gets the resets and exactly one shield bite, no sprite burst', () => {
  const hull = { id: 'fx34-shielded', type: 'ship', alive: true, pos: { x: 200, z: 0 }, radius: 8, mass: 120, shield: 40 };
  clearShieldContacts(hull.id);
  const { host, resets, particles, sprites } = latchHost(world(hull));
  host._onTetherLatch({ actorId: 'p', targetId: hull.id });
  assert.deepEqual(resets, ['apex', 'chain', 'arc', 'swing', 'blade'],
    'FX-34: the latch resets apex/chain/arc/swing/blade before anything else');
  assert.equal(particles.length, 0, 'FX-34: no spark disc is spawned at the anchor any more');
  assert.equal(sprites.length, 0, 'FX-34: no flash/streak/anchor-mark sprite burst on latch');
  assert.equal(litSlots(hull.id).length, 1, 'FX-34: exactly one shield contact carries the latch bite');
  assert.equal(hasShieldContact(hull.id), true);
  const wire = readShieldContacts(hull.id, new Float32Array(16));
  assert.ok(wire[0] < 0, 'FX-34: the bite aims back at the biting hull (owner due west)');
  assert.equal(host._lineShieldBiteAt, 0, 'FX-34: the bite stamps the sustain clock');
  clearShieldContacts(hull.id);
});

test('FX-34 live latch: an unshielded body still resets, and claims no contact', () => {
  const body = rock('fx34-rock', 2000, { substance: 'ice' });
  clearShieldContacts(body.id);
  const { host, resets, particles, sprites } = latchHost(world(body));
  host._onTetherLatch({ actorId: 'p', targetId: body.id });
  assert.deepEqual(resets, ['apex', 'chain', 'arc', 'swing', 'blade']);
  assert.equal(particles.length, 0, 'FX-34: the heft spray disc is retired for every body, heavy or loose');
  assert.equal(sprites.length, 0, 'FX-34: no seating-bite sprite for a heavy body any more');
  assert.equal(hasShieldContact(body.id), false, 'FX-34: no shield, no bite');
  assert.equal(host._lineShieldBiteAt, undefined, 'FX-34: no live bite, no sustain stamp');
});

test('FX-34 live latch: reduced motion keeps the one shield bite', () => {
  const hull = { id: 'fx34-reduced', type: 'ship', alive: true, pos: { x: 150, z: 0 }, radius: 8, mass: 120, shield: 40 };
  clearShieldContacts(hull.id);
  const { host, sprites } = latchHost(world(hull), { reduced: true });
  host._onTetherLatch({ actorId: 'p', targetId: hull.id });
  assert.equal(sprites.length, 0, 'FX-34: reduced latch spawns no sprite either');
  assert.equal(litSlots(hull.id).length, 1, 'FX-34: reduced motion halves the bite, never silences it');
  clearShieldContacts(hull.id);
});

test('FX-34 live latch: a seated socket aims the bite at the attachment point, not the hull centre', () => {
  const hull = { id: 'fx34-seated', type: 'ship', alive: true, pos: { x: 200, z: 0 }, radius: 8, mass: 120, shield: 40 };
  clearShieldContacts(hull.id);
  const { host } = latchHost(world(hull));
  host._onTetherLatch({ actorId: 'p', targetId: hull.id, targetX: 200, targetZ: 50 });
  const wire = readShieldContacts(hull.id, new Float32Array(16));
  assert.equal(litSlots(hull.id).length, 1, 'FX-34: one seated bite');
  assert.ok(wire[2] > 0 && Math.abs(wire[2]) > Math.abs(wire[0]),
    'FX-34: the bite aims from the seated socket north of the hull centre (dominant +z, toward the socket)');
  clearShieldContacts(hull.id);
});

test('FX-34 live latch: a generation-mismatched (recycled) target claims nothing — the captured-point flash is retired', () => {
  const replacement = rock('fx34-anchor', 100, {}, { occupantGeneration: 4, shield: 100 });
  const entities = world(replacement);
  entities.get('p').occupantGeneration = 1;
  clearShieldContacts(replacement.id);
  const { host, resets, particles, sprites } = latchHost(entities);
  host._onTetherLatch({
    actorId: 'p', ownerGeneration: 1, targetId: 'fx34-anchor', targetGeneration: 3,
    sourceX: 8, sourceZ: 2, targetX: 42, targetZ: 9,
  });
  assert.deepEqual(resets, [], 'FX-34: a stale-generation latch does not even reset');
  assert.equal(sprites.length, 0, 'FX-34: no flash at the captured point for a recycled id any more');
  assert.equal(particles.length, 0);
  assert.equal(hasShieldContact(replacement.id), false);
  assert.equal(host._lineShieldBiteAt, undefined);
});
