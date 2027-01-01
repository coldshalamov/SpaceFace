// Compare the stock Hornet's guns with throwing a loose asteroid at the Foreman.
import assert from 'node:assert/strict';
import { waspSweep } from './swarmWaspSweep.mjs';
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { compareHaul, haulResult, watchReceipts } from './swarmHaulPilot.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { watchKills } from './swarmLoadApproach.mjs';

const wave = 15, seed = 73311, hullId = 'ship_hornet';
const spec = { wave, rule: swarmCourseFor(wave, 'helios_core').flourish, credits: 75,
  target: loot => loot === 'mirrorjaw_foreman',
  wrongPay: 'paid without a rock finish', miss: 'the rock did not finish the Foreman' };

const isBoss = e => spec.target(e?.data?.lootTableId);

export function foremanResult(row) {
  const [award] = row.bonuses;
  const paid = row.bonuses.length === 1 && award.wave === wave && award.line === spec.rule.line && award.credits === spec.credits;
  const move = row.hits.length > 0;
  const missed = haulResult(row, spec) ?? (!move ? 'no matching rock impact' : null);
  return { move, paid, missed, earned: missed === null };
}

export function watchForeman(h) {
  const { state, bus } = h, start = state.tick;
  const row = { wave, seed, hullId, shots: 0, kills: 0, gunDamage: 0, copies: [], catches: [], throws: [], rockContacts: 0, hits: [], bonuses: [] };
  watchReceipts(h, row, spec);
  bus.on('run:awarded', e => {
    if (e.wave === wave && e.reason === 'wave_cleared') row.clearPay = e.credits;
  });
  bus.on('swarmBoss:mirrorCopied', e => { if (e.wave === wave) row.copies.push(e.weaponId); });
  bus.on('combat:fire', e => { if (e.ownerId === state.playerId && !e.detonation) row.shots++; });
  bus.on('combat:damage', e => {
    if (e.attackerId === state.playerId && e.origin?.kind === 'weapon'
      && spec.target(state.entities.get(e.targetId)?.data?.lootTableId)) row.gunDamage += e.applied;
  });
  const tick = () => state.tick - start;
  const body = id => state.entities.get(id);
  const caught = new Map();
  const rock = (id, gen) => {
    const b = body(id);
    return b?.type === 'asteroid' && (gen == null || b.occupantGeneration === gen) ? b : null;
  };
  bus.on('tether:latched', e => {
    const b = rock(e.targetId, e.targetGeneration);
    if (!b || e.sourceId !== state.playerId) return;
    caught.set(b.id, b.occupantGeneration);
    row.catches.push({ tick: tick(), id: b.id, gen: b.occupantGeneration, mass: b.mass });
  });
  bus.on('massline:throw', e => {
    const b = rock(e.payloadId, e.payloadGeneration);
    if (b && caught.get(b.id) === b.occupantGeneration) {
      row.throws.push({ tick: tick(), id: b.id, gen: b.occupantGeneration, speed: Math.round(e.exitSpeed) });
    }
  });
  bus.on('physics:impact', e => {
    if (e.preSolveClosingSpeed > 5 && ((isBoss(body(e.aId)) && rock(e.bId, e.bGeneration))
      || (isBoss(body(e.bId)) && rock(e.aId, e.aGeneration)))) row.rockContacts++;
  });
  bus.on('entity:killed', e => {
    const boss = state.entities.get(e.id), rock = state.entities.get(e.impactorId);
    if (!e.targetHostileToPlayer || !isBoss(boss) || boss.data.runCohort !== 'survival' || boss.data.letGo) return;
    row.bossDown = { tick: tick(), cls: swarmKillClass(e, boss, state) };
    if (boss.data.boss?.kind !== 'swarm'
      || boss.data.boss.wave !== wave || rock?.type !== 'asteroid' || e.impactorGeneration == null
      || e.impactorGeneration !== rock.occupantGeneration || row.bossDown.cls !== 'room') return;
    const release = row.throws.findLast(c => c.id === rock.id && c.gen === rock.occupantGeneration);
    row.hits.push({ tick: state.tick - start, id: rock.id, gen: rock.occupantGeneration, release: release?.tick });
  });
  return row;
}

// A single rock has no haul shape to sweep. Let go only on a closing line
// the core disc would actually meet within the next quarter second.
export function crossing(core, boss) {
  const dx = boss.pos.x - core.pos.x, dz = boss.pos.z - core.pos.z;
  const vx = core.vel.x - boss.vel.x, vz = core.vel.z - boss.vel.z;
  const speed = Math.hypot(vx, vz), t = (dx * vx + dz * vz) / (speed * speed || 1);
  return speed >= 55 && t > 0 && t < 0.28 && Math.hypot(dx - vx * t, dz - vz * t) < core.radius + boss.radius;
}

export async function roundFifteen(play = 'rock') {
  assert.ok(play === 'gun' || play === 'rock');
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, tap, send } = h;
  try {
    const row = watchForeman(h), start = state.tick, finish = watchKills(h, row), flank = passAcross(h);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const nearestRock = () => state.entityList.filter(e => e.alive && e.type === 'asteroid' && !e._haul
      && e.physicsBody?.dynamic && !e.data?.landmark && e.mass <= 100).sort((a, b) => range(a) - range(b))[0];
    const first = play === 'rock' ? nearestRock() : null;
    const sweep = waspSweep(h,
      first ? { x: first.pos.x - pilot.pos.x, z: first.pos.z - pilot.pos.z } : undefined);
    let firing = false, nextCatch = 30;
    for (let i = 0; i < 8400 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival'
        && !e.data.letGo).sort((a, b) => range(a) - range(b));
      const boss = foes.find(isBoss);
      // Hunt rocks for a minute, never gunning the Foreman. Then take up the
      // gun so the ledger settles even when the swing missed.
      const hunting = play === 'rock' && !row.bossDown && i < 3600;
      if (!hunting) {
        if (row.gunsAt == null) {
          row.gunsAt = i;
          if (i) send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) });
          for (const key of ['KeyW', 'KeyA', 'KeyX']) h.up(key);
        }
        if (foes[0]) {
          if (i % 6 === 0) flank(foes[0], i % 360 < 180 ? 1 : -1);
          const aim = aimAt(gunLead(h, foes[0]));
          if (!firing) { send({ type: 'mousedown', button: 0, cursorWorld: aim }); firing = true; }
        } else if (firing) { send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) }); firing = false; }
      } else {
        const chaff = foes.find(e => !isBoss(e));
        const core = state.player.tether?.active ? state.entities.get(state.player.tether.targetId) : null;
        const loaded = core?.type === 'asteroid';
        const cut = !!loaded && !!boss && crossing(core, boss);
        const center = boss && { x: boss.pos.x + boss.vel.x * 0.45 + 80, z: boss.pos.z + boss.vel.z * 0.45 };
        sweep({ target: cut ? boss : chaff ?? boss, fire: !cut && !!chaff, center, letGo: cut });
        if (cut) nextCatch = i + 45;
        else if (i >= nextCatch && !loaded) {
          if (core) { tap('KeyF', core.pos); nextCatch = i + 30; }
          else {
            const stone = nearestRock();
            if (stone && range(stone) < 260) { tap('KeyF', stone.pos); nextCatch = i + 30; }
          }
        }
      }
      step();
    }
    finish();
    Object.assign(row, { play, ticks: state.tick - start, phase: state.run.phase,
      alive: pilot.alive && pilot.hull > 0, hull: Math.round(pilot.hull), credits: state.run.credits });
    Object.assign(row, foremanResult(row));
    const summary = ['R15 ' + play, row.phase, row.kills + ' kills', row.rockContacts + ' rock contacts', row.copies.length + ' weapons copied',
      row.catches.length + ' catches', row.throws.length + ' throws',
      row.move ? 'rock kill' : row.bossDown ? 'Foreman by ' + row.bossDown.cls : 'Foreman alive',
      row.missed ?? spec.rule.line + ' +' + row.bonuses[0].credits + ' Scrap'].join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundFifteen, 'rock');
}
