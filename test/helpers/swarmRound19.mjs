// The Law (R19). Same stock Hornet and gun in both passes. In the bait pass,
// pre-position outside the nearest law hull, then ram/shove it into the corridor.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { foundryHallRoute } from '../../src/data/foundryHall.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { FREIGHT_CONTAINER_RADIUS } from '../../src/systems/freightLane.js';
import { lethalFreight } from '../../src/systems/swarmRoundLedger.js';
import { gunLead, passAcross, steer } from './swarmGunPass.mjs';
import { compareHaul } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 19, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const rule = swarmCourseFor(wave, arenaId).flourish;
const law = kind => kind === 'patrol_lawman' || kind === 'customs_cutter';
const crew = e => e?.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo;

// Move, survival and purse stay separate claims: the ledger fact, our own
// lethal-freight sighting and its killOrder row agree a law hull died under
// freight, the round clears, and one award pays the stock cohort bonus.
export function lawResult(row) {
  if (!row.alive || row.phase !== 'cleanup') return 'round not cleared';
  if (row.clear?.wave !== wave || row.clear.runWave !== wave || row.clear.completionKind !== 'cohort' || row.clear.starved !== false || !(row.clear.admitted > 0)) return 'missing ordinary round 19 clear';
  if (!(row.clearPay > 0)) return 'missing clear purse';
  if (!(row.fact === true && row.freightKill && row.ledgerFreight)) {
    return row.bonuses.length ? 'paid without law under freight' : 'lawman was not booked under freight';
  }
  const [award] = row.bonuses;
  return row.bonuses.length === 1 && award.wave === wave && award.line === rule.line
    && award.credits === 95 ? null : 'missing or incorrect payment';
}

export function watchLawReceipts({ state, bus }, row) {
  const start = state.tick, time = () => state.tick - start;
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave !== wave || e.arenaId !== state.run.arenaId) return;
    row.fact = e.facts.module?.lawUnderFreight === true;
    row.ledgerFreight = (e.facts.killOrder ?? []).some(k => law(k.loot) && k.by === 'freight');
  });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
  bus.on('freight:warning', e => { if (e.wave === wave) { row.lane = { ...e }; row.warnings++; } });
  bus.on('freight:clear', e => { if (row.lane?.stringId === e.stringId) row.lane = null; });
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id);
    if (row.freightKill || !e.targetHostileToPlayer || e.killerId !== state.playerId || !victim
      || !law(victim.data?.lootTableId) || !isRunCombatant(victim) || victim.data.letGo
      || !lethalFreight(e, victim)) return;
    row.freightKill = { tick: time(), id: victim.id, gen: victim.occupantGeneration ?? null,
      cls: swarmKillClass(e, victim, state) };
  });
  return row;
}

// A Lawman waiting 70 units off the rail is still safe. Stay on the
// outside until the hull overlaps the car's path.
export function acrossRail(quarry, laneZ) {
  return Math.abs(quarry.pos.z - laneZ) <= FREIGHT_CONTAINER_RADIUS + 2 + Math.max(2, quarry.radius ?? 4);
}

export async function roundNineteen(play = 'bait') {
  assert.ok(play === 'gun' || play === 'bait');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, aimAt, send, step, tap } = h;
  try {
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, fact: false, ledgerFreight: false,
      bonuses: [], warnings: 0, shoveAttempts: 0 };
    watchLawReceipts(h, row);
    const finish = watchKills(h, row), flank = passAcross(h), hall = activeFoundryHall(state), waypoint = {};
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const drive = point => steer(h, foundryHallRoute(hall, pilot.pos.x, pilot.pos.z, point.x, point.z, waypoint) ? waypoint : point);
    let firing = false, driving = false;
    for (let i = 0; i < 8400 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      // Hold the gun off law hulls while baiting, or the quarry dies by gunplay.
      const baiting = play === 'bait' && !row.freightKill && i < 5400;
      const laneZ = row.lane?.z0 ?? hall?.freightLane?.at?.z;
      const quarry = baiting ? foes.find(e => law(e.data.lootTableId)) : null;
      const foe = baiting ? foes.find(e => !law(e.data.lootTableId)) : foes[0];
      if (quarry && laneZ != null) {
        const side = Math.sign(quarry.pos.z - laneZ) || 1;
        const active = !!row.lane, placed = acrossRail(quarry, laneZ);
        if (i % 5 === 0) drive(active && placed ? { x: pilot.pos.x, z: laneZ + side * 200 }
          : active && range(quarry) < 170 ? { x: quarry.pos.x, z: laneZ }
          : { x: quarry.pos.x, z: quarry.pos.z + side * 140 });
        if (active && !placed && (pilot.pos.z - quarry.pos.z) * side > 0 && range(quarry) < 300 && i % 45 === 0) {
          tap('Digit2', quarry.pos); row.shoveAttempts++;
        }
        driving = true;
      } else if (foe) {
        if (driving) { for (const key of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(key); driving = false; }
        if (i % 6 === 0) flank(foe, i % 360 < 180 ? 1 : -1);
      }
      const aim = foe && aimAt(gunLead(h, foe));
      if (firing !== !!foe) { firing = !!foe; send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) }); }
      step();
    }
    finish();
    Object.assign(row, { ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.missed = lawResult(row);
    row.earned = row.missed === null;
    const down = row.freightKill ? 'law booked under freight by ' + row.freightKill.cls : 'no law under freight';
    const summary = ['R19 ' + play, row.phase, row.kills + ' kills', down, row.shoveAttempts + ' shove attempts',
      row.missed ?? rule.line + ' +' + row.bonuses[0].credits + ' Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundNineteen, 'bait');
}
