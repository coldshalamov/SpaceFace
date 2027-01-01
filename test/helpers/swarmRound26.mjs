// The Umbrella, Again. Compare nearest fire with sticking to a Warden
// until it falls, then immediately crossing to the other wing.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { TICKS_PER_SECOND } from '../../src/core/clock.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, haulResult, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 26, seed = 73311, hullId = 'ship_hornet';
const spec = { wave, rule: swarmCourseFor(wave, 'helios_core').flourish, credits: 130,
  target: k => k === 'warden_escort', miss: 'no credited Warden pair in ten seconds', wrongPay: 'paid without the pair' };
const crew = e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo;
const warden = e => spec.target(e.data.lootTableId);
const sameLife = (a, b) => a.id === b.id && a.gen === b.gen;

// Keep the closest credited gap even when the pilot dies before the clear.
function bestGap(wardens) {
  let last, best = null;
  for (const kill of wardens) {
    if (kill.cls !== 'gun' && kill.cls !== 'room') continue;
    if (last && !sameLife(last, kill)) {
      const gap = kill.tick - last.tick;
      if (gap >= 0 && (best == null || gap < best)) best = gap;
    }
    last = kill;
  }
  return best;
}

export function umbrellaResult(row) {
  const missed = haulResult(row, spec);
  if (missed) return missed;
  const { ledger, wardens } = row, gap = bestGap(wardens);
  // The checkpoint can open a tick after the clock starts. Compare kill intervals.
  if (gap == null || gap > 10 * TICKS_PER_SECOND || wardens.length !== ledger.length
    || ledger.some((k, i) => k.cls !== wardens[i].cls || !Number.isFinite(k.t)
      || Math.round((k.t - ledger[0].t) * TICKS_PER_SECOND) !== wardens[i].tick - wardens[0].tick)) {
    return 'Warden deaths disagree with the ledger';
  }
  return null;
}

export function watchUmbrellaReceipts({ state, bus }) {
  const start = state.tick, row = { wave, seed, hullId, shots: 0, kills: 0, bonuses: [], wardens: [],
    gapTicks: null, paired: false };
  watchReceipts({ state, bus }, row, spec);
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id);
    if (!e.targetHostileToPlayer || !isRunCombatant(victim) || victim.data.letGo || !warden(victim)) return;
    const hit = { id: victim.id, gen: victim.occupantGeneration ?? null, tick: state.tick - start,
      cls: swarmKillClass(e, victim, state) };
    if (row.wardens.some(w => sameLife(w, hit))) return;
    row.wardens.push(hit);
    row.gapTicks = bestGap(row.wardens);
    row.paired = row.gapTicks != null && row.gapTicks <= 10 * TICKS_PER_SECOND;
  });
  return row;
}

// A failed attempt must not leave the ship idle while waiting for reinforcements.
export function wingTarget(foes, focus) {
  return foes.find(e => e === focus && warden(e)) ?? foes.find(warden) ?? foes[0];
}

export async function roundTwentySix(play = 'pair') {
  assert.ok(play === 'gun' || play === 'pair');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = watchUmbrellaReceipts(h), finish = watchKills(h, row);
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    let firing = false, target, flank = passAcross(h);
    for (let i = 0; i < 10800 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      target = play === 'pair' && !row.paired ? wingTarget(foes, target) : foes[0];
      if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      const aim = target && aimAt(gunLead(h, target));
      if (firing !== !!target) {
        firing = !!target;
        send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
        if (!firing) {
          for (const key of ['KeyA', 'KeyD', 'KeyW', 'KeyX']) h.up(key);
          flank = passAcross(h);
        }
      }
      step();
    }
    finish();
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.missed = umbrellaResult(row);
    row.earned = row.missed === null;
    const gap = row.gapTicks == null ? 'no credited pair' : row.gapTicks + ' ticks apart';
    const summary = ['R26 ' + play, row.phase, row.kills + ' kills', row.wardens.length + ' Wardens down', gap,
      row.missed ?? spec.rule.line + ' +130 Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentySix, 'pair');
}
