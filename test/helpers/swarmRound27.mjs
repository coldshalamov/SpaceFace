// Tailgate (R27). Same stock Hornet and gun in both passes. In the lane
// pass, take the freight mouth early and shoot the Bruiser in its seat.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { foundryHallRoute } from '../../src/data/foundryHall.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { gunLead, passAcross, steer } from './swarmGunPass.mjs';
import { compareHaul } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 27, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
// 50 Scrap a depth at wave 27, a tenth back as the flourish (see R23's 115).
const credits = 135, rule = swarmCourseFor(wave, arenaId).flourish;
const spec = { miss: 'rider was not killed in his seat', wrongPay: 'paid without a seated kill' };

// Move, survival and purse stay separate claims: our seat sighting and the
// twist fact must name the same rider, the round must clear, and exactly
// one correct award must land on top of a paying clear.
export function tailgateResult(row) {
  if (!row.alive || row.phase !== 'cleanup') return 'round not cleared';
  if (row.clear?.wave !== wave || row.clear.runWave !== wave || row.clear.completionKind !== 'cohort'
    || row.clear.starved !== false || !(row.clear.admitted > 0)) return 'missing ordinary round 27 clear';
  if (!(row.clearPay > 0)) return 'missing clear purse';
  const seat = row.seat, down = row.seatedKill;
  const trick = seat && down && down.id === seat.rider.id && down.gen === seat.rider.gen
    && down.memberId === seat.member.id && ['gun', 'room'].includes(down.cls) && row.fact === true;
  if (!trick) return row.bonuses.length ? spec.wrongPay : spec.miss;
  const [award] = row.bonuses;
  return row.bonuses.length === 1 && award.wave === wave && award.line === rule.line
    && award.credits === credits ? null : 'missing or incorrect payment';
}

export function watchTailgateReceipts({ state, bus }, row) {
  const start = state.tick, time = () => state.tick - start;
  const identity = e => e && ({ id: e.id, gen: e.occupantGeneration ?? null });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === state.run.arenaId) row.fact = e.facts.module?.riderKilledSeated === true; });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
  bus.on('freight:warning', e => { if (e.wave === wave && !row.warn) row.warn = { ...e }; });
  bus.on('swarm:freightRiders', e => {
    if (e.wave !== wave || row.seat) return;
    for (const { id, memberId } of e.riders ?? []) {
      const rider = state.entities.get(id), member = state.entities.get(memberId);
      if (rider && member) row.seat = { tick: time(), stringId: e.stringId, rider: identity(rider), member: identity(member) };
    }
  });
  bus.on('entity:killed', e => {
    const seat = row.seat, victim = state.entities.get(e.id);
    if (!seat || row.seatedKill || !e.targetHostileToPlayer || !victim || victim.id !== seat.rider.id
      || (victim.occupantGeneration ?? null) !== seat.rider.gen || !isRunCombatant(victim) || victim.data.letGo
      || victim.data.lootTableId !== 'bruiser_brawler'
      || victim.data.swarmFreightRider?.memberId !== seat.member.id) return;
    const member = state.entities.get(seat.member.id);
    if (!member?.alive || (member.occupantGeneration ?? null) !== seat.member.gen) return;
    const cls = swarmKillClass(e, victim, state);
    if (cls !== 'unowned') row.seatedKill = { tick: time(), ...identity(victim), memberId: seat.member.id, cls };
  });
  return row;
}

export async function roundTwentySeven(play = 'lane') {
  assert.ok(play === 'gun' || play === 'lane');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, aimAt, send, step } = h;
  try {
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, fact: false, bonuses: [] };
    watchTailgateReceipts(h, row);
    const finish = watchKills(h, row), flank = passAcross(h), hall = activeFoundryHall(state), waypoint = {};
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const seated = () => {
      const seat = row.seat, rider = seat && state.entities.get(seat.rider.id);
      return rider?.alive && (rider.occupantGeneration ?? null) === seat.rider.gen
        && rider.data.swarmFreightRider?.memberId === seat.member.id ? rider : null;
    };
    const drive = point => steer(h, foundryHallRoute(hall, pilot.pos.x, pilot.pos.z, point.x, point.z, waypoint) ? waypoint : point);
    let firing = false;
    let following = false;
    for (let i = 0; i < 8400 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship'
        && e.data?.runCohort === 'survival' && !e.data.letGo).sort((a, b) => range(a) - range(b));
      const riderNow = seated();
      if (row.seat && !riderNow && row.riderEnd == null)
        row.riderEnd = { tick: i, down: !state.entities.get(row.seat.rider.id)?.alive };
      const rider = play === 'lane' ? riderNow : null, foe = rider ?? foes[0];
      if (rider) {
        if (i % 5 === 0) {
          const side = pilot.pos.z >= rider.pos.z ? 1 : -1;
          drive({ x: rider.pos.x + rider.vel.x * 0.35, z: rider.pos.z + side * 60 });
        }
      } else if (play === 'lane' && !row.seat && i < 3600) {
        const lane = hall?.freightLane, warn = row.warn;
        drive(warn ? { x: (warn.dir === -1 ? warn.x1 : warn.x0) + warn.dir * 500, z: warn.z0 + 70 }
          : lane ? { x: lane.at.x - 260, z: lane.at.z + 70 } : foe?.pos ?? pilot.pos);
      } else if (foe) {
        if (!following) {
          for (const key of ['KeyA', 'KeyD', 'KeyW', 'KeyX']) h.up(key);
          following = true;
        }
        if (i % 6 === 0) flank(foe, i % 360 < 180 ? 1 : -1);
      }
      const aim = foe && aimAt(gunLead(h, foe));
      if (firing !== !!foe) { firing = !!foe;
        send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) }); }
      step();
    }
    finish();
    Object.assign(row, { ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.missed = tailgateResult(row);
    row.earned = row.missed === null;
    const down = row.seatedKill ? 'rider fell in his seat by ' + row.seatedKill.cls : 'no seated kill';
    const summary = ['R27 ' + play, row.phase, row.kills + ' kills', down,
      row.missed ?? rule.line + ' +' + credits + ' Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentySeven, 'lane');
}
