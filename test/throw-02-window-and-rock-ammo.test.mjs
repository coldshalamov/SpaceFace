// THROW-02 — on the real masslineThrow + real input: every loose free-floating rock the Swarm arena
// spawns (swarmArenaDebris asteroids and the wreck-material ballast bodies) is light enough to fly as
// ammunition, and a tap on the Rope lets it go (owner ruling 2026-12-13: no throw window, no F THROW cue).
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { input, domPointerMoveEvent } from '../src/systems/input.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { isThrowArmPayload, isThrowableRock } from '../src/systems/masslineThrow.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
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

function world({ payloadType = 'hostile', payloadData = null, swingOmega = 3.0, payloadMass = 16 } = {}) {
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
    : add({ id: 2, type: payloadType, alive: true, pos: { x: 120, z: 0 }, vel: { x: 0, z: 120 }, mass: payloadMass, radius: 14,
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

// Owner ruling 2026-12-13: the tap lets go; a light swung body flying off the line is announced as a
// throw, an anchor-mass rock is simply let go.
test('a Swarm arena debris rock flies as a throw when let go; a wreck-material one too; an anchor-mass rock just lets go', () => {
  for (const [payloadType, data, label] of [
    ['asteroid', { swarmArenaDebris: true, terrainAnchor: true }, 'debris rock'],
    ['wreck', { swarmArenaDebris: true, terrainAnchor: true }, 'ballast wreck'],
  ]) {
    const w = world({ payloadType, payloadData: data });
    assert.equal(isThrowArmPayload(w.state), false, `${label}: no throw arm before the latch`);
    w.latch();
    assert.equal(isThrowArmPayload(w.state), true, `${label}: its mass arms the throw`);
    w.tick(20);
    lineDown(w.host); w.tick(5); lineUp(w.host); w.tick(30);
    assert.equal(w.events.cut.length, 1, `${label}: the tap let go`);
    assert.equal(w.events.throw.length, 1, `${label}: it flew off the line as a throw`);
  }

  const adv = world({ payloadType: 'asteroid', payloadData: {}, payloadMass: 5000 });
  adv.latch();
  assert.equal(isThrowArmPayload(adv.state), false, 'an anchor-mass asteroid is not throw-arm');
  adv.tick(20);
  lineDown(adv.host); adv.tick(5); lineUp(adv.host); adv.tick(5);
  assert.equal(adv.events.throw.length, 0);
  assert.equal(adv.events.cut.length, 1, 'an anchor-mass asteroid still cuts');
});

test('every rock the Swarm arena itself spawns is light enough to throw', () => {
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
    assert.ok(isThrowableRock(rock),
      `${rock.type} ${rock.id} (${rock.data.material || 'rock'}) spawned at anchor mass ${rock.mass}`);
  }
  // The optic lattice is the arena's structure, not a loose rock — it keeps no flag.
  const lattice = state.entityList.filter((e) => e.data && e.data[SWARM_OPTIC_TAG] === true);

  // isThrowArmPayload accepts a spawned debris rock on the player's line.
  // Pebble class is radius < 14 (rockSizeClassForRadius; ff05872d56 forces a
  // radius-12 pebble into each cove) — wave 1 fields radius 12-13 pebbles.
  const rock = debris.find((e) => e.type === 'asteroid' && Number.isFinite(e.radius) && e.radius < 14);
  assert.ok(rock, 'a pebble-class debris rock exists in wave 1');
  state.player.tether = { active: true, targetId: rock.id };
  assert.equal(isThrowArmPayload(state), true, 'a spawned pebble-class rock arms the throw');
  // The line-class weight rule is untouched: a heavy body still reads over-class.
  const heavy = { ...rock, mass: 1e9, physicsBody: { mass: 1e9 }, data: { ...rock.data } };
  state.entities.set(-99, heavy);
  state.player.tether = { active: true, targetId: -99 };
  assert.equal(entityOverLineClass(state, heavy), true, 'a monster still says TOO HEAVY');
});
