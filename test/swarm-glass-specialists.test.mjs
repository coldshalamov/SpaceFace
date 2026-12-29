// Snipers and Anchors must stop to wind up, so anything that jostles them or carries the pilot off silences them.
// One round holds only a handful of their attacks and any change to the fight reshuffles it: four rounds are added up.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SWARM_FIGHT_PAIRS, pairReach } from '../src/data/aiBehaviours.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

const { fire, dive } = SWARM_FIGHT_PAIRS;
const SEEDS = [4242, 1, 2, 3];
const kindOf = (e) => e?.data?.lootTableId || e?.data?.enemyTypeId;

async function watch(t, round, kind, seconds) {
  const seen = { lit: [], shots: [], strangers: [], held: 0, broken: 0 };
  for (const seed of SEEDS) {
    const { runtime, state, bus, player } = await bootFoundrySwarm({ seed, startWave: round });
    const reach = (at, pair) => pairReach(at.x - player.pos.x, at.z - player.pos.z, pair);
    const one = (id) => { const e = state.entities.get(id); return e?.data?.runCohort === 'survival' && kindOf(e) === kind ? e : null; };
    const held = new Set(), broken = new Set();
    bus.on('ai:telegraph', (p) => {
      const e = one(p.entityId);
      if (!e || p.phase === 'incoming_mass') return;
      seen.lit.push(reach(e.pos, dive));
      if (p.targetId != null && p.targetId !== player.id) seen.strangers.push(p.targetId);
    });
    bus.on('combat:fire', (p) => { const e = one(p.ownerId); if (e) seen.shots.push(reach(p.origin || p.pos || e.pos, fire)); });
    noteSwarmPilotAction(state);
    for (let i = 0; i < seconds * 60; i++) {
      player.hull = player.hullMax; runtime.step(DT);
      for (const e of state.entityList) {
        const view = kindOf(e) === kind ? e.data.swarmSpecialist : null;
        if (view?.anchorActive) held.add(`${e.id}:${view.phaseStartedAt}`);
        if (view?.interrupted) broken.add(`${e.id}:${view.interruptedAt}`);
      }
    }
    seen.held += held.size; seen.broken += broken.size;
    runtime.dispose();
  }
  t.diagnostic(`${kind}: ${seen.lit.length} attacks, ${seen.shots.length} shots, ${seen.held} fields held, ${seen.broken} broken`);
  assert.deepEqual(seen.strangers, [], 'every attack is aimed at the pilot');
  assert.ok(Math.max(...seen.lit) <= 1.1, `lit at ${Math.max(...seen.lit).toFixed(2)}`);
  assert.equal(seen.shots.filter((r) => r > 1.05).length, 0, 'none is fired from outside the picture');
  return seen;
}

// Round seven also flies the harmless Gold Wasp through the room: the Lancers' business is with the pilot.
test('round 7, a pilot who sits still: the Lancers wind up and fire from inside the picture', { timeout: 300_000 }, async (t) => {
  const seen = await watch(t, 7, 'lancer_sniper', 40);
  assert.ok(seen.lit.length >= 32 && seen.shots.length >= 16, `they wind up and fire (${seen.lit.length} runs, ${seen.shots.length} shots)`);
});

// The Anchors come behind the rest of their round, some twenty seconds in.
test('round 14, a pilot who sits still: the Anchors stop, raise their fields and fire, and only a shove breaks one', { timeout: 300_000 }, async (t) => {
  const seen = await watch(t, 14, 'field_anchor_controller', 50);
  assert.ok(seen.lit.length >= 12 && seen.shots.length >= 100, `they wind up and fire (${seen.lit.length} runs, ${seen.shots.length} shots)`);
  assert.ok(seen.held >= 12, `the field comes up again and again (${seen.held})`);
  assert.ok(seen.broken <= seen.held * 0.25, `${seen.broken} broke with nobody shoving, ${seen.held} held`);
});
