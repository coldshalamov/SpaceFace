// Quiet. Both Hornets wait out the same silence and fire at the nearest
// ship. One also throws a stock charge into a cluster when the gates open.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { TICKS_PER_SECOND } from '../../src/core/clock.js';
import { IMPULSE_CHARGES } from '../../src/data/impulseCharges.js';
import { armedOrdnanceCounts } from '../../src/data/impulseChargeReadModel.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { SWARM_QUIET_HOLD_TICKS } from '../../src/data/swarmTwists.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul } from './swarmHaulPilot.mjs';

const wave = 29, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const rule = swarmCourseFor(wave, arenaId).flourish;
const inBurst = (t, turn) => Number.isFinite(turn) && t >= turn && t <= turn + 10;
export const burstCount = facts => facts?.killOrder.filter(k =>
  (k.cls === 'gun' || k.cls === 'room') && inBurst(k.t, facts.turnAtS)).length ?? 0;

export function quietResult({ alive, phase, clear, bonuses, facts, turns }) {
  if (!alive || phase !== 'cleanup') return 'round not cleared';
  if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'cohort'
    || clear.starved !== false || !(clear.admitted > 0)) return 'missing ordinary round 29 clear';
  if (!facts) return 'missing round facts';
  const [turn] = turns;
  if (turns.length !== 1 || turn.turnOn !== 'twist' || !Number.isFinite(turn.atS)
    || turn.atS !== facts.turnAtS || Math.abs(turn.atS * TICKS_PER_SECOND - SWARM_QUIET_HOLD_TICKS) > 1.001) {
    return 'missing or mismatched quiet break';
  }
  if (!rule.test(facts)) return bonuses.length ? 'paid without ten in ten seconds' : 'fewer than ten credited kills after the break';
  // The cohort flourish is set before the clear pays out the pilot's share.
  const [award] = bonuses;
  return bonuses.length === 1 && award.wave === wave && award.line === rule.line
    && award.credits === 145 ? null : 'missing or incorrect payment';
}

export function watchQuietReceipts({ state, bus }) {
  const row = { wave, seed, hullId, shots: 0, shotsBeforeTurn: 0, kills: 0, turns: [], bonuses: [],
    killsAfterBell: 0, facts: null, clear: null, clearPay: 0 };
  bus.on('combat:fire', e => {
    if (e.ownerId !== state.playerId || e.detonation) return;
    row.shots++;
    if (!row.turns.length) row.shotsBeforeTurn++;
  });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') {
      row.kills++;
      if (inBurst(state.simTime, row.bell)) row.killsAfterBell++;
    }
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundTurn', e => {
    if (e.wave !== wave || e.arenaId !== arenaId) return;
    row.turns.push({ turnOn: e.turnOn, atS: e.atS });
    row.bell = state.simTime;
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === arenaId) row.facts = { turnAtS: e.facts.turnAtS,
      killOrder: e.facts.killOrder.map(({ cls, t }) => ({ cls, t })) };
  });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
  bus.on('charge:thrown', e => { if (e.ownerId === state.playerId) row.charge = e.chargeId; });
  bus.on('charge:detonated', e => {
    if (row.charge != null && e.id === row.charge && e.ownerId === state.playerId) {
      row.pop = { trigger: e.trigger, hits: e.hits.length, afterS: state.simTime - row.bell };
    }
  });
  return row;
}

const distance = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const countNear = (body, foes) => foes.filter(e => distance(body, e) <= IMPULSE_CHARGES.charge_standard.fullDamageRadius).length;

// One throw. A second press is allowed only when this plate is armed
// among at least two ships and the pilot is clear of its blast.
export function burstInput({ state, pilot, tap }, row, foes) {
  if (!inBurst(state.simTime, row.bell) || row.pop || row.popRequested) return;
  if (row.charge != null) {
    const plate = state.entities.get(row.charge);
    if (plate?.alive && plate.type === 'charge' && plate.data.ownerId === pilot.id && plate.data.armed
      && distance(plate, pilot) > IMPULSE_CHARGES.charge_standard.radius && countNear(plate, foes) >= 2) {
      tap('Digit4', plate.pos);
      row.popRequested = true;
    }
  } else if (!row.attempted && state.player.cargo.items.cmdty_impulse_charge > 0 && !armedOrdnanceCounts(state).total) {
    const group = foes.find(e => distance(pilot, e) <= 340 && countNear(e, foes) >= 2);
    if (group) {
      tap('Digit4', group.pos);
      row.attempted = true;
    }
  }
}

export async function roundTwentyNine(play = 'burst') {
  assert.ok(play === 'gun' || play === 'burst');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = watchQuietReceipts(h), start = state.tick, flank = passAcross(h);
    let firing = false;
    for (let i = 0; i < 13200 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship'
        && e.data?.runCohort === 'survival' && !e.data.letGo).sort((a, b) => distance(pilot, a) - distance(pilot, b));
      if (play === 'burst') burstInput(h, row, foes);
      const target = foes[0];
      if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      const aim = target && aimAt(gunLead(h, target));
      if (firing !== !!target) {
        firing = !!target;
        send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
      }
      step();
    }
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.burst = row.facts ? burstCount(row.facts) : null;
    row.missed = quietResult(row);
    row.earned = row.missed === null;
    const summary = ['R29 ' + play, row.phase, row.kills + ' kills',
      row.burst == null ? row.killsAfterBell + ' kill awards in ten seconds' : row.burst + ' credited in ten seconds',
      row.pop ? row.pop.hits + ' blast hits' : row.charge != null ? 'no detonation' : 'no throw',
      row.missed ?? rule.line + ' +145 Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentyNine, 'burst');
}
