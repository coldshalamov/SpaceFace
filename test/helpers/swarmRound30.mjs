// In the last furnace, compare shooting through the opening with
// boxing the shed plate and throwing it back into the Forge Regent.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { REGENT_CROWN_PLATE } from '../../src/combat/capitalPlates.js';
import { REGENT_RETURN_MIN_SPEED } from '../../src/data/swarmBossTricks.js';
import { telekinesisBoxCatches, telekinesisDeltaV, telekinesisEligible, telekinesisLevelFor } from '../../src/data/telekinesis.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 30, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const credits = 150, rule = swarmCourseFor(wave, arenaId).flourish;
const regent = loot => loot === 'forge_regent';
function ownCrown(e, boss, fight) {
  const p = e?.data?.capitalPlate;
  return p?.plateId === REGENT_CROWN_PLATE.id && p.mode === 'swarm' && p.bossId === boss.id && p.fightId === fight.fightId;
}

// A fresh life with the same numeric id cannot inherit a torn plate's return.
export function crownResult(row) {
  const [award] = row.bonuses ?? [];
  const move = row.hits.some(h => h.applied > 0 && row.plates.some(p =>
    p.id === h.id && p.gen === h.gen && p.fightId === h.fightId && p.tick <= h.tick));
  const paid = row.bonuses?.length === 1 && award.wave === wave && award.line === rule.line && award.credits === credits;
  const survived = row.alive && row.phase === 'cleanup' && row.clear?.wave === wave && row.clear?.runWave === wave
    && row.clear?.completionKind === 'cohort' && row.clear?.starved === false && row.clear?.admitted > 0;
  let missed = null;
  if (!survived) missed = 'round not cleared';
  else if (row.crown !== move) missed = 'plate contact and ledger disagree';
  else if (!(row.clearPay > 0)) missed = 'missing clear purse';
  else if (!move) missed = row.bonuses?.length ? 'paid without the crown returned'
    : row.plates?.length ? 'crown plate shed but not returned' : 'no crown plate returned';
  else if (!paid) missed = 'missing or incorrect payment';
  return { move, paid, survived, missed, earned: missed === null };
}
export function watchCrownReceipts(h) {
  const { state, bus } = h, start = state.tick, time = () => state.tick - start;
  const row = { wave, seed, hullId, shots: 0, kills: 0, gunDamage: 0, attempts: 0, plates: [], hits: [], casts: [], bonuses: [] };
  watchReceipts(h, row, { wave, target: regent });
  bus.on('run:awarded', e => { if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits; });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === arenaId) row.crown = rule.test(e.facts);
  });
  bus.on('capitalBoss:plateTorn', e => {
    const boss = state.entities.get(e.bossId), plate = state.entities.get(e.entityId);
    if (e.plateId !== REGENT_CROWN_PLATE.id || !regent(boss?.data?.lootTableId) || !ownCrown(plate, boss, e)) return;
    row.plates.push({ tick: time(), id: e.entityId, gen: plate.occupantGeneration, fightId: e.fightId, cause: e.cause });
  });
  bus.on('combat:damage', e => {
    const boss = state.entities.get(e.targetId);
    if (e.attackerId !== state.playerId || !regent(boss?.data?.lootTableId)
      || (e.targetGeneration != null && boss.occupantGeneration !== e.targetGeneration)) return;
    if (e.origin?.kind === 'thrown_mass' && e.origin.crownReturn === true) {
      const plate = state.entities.get(e.origin.id);
      row.hits.push({ tick: time(), applied: e.applied, id: e.origin.id, gen: plate?.occupantGeneration,
        fightId: plate?.data?.capitalPlate?.fightId });
    } else if (e.origin?.kind === 'weapon') row.gunDamage += e.applied;
  });
  bus.on('telekinesis:cast', e => {
    const ids = state.player.telekinesis?.lastCast?.ids ?? [];
    if (e.thrown > 0) row.casts.push({ tick: time(), thrown: e.thrown,
      crown: row.plates.some(p => ids.includes(p.id) && state.entities.get(p.id)?.occupantGeneration === p.gen) });
  });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId && !e.detonation) row.shots++; });
  return row;
}

// Aim from the slab, accounting for the lateral velocity it inherited from
// the moving socket. Its speed budget comes from the small selection box.
export function crownAim(state, boss, plate, box) {
  // Wait for separation. Catching the Regent too would push both bodies
  // in the same direction and spend the charge before the return.
  if (!telekinesisEligible(plate, state.playerId) || telekinesisBoxCatches(box, boss)) return;
  const x = boss.pos.x - plate.pos.x, z = boss.pos.z - plate.pos.z, d = Math.hypot(x, z);
  const ux = x / d, uz = z / d;
  const vx = plate.vel.x - boss.vel.x, vz = plate.vel.z - boss.vel.z;
  const push = telekinesisDeltaV(telekinesisLevelFor(state), [box], plate);
  const side = vz * ux - vx * uz;
  const forward = Math.sqrt(push * push - side * side);
  if (!(forward + vx * ux + vz * uz >= REGENT_RETURN_MIN_SPEED)) return;
  return { x: plate.pos.x + d * (forward * ux + side * uz) / push,
    z: plate.pos.z + d * (forward * uz - side * ux) / push };
}

export async function roundThirty(play = 'crown') {
  assert.ok(play === 'gun' || play === 'crown');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const row = watchCrownReceipts(h), start = state.tick, finish = watchKills(h, row), flank = passAcross(h);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const mouse = (button, down, pos) => send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld: aimAt(pos) });
    const active = () => state.run.phase === 'active' && pilot.alive && state.tick - start < 10800;
    let firing = false, nextTry = 0;
    h.tap('KeyD');
    while (active()) {
      const i = state.tick - start;
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo).sort((a, b) => range(a) - range(b));
      const boss = foes.find(e => regent(e.data.lootTableId)), target = boss ?? foes[0];
      const fight = boss && Object.values(state.capitalBossEncounters?.fights ?? {}).find(f => f.bossId === boss.id && !f.terminal);
      const plate = play === 'crown' && fight?.actIndex === 2 && !row.hits.length
        && state.entityList.find(e => e.alive && ownCrown(e, boss, fight));
      const ready = plate && i >= nextTry && (state.player.telekinesis?.readyAt ?? 0) <= state.simTime;
      const box = ready && { x0: plate.pos.x - 17, z0: plate.pos.z - 17, x1: plate.pos.x + 17, z1: plate.pos.z + 17 };
      const aim = ready && crownAim(state, boss, plate, box);
      if (target && i % 6 === 0) flank(target, i % 360 < 180 ? 1 : -1);
      if (aim) {
        if (firing) { mouse(0, false, pilot.pos); firing = false; step(); continue; }
        row.attempts++;
        for (const [button, down, pos] of [[2, true, { x: box.x0, z: box.z0 }], [2, false, { x: box.x1, z: box.z1 }],
          [0, true, { ...plate.pos }], [0, false, aim]]) {
          if (!active()) break;
          mouse(button, down, pos); step();
        }
        nextTry = i + 30;
        continue;
      }
      // Hold fire during the throw, then finish even after a miss.
      if (target && (!plate || i >= nextTry)) {
        const aim = gunLead(h, target);
        if (firing) aimAt(aim); else mouse(0, true, aim);
        firing = true;
      } else if (firing) { mouse(0, false, pilot.pos); firing = false; }
      step();
    }
    finish();
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: !!pilot.alive && pilot.hull > 0, hull: Math.round(pilot.hull), gunDamage: Math.round(row.gunDamage) });
    Object.assign(row, crownResult(row));
    const summary = ['R30 ' + play, row.phase, row.kills + ' kills', row.gunDamage + ' gun damage', row.plates.length + ' crown shed',
      row.casts.filter(c => c.crown).length + '/' + row.attempts + ' crown casts', row.hits.length + ' crown hits', row.move && 'crown returned', row.missed ?? rule.line + ' +' + credits + ' Scrap'].filter(Boolean).join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compareHaul(roundThirty, 'crown');
