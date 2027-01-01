// Highway Robbery. The same stock Hornet on both passes. Earn a purse,
// offer a Reaver a touch, then put the gun on the ship carrying the money.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { SWARM_WAVE_DURATION_TICKS } from '../../src/data/swarmMode.js';
import { SWARM_THEFT_FRACTION } from '../../src/data/swarmTwists.js';
import { gunLead, passAcross, steer } from './swarmGunPass.mjs';
import { compareHaul } from './swarmHaulPilot.mjs';

const wave = 18, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const rule = swarmCourseFor(wave, arenaId).flourish;
const reaver = e => e?.data?.runCohort === 'survival' && e.data.lootTableId === 'reaver_pirate';
const total = rows => rows.reduce((n, r) => n + r.credits, 0);
const life = e => e.id + '/' + e.gen;
const receipt = (event, entry) => Number.isSafeInteger(event?.tick) && entry?.tick === event.tick
  && Number.isSafeInteger(event.credits) && entry.credits === event.credits
  && Number.isSafeInteger(entry.balance) && entry.balance >= 0 && entry.posted;

// A stamp can survive the ship. Require one actual debit per contact and one
// refund per dead thief, down to the occupant, amount and simulation step.
function recovered({ thefts, returns, lost, debits, refunds }) {
  if (!thefts.length || lost.length || thefts.length !== returns.length
    || thefts.length !== debits.length || returns.length !== refunds.length) return false;
  const owed = new Map();
  for (const [i, take] of thefts.entries()) {
    if (!receipt(take, debits[i]) || take.id == null || owed.has(life(take)) || !(take.credits > 0)
      || take.credits !== Math.floor((debits[i].balance + take.credits) * SWARM_THEFT_FRACTION)) return false;
    owed.set(life(take), take);
  }
  for (const [i, back] of returns.entries()) {
    const take = owed.get(life(back));
    if (!take || back.tick < take.tick || take.credits !== back.credits || !receipt(back, refunds[i])
      || refunds[i].balance < back.credits) return false;
    owed.delete(life(back));
  }
  return !owed.size;
}

export function robberyResult(row) {
  const { clear, module, bonuses, credited, scheduled, clearPay } = row;
  // The timed Wasp surge pays a share of the standard 900 Scrap purse.
  // The scheduled count includes the surge, even if fewer ships got in.
  const expected = Math.round(wave * 50 * Math.min(1, credited / scheduled));
  const [award] = bonuses;
  const paid = Number.isSafeInteger(credited) && credited > 0 && Number.isSafeInteger(scheduled) && scheduled > 0
    && clearPay === expected && bonuses.length === 1
    && award.wave === wave && award.line === rule.line && award.credits > 0 && award.credits === Math.round(clearPay / 10);
  const move = recovered(row);
  let missed = null;
  if (!row.alive || row.phase !== 'cleanup') missed = 'round not cleared';
  else if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'duration'
    || clear.durationTicks !== SWARM_WAVE_DURATION_TICKS || clear.starved !== false || !(clear.admitted > 0)) {
    missed = 'missing timed round 18 clear';
  } else if (!module) missed = 'missing round facts';
  else if (!move && bonuses.length) missed = 'payment without a full recovery';
  else if (!row.thefts.length) missed = 'no Reaver lifted Scrap';
  else if (row.lost.length) missed = 'a thief left play with the take';
  else if (!move) missed = 'unrecovered or unconfirmed theft';
  else if (!rule.test({ module }) || module.scrapStolen !== total(row.thefts)
    || module.scrapReturned !== total(row.returns)) missed = 'wallet and round ledger disagree';
  else if (!paid) missed = 'missing or incorrect payment';
  return { move, paid, missed, earned: missed === null };
}

export function watchRobberyReceipts({ state, bus }, plan) {
  const start = state.tick, tick = () => state.tick - start;
  const row = { wave, seed, hullId, shots: 0, kills: 0, scheduled: plan.schedule.reduce((n, e) => n + e.count, 0),
    thefts: [], returns: [], lost: [], debits: [], refunds: [], bonuses: [] };
  const seen = new Set(), carrying = new Map();
  bus.on('physics:impact', e => {
    const pilotFirst = e.aId === state.playerId;
    if (!pilotFirst && e.bId !== state.playerId) return;
    const id = pilotFirst ? e.bId : e.aId, gen = pilotFirst ? e.bGeneration : e.aGeneration;
    const ship = state.entities.get(id), credits = ship?.data?.swarmThief?.stolen;
    if (!reaver(ship) || !(credits > 0) || (gen != null && gen !== ship.occupantGeneration)) return;
    const take = { tick: tick(), id, gen: ship.occupantGeneration ?? null, credits };
    if (seen.has(life(take))) return;
    seen.add(life(take));
    carrying.set(id, take);
    row.thefts.push(take);
  });
  bus.on('entity:killed', e => {
    const ship = state.entities.get(e.id), stamp = ship?.data?.swarmThief;
    if (!reaver(ship) || !stamp?.dropped) return;
    row.returns.push({ tick: tick(), id: e.id, gen: ship.occupantGeneration ?? null, credits: stamp.stolen,
      byPilot: e.killerId === state.playerId });
    carrying.delete(e.id);
  });
  // Gate exits queue destruction after the entity has left the map.
  // A retired or killed thief can also get a later destruction notice.
  function removed(e) {
    const take = carrying.get(e.id);
    const gen = e.occupantGeneration ?? e.entity?.occupantGeneration;
    if (!take || (gen != null && gen !== take.gen)) return;
    row.lost.push({ ...take, tick: tick(), reason: e.reason ?? null });
    carrying.delete(e.id);
  }
  bus.on('entity:retired', removed);
  bus.on('entity:destroyed', removed);
  // Requested spends and bonus chips can be refused. Read the wallet owner's
  // committed events only. A kill reward is never the stolen purse.
  const entry = e => ({ tick: tick(), credits: e.credits, balance: e.totalCredits, posted: e.totalCredits === state.run.credits });
  bus.on('run:spent', e => {
    if (state.run.wave === wave && e.reason === 'swarm:theft') row.debits.push(entry(e));
  });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.wave === wave && e.reason === 'swarm:theft') row.refunds.push(entry(e));
    if (e.wave === wave && e.reason === 'wave_cleared') row.clearPay = e.credits;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave !== wave || e.arenaId !== arenaId) return;
    row.module = e.facts.module;
    row.credited = e.facts.creditedKills;
  });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  return row;
}

export async function roundEighteen(play = 'chase') {
  assert.ok(play === 'gun' || play === 'chase');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = watchRobberyReceipts(h, h.sim.registry.get('survivalWave')._plan);
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    let flank = passAcross(h), firing = false, inviting = false;
    h.tap('KeyD');
    for (let i = 0; i < SWARM_WAVE_DURATION_TICKS + 600 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo)
        .sort((a, b) => range(a) - range(b));
      const thief = play === 'chase' && foes.find(e => reaver(e) && e.data.swarmThief?.stolen > 0 && !e.data.swarmThief.dropped);
      const canSteal = Math.floor(state.run.credits * SWARM_THEFT_FRACTION) > 0;
      const invite = play === 'chase' && !row.debits.length && canSteal
        && (row.invite == null || i - row.invite.tick < 900) && foes.find(e => reaver(e) && !e.data.swarmThief?.done);
      if (inviting && !invite) {
        for (const key of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(key);
        flank = passAcross(h);
      }
      inviting = !!invite;
      const target = thief || invite || foes[0];
      if (invite) {
        const gap = range(invite);
        row.invite ??= { tick: i, id: invite.id, credits: state.run.credits, closest: Math.round(gap) };
        row.invite.closest = Math.min(row.invite.closest, Math.round(gap));
        // Aim through the ship so the pilot does not brake just short of contact.
        const lead = Math.min(0.35, gap / 350), past = 55 / Math.max(1, gap);
        if (i % 5 === 0) steer(h, { x: invite.pos.x + invite.vel.x * lead + (invite.pos.x - pilot.pos.x) * past,
          z: invite.pos.z + invite.vel.z * lead + (invite.pos.z - pilot.pos.z) * past });
      } else if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      const aim = target && aimAt(gunLead(h, target));
      const fire = !invite && !!target;
      if (firing !== fire) {
        send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
        firing = fire;
      }
      step();
    }
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    Object.assign(row, robberyResult(row));
    const summary = ['R18 ' + play, row.phase, row.kills + ' kills', total(row.debits) + ' stolen',
      total(row.refunds) + ' returned', row.lost.length + ' lost with the take',
      row.missed ?? rule.line + ' +' + row.bonuses[0].credits + ' Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundEighteen, 'chase');
}
