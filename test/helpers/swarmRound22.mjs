// Same stock checkpoint for guns and Rope. Let the gun finish a missed swing
// so the comparison still has the round's ledger and payment.
import { pathToFileURL } from 'node:url';
import { occupantGenerationOf as life } from '../../src/core/entity.js';
import { playerAimLeadSpeed } from '../../src/combat/aimAssist.js';
import { isRunCombatant } from '../../src/combat/rewardEligibility.js';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { cutIntoCharge } from './swarmBruiserFight.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { compareHaul, kindOf, watchReceipts } from './swarmHaulPilot.mjs';
import { watchKills } from './swarmLoadApproach.mjs';
import { blockedShot } from './swarmPassage.mjs';

const wave = 22, seed = 73311, hullId = 'ship_hornet';
const rule = swarmCourseFor(wave, 'helios_core').flourish;
const live = e => e?.alive && e.type === 'ship' && e.data?.runCohort === 'survival';
const linked = (a, b) => a.data?.swarmGangPartner === b.id && a.data.swarmGangPartnerGeneration === life(b);

// A third ship can join the chain. Only one end may still name the other.
export function partnerOf(state, ship, ships = state.entityList) {
  if (!live(ship)) return null;
  const mate = state.entities.get(ship.data.swarmGangPartner);
  if (live(mate) && mate !== ship && linked(ship, mate)) return mate;
  return ships.find(e => live(e) && e !== ship && linked(e, ship)) ?? null;
}

function pair(club, mate) {
  return { club: club.id, clubGen: life(club), mate: mate.id, mateGen: life(mate) };
}

export function samePair(p, club, mate) {
  return !!p && p.club === club.id && p.clubGen === life(club) && p.mate === mate.id && p.mateGen === life(mate);
}

// Read both lives during the lethal event, before either id can be recycled.
export function partnerHit(state, e) {
  const victim = state.entities.get(e.id), body = state.entities.get(e.impactorId);
  if (!e.targetHostileToPlayer || !isRunCombatant(victim) || victim.data.letGo || !body || body === victim) return false;
  if (e.impactorGeneration != null && e.impactorGeneration !== life(body)) return false;
  return (linked(victim, body) || linked(body, victim)) && swarmKillClass(e, victim, state) === 'room';
}

// First contact along the current closing paths. A cut takes effect after
// the next solve, just as it does on the Bruiser approach.
export function cutNow(club, mate) {
  const x = mate.pos.x - club.pos.x, z = mate.pos.z - club.pos.z;
  const vx = club.vel.x - mate.vel.x, vz = club.vel.z - mate.vel.z;
  const dot = x * vx + z * vz, v2 = vx * vx + vz * vz, r = club.radius + mate.radius;
  const disc = dot * dot - v2 * (x * x + z * z - r * r);
  if (dot <= 0 || disc <= 0 || !r) return false;
  return cutIntoCharge({ when: (dot - Math.sqrt(disc)) / v2, closing: Math.sqrt(disc) / r });
}

const recorded = (row, hit) => row.ledger.some(k => k.cls === 'room' && k.loot === hit.loot && k.by === hit.by);

export function chainGangResult(row) {
  if (!row.alive || row.phase !== 'cleanup') return 'round not cleared';
  const c = row.clear;
  if (c?.wave !== wave || c.runWave !== wave || c.completionKind !== 'cohort'
      || c.starved !== false || !(c.admitted > 0)) return 'missing ordinary round 22 clear';
  if (!row.ledger) return 'missing round facts';
  if (!row.stamped) return row.bonuses.length ? 'paid without a partner kill' : 'no partner kill credited';
  if (!row.hits.some(hit => recorded(row, hit))) return 'no matching lethal contact';
  const [paid] = row.bonuses;
  return row.bonuses.length === 1 && paid.wave === wave && paid.line === rule.line && paid.credits === 110
    ? null : 'missing or incorrect payment';
}

export function watchGangReceipts(h, row) {
  const { bus, state, pilot } = h;
  const start = state.tick, tick = () => state.tick - start;
  const body = id => state.entities.get(id);
  watchReceipts(h, row, { wave, target: () => true });
  bus.on('run:awarded', e => {
    if (e.wave === wave && e.reason === 'wave_cleared') row.clearPay = e.credits;
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === state.run.arenaId) row.stamped = rule.test(e.facts);
  });
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) row.shots++; });
  bus.on('tether:latchDenied', e => { row.denials[e.reason] = (row.denials[e.reason] ?? 0) + 1; });
  bus.on('tether:latched', e => {
    if (e.sourceId !== pilot.id) return;
    const club = body(e.targetId), mate = partnerOf(state, club);
    const caught = mate && e.targetGeneration === life(club) ? { tick: tick(), ...pair(club, mate) } : null;
    row.catches.push(caught ?? { tick: tick(), club: e.targetId });
  });
  bus.on('tether:released', e => {
    const caught = row.catches.at(-1);
    if (caught?.mate == null || e.targetId !== caught.club || life(body(e.targetId)) !== caught.clubGen) return;
    if (e.targetGeneration != null && e.targetGeneration !== caught.clubGen) return;
    row.releases.push({ ...caught, tick: tick() });
  });
  bus.on('entity:killed', e => {
    const caught = row.catches.at(-1), released = row.releases.at(-1);
    if (!partnerHit(state, e)) return;
    const victim = body(e.id), club = body(e.impactorId);
    const held = state.player.tether?.active && state.player.tether.targetId === club.id && samePair(caught, club, victim);
    const cut = samePair(released, club, victim) && tick() - released.tick <= 120;
    row.hits.push({ tick: tick(), ...pair(club, victim), loot: kindOf(victim), by: kindOf(club),
      rope: held ? 'held' : cut ? 'cut' : null });
  });
}

export async function roundTwentyTwo(play) {
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, tap, send } = h;
  try {
    const start = state.tick, tick = () => state.tick - start;
    const body = id => state.entities.get(id);
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, paired: 0, attempts: 0,
      denials: {}, catches: [], releases: [], hits: [], bonuses: [] };
    watchGangReceipts(h, row);
    const finish = watchKills(h, row);
    let steer = passAcross(h), turning = null, shooting = false, nextCatch = 0;
    tap('KeyD');
    for (let i = 0; i < 6000 && pilot.alive && state.run.phase === 'active'; i++) {
      const foes = state.entityList.filter(live).sort((a, b) => range(a) - range(b));
      const mates = new Map(), full = new Set();
      // The middle of a three-ship chain has no free hull socket for F.
      for (const ship of foes) {
        const mate = body(ship.data.swarmGangPartner);
        if (!live(mate) || mate === ship || !linked(ship, mate)) continue;
        if (mates.has(ship) && mates.get(ship) !== mate) full.add(ship);
        if (mates.has(mate) && mates.get(mate) !== ship) full.add(mate);
        mates.set(ship, mate);
        mates.set(mate, ship);
      }
      row.paired = Math.max(row.paired, mates.size);
      const guns = play === 'gun' || row.hits.length > 0 || i >= 3600;
      if (guns) row.gunsAt ??= i;
      const line = state.player.tether;
      const club = line?.active && body(line.targetId), mate = mates.get(club);
      const caught = row.catches.at(-1);
      const swinging = !guns && mate && samePair(caught, club, mate) && i - caught.tick < 600;
      let target;
      if (swinging) {
        const x = club.pos.x - pilot.pos.x, z = club.pos.z - pilot.pos.z;
        if (!turning || i % 30 === 0) {
          turning = x * (mate.pos.z - club.pos.z) >= z * (mate.pos.x - club.pos.x) ? 'KeyD' : 'KeyA';
          h.up(turning === 'KeyD' ? 'KeyA' : 'KeyD');
          h.up('KeyX'); h.hold(turning); h.hold('KeyW');
        }
        aimAt(mate.pos);
        if (cutNow(club, mate)) {
          tap('KeyF', mate.pos);
          nextCatch = i + 30;
        }
      } else {
        if (turning) {
          h.up(turning); h.up('KeyW');
          turning = null;
          steer = passAcross(h);
        }
        const pick = !guns && foes.find(e => mates.has(e) && !full.has(e));
        if (line?.active && i >= nextCatch) {
          tap('KeyF', pilot.pos);
          nextCatch = i + 24;
        } else if (pick && i >= nextCatch && range(pick) < 260) {
          tap('KeyF', pick.pos);
          row.attempts++;
          nextCatch = i + 24;
        }
        const follow = pick || foes[0];
        if (follow && i % 6 === 0) steer(follow, i % 360 < 180 ? 1 : -1);
        target = pick ? foes.find(e => e !== pick && e !== mates.get(pick)) : foes[0];
        if (target && pick && blockedShot(pilot, gunLead(h, target), playerAimLeadSpeed(state), [pick, mates.get(pick)])) target = null;
      }
      const cursorWorld = target && aimAt(gunLead(h, target));
      if (!!target !== shooting) {
        shooting = !!target;
        send({ type: shooting ? 'mousedown' : 'mouseup', button: 0, cursorWorld });
      }
      step();
    }
    finish();
    Object.assign(row, { ticks: tick(), phase: state.run.phase, alive: !!pilot.alive && pilot.hull > 0, hull: Math.round(pilot.hull) });
    row.missed = chainGangResult(row);
    row.earned = row.missed === null;
    row.swung = row.earned && row.hits.some(hit => hit.rope && recorded(row, hit));
    const summary = ['R22 ' + play, row.phase, row.paired + ' linked ships', row.catches.length + ' catches',
      row.releases.length + ' cuts', row.hits.length + ' partner kills', row.swung && 'Rope confirmed',
      row.missed ?? (row.swung ? rule.line : 'Physical partner kill without a confirmed swing') + ' +110 Scrap']
      .filter(Boolean).join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await compareHaul(roundTwentyTwo, 'swing');
