// Shared stock checkpoint for the two loaded-throw comparisons. Round-specific
// decisions choose the cargo, quarry and destination. Only these controls fly.
import assert from 'node:assert/strict';
import { readHaul, readHaulStamp, haulStrengthNow, thrownHaulBrokeWith } from '../../src/combat/haulState.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { cutIntoCharge, firstHit } from './swarmBruiserFight.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { watchKills, watchLoad } from './swarmLoadApproach.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

const seed = 73311, hullId = 'ship_hornet';
export const kindOf = e => e?.type === 'wreck' ? readHaulStamp(e)?.victimKind : e?.data?.lootTableId;

export function haulResult({ alive, phase, clear, ledger, bonuses }, spec) {
  const { wave, rule, credits } = spec;
  if (!alive || phase !== 'cleanup') return 'round not cleared';
  if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'cohort'
      || clear.starved !== false || !(clear.admitted > 0)) return 'missing ordinary round ' + wave + ' clear';
  if (!ledger) return 'missing round facts';
  if (!rule.test({ killOrder: ledger })) return bonuses.length ? spec.wrongPay : spec.miss;
  const [award] = bonuses;
  return bonuses.length === 1 && award.wave === wave && award.line === rule.line && award.credits === credits
    ? null : 'missing or incorrect payment';
}

// A lethal impact survives in the report even if the pilot dies before payout.
export function packedImpact(row, spec, paid = false) {
  return row.downed.some(hit => spec.target(hit.loot ?? spec.singleTarget) &&
    hit.cls === 'room' && spec.cargo.includes(hit.carried) && hit.core != null
    && Number.isInteger(hit.launch) && hit.launch <= hit.tick
    && row.releases.some(r => r.tick === hit.launch && r.core === hit.core && r.gen === hit.gen && r.cargo.includes(hit.carried))
    && (!paid || row.ledger.some(k => k.loot === (hit.loot ?? spec.singleTarget) && spec.target(k.loot)
      && k.cls === 'room' && k.carried === hit.carried)));
}

export function packedKill(row, spec) {
  return haulResult(row, spec) === null && packedImpact(row, spec, true);
}

export function watchReceipts({ state, bus }, row, { wave, target }) {
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === state.run.arenaId) row.ledger = e.facts.killOrder.filter(k => target(k.loot));
  });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
}

function cargo(state, haul) {
  return (haul?.ships ?? []).map(s => {
    const wreck = state.entities.get(s.id);
    return wreck?.alive && (wreck.occupantGeneration ?? null) === s.gen && readHaulStamp(wreck)?.victimKind;
  }).filter(Boolean);
}

function observe({ state, pilot, bus }, row, spec, time, start) {
  watchReceipts({ state, bus }, row, spec);
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) row.shots++; });
  bus.on('tether:latched', e => {
    if (e.sourceId === pilot.id) row.catches.push({ tick: time(), id: e.targetId, kind: kindOf(state.entities.get(e.targetId)) });
  });
  bus.on('haul:grew', e => {
    const kind = kindOf(state.entities.get(e.memberId));
    if (spec.cargo.includes(kind)) row.loads.push({ tick: time(), core: e.coreId, kind });
  });
  bus.on('haul:launched', e => row.releases.push({ tick: time(), core: e.coreId, gen: e.coreGeneration,
    speed: Math.round(e.speed), cargo: cargo(state, state.haulFlying) }));
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id), loot = kindOf(victim);
    if (!e.targetHostileToPlayer || victim?.data?.runCohort !== 'survival' || !spec.target(loot)) return;
    const f = state.haulFlying, impactor = state.entities.get(e.impactorId);
    const current = impactor && (e.impactorGeneration == null || impactor.occupantGeneration === e.impactorGeneration);
    const carried = current && f && f.coreId === e.impactorId && spec.cargo.find(kind => thrownHaulBrokeWith(state, victim, kind));
    row.downed.push({ tick: time(), id: e.id, loot, cls: swarmKillClass(e, victim, state), by: current ? kindOf(impactor) : null,
      ...(carried && { carried, core: f.coreId, gen: f.coreGen, launch: f.launchTick - start }) });
  });
}

export async function flyHaul(play, spec) {
  const { wave, rule } = spec;
  assert.ok(play === 'gun' || play === spec.play);
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, tap, send } = h;
  try {
    const start = state.tick, time = () => state.tick - start;
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, catches: [], loads: [], releases: [], downed: [], bonuses: [] };
    observe(h, row, spec, time, start);
    spec.observe?.(h, row, time);
    const trace = watchLoad(h, row), finish = watchKills(h, row), flank = passAcross(h);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const nearest = (a, b) => range(a) - range(b);
    // Choose our own first catch instead of the sweep's fixed opening F.
    const sweep = waspSweep({ ...h, tap: (...args) => { if (time()) tap(...args); } });
    let follow, nextCatch = 0, firing = false, turn = 'KeyA';
    for (let i = 0; i < spec.limit && state.run.phase === 'active' && pilot.alive; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival').sort(nearest);
      // Leave time to clear the fight even if the loaded throw missed.
      if (play === 'gun' || i >= 3600 || spec.finished(row)) {
        if (row.gunsAt == null) {
          row.gunsAt = i;
          for (const key of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(key);
          if (play !== 'gun') send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) });
        }
        if (play !== 'gun' && spec.follow && spec.finished(row)) {
          follow ??= spec.follow(h, time, row);
          if (foes.length) follow(foes[0], foes);
          step();
          continue;
        }
        if (foes.length) {
          const cursorWorld = aimAt(gunLead(h, foes[0]));
          if (i % 6 === 0) flank(foes[0], i % 360 < 180 ? 1 : -1);
          if (!firing) send({ type: 'mousedown', button: 0, cursorWorld });
          firing = true;
        } else if (firing) {
          send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) });
          firing = false;
        }
        step();
        continue;
      }
      const line = state.player.tether;
      const core = line?.active ? state.entities.get(line.targetId) : null;
      const held = core && state.haul?.coreId === core.id && state.haul.coreGen === (core.occupantGeneration ?? null);
      const aboard = held && cargo(state, state.haul).some(k => spec.cargo.includes(k));
      const load = core && readHaul(state, core);
      const strength = load ? haulStrengthNow(state, { ...load, held: false }) : 0;
      const free = !core && !state.haulFlying && i >= nextCatch;
      const { grab, target, targets, quarry, center, ready, steer } =
        spec.choose({ state, row, time, range, nearest, foes, core, aboard, strength, free });
      let cut;
      if (ready && !state.haulFlying && Math.hypot(core.vel.x, core.vel.z) >= 55) {
        for (const foe of targets ?? [target]) {
          const hit = firstHit(state, core, foe, null, h.sim.helpers.combatPhysics);
          if (hit && cutIntoCharge(hit)) { cut = foe; break; }
        }
      }
      sweep({ target: cut || (quarry ? { pos: gunLead(h, quarry) } : null), fire: !cut && !!quarry, center, letGo: !!cut });
      // The sweep holds left from tick 360. Break the turn to close a
      // distant target, then resume the swing in reach of its hull.
      if (i >= 360 && i % 6 === 0) {
        let next = 'KeyA';
        if (steer) {
          const angle = Math.atan2(center.z - pilot.pos.z, center.x - pilot.pos.x) - pilot.rot;
          const error = Math.atan2(Math.sin(angle), Math.cos(angle));
          next = error < -0.18 ? 'KeyA' : error > 0.18 ? 'KeyD' : null;
        }
        if (turn !== next) {
          if (turn) h.up(turn);
          if (next) h.hold(next);
          turn = next;
        }
      }
      if (grab) tap('KeyF', grab.pos);
      if (grab || cut) nextCatch = i + 30;
      trace(core, cut || target || quarry, !!aboard, !!cut);
      step();
    }
    finish();
    Object.assign(row, { ticks: time(), phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.missed = haulResult(row, spec);
    row.earned = row.missed === null;
    row.packedImpact = packedImpact(row, spec);
    row.packed = packedKill(row, spec);
    const reason = play !== 'gun' && !row.packedImpact && spec.diagnose(row);
    if (reason) row[play + 'Miss'] = reason;
    const summary = ['R' + wave + ' ' + play, row.phase, row.kills + ' kills', row.catches.length + ' catches',
      row.loads.length + ' matching wrecks aboard', row.releases.length + ' releases', row.downed.length + ' targets down',
      row.missed ?? rule.line + ' +' + spec.credits + ' Scrap', row.packed ? 'packed throw confirmed' : row.packedImpact ? 'packed kill confirmed, payment unverified' : reason].filter(Boolean).join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

export async function compareHaul(round, ...plays) {
  const info = console.info;
  try {
    console.info = console.error;
    for (const mode of ['gun', ...plays]) console.log(JSON.stringify(await round(mode)));
  } finally { console.info = info; }
}
