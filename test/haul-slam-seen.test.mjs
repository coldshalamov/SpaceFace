// What the page shows of a ship the haul breaks: the ship, then that ship's wreck on its way to its place, with no
// still copy between them. The break is a real one, and its own events are played to the page in each order they
// can arrive in: the kill waits for the picture to reach its tick, the haul's word does not.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { KILL_HOLD_S } from '../src/render/feel.js';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { createShipMicroMotionTracker, globalShipMicroMotion as motion } from '../src/render/shipMicroMotion.js';
import { createKillHoldPool, vfx } from '../src/render/vfx.js';
import { breakWithRock } from './helpers/rockBreak.mjs';

const DT = 1 / 60;
const level = (angle, message) => assert.ok(Math.abs(angle) < 1e-9, `${message}: ${angle}`);

/** A drawn body: a root the pose is written to and a hull inside it, as the renderer builds them. */
function body(entity) {
  const root = new THREE.Group(), hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  root.userData.hull = hull;
  root.add(hull);
  root.rotation.y = -entity.rot;
  return root;
}

/** The shipping subscriptions of the effects and the ship motion on one bus, and a picture in the renderer's order. */
function page(t, { foe, wreck }) {
  const bus = createBus(), scene = new THREE.Scene(), scenery = createInfrastructureMotionTracker();
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 } };
  const now = wreck.data.killedAt;
  const state = { mode: 'flight', playerId: 1, tick: 0, simTime: now, render: {}, settings: { video: {} },
    entities: new Map([[1, pilot], [foe.id, foe], [wreck.id, wreck]]) };
  let fireballs = 0;
  const fx = Object.assign(Object.create(vfx), { state, bus, _scene: scene, _subs: [],
    _heldShots: [], _freeKillParts: createKillHoldPool(), _pendingDetonations: [], _detonationCount: 0,
    _emitJuiceCue() {}, _spawnSprite() {}, _flashLight() {}, _emitContactLight() {}, _noteKillHandoff() {},
    _onChainEntityKilled() {}, _leanEffects: { spawnSpark() {} }, _weaponPresenterLocalizer: (x, z, out) => Object.assign(out, { x, z }),
    _queueExplosion() { fireballs++; } });
  motion.bindEvents(bus, id => state.entities.get(id));
  fx._subscribe();
  bus.emit('run:started', {}); // the ship motion is one for the whole page: it forgets the last stage
  t.after(() => {
    fx._resetPendingDetonations();
    for (const off of fx._subs) off();
    motion.unbindEvents();
    motion.prune(new Set());
  });
  const ship = body(foe), dead = body(wreck);
  scene.add(ship);
  motion.updateCraftMicroMotion({ ...foe, alive: true, type: 'ship' }, ship, now - DT, DT);
  scene.updateMatrixWorld();
  return {
    bus, fx, now,
    /** The ship has left the picture and its wreck is in it. */
    picture(at) {
      state.simTime = now + at;
      ship.removeFromParent();
      scene.add(dead);
      motion.updateDeathSpiral(wreck, dead, state.simTime, DT);
      scenery.updateWreckMotion(wreck, dead, state.simTime, DT);
      fx._updatePendingDetonations();
      return { wreck: dead.visible, stills: scene.children.filter(part => part.name === 'KillHold').length, fireballs };
    },
  };
}

const HELD = { wreck: false, stills: 1, fireballs: 0 }, SEEN = { wreck: true, stills: 0, fireballs: 1 };

test('a Wasp the rock breaks is on its way to the ball in the very next picture, whichever word comes first', async t => {
  const { heard, foe, aboard } = await breakWithRock(t, 'wasp_swarmer', { hear: ['entity:killed', 'haul:grew'] });
  const { p: kill, tick: killedOn } = heard.find(e => e.name === 'entity:killed' && e.p.id === foe.id);
  const { p: grew, tick: grewOn } = heard.find(e => e.name === 'haul:grew');
  assert.deepEqual([grew.victimId, grew.memberId], [foe.id, aboard.id], 'the haul names the ship and its wreck');
  assert.ok(grewOn - killedOn <= 1 && KILL_HOLD_S > DT, 'and says so well inside the time a kill is held');

  /** The same Wasp on a fresh page. `landed`: does its row already say that it has no collider? */
  const stage = (landed = false) => page(t, { foe, wreck: { ...aboard, collides: !landed } });
  const told = {
    kill: h => h.bus.emit('entity:killed', kill),
    // The worker's copy of the kill, let through once the picture has reached it.
    lateKill: h => h.bus.emitCommittedPresentation('entity:killed', { ...kill, presentationCommitted: true }),
    grew: (h, over) => h.bus.emit('haul:grew', { ...grew, ...over }),
  };
  for (const [name, order] of Object.entries({
    'kill, then haul': ['kill', 'grew'], 'haul, then kill': ['grew', 'kill'], 'haul, then the worker\'s kill': ['grew', 'lateKill'],
    'the worker\'s kill, then haul': ['lateKill', 'grew'],
  })) for (const landed of [false, true]) {
    const h = stage(landed);
    for (const word of order) told[word](h);
    assert.deepEqual(h.picture(0), SEEN, name + ', in one picture');
    for (const at of [DT, KILL_HOLD_S / 2, KILL_HOLD_S, 0.3]) assert.deepEqual(h.picture(at), SEEN, `${name}: nothing comes back at ${at}`);
  }

  // A picture apart, the kill first: held for that one picture, and freed on the next.
  let h = stage();
  told.lateKill(h);
  assert.deepEqual(h.picture(0), HELD);
  told.grew(h);
  assert.deepEqual(h.picture(DT), SEEN);
  assert.deepEqual(h.picture(0.3), SEEN);
  // The haul first: its wreck shows at once, and the kill adds a fireball and no still.
  h = stage();
  told.grew(h);
  assert.deepEqual(h.picture(0), { ...SEEN, fireballs: 0 });
  told.lateKill(h);
  assert.deepEqual(h.picture(DT), SEEN);

  // Every other kill is held as it was: a gun kill, a loose wreck picked up, and a word too old to be about it.
  const held = (at, why) => {
    h.fx.state.simTime = h.now + at;
    told.lateKill(h);
    assert.deepEqual(h.picture(at), HELD, why);
  };
  h = stage();
  held(0, 'a gun kill');
  told.grew(h, { victimId: null });
  assert.deepEqual(h.picture(KILL_HOLD_S - 0.001), HELD, 'to the end');
  assert.deepEqual(h.picture(KILL_HOLD_S + 0.001), SEEN);
  h = stage();
  told.grew(h);
  h.bus.emit('run:started', {});
  held(0, 'a new run remembers nothing');
  h = stage();
  h.fx.state.simTime = h.now - 0.21;
  told.grew(h);
  held(0, 'the word is gone after a fifth of a second');
});

test('the Wasp is laid flat as it lands, lies still for as long as it rides, and rolls on from there when it is let go', async t => {
  const { aboard } = await breakWithRock(t, 'wasp_swarmer');
  const tracker = createShipMicroMotionTracker(), scenery = createInfrastructureMotionTracker();
  const visual = { ...aboard.data.fractureVisual, bank: 0.6, pitch: 2 * Math.PI + 2, rollVel: 1.4, pitchVel: -3 };
  const wreck = { ...aboard, data: { ...aboard.data, fractureVisual: visual } };
  assert.equal(wreck.collides, false);
  const root = body(wreck), { hull } = root.userData, yaw = root.rotation.y;
  const draw = age => {
    tracker.updateDeathSpiral(wreck, root, wreck.data.killedAt + age, DT);
    scenery.updateWreckMotion(wreck, root, wreck.data.killedAt + age, DT);
    assert.deepEqual([root.visible, root.rotation.y, root.scale.x], [true, yaw, 1]);
    return [hull.rotation.x, hull.rotation.z];
  };
  let [bank, pitch] = draw(0);
  assert.ok(Math.abs(bank - 0.6) < 1e-6 && Math.abs(pitch - 2) < 1e-6, 'it starts as it was last seen');
  for (let age = DT; age < 0.1; age += DT) {
    const next = draw(age);
    assert.ok(next[0] < bank && next[1] < pitch, 'one movement down');
    [bank, pitch] = next;
  }
  for (let age = 0.11; age < 2; age += DT) for (const tilt of draw(age)) level(tilt, 'flat and still');
  wreck.collides = true;
  let last = draw(2);
  for (const tilt of last) assert.ok(Math.abs(tilt) < 0.1, 'no jump when it is let go');
  for (let age = 2 + DT; age < 2.5; age += DT) {
    const next = draw(age);
    assert.ok(next[0] > last[0] && next[1] < last[1], 'it tumbles off');
    last = next;
  }
});

test('a whole ship aboard keeps the yaw and tilt of its place at its full size, and its thrusters are dead', () => {
  const file = { hulkCollisionFile: 'wholeships/mule_production_v1.glb', hulkCollisionProfile: 'warm-freighter:mule:packaged-fit-v1' };
  for (const profile of [file, {}]) for (const loose of [0, 0.05, 0.3]) {
    const tracker = createShipMicroMotionTracker(), scenery = createInfrastructureMotionTracker(), sent = [];
    tracker.bindEvents({ on: () => () => {}, emit: name => sent.push(name) });
    const wreck = { id: 9, type: 'wreck', alive: true, collides: loose === 0 ? false : true, pos: { x: 100, z: 200 }, rot: 0.5, radius: 8,
      data: { parentType: 'ship', hulkOfDefId: 'ship_mule', killedAt: 5, ...profile } };
    const root = body(wreck), child = root.children[0];
    root.scale.set(2, 2, 2);
    tracker.updateCraftMicroMotion({ id: 7, type: 'ship', pos: wreck.pos, vel: { x: 0, z: 0 }, rot: 0, radius: 8, data: {} }, body(wreck), 5, DT, {});
    tracker.onKilled({ id: 7, type: 'ship', pos: wreck.pos, radius: 8 });
    const draw = age => {
      root.rotation.y = -wreck.rot; // the pose writer's part
      tracker.updateDeathSpiral(wreck, root, 5 + age, DT);
      scenery.updateWreckMotion(wreck, root, 5 + age, DT);
    };
    let age = 0;
    for (; age < loose; age += DT) draw(age);
    wreck.collides = false;
    sent.length = 0;
    for (const end = age + 2; age < end; age += DT) {
      wreck.rot += 0.1;
      draw(age);
      assert.equal(root.visible, true);
      assert.deepEqual(root.scale.toArray(), [2, 2, 2]);
      assert.deepEqual([root.rotation.x, root.rotation.y, root.rotation.z], [0, -wreck.rot, 0]);
      assert.deepEqual([child.rotation.x, child.rotation.y, child.rotation.z], [0, 0, 0]);
    }
    assert.deepEqual(sent, [], 'no thruster fires and nothing pops');
    // Let go, it is loose wreckage again: no second growth, no spin, and the slow drift it always had.
    wreck.collides = true;
    for (let i = 0; i < 60; i++, age += DT) draw(age);
    assert.deepEqual(root.scale.toArray(), [2, 2, 2]);
    assert.deepEqual([root.rotation.x, root.rotation.y, root.rotation.z], [0, -wreck.rot, 0]);
    assert.equal(child.rotation.y !== 0, profile !== file);
    assert.ok(!sent.includes('ship:rcsPulse'));
  }
});

test('a mission\'s wreck that nothing can touch still drifts', () => {
  const scenery = createInfrastructureMotionTracker();
  const wreck = { id: 9, type: 'wreck', collides: false, pos: { x: 0, z: 0 }, rot: 0, radius: 9, data: { parentType: 'ship' } };
  const root = body(wreck);
  for (let i = 1; i < 30; i++) scenery.updateWreckMotion(wreck, root, i * DT, DT);
  assert.notEqual(root.children[0].rotation.y, 0);
});
