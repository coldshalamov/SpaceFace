// Snipers and Anchors must stop to wind up, so anything that jostles them or carries the pilot off silences them.
// One round holds only a handful of their attacks and any change to the fight reshuffles it: four rounds are added up.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SWARM_FIGHT_PAIRS, pairReach } from '../../src/data/aiBehaviours.js';
import { noteSwarmPilotAction } from '../../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT } from './foundryHallRuntime.mjs';

const { fire, dive } = SWARM_FIGHT_PAIRS;
const SEEDS = [4242, 1, 2, 3];
const kindOf = (e) => e?.data?.lootTableId || e?.data?.enemyTypeId;

export async function watchSpecialist(t, round, kind, seconds, seeds = SEEDS) {
  const seen = { lit: [], shots: [], strangers: [], held: 0, broken: 0 };
  for (const seed of seeds) {
    const beforeLit = seen.lit.length, beforeShots = seen.shots.length;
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
    const tells = seen.lit.length - beforeLit, shots = seen.shots.length - beforeShots;
    t.diagnostic(`${kind} seed ${seed}: ${tells} tells, ${shots} shots, ${held.size} held, ${broken.size} broken`);
    if (seed === 4242) {
      const sniper = kind === 'lancer_sniper';
      assert.ok(tells >= (sniper ? 8 : 3) && shots >= (sniper ? 6 : 1), 'seed 4242 still winds up and fires');
      if (!sniper) assert.ok(held.size >= 3 && broken.size <= held.size * 0.25, 'seed 4242 fields hold');
    }
  }
  t.diagnostic(`${kind}: ${seen.lit.length} attacks, ${seen.shots.length} shots, ${seen.held} fields held, ${seen.broken} broken`);
  assert.deepEqual(seen.strangers, [], 'every attack is aimed at the pilot');
  assert.ok(Math.max(...seen.lit) <= 1.1, `lit at ${Math.max(...seen.lit).toFixed(2)}`);
  assert.equal(seen.shots.filter((r) => r > 1.05).length, 0, 'none is fired from outside the picture');
  return seen;
}

/**
 * One test a row: [round, kind, fewest attacks, fewest shots, seed]. One round each: these kinds attack often.
 * A list of seeds adds their rounds up, and the two limits are then for the average round.
 */
export function fightsOnTheGlass(rows) {
  for (const [round, kind, runs, shotsAtLeast, seed = 4242] of rows) {
    const seeds = [seed].flat();
    test(`round ${round}${seed === 4242 ? '' : ` (seed ${seeds.join(', ')})`}, a pilot who sits still: every ${kind} winds up and fires from inside the picture`, { timeout: 300_000 }, async (t) => {
      const lit = [], shots = [], strangers = [];
      for (const each of seeds) {
        const litBefore = lit.length, shotsBefore = shots.length;
        const { runtime, state, bus, player } = await bootFoundrySwarm({ seed: each, startWave: round });
        const reach = (at, pair) => pairReach(at.x - player.pos.x, at.z - player.pos.z, pair);
        const one = (id) => { const e = state.entities.get(id); return e?.data?.runCohort === 'survival' && kindOf(e) === kind ? e : null; };
        bus.on('ai:telegraph', (p) => {
          const e = one(p.entityId);
          if (!e || p.phase === 'incoming_mass') return;
          lit.push({ reach: reach(e.pos, dive), tick: state.tick, id: e.id, phase: p.phase,
            mine: p.mineId, x: e.pos.x - player.pos.x, z: e.pos.z - player.pos.z });
          if (p.targetId != null && p.targetId !== player.id) strangers.push(p.targetId);
        });
        bus.on('combat:fire', (p) => { const e = one(p.ownerId); if (e) shots.push(reach(p.origin || p.pos || e.pos, fire)); });
        noteSwarmPilotAction(state);
        let linked = false;
        for (let i = 0; i < 40 * 60; i++) {
          player.hull = player.hullMax; runtime.step(DT);
          if (kind === 'warden_escort' && i % 30 === 0) linked ||= state.entityList.some((e) => kindOf(e) === kind && e.data.swarmSpecialist?.linkEnergy > 0);
        }
        assert.equal(linked, kind === 'warden_escort', 'a Warden on the pack brain still throws its guard link over a packmate');
        t.diagnostic(`${kind} seed ${each}: ${lit.length - litBefore} runs, ${shots.length - shotsBefore} shots`);
        runtime.dispose();
      }
      assert.ok(lit.length >= runs * seeds.length && shots.length >= shotsAtLeast * seeds.length, `they wind up and fire (${lit.length} runs, ${shots.length} shots)`);
      assert.deepEqual(strangers, [], 'every attack is aimed at the pilot');
      const outside = lit.find(cue => !(cue.reach <= 1.1));
      if (outside) assert.fail(`lit at ${outside.reach.toFixed(2)} ${JSON.stringify(lit.filter(c => c.id === outside.id))}`);
      if (kind === 'mine_layer_jackal') {
        // The placement mark also emits ai:telegraph. It must never stand in for a real windup.
        const flares = lit.filter(cue => cue.phase === 'wake_cue');
        assert.ok(flares.length >= runs, `only ${flares.length} wake flares`);
        for (const cue of flares) assert.ok(pairReach(cue.x, cue.z, fire) <= 1, `wake flare outside the gun line ${JSON.stringify(cue)}`);
        assert.ok(lit.some(cue => cue.mine != null), 'at least one forecast became a real mine');
      }
      // A Jackal's gun shuts at the line; its muzzle can still sit a few units past it as the hull sweeps out.
      const off = shots.filter((r) => r > 1.05).length;
      assert.ok(off <= (kind === 'mine_layer_jackal' ? shots.length * 0.15 : 0), `${off} of ${shots.length} from outside`);
    });
  }
}
