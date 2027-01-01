// Pinned Down. Fire at the nearest ship, or throw nearby bodies at a
// stationary Anchor for thirty seconds before finishing with the same gun.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { SWARM_WAVE_DURATION_TICKS } from '../../src/data/swarmMode.js';
import { telekinesisBoxCatches, telekinesisDeltaV, telekinesisEligible, telekinesisLevelFor,
  telekinesisPlateBody } from '../../src/data/telekinesis.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { throwsTogether } from './swarmThrowAim.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 14, seed = 73311, hullId = 'ship_hornet';
const anchor = kind => kind === 'field_anchor_controller';
const rule = swarmCourseFor(wave, 'helios_core').flourish;
const early = kills => rule.test({ killOrder: kills });
const crew = e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo;

export function pinnedResult(row) {
  const { clear, clearPay, bonuses, ledger, downed } = row;
  const move = early(downed), [award] = bonuses;
  const expected = Math.round(clearPay / 10);
  const paid = expected > 0 && bonuses.length === 1 && award.wave === wave
    && award.line === rule.line && award.credits === expected;
  let missed = null;
  if (!row.alive || row.phase !== 'cleanup') missed = 'round not cleared';
  else if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'duration'
    || clear.starved !== false || !(clear.admitted > 0)
    || clear.durationTicks !== SWARM_WAVE_DURATION_TICKS) missed = 'missing ordinary timed clear';
  else if (!ledger) missed = 'missing round facts';
  else if (ledger.length !== downed.length || ledger.some((k, i) => k.cls !== downed[i].cls
    || k.t !== downed[i].t || !anchor(k.loot))) missed = 'Anchor deaths disagree with the ledger';
  else if (!move || !early(ledger)) missed = bonuses.length ? 'paid without an early physical kill' : 'no early physical Anchor kill';
  else if (!paid) missed = 'missing or incorrect payment';
  return { move, paid, missed, earned: missed === null };
}

export function watchPinnedReceipts(h) {
  const { state, bus } = h, mark = h.sim?.registry.get('survivalRun')?.lastControl();
  const start = mark?.wave === wave ? mark.simTime : state.simTime;
  const elapsed = () => state.simTime - start;
  const row = { wave, seed, hullId, shots: 0, kills: 0, attempts: 0, casts: [], downed: [], bonuses: [] };
  watchReceipts(h, row, { wave, target: anchor });
  bus.on('run:awarded', e => { if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits; });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  bus.on('telekinesis:cast', e => {
    if (!e.thrown) return;
    const ids = state.player.telekinesis.lastCast.ids;
    row.casts.push({ t: elapsed(), bodies: ids.map(id => ({ id, gen: state.entities.get(id)?.occupantGeneration })) });
  });
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id);
    if (!e.targetHostileToPlayer || !isRunCombatant(victim) || victim.data.letGo || !anchor(victim.data.lootTableId)) return;
    const body = state.entities.get(e.impactorId);
    const cast = body && (e.impactorGeneration == null || body.occupantGeneration === e.impactorGeneration)
      && row.casts.findLast(c => c.bodies.some(b => b.id === body.id && b.gen === body.occupantGeneration));
    row.downed.push({ id: e.id, loot: victim.data.lootTableId, cls: swarmKillClass(e, victim, state),
      t: elapsed(), by: body?.type, castAt: cast?.t });
  });
  return { row, elapsed };
}

// Lead the moving body across the two drags, then cancel its sideways
// drift with part of the throw. Never box the Anchor along with it.
export function anchorThrow(state, target, body) {
  if (body === target || body._haul || body.collides === false || !telekinesisEligible(body, state.playerId)
    || telekinesisPlateBody(body, state.playerId) || !body.vel || !body.pos) return;
  const x = body.pos.x + body.vel.x / 20, z = body.pos.z + body.vel.z / 20;
  const box = { x0: x - 17, z0: z - 17, x1: x + 17, z1: z + 17 };
  if (telekinesisBoxCatches(box, target)) return;
  const dx = target.pos.x - x, dz = target.pos.z - z, d = Math.hypot(dx, dz);
  const ux = dx / d, uz = dz / d;
  const vx = body.vel.x - target.vel.x, vz = body.vel.z - target.vel.z;
  const push = telekinesisDeltaV(telekinesisLevelFor(state), [box], body);
  const side = vz * ux - vx * uz, forward = Math.sqrt(push * push - side * side);
  const closing = forward + vx * ux + vz * uz;
  if (!(closing > 60 && d / closing < 1.5)) return;
  return { box, from: { x, z }, score: body.mass * closing / d,
    aim: throwsTogether(state, body, box) ? { ...target.pos } : { x: x + d * (forward * ux + side * uz) / push, z: z + d * (forward * uz - side * ux) / push } };
}

export async function roundFourteen(play = 'throw') {
  assert.ok(play === 'gun' || play === 'throw');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send } = h;
  try {
    const { row, elapsed } = watchPinnedReceipts(h), start = state.tick, flank = passAcross(h), finish = watchKills(h, row);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const mouse = (button, down, pos) => send({ type: down ? 'mousedown' : 'mouseup', button, cursorWorld: aimAt(pos) });
    const active = () => state.run.phase === 'active' && pilot.alive && state.tick - start < SWARM_WAVE_DURATION_TICKS + 600;
    let firing = false, nextTry = 0;
    while (active()) {
      const i = state.tick - start;
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      const hunt = play === 'throw' && elapsed() <= 30 && !early(row.downed);
      const target = hunt && foes.find(e => anchor(e.data.lootTableId));
      let best;
      if (target && range(target) < 680 && i >= nextTry && (state.player.telekinesis?.readyAt ?? 0) <= state.simTime) {
        for (const body of state.entityList) {
          if (body.type !== 'asteroid' && body.type !== 'wreck' && !(crew(body) && !anchor(body.data.lootTableId))) continue;
          if (!body.alive || !body.pos || range(body) > 680) continue;
          const cast = anchorThrow(state, target, body);
          if (cast && (!best || cast.score > best.score)) best = cast;
        }
      }
      const foe = target || foes[0];
      if (foe && i % 6 === 0) flank(foe, i % 360 < 180 ? 1 : -1);
      // Soften the plating, then leave the last hull for a physical hit.
      const gun = target && target.hull < 120 ? foes.find(e => !anchor(e.data.lootTableId)) : foe;
      if (firing && (!gun || best)) { mouse(0, false, pilot.pos); firing = false; step(); continue; }
      if (best) {
        const { box, from, aim } = best;
        row.attempts++;
        for (const [button, down, pos] of [[2, true, { x: box.x0, z: box.z0 }], [2, false, { x: box.x1, z: box.z1 }],
          [0, true, from], [0, false, aim]]) {
          if (!active() || (button === 0 && state.player.telekinesis?.phase !== 'aim')) break;
          mouse(button, down, pos);
          step();
        }
        nextTry = i + 30;
        continue;
      }
      if (gun) {
        const aim = gunLead(h, gun);
        if (firing) aimAt(aim); else mouse(0, true, aim);
        firing = true;
      }
      step();
    }
    finish();
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    Object.assign(row, pinnedResult(row));
    const summary = ['R14 ' + play, row.phase, row.kills + ' kills', row.casts.length + '/' + row.attempts + ' casts',
      row.move && 'early physical Anchor kill', row.missed ?? rule.line + ' +' + row.bonuses[0].credits + ' Scrap'].filter(Boolean).join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compareHaul(roundFourteen, 'throw');
