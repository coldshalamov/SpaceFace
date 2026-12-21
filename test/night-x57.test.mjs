// X57 — practice transfers cleanly to live flight.
//   1. A plate gathered into the telekinesis orbit during the tutorial, saved, and
//      restored (new occupant generation, telekinesis record dropped by the save
//      serializer) comes back with no grip: the stale orbit stamp is retired on load
//      and a fresh flight starts clean. Real producers throughout: core spawn owns
//      ids/generations, the RMB box gesture gathers, save-shaped snapshot restores.
//   2. The first-hostile teaching prompts fire exactly once through the maintained
//      shipLike lane scan, never while the hostile is out of range, and retire on use.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { core } from '../src/core/coreSystem.js';
import { occupantGenerationOf } from '../src/core/entity.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { syncStepSpatialQuery } from '../src/core/spatialQuery.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { spawnFracturePieces } from '../src/systems/hullFracture.js';
import { onboarding } from '../src/systems/onboarding.js';
import { tickSelection } from '../src/combat/targetSelect.js';

const DT = 1 / 60;
const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });

// --- Orbit grip across a save/restore transfer (real core spawn + real gesture) ---

function bootOrbit() {
  const state = createGameState(17);
  state.mode = 'flight';
  state.tick = 1;
  state.simTime = 1;
  state.world.currentSectorId = 'sector-test';
  state.run = { ...state.run, ruleset: SWARM_RULESET };
  const bus = createBus();
  const helpers = {};
  const systems = new Map();
  const ctx = { state, bus, helpers, registry: systems };
  core.init(ctx);
  const tk = Object.create(telekinesis);
  systems.set('telekinesis', tk);
  tk.init({ state, bus, helpers, registry: systems, timeEffects: createTimeEffects(state) });
  state.input = { telekinesisEdges: [], aimWorld: { x: 0, z: 0 }, selectEdges: [] };
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    radius: 10, mass: 100, hull: 500, hullMax: 500, collides: true, team: 0, data: {},
  });
  player.isPlayer = true;
  state.playerId = player.id;
  const step = (...edges) => {
    state.input.telekinesisEdges = edges;
    state.tick++;
    state.simTime += DT;
    primeCoreRows(state);
    tk.update(DT, state);
    syncStepSpatialQuery(state, DT);
  };
  return {
    state, bus, helpers, player, tk, step,
    reseat: () => primeCoreRows(state),
    cleanup() {
      try { tk.destroy?.(); } catch (_) { /* already down */ }
      try { core.destroy(); } catch (_) { /* already down */ }
      bus.clear();
    },
  };
}

function destroyShipIntoSeamPiece(h, x, z, mass = 32, radius = 14) {
  const victim = h.helpers.spawnEntity({
    type: 'ship', team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, angVel: 0,
    radius, mass, hull: 0, hullMax: 100, collides: true, data: {},
  });
  const made = spawnFracturePieces({ state: h.state, helpers: h.helpers, bus: h.bus }, {
    victimId: victim.id, pos: { ...victim.pos }, vel: { x: 0, z: 0 }, angVel: 0,
    mass, radius, closingSpeed: 80, originKind: 'weapon',
  });
  assert.ok(made?.pieces?.length === 2, 'a destroyed ship sheds its two seam pieces');
  return made.pieces;
}

test('tutorial orbit hold saved and restored: stamp retired on load, fresh flight clean', (t) => {
  const h = bootOrbit();
  t.after(() => h.cleanup());
  const [seam] = destroyShipIntoSeamPiece(h, 220, 0).filter((p) => p.data.fracturePiece === 'seam');
  h.reseat();

  // The real gather gesture: one RMB box around the plate.
  h.step(R(true, 180, -40));
  h.step(R(false, 260, 40));
  assert.equal(h.state.player.telekinesis.orbit.length, 1, 'the tutorial gather holds the plate');
  assert.equal(seam.data.orbitHeld, true, 'the held plate carries its orbit stamp');

  // The save shape (saveSystem): entity data is cloned verbatim into the record,
  // the telekinesis player record is dropped whole, and restore respawns the body
  // through the core spawner, which restamps the occupant generation.
  const savedData = JSON.parse(JSON.stringify(seam.data));
  const savedGeneration = occupantGenerationOf(seam);
  const savedSpec = {
    type: seam.type, pos: { ...seam.pos }, vel: { x: 0, z: 0 },
    radius: seam.radius, mass: seam.mass, hull: seam.hull, hullMax: seam.hullMax,
    collides: true, flags: { persistent: true }, data: savedData,
  };
  h.helpers.removeEntity(seam.id);
  delete h.state.player.telekinesis;
  const restored = h.helpers.spawnEntity(savedSpec);
  assert.notEqual(occupantGenerationOf(restored), savedGeneration,
    'restore restamps the recycled occupant generation');
  assert.equal(restored.data.orbitHeld, true, 'precondition: the saved stamp rides the restore');

  h.bus.emit('save:loaded', {});
  assert.equal(restored.data.orbitHeld, undefined, 'load retires the stale orbit stamp');
  assert.equal(restored.data.orbitHeldBy, undefined, 'load retires the stale orbit holder');
  h.step();
  assert.deepEqual(h.state.player.telekinesis.orbit, [], 'no orbit entry survives the transfer');
  assert.equal(h.state.player.telekinesis.coldHeld, undefined, 'no cold grip survives the transfer');

  // Fresh flight after the tutorial: new game, no grip anywhere.
  h.bus.emit('game:newGame', {});
  h.step();
  assert.equal(h.state.player.telekinesis.phase, 'idle', 'fresh flight starts idle');
  assert.deepEqual(h.state.player.telekinesis.orbit, [], 'fresh flight starts with an empty orbit');
  assert.equal(h.state.entityList.some((e) => e.data?.orbitHeld === true), false,
    'fresh flight carries no orbit stamp on any body');
});

// --- Teaching prompt exactly once (maintained shipLike lane producer) ---

function bootTeacher(enemyX = 120) {
  const bus = createBus();
  const emitted = [];
  bus.on('hud:firstUse', (p) => emitted.push(p));
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 }, data: {} };
  const enemy = {
    id: 9, type: 'ship', team: 3, alive: true, pos: { x: enemyX, z: 0 },
    data: { ai: { huntPlayer: true } },
  };
  const rock = { id: 10, type: 'asteroid', team: 0, alive: true, pos: { x: 50, z: 0 }, data: {} };
  const state = {
    mode: 'flight', run: { kind: 'adventure' }, playerId: 1, tick: 0, simTime: 0,
    player: { targetId: null, targetKind: null, hints: {}, pilot: { nodes: [], points: {}, level: 1 } },
    entities: new Map([[1, player], [9, enemy], [10, rock]]),
    entityList: [player, enemy, rock],
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true,
      shipLike: [player, enemy], ships: [player, enemy],
    },
    input: { selectEdges: [], aimWorld: { x: enemyX, z: 0 } },
    settings: { controls: { bindings: null }, gameplay: {} },
    ui: { screenStack: [] },
  };
  const teacher = Object.create(onboarding);
  teacher.bus = bus;
  teacher.state = state;
  const teach = () => teacher._teachFirstHostile(state, 0.2);
  const count = (verbId) => emitted.filter((p) => p.verbId === verbId).length;
  return { state, bus, player, enemy, teacher, emitted, teach, count };
}

test('first-hostile prompts fire exactly once and only in range', () => {
  const h = bootTeacher(5000);
  h.teach(); h.teach(); h.teach();
  assert.equal(h.emitted.length, 0, 'no prompt while the hostile is out of range');

  h.enemy.pos.x = 120;
  h.teach();
  assert.equal(h.count('firstHostileLock'), 1, 'proximity prompt fires once in range');
  h.teach(); h.teach();
  assert.equal(h.count('firstHostileLock'), 1, 'proximity prompt does not re-fire');

  h.state.input.selectEdges = [{ kind: 'tab', x: 120, z: 0 }];
  tickSelection(h.state);
  h.teach();
  assert.equal(h.count('firstHostileLocked'), 1, 'lock prompt fires once on the player lock edge');
  h.teach();
  assert.equal(h.count('firstHostileLocked'), 1, 'lock prompt does not re-fire');

  h.state.player.pilot = { nodes: ['conjurer_telekinesis'] };
  h.teach();
  assert.equal(h.count('firstHostileBox'), 1, 'box prompt fires once when telekinesis is owned');
  h.teach(); h.teach();
  assert.equal(h.count('firstHostileBox'), 1, 'box prompt retires after firing once');
  assert.equal(h.emitted.length, 3, 'exactly three teaching prompts, one per verb');
  assert.deepEqual(
    { lock: h.state.player.hints.firstHostileLock, locked: h.state.player.hints.firstHostileLocked,
      box: h.state.player.hints.firstHostileBox },
    { lock: true, locked: true, box: true },
    'all three hint latches are spent',
  );
});
