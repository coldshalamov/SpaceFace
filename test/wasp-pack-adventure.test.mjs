// SIM-28: a Wasp is a pack flier wherever the player meets it. Wasps spawned by an
// Adventure episode (not stamped `runCohort: 'survival'`) must be claimed by the shared
// pack brain like Swarm wasps, instead of flying alone on the tactical stack.
//
// Driven through the live producers, no hand-set AI fields: the shipped yard-raid
// episode row (four wasp_swarmers) materialized by the real episode runner
// (updateAdventureEpisodes -> composeEncounter -> makeEnemySpawnSpec -> sim.spawn, the
// same lane checkpoint-claim.test.mjs uses), in an Adventure run whose tactical system
// is the real one (same harness as ai-core-adventure-combat.test.mjs). The cast spawns
// at the far rim, out of senses range, exactly as a player crossing the ring meets it:
// the wasps spend their first ticks on the squad stack — where the tactical identity
// stamp rewrites their stock interceptor_flyby to the pack row's swarm_pack — and only
// join the fight when committed. The commitment is the encounter director's own
// ambush_snare assignment (activityForEncounterSpawn + setEntityDoctrine, the live
// setters the reaver ambush test uses), applied as that director applies it when a
// snare springs on the pilot.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { activityForEncounterSpawn, setEntityDoctrine } from '../src/ai/doctrine.js';
import { isCorePackCandidate } from '../src/ai/core/brain.js';

const EPISODE_ID = 'episode_yard_raid';

function sector(t) {
  const tactical = createTacticalAISystem();
  const sim = createSimulation({ seed: 87, systems: [tactical, aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.tick = 120;
  state.simTime = 2;
  state.world.currentSectorId = 'sector_vesta_forge';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, mass: 38 });
  state.playerId = pilot.id;
  return { sim, state, pilot };
}

test('Adventure episode wasps fly with the pack brain once committed', (t) => {
  const { sim, state, pilot } = sector(t);
  const site = ADVENTURE_ARENA_WORLD_SITES.find((s) => s.siteId === 'zone_vesta_forge');
  assert.ok(site, 'yard raid site ships');

  // Cross the 900 WU ring from its edge: the runner fields the cast at the far rim.
  pilot.pos = { x: site.center.x + 700, z: site.center.z };
  updateAdventureEpisodes(state, sim.bus, 1 / 60, { spawnEntity: (spec) => sim.spawn(spec) });

  const wasps = [...state.entities.values()]
    .filter((e) => e.data?.episodeId === EPISODE_ID && e.data?.lootTableId === 'wasp_swarmer');
  assert.equal(wasps.length, 4, 'the yard raid fields its four wasps through the episode runner');
  for (const wasp of wasps) {
    assert.notEqual(wasp.data.runCohort, 'survival',
      'episode wasps carry no Swarm cohort stamp — Adventure admission must not need one');
    assert.ok(Math.hypot(wasp.pos.x - pilot.pos.x, wasp.pos.z - pilot.pos.z) > 900,
      'cast staged at the far rim, out of senses range');
  }

  // First ticks far out: on the squad stack, unclaimed (no commitment yet).
  sim.runTicks(2);
  for (const wasp of wasps) {
    assert.equal(sim.helpers.aiCore.has(wasp.id), false,
      `far-rim wasp ${wasp.id} starts unclaimed (doctrine ${wasp.data.ai.combatDoctrineId})`);
  }

  // The pilot closes on the pack and the encounter commits every wasp to the pilot
  // with the director's own ambush assignment.
  const cx = wasps.reduce((sum, e) => sum + e.pos.x, 0) / wasps.length;
  const cz = wasps.reduce((sum, e) => sum + e.pos.z, 0) / wasps.length;
  pilot.pos = { x: cx, z: cz };
  for (const wasp of wasps) {
    setEntityDoctrine(wasp, { activity: activityForEncounterSpawn(
      { id: 'snare', phase: 'conflict', shapeId: 'ambush_snare',
        anchor: { x: wasp.pos.x, z: wasp.pos.z } },
      { targetId: pilot.id, role: 'squad' }, { tick: state.tick }) });
  }
  sim.runTicks(3);

  for (const wasp of wasps) {
    const doctrine = wasp.data.ai.combatDoctrineId;
    assert.equal(isCorePackCandidate(wasp, state), true,
      `wasp ${wasp.id} is a core pack candidate in Adventure (doctrine ${doctrine})`);
    assert.equal(sim.helpers.aiCore.has(wasp.id), true,
      `the pack brain claims wasp ${wasp.id} (doctrine ${doctrine})`);
    assert.equal(sim.helpers.aiFighterCast.rows.get(wasp)?.owner, 'pack',
      `wasp ${wasp.id} sits on a pack pilot row (doctrine ${doctrine})`);
  }
});
