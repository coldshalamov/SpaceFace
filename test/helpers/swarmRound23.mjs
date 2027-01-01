// The Choir. Same Hornet and gun in both passes. In the second, follow
// the marked singer and wait for a clear shot past its guards.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { playerAimLeadSpeed } from '../../src/combat/aimAssist.js';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, haulResult, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';
import { blockedShot } from './swarmPassage.mjs';

const wave = 23, seed = 73311, hullId = 'ship_hornet';
const zealot = kind => kind === 'choir_zealot';
const spec = { wave, rule: swarmCourseFor(wave, 'helios_core').flourish, credits: 115, target: zealot,
  miss: 'first zealot was not a pilot-owned singer kill', wrongPay: 'paid without the singer first' };
const crew = e => e?.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo;
const singing = e => zealot(e.data.lootTableId) && e.data.swarmChoirSinger === true;
const sameLife = (a, b) => a && b && a.id === b.id && a.gen === b.gen;

// A late singer still breaks the song. Require the elected hull, first
// recorded zealot, twist turn and actual award to agree.
export function choirResult(row) {
  const missed = haulResult(row, spec);
  if (missed) return missed;
  if (!sameLife(row.singer, row.first) || !row.first.singer || row.first.cls !== row.ledger[0].cls) {
    return 'first zealot disagrees with the observed singer';
  }
  const turn = row.turns[0];
  if (row.turns.length !== 1 || turn.turnOn !== 'twist' || !Number.isFinite(turn.atS)
    || turn.atS !== row.ledger[0].t || turn.tick !== row.first.tick) return 'missing or mismatched song break';
  return null;
}

export function watchChoirReceipts({ state, bus }, row) {
  watchReceipts({ state, bus }, row, spec);
  const start = state.tick, time = () => state.tick - start;
  const identity = e => ({ id: e.id, gen: e.occupantGeneration ?? null, tick: time() });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('swarm:roundTurn', e => {
    if (e.wave === wave && e.arenaId === state.run.arenaId) row.turns.push({ tick: time(), turnOn: e.turnOn, atS: e.atS });
  });
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id);
    if (row.first || !e.targetHostileToPlayer || !isRunCombatant(victim) || victim.data.letGo
        || !zealot(victim.data.lootTableId)) return;
    row.first = { ...identity(victim), singer: singing(victim), cls: swarmKillClass(e, victim, state) };
  });
  return (foes = state.entityList.filter(crew)) => {
    const singer = foes.find(singing);
    if (singer) row.singer ??= identity(singer);
    return singer;
  };
}

export async function roundTwentyThree(play = 'singer') {
  assert.ok(play === 'gun' || play === 'singer');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, heldTicks: 0, turns: [], bonuses: [] };
    const spot = watchChoirReceipts(h, row), finish = watchKills(h, row), flank = passAcross(h);
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    let firing = false;
    for (let i = 0; i < 8400 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      const singer = spot(foes);
      if (!singer && row.singer && !row.first) row.lostAt ??= i;
      const hunt = play === 'singer' && !row.first && row.lostAt == null && i < 3600;
      if (!hunt) row.nearestAt ??= i;
      const target = hunt ? singer : foes[0];
      if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      const aim = target && aimAt(gunLead(h, target));
      const blocked = hunt && target && blockedShot(pilot, aim, playerAimLeadSpeed(state),
        foes.filter(e => e !== target && zealot(e.data.lootTableId)));
      if (blocked) row.heldTicks++;
      const fire = !!target && !blocked;
      if (firing !== fire) {
        send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
        firing = fire;
      }
      step();
    }
    finish();
    Object.assign(row, { ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.missed = choirResult(row);
    row.earned = row.missed === null;
    const first = !row.first ? 'no zealot fell' : (row.first.singer ? 'singer' : 'chorister') + ' first by ' + row.first.cls;
    const summary = ['R23 ' + play, row.phase, row.kills + ' kills', first, row.heldTicks + ' ticks holding fire',
      row.missed ?? spec.rule.line + ' +115 Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentyThree, 'singer');
}
