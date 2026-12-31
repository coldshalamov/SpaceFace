// How ships lean: another ship by its turn, drawn by shipMicroMotion.js; yours into whatever really pushes
// it sideways (src/core/flight/hullLean.js), flown here through the real keys, helm, Rope and Rapier solve.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { clearHullLean, stepHullLean } from '../src/core/flight/hullLean.js';
import { hullFeelOf } from '../src/data/hullFeel.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIPS } from '../src/data/ships.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';

test('the damage router holds one moving Wasp, then releases a hull-length-scaled impulse, but never holds yours', () => {
  for (const [heavy, yours] of [[false, false], [true, false], [false, true], [true, true]]) {
    const bus = createBus();
    const tracker = createShipMicroMotionTracker();
    const victim = { id: 3, type: 'ship', team: 2, alive: true, occupantGeneration: 7,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 10, mass: 18,
      hull: 100, hullMax: 100, armorHp: 0, shield: 100, shieldMax: 100, data: { defId: 'ship_wasp' } };
    const state = { tick: 1, playerId: yours ? 3 : 1, combat: { traces: [] },
      entities: new Map([[3, victim], [2, { id: 2, team: 1, alive: true, type: 'ship' }]]),
      settings: { gameplay: { difficulty: 'veteran' } } };
    const damage = createDamageRouter({ state, catalog: createCombatCatalog(), bus, helpers: {} }, { schedule() {} });
    tracker.bindEvents(bus, id => state.entities.get(id));
    const root = new THREE.Group();
    const hull = root.userData.hull = new THREE.Group();
    root.add(hull);
    const pose = t => {
      root.position.x = victim.pos.x;
      root.rotation.y = -victim.rot;
      tracker.updateCraftMicroMotion(victim, root, t, .01, { playerId: state.playerId });
      return hull.getWorldPosition(new THREE.Vector3());
    };
    pose(.99);
    const weaponId = heavy ? 'wpn_concussion_cannon_m' : 'wpn_concussion_cannon_s';
    damage({ attackerId: 2, targetId: 3, origin: { kind: 'weapon', weaponId },
      packet: scalarHitToDamagePacket({ damage: 5, damageType: 'kinetic', pos: { x: 0, z: -10 },
        approach: { x: 0, z: .5 }, normal: { x: 0, z: -1 } }) });
    assert.ok(victim.shield < 100 && victim.hull === 100);
    const contact = pose(1);
    victim.pos.x = 1;
    victim.rot = .25;
    if (yours) {
      for (const t of [1.01, 1.049, 1.05, 1.11, 1.171]) {
        assert.ok(pose(t).distanceTo(root.position) < .5, `your ship is drawn where it is at ${t}`);
      }
      tracker.unbindEvents();
      continue;
    }
    assert.ok(pose(1.049).distanceTo(contact) < 1e-6, 'root motion does not drag the held pose');
    const snap = pose(1.05);
    const distance = heavy ? 6 : 3;
    assert.ok(Math.abs(snap.z - distance) < .001, 'world push survives the turn');
    assert.ok(Math.abs(pose(1.11).z - distance * .5) < .35, 'eases halfway back in 60 ms');
    assert.ok(Math.abs(pose(1.171).z) < .35, 'back under the helm after 120 ms');
    assert.equal(victim.pos.x, 1);
    assert.equal(victim.rot, .25);
    bus.emit('combat:damage', { targetId: 3, targetGeneration: 6, hullDamage: 1 });
    assert.equal(tracker.peekRecord(3).strike.active, false, 'retired occupant cannot freeze a new hull');
    tracker.unbindEvents();
  }
});

function fly(id, reducedMotion = false) {
  const tracker = createShipMicroMotionTracker();
  tracker.bindEvents(createBus());
  const mesh = new THREE.Group();
  const hull = mesh.userData.hull = new THREE.Group();
  mesh.add(hull);
  const actuators = { main: 0, reverse: 0, lateral: 0, yaw: 0 };
  const entity = { id: 8, type: 'ship', isPlayer: false, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 16,
    bank: 0, pitch: 0, data: { defId: id }, _flightFrame: { actuators } };
  let t = 0, path = 0;
  function turn(frames, yaw, bend, speed = 150, torque = 0) {
    for (let i = 0; i < frames; ++i) {
      t += 1 / 60;
      path += bend / 60;
      entity.rot += yaw / 60;
      entity.angVel = yaw;
      actuators.yaw = torque;
      entity.vel.x = speed * Math.cos(path);
      entity.vel.z = speed * Math.sin(path);
      hull.rotation.set(entity.bank, 0, 0);
      tracker.updateCraftMicroMotion(entity, mesh, t, 1 / 60, { motionReduce: reducedMotion });
    }
    assert.equal(mesh.children.length, 1);
    assert.equal(hull.rotation.y, 0, 'heading stays on the root');
    return hull.rotation.x;
  }
  return { entity, turn };
}

test('actual path bends load the inside wing, mirrored and distinct from a zero-speed pivot', () => {
  for (const id of ['ship_kestrel', 'ship_wasp', 'ship_mule', 'ship_hornet']) {
    const right = fly(id);
    const bank = right.turn(24, 2, 2);
    assert.ok(bank > 0.25, id);
    assert.ok(Math.abs(bank + fly(id).turn(24, -2, -2)) < 0.025, id);
    assert.ok(fly(id).turn(24, 2, 0, 0) < bank * 0.45, id);
    assert.ok(fly(id, true).turn(24, 2, 2) < bank * 0.45, id);
    assert.ok(right.turn(6, 0.45, 0.8, 150, -130) > 0, 'checking yaw cannot reverse the wing');
    assert.ok(Math.abs(right.turn(85, 0, 0)) < 0.025, 'level flight returns to trim');
  }
  assert.ok(fly('ship_wasp').turn(6, 2, 2) > fly('ship_mule').turn(6, 2, 2) * 1.5);
});

test('tumble recovery keeps its roll, whoever flies', () => {
  for (const mine of [false, true]) {
    const { entity, turn } = fly('ship_hornet');
    entity.isPlayer = mine;
    entity.presentation = { tumbleRecover: { bank: -0.3 } };
    entity.bank = -0.3;
    const roll = turn(5, 0, 0);
    assert.ok(roll < -0.27);
    entity.presentation.externalShove = { bank: 0.2 }; // the hit that began it, stopped where it was
    assert.ok(Math.abs(turn(5, 0, 0) - roll) < 0.03, 'an old shove adds nothing to it');
    assert.equal(entity.bank, -0.3);
  }
});

const DEG = 180 / Math.PI;
const CODES = { W: 'KeyW', D: 'KeyD', A: 'KeyA', SHIFT: 'ShiftLeft' };

/** Your ship on real keys, drawn every step by the real picture code. `lean` and `drawn` are degrees. */
async function pilot(t, hull, { load = 0, motionReduce = false } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, physics, actions, flightV3, combat, tetherGameplay] }); // the game's order
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const kit = NEW_GAME_STARTERS.find(s => s.shipId === hull)?.fittedModules ?? [];
  const ship = sim.spawn(makeShipEntitySpec(hull, { team: 0, isPlayer: true, player: state.player,
    pos: { x: 0, z: 0 }, rot: load ? Math.PI / 2 : 0, fittings: fittingsFromDefaultModules(hull, kit) }));
  const radius = load > 100 ? 14 : 7;
  const body = load && sim.spawn({ type: 'payload', pos: { x: 95, z: 0 }, radius, mass: load, hull: 1e5, hullMax: 1e5,
    data: { payloadType: 'freight' }, physicsBody: { schemaVersion: 1, radius, mass: load,
      inertiaY: radius * radius * 0.5 * load, dynamic: true, ccd: true, material: 'payload', revision: 0 } });
  state.bounds = null;
  state.playerId = ship.id;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await solver.prepareBackend(state, {}), true);
  const mesh = new THREE.Group(), tracker = createShipMicroMotionTracker();
  const drawnHull = mesh.userData.hull = new THREE.Group();
  mesh.add(drawnHull);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const f = { state, ship, body, lean: 0, drawn: 0, chase: false,
    run(steps, each) {
      for (let i = 0; i < steps; i++) {
        sim.step(SIM_DT);
        const rope = state.player.tether;
        drawnHull.rotation.set(ship.bank, 0, 0);
        tracker.updateCraftMicroMotion(ship, mesh, state.simTime, SIM_DT, { playerId: ship.id, motionReduce, chase: f.chase,
          entities: state.entities, tetherActive: !!rope?.active, tetherTargetId: rope?.targetId ?? null,
          tetherLoad: rope?.load ?? 0, tetherPhase: rope?.phase ?? '' });
        f.lean = ship.bank * DEG;
        f.drawn = drawnHull.rotation.x * DEG;
        each?.(i);
      }
    },
    keys(...names) {
      for (const [name, code] of Object.entries(CODES)) {
        const want = names.includes(name);
        if (want === !!down[name]) continue;
        down[name] = want;
        send(want ? flightKeyDownDescriptor(state, { code }, () => null) : flightKeyUpDescriptor({ code }));
      }
    },
    /** F, with the pointer on the load. Returns once the Rope has answered. */
    rope() {
      const was = !!state.player.tether?.active, point = { x: body.pos.x, z: body.pos.z, active: true, screenX: 750, screenY: 320 };
      send({ type: 'cursorProjection', ...point, tetherPointer: point });
      send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
      f.run(1);
      send(flightKeyUpDescriptor({ code: 'KeyF' }));
      assert.notEqual(!!state.player.tether?.active, was, 'F answered on its own step');
    } };
  const down = {};
  return f;
}

/** Lets everything go and reports when the hull was last over 2 degrees, and how far it passed level. */
function letGo(f, read) {
  const side = Math.sign(read(f));
  let seconds = 0, over = 0, passes = 0, last = side;
  f.run(120, i => {
    const roll = read(f);
    if (Math.abs(roll) > 2) seconds = (i + 1) * SIM_DT;
    over = Math.max(over, -side * roll);
    if (Math.abs(roll) > 1 && Math.sign(roll) !== last) { passes++; last = Math.sign(roll); }
  });
  return { seconds, over, passes };
}

test('every hull leans into its own corner, and boost leans the Hitch and Mule deeper', async t => {
  for (const { id } of SHIPS.filter(s => s.id.startsWith('ship_'))) {
    const f = await pilot(t, id);
    f.keys('W');
    f.run(400);
    assert.ok(Math.abs(f.lean) < 0.5, `${id} flies level in a straight line: ${f.lean}`);
    f.keys('W', 'D');
    f.run(40);
    const corner = f.lean;
    t.diagnostic(`${id} corner ${corner.toFixed(1)}`);
    if (id === 'ship_saucer') { assert.equal(corner, 0, 'the disc stays level'); continue; }
    assert.ok(corner >= 8 && corner <= 32, `${id} corner ${corner}`);
    assert.ok(Math.abs(f.drawn - corner) < 1.5, `${id} is drawn at its lean: ${f.drawn} against ${corner}`);
    if (id === 'ship_kestrel') assert.ok(corner >= 15 && corner <= 24, `Hitch corner ${corner}`);
    if (id !== 'ship_kestrel' && id !== 'ship_mule') continue;
    f.keys('W');
    f.run(200);
    f.keys('W', 'SHIFT');
    f.run(20);
    f.keys('W', 'SHIFT', 'D');
    let deepest = 0;
    f.run(40, () => { deepest = Math.max(deepest, f.lean); });
    t.diagnostic(`${id} boost corner ${deepest.toFixed(1)}`);
    assert.ok(deepest > corner + 1.5 && deepest <= 32, `${id} boost corner ${deepest}`);
  }
});

test('a heavier load on the Rope leans the ship deeper, and letting go levels it with one small pass', async t => {
  for (const [hull, level] of [['ship_kestrel', 0.35], ['ship_mule', 0.55], ['ship_wasp', 0.3]]) {
    let lighter = 0;
    for (const load of [10, 35, 150]) {
      // Where in the lap he lets go sets how far the nose is off the launch. A light load turns the ship furthest off it.
      for (const [steps, read] of [[400, f => f.lean], [400, f => f.drawn],
        ...(load === 10 ? [342, 356, 370, 384, 440].map(n => [n, f => f.lean]) : [])]) {
        const f = await pilot(t, hull, { load });
        f.run(1);
        f.rope();
        f.keys('W', 'D');
        f.run(steps);
        const lean = f.lean, off = Math.abs(f.drawn - lean);
        assert.ok(off < 1.5, `${hull} ${load} t is drawn ${off} degrees off its lean`);
        if (steps === 400 && read(f) === lean) {
          assert.ok(lean > lighter + 0.8 && lean <= 32, `${hull} ${load} t leans ${lean} after ${lighter}`);
          lighter = lean;
        }
        f.keys();
        f.rope();
        const out = letGo(f, read), when = `${hull} ${load} t at ${steps}`;
        t.diagnostic(`${when}: ${lean.toFixed(1)}, level in ${out.seconds.toFixed(2)} s, ${out.over.toFixed(1)} past`);
        assert.ok(out.seconds <= level, `${when}: level in ${out.seconds}`);
        assert.ok(out.over < 4 && out.passes <= 1, `${when}: passes level ${out.passes} times, by ${out.over}`);
      }
    }
  }
});

test('the turn key alone leans a still ship a little, the same both ways, and goes when it is let go', async t => {
  for (const key of ['D', 'A']) {
    const f = await pilot(t, 'ship_kestrel');
    f.keys(key);
    f.run(60);
    const lean = key === 'D' ? f.lean : -f.lean;
    assert.ok(lean > 4 && lean <= 6.2, `${key} leans ${lean}`);
    f.keys();
    f.run(60);
    assert.ok(Math.abs(f.lean) < 0.3);
  }
});

test('reduced motion draws a third of your lean, and only draws it', async t => {
  const f = await pilot(t, 'ship_kestrel', { motionReduce: true });
  f.keys('W');
  f.run(200);
  f.keys('W', 'D');
  f.run(40);
  assert.ok(f.lean > 15 && f.drawn > 4 && f.drawn < f.lean * 0.45, `${f.drawn} of ${f.lean}`);
});

test('third person keeps its own wings, and coming back overhead eases them down', async t => {
  const f = await pilot(t, 'ship_kestrel');
  f.state.settings.gameplay.steeringView = 'racing';
  f.chase = true;
  f.keys('D');
  f.run(90);
  assert.ok(f.lean > 45, `third-person bank ${f.lean}`);
  f.state.settings.gameplay.steeringView = 'overhead';
  f.chase = false;
  const wings = f.lean;
  let last = wings, worst = 0;
  f.run(60, () => { worst = Math.max(worst, Math.abs(f.lean - last)); last = f.lean; });
  assert.ok(worst < 8, `no snap: ${worst} degrees in one step`);
  assert.ok(f.lean < 32, `settled at ${f.lean}`);
});

test('a hit rolls the ship on top of its lean and never takes the lean away', () => {
  const { entity, turn } = fly('ship_kestrel');
  Object.assign(entity, { isPlayer: true, bank: 0.35, flags: {}, externalShoveReceipt: '60|0|8|8', presentation: {} });
  const state = { playerId: entity.id, tick: 60, simTime: 1, entityList: [entity] };
  let least = Infinity, most = 0;
  for (let i = 0; i < 90; i++) {
    updateShipPitchPresentation(state, 1 / 60, 1 + i / 60);
    const roll = turn(1, 0, 0);
    least = Math.min(least, roll);
    most = Math.max(most, roll);
    state.tick++;
  }
  assert.equal(entity.bank, 0.35, 'the lean belongs to flight');
  assert.ok(least > 0.34, `the lean holds: ${least}`);
  assert.ok(most > 0.4, `and the shove shows: ${most}`);
});

test('the lean never passes its limit, starts level, and reads the same at any step length', () => {
  for (const { id } of SHIPS.filter(s => hullFeelOf(s.id) && s.id.startsWith('ship_'))) {
    const card = hullFeelOf(id).lean;
    const ship = { rot: 0, bank: 0, vel: { x: 300, z: 0 } };
    assert.equal(stepHullLean(ship, card, 0, 1 / 60), 0, 'the first step has nothing to compare with');
    let peak = 0;
    for (let i = 0; i < 1200; i++) { // the worst a pilot could do: full pull, thrown from side to side
      ship.vel.z += (Math.floor(i / 25) % 2 ? -1 : 1) * 40;
      ship.bank = stepHullLean(ship, card, Math.floor(i / 25) % 2 ? -1 : 1, 1 / 60);
      peak = Math.max(peak, Math.abs(ship.bank));
    }
    assert.ok(peak * DEG <= 32, `${id} ${peak * DEG}`);
  }
  const at = hz => {
    const ship = { rot: 0, bank: 0, vel: { x: 0, z: 0 } };
    stepHullLean(ship, hullFeelOf('ship_mule').lean, 0, 1 / hz);
    for (let i = 0; i < hz / 5; i++) {
      ship.vel.z += 200 / hz;
      ship.bank = stepHullLean(ship, hullFeelOf('ship_mule').lean, 0, 1 / hz);
    }
    clearHullLean(ship);
    return ship.bank;
  };
  assert.ok(Math.abs(at(30) - at(120)) < 1e-9);
});
