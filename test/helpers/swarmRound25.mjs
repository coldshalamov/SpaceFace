// Same stock Hornet, same checkpoint. The second pass also boxes loose
// bodies behind the Anvil and throws them during the rivet sweep recovery.
import { pathToFileURL } from 'node:url';
import { TICKS_PER_SECOND } from '../../src/core/clock.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import {
  telekinesisBoxBudget, telekinesisBoxCatches, telekinesisDeltaV, telekinesisEligible, telekinesisLevelFor, telekinesisPlateBody,
} from '../../src/data/telekinesis.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 25, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const rule = swarmCourseFor(wave, arenaId).flourish;
const anvil = loot => loot === 'the_anvil';
const split = hit => hit.seam === true && hit.playerThrown === true && hit.applied > 0;

// Score the physical hit even on a lost fight. Independently verify the
// ledger and payment. The stock bonus is a tenth of the full 1250 purse.
export function anvilResult(row) {
  const { clear, bonuses } = row;
  const move = row.hits.some(split), [award] = bonuses;
  const paid = bonuses.length === 1 && award.wave === wave && award.line === rule.line && award.credits === 125;
  let missed = null;
  if (!row.alive || row.phase !== 'cleanup') missed = 'round not cleared';
  else if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'cohort'
    || clear.starved !== false || !(clear.admitted > 0)) missed = 'missing ordinary round 25 clear';
  else if (row.seam == null) missed = 'missing round facts';
  else if (row.seam !== move) missed = 'contact and ledger disagree';
  else if (!move) missed = bonuses.length ? 'paid without the seam' : 'no player throw split the seam';
  else if (!paid) missed = 'missing or incorrect payment';
  return { move, paid, missed, earned: missed === null };
}

export function watchAnvilReceipts(h) {
  const { state, bus } = h, start = state.tick;
  const row = { wave, seed, hullId, shots: 0, kills: 0, gunDamage: 0, windows: 0, attempts: 0,
    casts: [], hits: [], bonuses: [] };
  watchReceipts(h, row, { wave, target: anvil });
  bus.on('run:awarded', e => {
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === arenaId) row.seam = rule.test(e.facts);
  });
  bus.on('swarmBoss:anvilHit', e => {
    if (e.wave !== wave || !anvil(e.bossId)) return;
    const { bodyId, seam, playerThrown, applied, damage, massT, speedWu } = e;
    row.hits.push({ tick: state.tick - start, bodyId, seam, playerThrown, applied, damage, massT, speedWu });
  });
  bus.on('telekinesis:cast', e => {
    if (e.thrown > 0) row.casts.push({ tick: state.tick - start, thrown: e.thrown, ids: state.player.telekinesis?.lastCast?.ids });
  });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId && !e.detonation) row.shots++; });
  bus.on('combat:damage', e => {
    if (e.attackerId === state.playerId && e.origin?.kind === 'weapon'
        && anvil(state.entities.get(e.targetId)?.data?.lootTableId)) row.gunDamage += e.applied;
  });
  return row;
}

export function seamTicks(fight) {
  const r = fight?.recovery;
  if (fight?.terminal || fight?.phase !== 'recovery' || r?.beatId !== 'rivet_sweep' || r.cancelled) return 0;
  const age = fight.clock - r.startedAt;
  return age >= 0 ? Math.max(0, (r.durationTicks > 0 ? r.durationTicks : 180) - age) : 0;
}

// Aim at the stern contact, not through the opposite face. Subtract the
// body's sideways drift from the available push before estimating arrival.
export function sternThrow(state, boss, body, ticks) {
  if (body === boss || !telekinesisEligible(body, state.playerId) || !body.vel || !body.pos) return;
  // A freshly boxed plate joins orbit. It cannot fly on this same release.
  if (body.collides === false || body._haul || telekinesisPlateBody(body, state.playerId)) return;
  const { x, z } = body.pos, fx = Math.cos(boss.rot), fz = Math.sin(boss.rot);
  const radius = boss.radius + body.radius;
  const dx = boss.pos.x - fx * radius - x, dz = boss.pos.z - fz * radius - z;
  const d = Math.hypot(dx, dz), facing = (dx * fx + dz * fz) / d;
  if (!(d >= 18 && facing > 0.4)) return;
  const box = { x0: x - 17, z0: z - 17, x1: x + 17, z1: z + 17 };
  const push = telekinesisDeltaV(telekinesisLevelFor(state), [box], body, false, telekinesisBoxBudget(state));
  const ux = dx / d, uz = dz / d;
  const side = body.vel.z * ux - body.vel.x * uz;
  if (!(push > Math.abs(side))) return;
  const forward = Math.sqrt(push * push - side * side);
  const speed = forward + body.vel.x * ux + body.vel.z * uz;
  if (!(speed > 0) || 4 + TICKS_PER_SECOND * d / speed >= ticks) return;
  // A salvo already spends the lateral part of its push cancelling drift.
  // Correcting the pointer as well would drive the body past the seam.
  const salvo = state.player?.telekinesis?.orbit?.length > 0 || state.entityList?.some(other =>
    other !== body && !other._haul && telekinesisEligible(other, state.playerId)
      && telekinesisBoxCatches(box, other) && !telekinesisPlateBody(other, state.playerId));
  return { box, from: { x, z }, momentum: body.mass * speed * facing,
    aim: salvo ? { x: x + dx, z: z + dz } : { x: x + d * (forward * ux + side * uz) / push, z: z + d * (forward * uz - side * ux) / push } };
}

export async function roundTwentyFive(play = 'seam') {
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = watchAnvilReceipts(h), start = state.tick, flank = passAcross(h), finish = watchKills(h, row);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const mouse = (button, down, pos) => send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld: aimAt(pos) });
    const active = () => state.run.phase === 'active' && pilot.alive && state.tick - start < 21600;
    let firing = false, nextTry = 0, open = false;
    h.tap('KeyD');
    while (active()) {
      const i = state.tick - start;
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo)
        .sort((a, b) => range(a) - range(b));
      const boss = foes.find(e => anvil(e.data.lootTableId)), target = boss ?? foes[0];
      const fight = boss && Object.values(state.capitalBossEncounters?.fights ?? {}).find(f => f.bossId === boss.id && !f.terminal);
      const ticks = seamTicks(fight);
      if (ticks && !open) row.windows++;
      open = ticks > 0;
      let best;
      if (play === 'seam' && open && i >= nextTry && (state.player.telekinesis?.readyAt ?? 0) <= state.simTime) {
        for (const e of state.entityList) {
          if (e.type !== 'asteroid' && e.type !== 'wreck' && !(e.type === 'ship' && e.data?.runCohort === 'survival')) continue;
          const cast = sternThrow(state, boss, e, ticks);
          if (cast && (!best || cast.momentum > best.momentum)) best = cast;
        }
      }
      if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      if (firing && (best || !target)) {
        mouse(0, false, pilot.pos);
        firing = false;
        step();
        continue;
      }
      if (best) {
        const { box, from, aim } = best;
        row.attempts++;
        for (const [button, down, pos] of [[2, true, { x: box.x0, z: box.z0 }], [2, false, { x: box.x1, z: box.z1 }],
          [0, true, from], [0, false, aim]]) {
          if (!active()) break;
          mouse(button, down, pos);
          step();
        }
        nextTry = i + 24;
        continue;
      }
      if (target) {
        const aim = gunLead(h, target);
        if (firing) aimAt(aim);
        else mouse(0, true, aim);
        firing = true;
      }
      step();
    }
    finish();
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: !!pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), gunDamage: Math.round(row.gunDamage) });
    Object.assign(row, anvilResult(row));
    const summary = ['R25 ' + play, row.phase, row.gunDamage + ' gun damage', row.windows + ' openings',
      row.casts.length + '/' + row.attempts + ' casts', row.hits.length + ' impacts', row.move && 'stern hit',
      row.missed ?? rule.line + ' +125 Scrap'].filter(Boolean).join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compareHaul(roundTwentyFive, 'seam');
