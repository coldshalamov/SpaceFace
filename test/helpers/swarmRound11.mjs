// The Umbrella. Compare firing at the nearest hull with taking the Warden
// first. The first three deaths include ships nobody got paid for.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { playerAimLeadSpeed } from '../../src/combat/aimAssist.js';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { cloakHidesEntityFrom } from '../../src/systems/cloak.js';
import { swarmKillClass, swarmLightKillClass } from '../../src/systems/survivalRewards.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, haulResult, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';
import { blockedShot } from './swarmPassage.mjs';

const seed = 73311, hullId = 'ship_hornet';
const umbrella = {
  wave: 11, play: 'umbrella', focus: 'warden_escort', count: 3, target: () => true,
  rule: swarmCourseFor(11, 'helios_core').flourish, credits: 55,
  miss: 'no credited Warden in the first three deaths', wrongPay: 'paid without an early credited Warden',
  describe(row) {
    const slot = row.opening.findIndex(k => k.loot === this.focus && (k.cls === 'gun' || k.cls === 'room'));
    return slot < 0 ? this.miss : 'Warden #' + (slot + 1) + ' by ' + row.opening[slot].cls;
  },
};

// Both the Umbrella and Lights Out depend on the order before the round
// clears. Keep the observations even when death prevents a final ledger.
export function watchOpeningKills(h, spec) {
  const { state, bus } = h, { wave, count, target } = spec;
  const row = { wave, seed, hullId, shots: 0, kills: 0, heldTicks: 0, bonuses: [], opening: [] };
  watchReceipts(h, row, spec);
  const mark = h.sim?.registry.get('survivalRun')?.lastControl();
  // The checkpoint can already be a step into the active phase.
  const start = mark?.wave === wave ? mark.simTime : state.simTime;
  const elapsed = () => state.simTime - start;
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('entity:killed', e => {
    if (row.opening.length >= count || !e.targetHostileToPlayer) return;
    const victim = state.entities.get(e.id);
    if (!isRunCombatant(victim) || victim.data.letGo || !target(victim.data.lootTableId)) return;
    row.opening.push({ id: victim.id, gen: victim.occupantGeneration ?? null, loot: victim.data.lootTableId,
      cls: swarmKillClass(e, victim, state), t: elapsed() });
  });
  // The battle batch also spends places in the order. Observe it once and
  // check against the owner's accepted ledger without claiming any kills.
  const batches = new WeakSet();
  bus.on('light:killed', e => {
    if (e.wave !== wave || e.rewardWallet !== 'run' || batches.has(e)) return;
    batches.add(e);
    for (const kill of e.rows) {
      if (row.opening.length >= count) break;
      if (target(kill.kind)) row.opening.push({ light: true, loot: kill.kind, cls: swarmLightKillClass(kill), t: elapsed() });
    }
  });
  return { row, elapsed };
}

export function openingResult(row, spec) {
  const move = Array.isArray(row.opening) && spec.rule.test({ killOrder: row.opening });
  const [award] = row.bonuses;
  const paid = row.bonuses.length === 1 && award.wave === spec.wave && award.line === spec.rule.line
    && award.credits === spec.credits;
  let missed = haulResult(row, spec);
  if (!missed) {
    const first = row.ledger.slice(0, spec.count);
    if (!move || first.length !== row.opening.length || first.some((k, i) => {
      const seen = row.opening[i];
      return k.loot !== seen.loot || k.cls !== seen.cls || !Number.isFinite(k.t) || k.t < 0
        || !Number.isFinite(seen.t) || seen.t < 0 || Math.abs(k.t - seen.t) > 1e-6;
    })) missed = 'observed opening disagrees with the round ledger';
  }
  return { move, paid, missed, earned: missed === null };
}

export async function flyOpeningTarget(play, spec, watch) {
  assert.ok(play === 'gun' || play === spec.play);
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  let opening;
  const h = await openingFlight({ production: true, wave: spec.wave, seed, hullId,
    observeSetup(bus) { opening = spec.observeSetup?.(bus); } });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const { row, elapsed } = watch(h, opening);
    const start = state.tick, finish = watchKills(h, row), flank = passAcross(h);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    let firing = false, focus;
    h.tap('KeyD');
    for (let i = 0; i < 8400 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival'
        && !e.data.letGo && !cloakHidesEntityFrom(state, pilot, e)).sort((a, b) => range(a) - range(b));
      const wanted = foes.filter(e => e.data.lootTableId === spec.focus);
      const pick = wanted.find(e => e.id === focus?.id && e.occupantGeneration === focus.gen) ?? wanted[0];
      if (pick) {
        focus = { id: pick.id, gen: pick.occupantGeneration };
        row.debut ??= { ...focus, t: elapsed(), range: Math.round(range(pick)) };
      }
      const hunt = play === spec.play && row.opening.length < spec.count && elapsed() <= (spec.deadline ?? Infinity)
        && !spec.rule.test({ killOrder: row.opening });
      const target = hunt && pick ? pick : foes[0];
      if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      const aim = target && aimAt(gunLead(h, target));
      // A Wasp shot through the line can spend the last slot before the
      // Warden falls. Flank into the gap instead of shooting through it.
      const waiting = hunt && spec === umbrella && (!pick ? !row.debut && i < 360
        : blockedShot(pilot, aim, playerAimLeadSpeed(state), foes.filter(e => range(e) < range(pick))));
      if (waiting) row.heldTicks++;
      const fire = !!target && !waiting;
      if (fire !== firing) {
        firing = fire;
        send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
      }
      step();
    }
    finish();
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    Object.assign(row, openingResult(row, spec));
    const summary = ['R' + spec.wave + ' ' + play, row.phase, row.kills + ' kills', spec.describe(row),
      row.missed ?? spec.rule.line + ' +' + spec.credits + ' Scrap'];
    return { summary: [...new Set(summary)].join(' · '), ...row };
  } finally { h.close(); }
}

export const umbrellaResult = row => openingResult(row, umbrella);
export const watchUmbrellaReceipts = h => watchOpeningKills(h, umbrella);
export const roundEleven = (play = umbrella.play) => flyOpeningTarget(play, umbrella, watchUmbrellaReceipts);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundEleven, umbrella.play);
}
