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

export async function watchSpecialist(t, round, kind, seconds) {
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

/** One test a row: [round, kind, fewest attacks, fewest shots, seed]. One round each: these kinds attack often. */
export function fightsOnTheGlass(rows) {
  for (const [round, kind, runs, shotsAtLeast, seed = 4242] of rows) {
    test(`round ${round}${seed === 4242 ? '' : ` (seed ${seed})`}, a pilot who sits still: every ${kind} winds up and fires from inside the picture`, { timeout: 300_000 }, async (t) => {
      const { runtime, state, bus, player } = await bootFoundrySwarm({ seed, startWave: round });
      t.after(() => runtime.dispose());
      const reach = (at, pair) => pairReach(at.x - player.pos.x, at.z - player.pos.z, pair);
      const lit = [], shots = [], strangers = [];
      const one = (id) => { const e = state.entities.get(id); return e?.data?.runCohort === 'survival' && kindOf(e) === kind ? e : null; };
      bus.on('ai:telegraph', (p) => { const e = one(p.entityId); if (e && p.phase !== 'incoming_mass') { lit.push(reach(e.pos, dive)); if (p.targetId != null && p.targetId !== player.id) strangers.push(p.targetId); } });
      bus.on('combat:fire', (p) => { const e = one(p.ownerId); if (e) shots.push(reach(p.origin || p.pos || e.pos, fire)); });
      noteSwarmPilotAction(state);
      let linked = false;
      for (let i = 0; i < 40 * 60; i++) {
        player.hull = player.hullMax; runtime.step(DT);
        if (kind === 'warden_escort' && i % 30 === 0) linked ||= state.entityList.some((e) => kindOf(e) === kind && e.data.swarmSpecialist?.linkEnergy > 0);
      }
      assert.equal(linked, kind === 'warden_escort', 'a Warden on the pack brain still throws its guard link over a packmate');
      assert.ok(lit.length >= runs && shots.length >= shotsAtLeast, `they wind up and fire (${lit.length} runs, ${shots.length} shots)`);
      assert.deepEqual(strangers, [], 'every attack is aimed at the pilot');
      // A Jackal starts its run at speed and by what it last saw of the pilot, so now and then one lights just past the line.
      const early = lit.filter((r) => r > 1.1).length;
      assert.ok(early <= (kind === 'mine_layer_jackal' ? lit.length * 0.1 : 0) && Math.max(...lit) <= 1.35, `${early} of ${lit.length} lit outside, the worst at ${Math.max(...lit).toFixed(2)}`);
      // A Jackal's gun shuts at the line; its muzzle can still sit a few units past it as the hull sweeps out.
      const off = shots.filter((r) => r > 1.05).length;
      assert.ok(off <= (kind === 'mine_layer_jackal' ? shots.length * 0.15 : 0), `${off} of ${shots.length} from outside`);
    });
  }
}
