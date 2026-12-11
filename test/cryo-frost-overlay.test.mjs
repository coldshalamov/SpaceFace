import { updateCryoFrost } from '../src/render/illustratedSurface.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { helmControlScaleFromCombat } from '../src/combat/cryoLock.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { BURNING_STATUS_ID } from '../src/combat/thermalShock.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { ensureCombatant } from '../src/combat/runtime.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { CRYO_ARENA_ID } from '../src/systems/cryoDriftArena.js';
import { survivalArena } from '../src/systems/survivalArena.js';

function makeFields() {
  const live = new Map();
  return {
    registerEnvironmental(spec) { live.set(spec.id, spec); return spec; },
    registerExternal(spec) { return this.registerEnvironmental(spec); },
    unregisterExternal(id) { return live.delete(id); },
    updateExternal(id, patch) { const row = live.get(id); if (row) Object.assign(row, patch); return row || null; },
    hasExternal(id) { return live.has(id); },
  };
}

function boot() {
  const state = createGameState(7);
  const rawBus = createBus();
  const bus = {
    on: rawBus.on.bind(rawBus),
    off: rawBus.off.bind(rawBus),
    once: rawBus.once.bind(rawBus),
    emit: rawBus.emit.bind(rawBus),
  };
  let nextId = 1;
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const fields = makeFields();
  const ctx = { state, bus, helpers, registry: { get: (name) => name === 'fields' ? fields : null } };
  survivalArena.init(ctx);
  const run = createRunState({ kind: 'survival', ruleset: 'scored', seed: 7 });
  run.arenaId = CRYO_ARENA_ID;
  run.wave = 1;
  run.phase = 'wave_intro';
  state.run = run;
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 7, arenaId: CRYO_ARENA_ID, wave: 1 }) });
  const kernel = getCombatKernel(ctx);
  return {
    state, ctx, bus, kernel,
    spawn(spec) {
      const entity = helpers.spawnEntity({ type: 'ship', team: 2, vel: { x: 0, z: 0 },
        mass: 2, radius: 12, hull: 100, hullMax: 100, shield: 0, ...spec });
      entity.physicsBody = { schemaVersion: 1, radius: entity.radius, mass: entity.mass,
        inertiaY: 1, dynamic: true, revision: 0 };
      return entity;
    },
    tick(entity, tick) {
      state.tick = tick;
      state.simTime = tick / 60;
      kernel.prePhysics(1 / 60);
      survivalArena.update(1 / 60, state);
      return state.combat.entities[String(entity.id)];
    },
    destroy() { survivalArena.destroy(); kernel.dispose(); },
  };
}

test('live Cryo status builds hull frost and warm wreck lee melts it', () => {
  const h = boot();
  try {
    const ship = h.spawn({ pos: { x: -400, z: 0 } });
    h.state.playerId = ship.id;
    const mesh = { userData: {} };
    h.tick(ship, 0);
    h.tick(ship, 1);
    let frost = 0;
    for (let tick = 2; tick <= 241; tick++) {
      h.tick(ship, tick);
      frost = updateCryoFrost(h.state, mesh, frost, 1 / 60);
      if (tick === 121) assert.ok(Math.abs(frost - 0.5) < 0.01);
    }
    assert.ok(frost > 0.99);
    assert.equal(mesh.userData.cryoFrost, frost);
    ship.pos = { x: -1120, z: 760 };
    for (let tick = 242; tick <= 361; tick++) {
      h.tick(ship, tick);
      frost = updateCryoFrost(h.state, mesh, frost, 1 / 60);
    }
    assert.ok(frost < 0.001);
  } finally { h.destroy(); }
});
