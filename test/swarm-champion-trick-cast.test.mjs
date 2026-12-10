// Round 14 and round 27 each stage one named champion who arrives AFTER an early
// Corsair pack. The round's one affix must land on that staged champion, never on
// the early Corsairs. Driven through the live route: planWave -> survivalWave
// materialisation -> swarmElites stamping, on a real swarm run state.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { resetSwarmPressureState } from '../src/data/swarmMode.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmElites } from '../src/systems/swarmElites.js';

const DT = 1 / 60;
const ARENA = 'helios_core';
const SEED = 7;

function room(wave) {
  resetSwarmPressureState();
  const state = createGameState(SEED);
  state.run = {
    ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED }),
    wave,
    phase: 'active',
    arenaId: ARENA,
    telemetry: { threats: [] },
  };
  state.mode = 'flight';
  const bus = createBus();
  const player = {
    id: state.nextEntityId++, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, data: {},
  };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const budget = makeBudgetApi(state);
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p.id, p.entity));
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const e = {
        ...spec, id: state.nextEntityId++, alive: true,
        pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return;
      entity.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((e) => e !== entity);
      bus.emit('entity:destroyed', { id, entity });
    },
  };
  const sys = Object.create(survivalWave);
  sys.init({ state, bus, helpers });
  swarmElites.init({ state, bus, helpers, registry: { get: () => null } });
  return { state, bus, sys };
}

function playOpening(wave) {
  const h = room(wave);
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: 'swarm' });
  assert.ok(plan && plan.ok !== false, `wave ${wave} plans clean: ${JSON.stringify(plan && plan.issues)}`);
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  // Tick past the staged champion's arrival (tick 240) plus a stamp-scan beat.
  // Round 27's Bruiser rides the freight lane instead of gating in (tailgate
  // twist), so send the real freight:departed receipt shape freightLane emits;
  // the wave owner seats the queued rider on the member position.
  for (let t = 0; t < 600; t++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.sys.update();
    if (wave === 27 && t >= 300 && t % 60 === 0) {
      h.bus.emit('freight:departed', {
        stringId: `test-string-${t}`, wave, t: h.state.simTime, count: 1,
        x0: 0, z0: 200, x1: 1000, z1: 200, dir: 1,
        members: [{ id: 990000 + t, x: 800, z: 200, vx: 0, vz: 0 }],
      });
    }
    swarmElites.update(DT);
  }
  const hostiles = h.state.entityList.filter((e) => e
    && e.alive !== false && e.data && e.data.runCohort === 'survival'
    && e.data.swarmGateFlare !== true && e.type !== 'beacon');
  const snapshot = hostiles.map((e) => ({
    enemyId: e.data.lootTableId,
    runRole: e.data.runRole,
    affix: e.data.swarmAffix,
    affixWave: e.data.swarmAffixWave,
  }));
  swarmElites.destroy();
  return snapshot;
}

test('rounds 14 and 27: the staged champion, not the early Corsairs, carries the round trick', () => {
  for (const [wave, championId] of [[14, 'field_anchor_controller'], [27, 'bruiser_brawler']]) {
    const bodies = playOpening(wave);
    const champion = bodies.find((b) => b.enemyId === championId);
    const corsairs = bodies.filter((b) => b.enemyId === 'corsair_raider');
    const marked = bodies.filter((b) => b.affix != null);
    assert.ok(champion, `round ${wave} staged ${championId} arrived`);
    assert.ok(corsairs.length > 0, `round ${wave} early Corsairs arrived`);
    assert.ok(typeof champion.affix === 'string',
      `round ${wave}: staged champion ${championId} carries the trick `
      + `(marked: ${marked.map((b) => `${b.enemyId}/${b.runRole}/${b.affix}`).join(', ') || 'none'})`);
    assert.equal(champion.affixWave, wave, `round ${wave}: the trick is stamped for this round`);
    for (const corsair of corsairs) {
      assert.equal(corsair.affix, undefined,
        `round ${wave}: early Corsair stays clean so the champion carries the trick`);
    }
    assert.equal(marked.length, 1, `round ${wave}: exactly one hull carries the round trick`);
  }
});
