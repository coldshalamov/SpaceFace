// THROW-02 — two proofs on the real masslineThrow + real input:
// 1. A fast swing lights the F · THROW cue only while its current tangent can hit.
//    A late tap still throws along the tangent without receiving the snap grade.
// 2. Every loose free-floating rock the Swarm arena spawns (swarmArenaDebris asteroids and the
//    wreck-material ballast bodies) arms the throw; an Adventure field asteroid still cuts.
//    The arena's own spawn stamps the flag — proven through run:wavePlanned, not a fixture.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { MASSLINE2_FLAGS } from '../src/data/featureFlags.js';
import { input, domPointerMoveEvent } from '../src/systems/input.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { isThrowArmPayload } from '../src/systems/masslineThrow.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { solveCadenceRelease } from '../src/combat/masslineReleaseGeometry.js';
import { releaseWindowOpen } from '../src/ui/throwCue.js';
import { entityOverLineClass } from '../src/data/lineProgression.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { swarmArena, SWARM_DEBRIS_TAG, SWARM_OPTIC_TAG } from '../src/systems/swarmArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

const DT = 1 / 60;
const POINTER = { clientX: 40, clientY: 40 };
const lineDown = (host) => host.ingestLaneDomEvent(flightKeyDownDescriptor(host.state, { code: 'KeyF' }));
const lineUp = (host) => host.ingestLaneDomEvent({ type: 'keyup', code: 'KeyF', pressed: false });

function world({ payloadType = 'hostile', payloadData = null, swingOmega = 3.0 } = {}) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.tick = 100; state.simTime = state.tick * DT;
  state.playerId = 1;
  state.entities.clear();
  state.entityList = [];
  const add = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  const player = add({ id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 40 },
    rot: 0, angVel: 0, mass: 40, radius: 12, flags: {}, data: { weapons: [], combat: {}, derived: {} } });
  const payload = payloadType === 'hostile'
    ? add({ id: 2, type: 'ship', alive: true, team: 1, pos: { x: 120, z: 0 }, vel: { x: 0, z: 120 }, mass: 16, radius: 14,
      flags: {}, data: { ai: { archetype: 'raider' }, combat: {} } })
    : add({ id: 2, type: payloadType, alive: true, pos: { x: 120, z: 0 }, vel: { x: 0, z: 120 }, mass: 16, radius: 14,
      data: payloadData || {} });
  const victim = add({ id: 3, type: 'ship', alive: true, team: 1, pos: { x: -500, z: 400 }, vel: { x: 0, z: 0 },
    mass: 30, radius: 14, flags: {}, data: { ai: { archetype: 'raider' }, combat: {} } });
  state.player.targetId = victim.id;
  state.player.tether = { active: false, targetId: null, attachmentId: null, strain: 0, load: 0, restLength: 0, phase: 'slack' };
  state.input = { actions: {}, aimWorld: { x: -500, z: 400 }, aimIntentActive: false,
    mouseNdc: { x: 0, y: 0 }, pointerScreen: { x: 0, y: 0, active: false }, autoFire: false };

  const bus = createBus();
  const events = { throw: [], selfSling: [], cut: [], releaseWindow: [] };
  bus.on('massline:throw', (p) => events.throw.push(p));
  bus.on('massline:selfSling', (p) => events.selfSling.push(p));
  bus.on('tether:cut', (p) => events.cut.push(p));
  bus.on('massline:releaseWindow', (p) => events.releaseWindow.push(p));
  const attachments = {
    cut() { state.player.tether.active = false; state.player.tether.targetId = null; return { ok: true }; },
  };
  const host = Object.create(input);
  host._keys = Object.create(null); host._ndc = { x: 0, y: 0 }; host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._m2 = false; host._lastKbmMs = 0;
  host.helpers = { raycastToPlane: () => ({ x: -500, z: 400 }) };
  host.bus = { emit() {} }; host.gamepad = null; host.touch = null; host.state = state;
  const system = Object.create(masslineThrow);
  system.init({ state, bus, helpers: {}, registry: { get: (k) => (k === 'actions' ? { kernel: { attachments } } : null) } });

  let phase = 0;
  const w = { state, host, system, events, player, payload, bus };
  w.tick = (n = 1, dt = DT) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1; state.simTime += dt;
      // The payload orbits the player on the taut line (a swing) — the release tangent sweeps the
      // aim target at swingOmega, exactly the motion that made Swarm's window sub-frame.
      phase += swingOmega * dt;
      payload.pos.x = Math.cos(phase) * 120; payload.pos.z = Math.sin(phase) * 120;
      payload.vel.x = -Math.sin(phase) * 120 * swingOmega; payload.vel.z = Math.cos(phase) * 120 * swingOmega;
      host.update(dt, state);
      const a = state.input.actions;
      if (a && a.tetherCut && state.player.tether.active) {
        attachments.cut(); bus.emit('tether:cut', { attachmentId: 8, targetId: payload.id });
      }
      system.update(DT, state);
    }
  };
  w.latch = () => {
    domPointerMoveEvent(host, POINTER);
    lineDown(host); w.tick(1);
    Object.assign(state.player.tether, { active: true, targetId: payload.id, attachmentId: 8, phase: 'loaded', load: 0.5, strain: 0.4, restLength: 120 });
    w.tick(1);
    lineUp(host); w.tick(1);
  };
  return w;
}

function withFlags(fn) {
  const saved = { ...MASSLINE2_FLAGS };
  Object.assign(MASSLINE2_FLAGS, { enabled: true, throw: true });
  try { return fn(); } finally { Object.assign(MASSLINE2_FLAGS, saved); }
}

function windowPairs(events) {
  const pairs = [];
  let open = null;
  for (const e of events.releaseWindow) {
    if (e.open === true) { assert.equal(open, null, 'a new window cannot open while one is lit'); open = e; }
    else if (open) { pairs.push({ open, close: e }); open = null; }
  }
  return pairs;
}

test('the Raider lesson lights its throw cue only for impact speed that can complete the lesson', () => withFlags(() => {
  for (const [swingOmega, expectedReady] of [[0.35, false], [1, true]]) {
    const w = world({ swingOmega });
    const rock = w.state.entities.get(3);
    rock.type = 'asteroid';
    rock.data = { onboarding: true, raidRole: 'throwRock', typeId: 'ast_raid_throw_rock' };
    rock.radius = 48;
    rock.physicsBody = { dynamic: false, radius: 55.68 };
    w.payload.data.onboardingRaid = true;
    w.state.onboarding = { raid: { active: true, ids: { raider: w.payload.id, throwRock: rock.id } } };
    w.host.helpers.raycastToPlane = () => rock.pos;
    w.latch();
    const phase = Math.atan2(w.payload.pos.z, w.payload.pos.x) + swingOmega * DT;
    // The faster trajectory clips the actual shell beyond the nominal display radius.
    const offset = expectedReady ? 66 : 0;
    const along = 120 * swingOmega * 1.5;
    rock.pos = { x: (120 + offset) * Math.cos(phase) - along * Math.sin(phase),
      z: (120 + offset) * Math.sin(phase) + along * Math.cos(phase) };
    w.tick(1);

    const { aimTargetId, solution } = w.state.massline2.throw;
    assert.equal(aimTargetId, rock.id);
    assert.equal(solution.valid, true, 'the trajectory is measurable at both speeds');
    assert.equal(solution.onSolution, expectedReady);
    assert.equal(releaseWindowOpen(w.state, rock.id), expectedReady);
    w.system.destroy();
  }
}));

test('a one-tick band crossing only lights the throw cue while the payload can hit', () => withFlags(() => {
  // omega 6 rad/s puts the contact band under ~1.5 ticks wide — the Swarm sub-frame case.
  const w = world({ swingOmega: 6.0 });
  w.latch();
  let litTicks = 0;
  for (let i = 0; i < 260; i++) {
    w.tick(1);
    const sol = w.state.massline2.throw.solution;
    const canHit = !!(sol?.valid && sol.onSolution && !sol.decisionStale && !sol.degraded);
    assert.equal(releaseWindowOpen(w.state, 3), canHit, `cue at tick ${w.state.tick}`);
    if (canHit) litTicks += 1;
  }
  const pairs = windowPairs(w.events);
  assert.ok(pairs.length >= 2, `expected several band crossings over ~4 s of swing, saw ${JSON.stringify(w.events.releaseWindow)}`);
  assert.ok(pairs.some(({ open, close }) => close.tick - open.tick === 1), 'the fixture crosses the band in one tick');
  assert.ok(litTicks >= pairs.length);
}));

test('an Easy tap just after the intercept closes immediately cuts along the actual tangent', () => withFlags(() => {
  const w = world({ swingOmega: 6.0 });
  w.state.settings.gameplay.difficulty = 'casual';
  w.latch();
  let sawIntercept = false;
  let tappedAfterIntercept = false;
  for (let i = 0; i < 400 && !tappedAfterIntercept; i++) {
    w.tick(1);
    const sol = w.state.massline2.throw.solution;
    if (sol?.onSolution) sawIntercept = true;
    if (sawIntercept && sol?.onSolution === false) {
      lineDown(w.host); w.tick(2); lineUp(w.host); w.tick(1);
      tappedAfterIntercept = true;
    }
  }
  assert.ok(tappedAfterIntercept, 'no crossing ended during the swing');
  assert.equal(w.events.throw.length, 1);
  const release = w.events.throw[0];
  assert.equal(release.tick, w.state.tick, 'the cut still happens on key-up');
  assert.equal(release.mode, 'snap-manual');
  assert.equal(release.windowOpen, false);
  assert.equal(release.prediction.onSolution, false);
  assert.equal(release.payloadId, w.payload.id);
  assert.equal(release.aimTargetId, 3);
  assert.equal(release.exitAngle, Math.atan2(w.payload.vel.z, w.payload.vel.x));
  const shot = solveCadenceRelease(w.payload, w.state.entities.get(3));
  assert.equal(shot.hit, false);
  assert.ok(shot.missDistance > 200, 'the held cue used to grant snap to this wide miss');
}));

test('a tap outside the release buffer still cuts immediately', () => withFlags(() => {
  const off = world({ swingOmega: 6.0 });
  off.latch();
  let tappedOutside = false;
  for (let i = 0; i < 400 && !tappedOutside; i++) {
    off.tick(1);
    const sol = off.state.massline2?.throw?.solution;
    const enterS = sol && sol.window && sol.window.enterS;
    if (sol && sol.windowOpen !== true && (enterS == null || enterS > 0.35)) {
      lineDown(off.host); off.tick(1); lineUp(off.host); off.tick(1);
      tappedOutside = true;
    }
  }
  assert.ok(tappedOutside, 'no clearly out-of-window tick arrived to tap on');
  assert.equal(off.events.throw.length, 1);
  assert.equal(off.events.throw[0].tick, off.state.tick, 'the cut happens on key-up');
  assert.equal(off.events.throw[0].mode, 'snap-manual', 'a tap outside the window still throws, unassisted');
}));

test('a Swarm arena debris rock arms the throw; a wreck-material one too; an Adventure rock cuts', () => withFlags(() => {
  for (const [payloadType, data, label] of [
    ['asteroid', { swarmArenaDebris: true, throwable: true, terrainAnchor: true }, 'debris rock'],
    ['wreck', { swarmArenaDebris: true, throwable: true, terrainAnchor: true }, 'ballast wreck'],
  ]) {
    const w = world({ payloadType, payloadData: data });
    assert.equal(isThrowArmPayload(w.state), false, `${label}: no throw arm before the latch`);
    w.latch();
    assert.equal(isThrowArmPayload(w.state), true, `${label}: the flag arms the throw`);
    w.tick(20);
    lineDown(w.host); w.tick(5); lineUp(w.host); w.tick(30);
    assert.equal(w.events.throw.length, 1, `${label}: the tap threw it`);
    assert.equal(w.events.cut.length, 0, `${label}: no plain tether_cut`);
  }

  const adv = world({ payloadType: 'asteroid', payloadData: {} });
  adv.latch();
  assert.equal(isThrowArmPayload(adv.state), false, 'an Adventure field asteroid is not throw-arm');
  adv.tick(20);
  lineDown(adv.host); adv.tick(5); lineUp(adv.host); adv.tick(5);
  assert.equal(adv.events.throw.length, 0);
  assert.equal(adv.events.cut.length, 1, 'an Adventure field asteroid still cuts');
}));

test('every rock the Swarm arena itself spawns is flagged throwable at spawn', () => {
  const SEED = 4242, ARENA = 'helios_core';
  const state = createGameState(SEED);
  const bus = createBus();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', radius: 16 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.player.tether = { active: false, targetId: null };
  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalRun.init(ctx);
  swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: ARENA });
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: SEED, arenaId: ARENA, wave: 1, ruleset: SWARM_RULESET }) });

  const debris = state.entityList.filter((e) => e.alive !== false && e.data && e.data[SWARM_DEBRIS_TAG] === true);
  assert.ok(debris.length >= 8, `the wave-1 room should field its cover (${debris.length})`);
  for (const rock of debris) {
    assert.equal(rock.data.throwable, true,
      `${rock.type} ${rock.id} (${rock.data.material || 'rock'}) spawned without the ammo flag`);
  }
  // The optic lattice is the arena's structure, not a loose rock — it keeps no flag.
  const lattice = state.entityList.filter((e) => e.data && e.data[SWARM_OPTIC_TAG] === true);
  for (const cell of lattice) assert.notEqual(cell.data.throwable, true);

  // isThrowArmPayload accepts a spawned debris rock on the player's line.
  const rock = debris.find((e) => e.type === 'asteroid' && Number.isFinite(e.radius) && e.radius <= 9);
  assert.ok(rock, 'a pebble-class debris rock exists in wave 1');
  state.player.tether = { active: true, targetId: rock.id };
  assert.equal(isThrowArmPayload(state), true, 'a spawned pebble-class rock arms the throw');
  // The line-class weight rule is untouched: a heavy body still reads over-class.
  const heavy = { ...rock, mass: 1e9, physicsBody: { mass: 1e9 }, data: { ...rock.data } };
  state.entities.set(-99, heavy);
  state.player.tether = { active: true, targetId: -99 };
  assert.equal(entityOverLineClass(state, heavy), true, 'a monster still says TOO HEAVY');
});
