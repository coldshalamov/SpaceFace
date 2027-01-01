// Black Friday (R28). Same stock Hornet in both passes. The throw pass
// grabs each new hull kind and cuts the loaded Rope into it; guns finish.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { cutIntoCharge, firstHit } from './swarmBruiserFight.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

const wave = 28, seed = 73311, hullId = 'ship_hornet', arenaId = 'helios_core';
const credits = 140, rule = swarmCourseFor(wave, arenaId).flourish;
const crew = e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival' && !e.data.letGo;
const roomKinds = row => [...new Set(row.downed.filter(k => k.cls === 'room' && k.loot).map(k => k.loot))];

// The observed room kills, survival to an ordinary clear and exactly one
// correct award on a paying purse are separate claims; all must agree.
export function blackFridayResult(row) {
  if (!row.alive || row.phase !== 'cleanup') return 'round not cleared';
  const c = row.clear;
  if (c?.wave !== wave || c.runWave !== wave || c.completionKind !== 'cohort'
    || c.starved !== false || !(c.admitted > 0)) return 'missing ordinary round 28 clear';
  if (!row.ledger) return 'missing round facts';
  const seen = row.downed.filter(k => k.cls === 'room').map(k => k.loot);
  const logged = row.ledger.filter(k => k.cls === 'room' && k.loot).map(k => k.loot);
  if (JSON.stringify(seen) !== JSON.stringify(logged)) return 'room kills disagree with the ledger';
  if (!rule.test({ killOrder: row.ledger })) return row.bonuses.length ? 'paid without three room kinds' : 'fewer than three kinds by room';
  if (!(row.clearPay > 0)) return 'missing clear purse';
  const [award] = row.bonuses;
  return row.bonuses.length === 1 && award.wave === wave && award.line === rule.line
    && award.credits === credits ? null : 'missing or incorrect payment';
}

export function watchBlackFridayReceipts({ state, bus }, row) {
  const start = state.tick, time = () => state.tick - start;
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId) row.shots++; });
  watchReceipts({ state, bus }, row, { wave, target: Boolean });
  bus.on('run:awarded', e => {
    if (e.reason === 'wave_cleared' && e.wave === wave) row.clearPay = e.credits;
  });
  bus.on('swarm:roundTurn', e => {
    if (e.wave === wave && e.arenaId === state.run.arenaId) row.turns.push({ tick: time(), turnOn: e.turnOn, atS: e.atS });
  });
  bus.on('tether:latched', e => { if (e.sourceId === state.playerId) row.catches++; });
  bus.on('haul:launched', () => { row.releases++; });
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id);
    if (!e.targetHostileToPlayer || !isRunCombatant(victim) || victim.data.letGo || !victim.data.lootTableId) return;
    const hit = { id: victim.id, gen: victim.occupantGeneration ?? null, tick: time(),
      loot: victim.data.lootTableId, cls: swarmKillClass(e, victim, state) };
    if (!row.downed.some(k => k.id === hit.id && k.gen === hit.gen)) row.downed.push(hit);
  });
  return row;
}

export async function roundTwentyEight(play = 'throw') {
  assert.ok(play === 'gun' || play === 'throw');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, send, tap } = h;
  try {
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, bonuses: [], downed: [], turns: [], catches: 0, releases: 0 };
    watchBlackFridayReceipts(h, row);
    const finish = watchKills(h, row), flank = passAcross(h), sweep = waspSweep(h);
    const start = state.tick, range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const physics = h.sim.helpers.combatPhysics;
    let firing = false, nextGrab = 30, following = false;
    for (let i = 0; i < 10800 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(crew).sort((a, b) => range(a) - range(b));
      const seen = new Set(roomKinds(row));
      let quarry = foes[0];
      if (play === 'throw' && seen.size < 3 && i < 3600) {
        const coreId = state.player.tether?.active ? state.player.tether.targetId : null;
        const core = coreId != null ? state.entities.get(coreId) : null;
        const fresh = foes.filter(e => e !== core && !seen.has(e.data.lootTableId));
        quarry = fresh[0] ?? foes.find(e => e !== core);
        let cut = false;
        if (core && !state.haulFlying && quarry && Math.hypot(core.vel.x, core.vel.z) >= 55) {
          for (const target of fresh) {
            const hit = firstHit(state, core, target, null, physics);
            if (hit && cutIntoCharge(hit)) { quarry = target; cut = true; break; }
          }
        }
        if (!core && !state.haulFlying && quarry && range(quarry) >= 45 && range(quarry) < 260 && i >= nextGrab) {
          tap('KeyF', quarry.pos); nextGrab = i + 30;
        }
        sweep({ target: quarry && { pos: gunLead(h, quarry) }, fire: !cut && !!quarry, center: quarry?.pos, letGo: cut });
      } else {
        if (!following) {
          if (play === 'throw') {
            // Three physical kills can land on the swing itself. The gun
            // pass still needs the rope off, especially with a heavy load.
            if (state.player.tether?.active) {
              row.cutAt = i;
              tap('KeyF', quarry?.pos ?? pilot.pos);
            }
            for (const k of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(k);
            send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) });
          }
          following = true;
        }
        if (quarry && i % 6 === 0) flank(quarry, i % 360 < 180 ? 1 : -1);
        const aim = quarry && aimAt(gunLead(h, quarry));
        if (firing !== !!quarry) {
          firing = !!quarry;
          send({ type: firing ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim || aimAt(pilot.pos) });
        }
      }
      step();
    }
    finish();
    Object.assign(row, { ticks: state.tick - start, phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.kinds = roomKinds(row);
    row.move = row.kinds.length >= 3;
    row.missed = blackFridayResult(row);
    row.earned = row.missed === null;
    const summary = ['R28 ' + play, row.phase, row.kills + ' kills', row.catches + ' catches', row.releases + ' releases',
      row.kinds.length + ' kinds by room', row.missed ?? rule.line + ' +' + credits + ' Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundTwentyEight, 'throw');
}
