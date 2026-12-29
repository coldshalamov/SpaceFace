// What the page shows of a ship the haul breaks: the ship, then that ship's wreck on its way to its place, with no
// still copy between them. The break is a real one, and its own events are played to the page in each order they
// can arrive in: the kill waits for the picture to reach its tick, the haul's word does not.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { HAUL } from '../src/data/haul.js';
import { consumeBreakup } from '../src/systems/hullFracture.js';
import { KILL_HOLD_S } from '../src/render/feel.js';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { createShipMicroMotionTracker, globalShipMicroMotion as motion } from '../src/render/shipMicroMotion.js';
import { applySnapshotPoseToMesh } from '../src/render/snapshotFence.js';
import { createKillHoldPool, vfx } from '../src/render/vfx.js';
import { breakWithRock, sweepUp } from './helpers/rockBreak.mjs';

const DT = 1 / 60;
// The most a wreck may turn in one picture, in degrees: half a turn in the time it takes to land, or a loose spin.
const LANDING = 180 / HAUL.seatEaseTicks + 2, LOOSE = 10;
const level = (angle, message) => assert.ok(Math.abs(angle) < 1e-9, `${message}: ${angle}`);

/** A drawn body: a root the pose is written to and a hull inside it, as the renderer builds them. */
function body(entity) {
  const root = new THREE.Group(), hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  root.userData.hull = hull;
  root.add(hull);
  root.rotation.y = -entity.rot;
  return root;
}

/**
 * Draws a wreck as the renderer does, from its own row, and says in degrees how far its hull turned since the last
 * picture and how far it lies from its place.
 */
function filming(tracker = createShipMicroMotionTracker()) {
  const scenery = createInfrastructureMotionTracker(), drawn = new THREE.Quaternion(), last = new THREE.Quaternion();
  let root = null;
  // `still`: nothing moved, and then the renderer writes no pose.
  return (entity, now, still = false) => {
    // While the ship itself is still held in the picture its wreck is hidden, and turns nothing the eye can see.
    const { pos, rot, quat } = entity, first = !root?.visible;
    root ??= body(entity);
    if (!still) applySnapshotPoseToMesh(root, { presentedPose: () => ({ x: pos.x, y: pos.y || 0, z: pos.z, rot, bank: 0, pitch: 0,
      free: !!quat, qx: quat?.x, qy: quat?.y, qz: quat?.z, qw: quat?.w }) }, entity.id, null);
    tracker.updateDeathSpiral(entity, root, now, DT);
    scenery.updateWreckMotion(entity, root, now, DT);
    assert.ok(first || root.visible, 'once it is in the picture it stays there');
    root.updateMatrixWorld(true);
    root.userData.hull.getWorldQuaternion(drawn);
    const turn = first ? 0 : THREE.MathUtils.radToDeg(last.angleTo(drawn));
    last.copy(drawn);
    const off = THREE.MathUtils.radToDeg(drawn.angleTo(new THREE.Quaternion().setFromAxisAngle(root.up, -rot)));
    return { turn, off, aboard: entity.collides === false };
  };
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
    _onChainEntityKilled() {}, _onShipRcsPulse() {}, _onShipDeathPop() {}, _leanEffects: { spawnSpark() {} }, _weaponPresenterLocalizer: (x, z, out) => Object.assign(out, { x, z }),
    _queueExplosion() { fireballs++; } });
  motion.bindEvents(bus, id => state.entities.get(id));
  fx._subscribe();
  // The ship motion is one for the whole page: it forgets the last stage, and that this wreck was ever in it.
  bus.emit('run:started', {});
  motion.prune(new Set());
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
    /** The newest news has no such ship: its body leaves the page, though its kill may not have been told yet. */
    leave() {
      motion.releaseEntityMesh(foe.id);
      ship.removeFromParent();
    },
    /** The ship has left the picture and its wreck is in it. */
    picture(at) {
      state.simTime = now + at;
      ship.removeFromParent();
      scene.add(dead);
      motion.updateDeathSpiral(wreck, dead, state.simTime, DT);
      scenery.updateWreckMotion(wreck, dead, state.simTime, DT);
      fx._updatePendingDetonations();
      return { wreck: dead.visible, size: dead.scale.x, stills: scene.children.filter(part => part.name === 'KillHold').length, fireballs };
    },
  };
}

const HELD = { wreck: false, size: 1, stills: 1, fireballs: 0 }, SEEN = { wreck: true, size: 1, stills: 0, fireballs: 1 };

for (const whole of [false, true]) test(`a Wasp the rock breaks${whole ? ' into one whole wreck' : ''} is on its way to the ball in the very next picture, whichever word comes first`, async t => {
  const { heard, foe, aboard } = await breakWithRock(t, 'wasp_swarmer', { hear: ['entity:killed', 'haul:grew'], whole });
  if (whole) assert.equal(aboard.data.fracturePiece, undefined);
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
  h.fx.state.simTime = h.now - 2.1;
  told.grew(h);
  held(0, 'ids are used again: an old word is not about this ship');

  // However late a page that stalled gets to the kill, the wreck on the ball has no still copy beside it.
  for (const late of [0.19, 0.21, 0.5, 1.5]) {
    h = stage(true);
    told.grew(h);
    h.fx.state.simTime = h.now + late;
    told.lateKill(h);
    for (const at of [late, late + DT, late + 0.3]) assert.deepEqual(h.picture(at), SEEN, `the kill ${late} s late`);
  }
});

for (const whole of [false, true]) test(`a Wasp shot dead ${whole ? 'whole' : 'into halves'} is one ship in every picture, however late its kill is told`, async t => {
  const { heard, foe, aboard } = await breakWithRock(t, 'wasp_swarmer', { hear: ['entity:killed'], whole });
  const { p: kill } = heard.find(e => e.p.id === foe.id);
  const half = { fracturePiece: 'remainder', fractureVisual: { ...aboard.data.fractureVisual, sourceId: foe.id } };
  const wreck = { ...aboard, collides: true, data: { ...aboard.data, ...(whole ? null : half) } };
  // `late`: how far the picture is past the kill when it is told. `step`: the time from one picture to the next.
  for (const late of [0, 0.004, 0.012, 0.08, 0.4]) for (const step of [DT, 1 / 12, 0.15]) for (const left of [false, true]) {
    const h = page(t, { foe, wreck }), why = `told ${late} s late, a picture every ${step} s${left ? ', the ship gone before' : ''}`;
    // A page that has the news of the wreck before the picture has reached the kill shows the wreck from then on.
    if (left) {
      h.leave();
      assert.deepEqual(h.picture(-DT / 2), { wreck: true, size: 1, stills: 0, fireballs: 0 }, why);
    }
    h.fx.state.simTime = h.now + late;
    h.bus.emitCommittedPresentation('entity:killed', { ...kill, presentationCommitted: true });
    for (let at = late; at < late + 0.6; at += step) {
      const held = !left && at - late < KILL_HOLD_S;
      assert.deepEqual(h.picture(at), { wreck: !held, size: 1, stills: held ? 1 : 0, fireballs: at - late < KILL_HOLD_S ? 0 : 1 }, `${at} s: ${why}`);
    }
  }
});

test('a half of a ship is laid flat as it lands, lies still for as long as it rides, and rolls on from there when it is let go', async t => {
  const { foe, aboard } = await breakWithRock(t, 'wasp_swarmer');
  const tracker = createShipMicroMotionTracker(), scenery = createInfrastructureMotionTracker();
  const visual = { ...aboard.data.fractureVisual, sourceId: foe.id, bank: 0.6, pitch: 2 * Math.PI + 2, rollVel: 1.4, pitchVel: -3 };
  const wreck = { ...aboard, data: { ...aboard.data, fracturePiece: 'remainder', fractureVisual: visual } };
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

/** The live ship as the renderer draws it, rolling over from a knock. Returns how its hull lies against its heading. */
function drawTumbling(tracker, foe, now) {
  const root = body(foe), { hull } = root.userData;
  hull.rotation.set(0.6, 0, 2);
  tracker.updateCraftMicroMotion({ ...foe, alive: true, type: 'ship', bank: 0.6, pitch: 2, presentation: { tumble: { mode: 'tumbling' } } }, root, now, DT);
  assert.ok(Math.abs(hull.rotation.x) > 0.3 && Math.abs(hull.rotation.z) > 1, 'it is well over');
  return hull.quaternion.clone();
}
const degreesFrom = (seen, root) => {
  root.updateMatrixWorld(true);
  const drawn = root.userData.hull.getWorldQuaternion(new THREE.Quaternion());
  const heading = new THREE.Quaternion().setFromAxisAngle(root.up, root.userData.yaw);
  return THREE.MathUtils.radToDeg(heading.multiply(seen).angleTo(drawn));
};

test('a Wasp that dies whole goes over onto the ball from how it was last seen, in one movement', async t => {
  const { foe, aboard } = await breakWithRock(t, 'wasp_swarmer', { whole: true });
  const { killedAt } = aboard.data, root = body(aboard), flat = new THREE.Quaternion();
  const tracker = createShipMicroMotionTracker(), scenery = createInfrastructureMotionTracker();
  const seen = drawTumbling(tracker, foe, killedAt - DT);
  root.userData.yaw = -aboard.rot;
  const draw = age => {
    root.rotation.y = -aboard.rot; // the pose writer's part
    tracker.updateDeathSpiral(aboard, root, killedAt + age, DT);
    scenery.updateWreckMotion(aboard, root, killedAt + age, DT);
    assert.deepEqual([root.visible, root.scale.x], [true, 1]);
    return degreesFrom(flat, root);
  };
  let left = draw(0);
  assert.ok(degreesFrom(seen, root) < 0.01, `it starts as it was last seen, not ${degreesFrom(seen, root)} off`);
  for (let i = 1; i < HAUL.seatEaseTicks; i++) {
    const next = draw(i * DT);
    assert.ok(next < left && left - next < LANDING, `picture ${i}: ${left} to ${next}`);
    left = next;
  }
  for (let i = HAUL.seatEaseTicks + 1; i < 120; i++) assert.ok(draw(i * DT) < 1e-3, 'flat and still');
});

for (const floor of [false, true]) test(`a Wasp shot dead ${floor ? 'over the hall floor' : 'in open space'} is one ship in every picture, and its wreck goes on from it at its full size`, async t => {
  const tracker = createShipMicroMotionTracker(), scenery = createInfrastructureMotionTracker(), film = [];
  await sweepUp(t, 'wasp_swarmer', { floor, ticks: 60, watch: ({ bus, state }, foe) => {
    tracker.bindEvents(bus, id => state.entities.get(id));
    const seen = drawTumbling(tracker, foe, state.simTime);
    let root = null, wreck = null;
    return () => {
      wreck ??= state.entityList.find(e => e.type === 'wreck' && e.data.aftermath?.victimId === foe.id);
      if (!wreck || wreck.collides === false) return;
      root ??= body(wreck);
      applySnapshotPoseToMesh(root, { presentedPose: () => ({ ...wreck.pos, y: wreck.pos.y || 0, rot: wreck.rot, bank: 0, pitch: 0, free: !!wreck.quat,
        qx: wreck.quat?.x, qy: wreck.quat?.y, qz: wreck.quat?.z, qw: wreck.quat?.w }) }, wreck.id, null);
      root.userData.yaw = -wreck.rot;
      tracker.updateDeathSpiral(wreck, root, state.simTime, DT);
      scenery.updateWreckMotion(wreck, root, state.simTime, DT);
      film.push({ age: state.simTime - wreck.data.killedAt, visible: root.visible, size: root.scale.x, off: degreesFrom(seen, root) });
    };
  } });
  const first = film.findIndex(picture => picture.visible);
  assert.ok(film[0].age < 2 * DT + 1e-9 && first > 0 && film.length > first + 3, 'the film has the kill in it');
  for (const { age, visible, size } of film) assert.deepEqual([visible, size], [age >= KILL_HOLD_S - 1e-9, 1], `${age} s after the kill`);
  // On the floor the solver has the tilt of it. In open space it spins on from the ship's.
  if (!floor) assert.ok(film[first].off < 2 * LOOSE, `its first picture is ${film[first].off} from the ship's last`);
});

for (const [kind, floor, split = false] of [
  ['wasp_swarmer', false], ['bruiser_brawler', true], ['tether_control_raider', true],
  ['bruiser_brawler', true, true], ['tether_control_raider', true, true],
]) {
  test(`a ${kind}${split ? ' fragment' : ''} shot down ${floor ? 'over the hall floor' : 'in open space'} and swept up is laid in its place, and let go, with no jump`, async t => {
    const films = new Map();
    let id = null;
    await sweepUp(t, kind, { floor, watch: ({ bus, state }, foe) => {
      // Overkill now splits even a queued wreck. An already-shed hull still dies whole and spirals.
      if (floor && !split) consumeBreakup(foe);
      // Floor fragments have no cosmetic spiral. Start them banked before Rapier takes over,
      // so laying one flat is a real test even when the shot and the rock travel in the same plane.
      if (split) bus.on('entity:spawned', ({ entity }) => {
        if (entity.data?.fractureVisual?.sourceId !== foe.id) return;
        const { x, y, z, w } = new THREE.Quaternion().setFromEuler(new THREE.Euler(2, -entity.rot, 0, 'YXZ'));
        entity.quat = { x, y, z, w };
      });
      const tracker = createShipMicroMotionTracker();
      tracker.bindEvents(bus, one => state.entities.get(one));
      bus.on('haul:grew', p => { id ??= p.memberId; });
      return () => {
        for (const wreck of state.entityList) {
          if (wreck.type !== 'wreck') continue;
          if (!films.has(wreck.id)) {
            const source = split ? wreck.data.fractureVisual?.sourceId : wreck.data.aftermath?.victimId;
            films.set(wreck.id, { draw: filming(tracker), pictures: [], expected: source === foe.id && !!wreck.data.fracturePiece === split });
          }
          const { draw, pictures } = films.get(wreck.id);
          pictures.push(draw(wreck, state.simTime));
        }
      };
    } });
    assert.ok(films.get(id)?.expected, `the rock picked up the shot ship's ${split ? 'fragment' : 'whole wreck'}`);
    const { pictures } = films.get(id), on = pictures.findIndex(p => p.aboard), off = pictures.findIndex((p, i) => i > on && !p.aboard);
    assert.ok(on > 0 && pictures[on - 1].off > 90, `tilt before pickup at picture ${on}: ${pictures[on - 1]?.off} degrees`);
    assert.ok(off > on + HAUL.seatEaseTicks, `it rode long enough to settle, pickup ${on}, release ${off}`);
    assert.ok(pictures.length > off + 30, `only ${pictures.length - off} pictures after release`);
    for (const [i, { turn, off: tilt }] of pictures.entries()) {
      const landing = i >= on && i <= on + HAUL.seatEaseTicks;
      assert.ok(turn < (landing ? LANDING : LOOSE), `picture ${i - on} of the ride turns it ${turn}`);
      if (i > on + HAUL.seatEaseTicks && i < off) assert.ok(tilt < 1e-3, `picture ${i - on}: in its place, ${tilt} off`);
    }
    assert.ok(pictures.slice(off).every(p => p.turn < 3), 'let go, it drifts off from there');
  });
}

test('a wreck that lay tilted on the hall floor is laid flat from there, and one let go halfway stays as it was', async t => {
  const { aboard } = await breakWithRock(t, 'wasp_swarmer');
  const visual = { ...aboard.data.fractureVisual, bank: 0.6, pitch: 2, rollVel: 1.4, pitchVel: -3 };
  const attitude = new THREE.Quaternion().setFromEuler(new THREE.Euler(2.4, 1.2, -0.4));
  const lying = { x: attitude.x, y: attitude.y, z: attitude.z, w: attitude.w };
  for (const ship of [{ ...aboard.data, fractureVisual: visual }, { parentType: 'ship', killedAt: aboard.data.killedAt }]) {
    for (const ride of [2, HAUL.seatEaseTicks / 2]) {
      const wreck = { ...aboard, data: ship, collides: true, quat: lying }, draw = filming();
      let now = ship.killedAt + 5;
      for (let i = 0; i < 5; i++, now += DT) assert.ok(draw(wreck, now).turn < 1e-3, 'it lies still');
      Object.assign(wreck, { collides: false, quat: null });
      let shown = draw(wreck, now);
      assert.ok(shown.turn < 1e-3, `picked up as it lay, not turned ${shown.turn}`);
      for (let i = 1, last = shown.off; i <= ride * (ride === 2 ? 60 : 1); i++, last = shown.off) {
        shown = draw(wreck, now += DT);
        assert.ok(shown.turn < LANDING && (shown.off < last || last < 1e-3), 'one movement down');
      }
      if (ride === 2) assert.ok(shown.off < 1e-3, 'flat in its place');
      wreck.collides = true;
      for (let i = 0; i < 30; i++) assert.ok((shown = draw(wreck, now += DT)).turn < LOOSE, `let go, it turned ${shown.turn}`);
    }
  }
});

test('a whole ship aboard goes to the yaw and tilt of its place at its full size, and its thrusters are dead', () => {
  const file = { hulkCollisionFile: 'wholeships/mule_production_v1.glb', hulkCollisionProfile: 'warm-freighter:mule:packaged-fit-v1' };
  for (const profile of [file, {}]) for (const loose of [0, 0.05, 0.3, 2]) {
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
      const turn = THREE.MathUtils.radToDeg(last.angleTo(root.quaternion));
      last.copy(root.quaternion);
      return turn;
    };
    const last = root.quaternion.clone();
    let age = 0;
    for (; age < loose; age += DT) assert.ok(draw(age) < LOOSE, 'a loose wreck turns smoothly from the first to the last of its spin');
    wreck.collides = false;
    sent.length = 0;
    const landed = loose === 0 ? age : age + HAUL.seatEaseTicks / 60 + DT / 2;
    for (const end = age + 2; age < end; age += DT) {
      wreck.rot += 0.1;
      const turn = draw(age);
      assert.equal(root.visible, true);
      assert.deepEqual(root.scale.toArray(), [2, 2, 2]);
      if (age < landed) {
        assert.ok(loose === 0 || turn < LANDING + 6, `it lands in one movement, not a jump of ${turn}`);
        continue;
      }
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

test('a wreck spinning on the hall floor turns smoothly whichever way it faces, and comes to rest', () => {
  const tracker = createShipMicroMotionTracker(), draw = filming(tracker);
  tracker.bindEvents({ on: () => () => {}, emit() {} });
  const wreck = { id: 9, type: 'wreck', alive: true, collides: true, pos: { x: 100, y: -12, z: 200 }, rot: 0, radius: 8, data: { parentType: 'ship', killedAt: 5 } };
  tracker.updateCraftMicroMotion({ id: 7, type: 'ship', pos: wreck.pos, vel: { x: 0, z: 0 }, rot: 0, radius: 8, data: {} }, body(wreck), 5, DT, {});
  tracker.onKilled({ id: 7, type: 'ship', pos: wreck.pos, radius: 8 });
  let round = 0;
  for (let i = 0; i < 150; i++) {
    wreck.rot = 0.7 + i * 0.01;
    wreck.quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, -wreck.rot, 0.03));
    const { turn } = draw(wreck, 5 + i * DT);
    round += turn;
    assert.ok(turn < LOOSE, `picture ${i} turns it ${turn}`);
  }
  assert.ok(round > 360, 'and it did spin');
  let now = 5 + 150 * DT;
  for (let i = 0; i < 20; i++) assert.ok(draw(wreck, now += DT, true).turn < 1e-3, 'at rest it keeps the turn its spin ended with');
  // And from rest it is laid in its place as well, also when its place does not move.
  Object.assign(wreck, { quat: null, collides: false });
  assert.ok(draw(wreck, now += DT).turn < 1e-3);
  let shown = null;
  for (let i = 0; i < HAUL.seatEaseTicks + 1; i++) assert.ok((shown = draw(wreck, now += DT, true)).turn < LANDING);
  assert.ok(shown.off < 1e-3, `it lies in its place, not ${shown.off} off`);
});

test('a mission\'s wreck that nothing can touch still drifts', () => {
  const scenery = createInfrastructureMotionTracker();
  const wreck = { id: 9, type: 'wreck', collides: false, pos: { x: 0, z: 0 }, rot: 0, radius: 9, data: { parentType: 'ship' } };
  const root = body(wreck);
  for (let i = 1; i < 30; i++) scenery.updateWreckMotion(wreck, root, i * DT, DT);
  assert.notEqual(root.children[0].rotation.y, 0);
});
