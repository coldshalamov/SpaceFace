// FX-34: a live latch resets apex/chain/arc/swing/blade and feeds exactly one shield bite. The old
// spark disc, flashes, streak and seating mark at the anchor stay retired.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createTetherCableEventMethods } from '../src/render/vfx/tetherCableEventMethods.js';
import {
  clearShieldContacts,
  hasShieldContact,
  readShieldContacts,
} from '../src/render/weapons/shieldContacts.js';

const SHIP_MASS = 100;

function rock(id, mass, data = {}, extra = {}) {
  return { id, type: 'asteroid', alive: true, pos: { x: 200, z: 0 }, radius: 12, mass, data, ...extra };
}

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
    _resetMasslineReleaseToken: () => resets.push('token'),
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
  assert.deepEqual(resets, ['apex', 'chain', 'token', 'swing', 'blade'],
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
  assert.deepEqual(resets, ['apex', 'chain', 'token', 'swing', 'blade']);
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
