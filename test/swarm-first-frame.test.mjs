import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { foundryGatehouseBay } from '../src/data/foundryHall.js';
import { HAZARD_TOTEM_TAG } from '../src/data/hazardTotems.js';
import { fields } from '../src/systems/fields.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';

function opening(seed, set) {
  const sim = createSimulation({ seed, systems: [fields, runSession, spawnBudget, survivalArena, swarmArena, survivalWave] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 710, z: -630 },
      vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
    state.playerId = pilot.id;
    const arenaId = FOUNDRY_ARENA_ID;
    const wave = 1;
    state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId, wave, phase: 'wave_intro' };
    const plan = planWave({ seed, arenaId, wave, mode: 'swarm', playerOrigin: pilot.pos });
    bus.emit('run:wavePlanned', { wave, plan, tick: state.tick });
    state.run.phase = 'active';
    bus.emit('run:waveStarted', { wave, tick: state.tick });
    const hall = activeFoundryHall(state);
    const live = [...state.entities.values()].filter(e => e.alive !== false);
    const distance = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const pack = live.filter(e => e.data?.runCohort === 'survival' && e.type === 'ship');
    assert.equal(pack.length, 3);
    assert.equal(plan.schedule.find(e => e.afterOpeningBeat)?.count, 7);
    assert.ok(sim.registry.get('survivalWave').openingBeatOpen(wave));
    for (const wasp of pack) {
      assert.equal(wasp.data.lootTableId, 'wasp_swarmer');
      assert.ok(foundryGatehouseBay(hall, wasp.pos.x, wasp.pos.z, wasp.radius));
      assert.ok(distance(wasp) < 350);
      assert.ok(Math.abs(wasp.pos.z - hall.gateDoor.pos.z) + wasp.radius < hall.gateDoor.halfWidth);
      assert.ok(Math.cos(wasp.rot) * (pilot.pos.x - wasp.pos.x) + Math.sin(wasp.rot) * (pilot.pos.z - wasp.pos.z) > 0);
    }
    const rock = live.find(e => e.type === 'asteroid' && distance(e) <= 150 && isAttachable(e, pilot.id, state));
    const crate = live.find(e => e.data?.propRole === 'spill_crate' && isAttachable(e, pilot.id, state));
    assert.ok(rock, 'the pilot has loose ammunition at first control');
    assert.ok(crate && distance(crate) <= 150, 'the crate to rope is one swing from the pilot');
    assert.ok(crate.pos.x < pilot.pos.x, 'the crate sits on screen right, on the pack\'s way in');
    // 01ac4f05ba: the Arc Coil by the start arrives in round six, once a pilot knows the haul. It stands
    // some 400 from the pilot, the wing coils 1400 and more.
    const coils = live.filter(e => e.data?.[HAZARD_TOTEM_TAG]);
    assert.ok(coils.length > 0, 'the wings have their coils');
    assert.ok(coils.every(e => distance(e) > 1000), 'no coil near the first haul');
    if (set) {
      const roof = set.root.getObjectByName('Foundry gatehouse roof');
      set.installBanks(live, wave);
      assert.equal(roof.visible, false, 'the roof would hide the waiting ships');
      assert.equal(set.gateOpen, 0, 'the warning still precedes the door opening');
      set.installBanks(live.filter(e => !pack.includes(e)), wave);
      assert.equal(roof.visible, true, 'the empty bay gets its roof back');
    }
    return [...pack, rock, crate].map(e => [e.id, e.pos.x, e.pos.z, e.rot]);
  } finally {
    sim.dispose();
  }
}

test('Foundry starts with three visible Wasps, seven owed, a rock and the crate, and no Arc Coil yet', t => {
  const set = createFoundrySet(new Scene());
  t.after(() => set.dispose());
  assert.deepEqual(opening(11, set), opening(11));
});
