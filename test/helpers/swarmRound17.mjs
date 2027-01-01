// No Small Change. Compare guns and a loaded throw from the same stock checkpoint.
// The pilot reads the fight and sends ordinary mouse and key events only.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { haulStrengthNow, readHaul, readHaulStamp, thrownHaulBrokeWith } from '../../src/combat/haulState.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { cutIntoCharge, firstHit } from './swarmBruiserFight.mjs';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { watchKills, watchLoad } from './swarmLoadApproach.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

const wave = 17, seed = 73311, hullId = 'ship_hornet';
const rule = swarmCourseFor(wave, 'helios_core').flourish;
const heavy = ['bruiser_brawler', 'field_anchor_controller'];
const screen = 'pd_screen_escort';
const isScreen = e => e?.data?.lootTableId === screen;
const isHeavy = e => heavy.includes(e?.data?.lootTableId);

// The ordinary bonus also allows a direct hit with a heavy hull. Keep the
// loaded throw separate so a lucky ricochet cannot pass for that maneuver.
export function largeBillsResult(row) {
  const { clear, ledger, bonuses } = row;
  if (row.phase !== 'cleanup' || !row.alive) return 'round not cleared';
  if (clear?.wave !== wave || clear.runWave !== wave || clear.completionKind !== 'cohort'
      || clear.starved !== false || !(clear.admitted > 0)) return 'missing ordinary round 17 clear';
  if (!ledger) return 'missing round facts';
  if (!rule.test({ killOrder: ledger })) {
    return bonuses.length ? 'payment without a qualifying Screen kill' : 'no Screen broken by a heavy hull';
  }
  const [award] = bonuses;
  if (bonuses.length !== 1 || award.wave !== wave || award.line !== rule.line || award.credits !== 85) {
    return 'missing or incorrect payment';
  }
  return null;
}

export function packedScreen(row) {
  if (largeBillsResult(row) !== null) return false;
  return row.downed.some(hit => hit.cls === 'room' && heavy.includes(hit.carried)
    && hit.core != null && Number.isInteger(hit.launch) && hit.launch <= hit.tick
    && row.ledger.some(k => k.loot === screen && k.cls === 'room' && k.carried === hit.carried)
    && row.releases.some(r => r.core === hit.core && r.gen === hit.gen && r.tick === hit.launch
      && r.cargo.includes(hit.carried)));
}

function cargo(state, haul) {
  return (haul?.ships ?? []).map(s => {
    const wreck = state.entities.get(s.id);
    return wreck?.alive && wreck.occupantGeneration === s.gen && readHaulStamp(wreck)?.victimKind;
  }).filter(kind => heavy.includes(kind));
}

function observe({ state, pilot, bus }, row, tick, start) {
  bus.on('tether:latched', e => {
    if (e.sourceId === pilot.id) row.catches.push({ tick: tick(), id: e.targetId });
  });
  bus.on('haul:grew', e => {
    const kind = readHaulStamp(state.entities.get(e.memberId))?.victimKind;
    if (heavy.includes(kind)) row.loads.push({ tick: tick(), core: e.coreId, kind });
  });
  bus.on('haul:launched', e => row.releases.push({ tick: tick(), core: e.coreId,
    gen: e.coreGeneration, speed: Math.round(e.speed), cargo: cargo(state, state.haulFlying) }));
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) row.shots++; });
  bus.on('entity:killed', e => {
    const victim = state.entities.get(e.id);
    if (!e.targetHostileToPlayer || victim?.data?.runCohort !== 'survival') return;
    if (isHeavy(victim)) row.heavies++;
    if (!isScreen(victim)) return;
    const flight = state.haulFlying;
    const carried = flight && flight.coreId === e.impactorId
      && (e.impactorGeneration == null || e.impactorGeneration === flight.coreGen)
      && heavy.find(kind => thrownHaulBrokeWith(state, victim, kind));
    row.downed.push({ tick: tick(), id: e.id, cls: swarmKillClass(e, victim, state),
      ...(carried && { carried, core: flight.coreId, gen: flight.coreGen, launch: flight.launchTick - start }) });
  });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave === wave && e.arenaId === state.run.arenaId) row.ledger = e.facts.killOrder.filter(k => k.loot === screen);
  });
  bus.on('run:waveCleared', e => { if (e.wave === wave) row.clear = { ...e }; });
}

export async function roundSeventeen(play = 'tow') {
  assert.ok(['tow', 'gun'].includes(play));
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, tap, send } = h;
  try {
    const start = state.tick, tick = () => state.tick - start;
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const nearest = entries => entries.sort((a, b) => range(a) - range(b))[0];
    const rock = () => nearest(state.entityList.filter(e => e.alive && e.type === 'asteroid' && !e._haul
      && e.physicsBody?.dynamic && !e.data?.landmark && e.mass <= 100 && range(e) < 270));
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, heavies: 0,
      catches: [], loads: [], releases: [], downed: [], bonuses: [] };
    observe(h, row, tick, start);
    const trace = watchLoad(h, row), finish = watchKills(h, row), flank = passAcross(h);
    // We choose the first rock ourselves, including when it arrives later.
    const sweep = waspSweep({ ...h, tap: (...args) => { if (tick()) tap(...args); } });
    let nextCatch = 0, firing = false;
    for (let i = 0; i < 5400 && state.run.phase === 'active' && pilot.alive; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => range(a) - range(b));
      // A minute for the throw. Leave time to close the round and observe the actual payment.
      if (play === 'gun' || i >= 3600 || row.downed.some(k => k.cls === 'room' && k.carried)) {
        if (row.gunsAt == null) {
          row.gunsAt = i;
          for (const key of ['KeyW', 'KeyA', 'KeyD', 'KeyX']) h.up(key);
          if (play === 'tow') send({ type: 'mouseup', button: 0, cursorWorld: aimAt(pilot.pos) });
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
      const held = core && state.haul?.coreId === core.id && state.haul.coreGen === core.occupantGeneration;
      const loaded = held && cargo(state, state.haul).length > 0;
      const target = foes.find(e => isScreen(e) && !e.data.swarmAffix) ?? foes.find(isScreen);
      const quarry = foes.find(isHeavy);
      const wreck = !loaded && nearest(state.entityList.filter(e => e.alive && e.type === 'wreck' && !e._haul
        && heavy.includes(readHaulStamp(e)?.victimKind) && range(e) < 320));
      const loose = !core && !state.haulFlying && rock();
      const chase = loaded ? target : loose || wreck || quarry;
      const offset = chase === wreck || chase === loose ? 0 : 95;
      const center = chase && { x: chase.pos.x + chase.vel.x * 0.45 + offset, z: chase.pos.z + chase.vel.z * 0.45 };
      const load = loaded && target && readHaul(state, core);
      const hit = load && haulStrengthNow(state, { ...load, held: false }) >= target.mass
        && Math.hypot(core.vel.x, core.vel.z) >= 55 && firstHit(state, core, target, null, h.sim.helpers.combatPhysics);
      const cut = !!hit && cutIntoCharge(hit);
      const grab = loose && i >= nextCatch;
      const gun = !grab && !loaded && !state.haulFlying && !wreck && quarry;
      sweep({ target: gun ? { pos: gunLead(h, gun) } : cut ? target : null, fire: !!gun, center, letGo: cut });
      if (grab) tap('KeyF', loose.pos);
      if (grab || cut) nextCatch = i + 30;
      trace(core, loaded ? target : quarry, !!loaded, cut);
      step();
    }
    finish();
    Object.assign(row, { ticks: tick(), phase: state.run.phase, alive: pilot.alive && pilot.hull > 0,
      hull: Math.round(pilot.hull), credits: state.run.credits });
    row.missed = largeBillsResult(row);
    row.earned = row.missed === null;
    row.packed = packedScreen(row);
    if (play === 'tow' && !row.packed) {
      row.towMiss = !row.catches.length ? 'no catch' : !row.loads.length ? 'no heavy wreck aboard'
        : !row.releases.some(r => r.cargo.length) ? 'no loaded release'
          : !row.downed.some(hit => hit.carried) ? 'no Screen fell to the released haul'
            : 'packed hit did not settle';
    }
    const summary = ['R17 ' + play, row.phase, row.kills + ' kills', row.catches.length + ' catches',
      row.loads.length + ' heavies aboard', row.releases.length + ' releases', row.downed.length + ' Screens down',
      row.missed ?? rule.line + ' +85 Scrap', row.packed ? 'packed throw confirmed' : row.towMiss].filter(Boolean).join(' · ');
    return { summary, ...row };
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const info = console.info;
  try {
    console.info = console.error;
    for (const play of ['gun', 'tow']) console.log(JSON.stringify(await roundSeventeen(play)));
  } finally { console.info = info; }
}
