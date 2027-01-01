// The Yardmaster. Same stock Hornet and seed in both passes. Gun shoots
// the nearest ship. Deliver softens the crane, will not spend the gun
// finish early, and fires on the boss only while a fast container has
// staggered it. No funds, kills, spawns or state are injected.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { telekinesisEligible, telekinesisPlateBody } from '../../src/data/telekinesis.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { foundryHallRoute } from '../../src/data/foundryHall.js';
import { gunLead, passAcross, steer } from './swarmGunPass.mjs';
import { compareHaul } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';
const wave = 20, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const rule = swarmCourseFor(wave, arenaId).flourish;
const isBoss = e => e.data?.lootTableId === 'yardmaster' && e.data?.boss?.kind === 'swarm' && e.data?.boss?.wave === wave;
const crew = e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo;
const clearOk = r => r.clear?.wave === wave && r.clear?.runWave === wave && r.clear?.completionKind === 'cohort'
  && r.clear?.starved === false && r.clear?.admitted > 0;
// The move apart from survival and payment: the ledger delivered the
// boss, and we observed freight kill it or a stagger window held it.
export function yardmasterMove(row) {
  if (!row.bossKill || row.bossKill.cls === 'unowned' || !rule.test({ module: row.facts?.module ?? {} })) return null;
  if (row.facts?.killOrder?.some(k => k.boss && k.by === 'freight')) return 'freight';
  return row.staggers?.some(s => row.bossKill && row.bossKill.atSim >= s.atSim && row.bossKill.atSim < s.untilSim) ? 'stagger' : null;
}
export function yardmasterResult(row) {
  if (!row.alive || row.phase !== 'cleanup') return 'round not cleared';
  if (!clearOk(row)) return 'missing ordinary round 20 clear';
  if (!row.facts) return 'missing round facts';
  if (!yardmasterMove(row)) return row.bonuses?.length ? 'paid without a delivered Yardmaster' : 'no freight kill and no stagger-window finish';
  const expected = row.clearPay > 0 ? 100 : 0, [award] = row.bonuses ?? [];
  return row.bonuses?.length === 1 && expected > 0 && award?.wave === wave && award?.line === rule.line
    && award?.credits === expected ? null : 'missing or incorrect payment';
}
export function watchYardmasterReceipts({ state, bus }, row) {
  row.shots ??= 0; row.kills ??= 0; row.turns ??= []; row.bonuses ??= []; row.staggers ??= [];
  const start = state.tick, time = () => state.tick - start;
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('swarmBoss:stagger', e => { if (e.wave === wave && e.bossId === 'yardmaster' && e.cause === 'container')
    row.staggers.push({ tick: time(), atSim: state.simTime, untilSim: e.untilSim, speedWu: e.speedWu, byId: e.byId ?? null }); });
  bus.on('swarm:roundTurn', e => { if (e.wave === wave && e.arenaId === state.run.arenaId)
    row.turns.push({ tick: time(), turnOn: e.turnOn, atS: e.atS }); });
  bus.on('entity:killed', e => { const v = state.entities.get(e.id);
    if (!row.bossKill && e.targetHostileToPlayer && v && isBoss(v) && v.data.runCohort === 'survival' && !v.data.letGo)
      row.bossKill = { tick: time(), atSim: state.simTime, cls: swarmKillClass(e, v, state) }; });
  bus.on('run:awarded', e => { if (e.reason === 'kill') row.kills++;
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits }); });
  bus.on('swarm:roundFacts', e => { if (e.wave === wave && e.arenaId === state.run.arenaId) row.facts = e.facts; });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
  return row;
}
export async function roundTwenty(play = 'deliver') {
  assert.ok(play === 'gun' || play === 'deliver');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, turns: [], staggers: [], bonuses: [] };
    watchYardmasterReceipts(h, row);
    const finish = watchKills(h, row), flank = passAcross(h);
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const hall = activeFoundryHall(state), lane = hall?.freightLane?.at, waypoint = {};
    const intercept = lane && { x: lane.x - 260, z: lane.z + 90 };
    let crossing = play === 'deliver' && !!intercept, firing = false, nextBox = 0;
    row.closestCar = null;
    row.attempts = 0;
    row.casts = [];
    h.bus.on('telekinesis:cast', e => {
      if (e.thrown > 0) row.casts.push({ tick: state.tick - start, ids: state.player.telekinesis?.lastCast?.ids });
    });
    while (state.tick - start < 10800 && pilot.alive && state.run.phase === 'active') {
      const i = state.tick - start;
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      const boss = foes.find(isBoss);
      const staggered = !!boss && row.staggers.some(s => state.simTime >= s.atSim && state.simTime < s.untilSim);
      // Give a passing container a push toward the crane. Lead the
      // second corner as the car moves during the mouse drag.
      if (play === 'deliver' && boss && !staggered && i >= nextBox && (state.player.telekinesis?.readyAt ?? 0) <= state.simTime) {
        const cars = state.entityList.filter(e => (e.data?.freightString != null || e.type === 'container')
          && e.pos && e.vel && e.collides !== false && !e._haul && telekinesisEligible(e, pilot.id)
          && !telekinesisPlateBody(e, pilot.id));
        for (const car of cars) row.closestCar = Math.min(row.closestCar ?? Infinity, Math.round(range(car)));
        const box = cars.filter(e => range(e) < 430).sort((a, b) => Math.hypot(a.pos.x - boss.pos.x, a.pos.z - boss.pos.z)
            - Math.hypot(b.pos.x - boss.pos.x, b.pos.z - boss.pos.z))[0];
        if (box) {
          if (firing) {
            send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) });
            firing = false;
            step();
            continue;
          }
          row.attempts++;
          for (const [button, down, offset] of [[2, true, -14], [2, false, 14], [0, true, 0], [0, false, null]]) {
            if (!pilot.alive || !boss.alive || state.run.phase !== 'active') break;
            const point = offset == null ? boss.pos : { x: box.pos.x + offset, z: box.pos.z + offset };
            send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld: aimAt(point) });
            step();
          }
          nextBox = i + 30;
          continue;
        }
        nextBox = i + 6;
      }
      let target;
      if (play === 'gun' || !boss || i >= 7200) target = foes[0];
      else if (staggered) target = boss;
      else if (boss.hull > boss.hullMax * 0.12) target = foes[0];
      else target = foes.find(e => e !== boss); // hold the finish for the window; work escorts meanwhile
      if (crossing && (i >= 3600 || row.attempts || staggered)) {
        for (const key of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(key);
        crossing = false;
      }
      if (crossing) {
        if (i % 6 === 0) steer(h, foundryHallRoute(hall, pilot.pos.x, pilot.pos.z, intercept.x, intercept.z, waypoint)
          ? waypoint : intercept);
      } else if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      const aim = target && aimAt(gunLead(h, target));
      if (firing !== !!target) { firing = !!target; send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) }); }
      step();
    }
    finish();
    Object.assign(row, { ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.moveBy = yardmasterMove(row); row.moveSucceeded = row.moveBy !== null;
    row.survivedToClear = !!row.alive && row.phase === 'cleanup' && clearOk(row);
    const expected = row.clearPay > 0 ? 100 : 0, [award] = row.bonuses;
    row.awardCorrect = row.bonuses.length === 1 && expected > 0 && award?.wave === wave && award?.line === rule.line && award?.credits === expected;
    row.missed = yardmasterResult(row); row.earned = row.missed === null;
    const summary = ['R20 ' + play, row.phase, row.kills + ' kills', row.staggers.length + ' staggers',
      row.moveSucceeded ? 'delivered by ' + row.moveBy : 'no delivered kill',
      row.survivedToClear ? 'survived to clear' : 'did not clear',
      row.missed ?? rule.line + ' +' + award.credits + ' Scrap (clear ' + row.clearPay + ')'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compareHaul(roundTwenty, 'deliver');
