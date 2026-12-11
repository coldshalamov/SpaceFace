import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene } from 'three';
import { arenaLookProfile, LOOK_SURFACE_UNIFORMS } from '../src/render/look.js';
import { resolveLookMood, resolveLookMoodId } from '../src/data/lookMoods.js';
import { createCryoSet } from '../src/render/arenaSets/cryoSet.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';

test('Cryo resolves its own cold star and glossy ice', () => {
  const profile = arenaLookProfile({ lighting: { key: 1 } }, 'cryo_drift');
  assert.equal(resolveLookMoodId(profile), 'cryo_graveyard');
  const mood = resolveLookMood(profile.look);
  assert.equal(mood.rig.keyHex, 0xdfeaff);
  assert.equal(mood.surface.cryoRockGloss, 1);
  assert.equal(profile.lighting.ambient, 0.16);
});

test('the live Cryo heat body drives and clears the stage light uniforms', () => {
  const state = createGameState(7), bus = createBus();
  let id = 1;
  const helpers = { spawnEntity(spec) {
    const entity = { ...spec, id: id++, alive: true, pos: { ...spec.pos } };
    state.entities.set(entity.id, entity); state.entityList.push(entity); return entity;
  } };
  survivalArena.init({ state, bus, helpers, registry: { get: () => null } });
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 });
  Object.assign(run, { arenaId: 'cryo_drift', wave: 1, phase: 'active' });
  state.mode = 'flight'; state.run = run;
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 7, arenaId: 'cryo_drift', wave: 1 }) });
  const stage = createCryoSet(new Scene());
  try {
    const core = state.entityList.find(row => row.data?.hazardTotem === 'heat');
    assert.ok(core);
    stage.frame(1 / 60, { entities: state.entityList });
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value, core.data.hazardReach);
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCorePosition.value.x, core.pos.x);
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCorePosition.value.z, core.pos.z);
    stage.frame(1 / 60, { entities: [] });
    assert.equal(LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value, 0);
  } finally { stage.dispose(); survivalArena.destroy(); }
});
