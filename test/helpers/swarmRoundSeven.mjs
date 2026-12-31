// Long Shots. Same stock Hornet and checkpoint for each pass. No actors,
// damage or trajectory corrections supplied by the pilot.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { massSeedStakeReach } from '../../src/systems/massSeed.js';
import { swarmKillClass } from '../../src/systems/survivalRewards.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';
import { contactAhead, watchKills, watchLoad } from './swarmLoadApproach.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

const wave = 7, seed = 73311, hullId = 'ship_hornet';
const rule = swarmCourseFor(wave, 'helios_core').flourish;
const isLancer = body => body?.data?.lootTableId === 'lancer_sniper';
const distance = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

// Use the actual course predicate and the actual award. A glance, a rock
// stopping a slug, a gun kill or even a paid kill without the trick won't do.
export function longShotsResult(row) {
  if (row.phase !== 'cleanup' || !row.alive) return 'round not cleared';
  if (!row.ledger) return 'missing round facts';
  if (!rule.test({ killOrder: row.ledger })) {
    return row.bonuses.length ? 'payment without a qualifying rock kill' : 'no Lancer killed by a rock';
  }
  if (row.bonuses.length !== 1 || row.bonuses[0].line !== rule.line || row.bonuses[0].credits !== 35) {
    return 'missing or incorrect Long Shots payment';
  }
  return null;
}

function observe(h, row, tick) {
  const { state, pilot, bus } = h;
  const body = id => state.entities.get(id);
  const caught = new Map();
  function rock(id, gen) {
    const b = body(id);
    return b?.type === 'asteroid' && (gen == null || b.occupantGeneration === gen) ? b : null;
  }
  bus.on('tether:latched', e => {
    const b = rock(e.targetId, e.targetGeneration);
    if (!b || e.sourceId !== pilot.id) return;
    caught.set(b.id, b.occupantGeneration);
    row.catches.push({ tick: tick(), id: b.id, gen: b.occupantGeneration, mass: b.mass });
  });
  bus.on('massline:throw', e => {
    const b = rock(e.payloadId, e.payloadGeneration);
    if (b && caught.has(b.id) && caught.get(b.id) === b.occupantGeneration) {
      row.throws.push({ tick: tick(), id: b.id, gen: b.occupantGeneration, speed: Math.round(e.exitSpeed) });
    }
  });
  bus.on('combat:fire', e => {
    if (e.ownerId === pilot.id) row.shots++;
    if (isLancer(body(e.ownerId))) row.lancerShots++;
  });
  bus.on('projectile:hit', e => {
    if (!isLancer(body(e.ownerId))) return;
    if (e.targetId === pilot.id) row.pilotHits++;
    const b = rock(e.targetId, e.targetGeneration);
    if (b) row.cover.push({ tick: tick(), id: b.id, held: state.player.tether?.active && state.player.tether.targetId === b.id });
  }, { committedPresentation: true });
  bus.on('massSeed:staked', e => {
    if (isLancer(body(e.targetId))) row.stakes.push({ tick: tick(), id: e.targetId });
  });
  bus.on('physics:impact', e => {
    if (row.contacts.length >= 12 || !(e.preSolveClosingSpeed > 5)) return;
    const first = isLancer(body(e.aId));
    if (!first && !isLancer(body(e.bId))) return;
    const b = first ? rock(e.bId, e.bGeneration) : rock(e.aId, e.aGeneration);
    if (b) row.contacts.push({ tick: tick(), lancer: first ? e.aId : e.bId, rock: b.id, gen: b.occupantGeneration,
      closing: Math.round(e.preSolveClosingSpeed), held: state.player.tether?.active && state.player.tether.targetId === b.id });
  });
  bus.on('entity:killed', e => {
    const victim = body(e.id);
    if (!isLancer(victim) || victim.data.runCohort !== 'survival') return;
    const b = rock(e.impactorId, e.impactorGeneration);
    const cls = swarmKillClass(e, victim, state);
    const kill = { tick: tick(), id: e.id, cls, rock: b?.id, gen: b?.occupantGeneration,
      caught: !!b && caught.has(b.id) && caught.get(b.id) === b.occupantGeneration };
    row.lancers.push(kill);
    if (cls === 'room' && b) row.rockKill ??= kill;
  });
  bus.on('run:awarded', e => {
    if (e.reason === 'kill') row.kills++;
    if (e.reason === 'swarm:flourish') row.bonuses.push({ line: e.causePhrase, credits: e.credits });
  });
  bus.on('swarm:roundFacts', e => {
    if (e.wave !== wave || e.arenaId !== state.run.arenaId) return;
    row.ledger = e.facts.killOrder.filter(k => k.loot === 'lancer_sniper');
  });
}

// A single rock has no haul shape. For a loaded rock check all of the
// moving seats. Both decisions look only at the live approach before F.
function crossing(state, core, foe) {
  if (state.haul?.shape && state.haul.coreId === core.id && state.haul.coreGen === core.occupantGeneration) {
    const hit = contactAhead(state, core, foe);
    return hit?.when > 0 && hit.closing >= 55;
  }
  const dx = foe.pos.x - core.pos.x, dz = foe.pos.z - core.pos.z;
  const vx = core.vel.x - foe.vel.x, vz = core.vel.z - foe.vel.z;
  const speed = Math.hypot(vx, vz), t = (dx * vx + dz * vz) / (speed * speed);
  return speed >= 55 && t > 0 && t < 0.28 && Math.hypot(dx - vx * t, dz - vz * t) < core.radius + foe.radius;
}

export async function roundSeven(play) {
  assert.ok(['gun', 'swing', 'cut'].includes(play));
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, wave, seed, hullId });
  const { state, pilot, step, aimAt, tap, send } = h;
  try {
    const start = state.tick, tick = () => state.tick - start;
    const range = e => distance(pilot, e);
    const row = { wave, seed, hullId, play, shots: 0, kills: 0, lancerShots: 0, pilotHits: 0,
      catches: [], cover: [], contacts: [], stakes: [], throws: [], lancers: [], bonuses: [] };
    observe(h, row, tick);
    const trace = watchLoad(h, row), finish = watchKills(h, row);
    const nearestRock = () => state.entityList.filter(e => e.alive && e.type === 'asteroid' && !e._haul
      && e.physicsBody?.dynamic && !e.data?.landmark && e.mass <= 100).sort((a, b) => range(a) - range(b))[0];
    const first = nearestRock();
    const sweep = waspSweep(play === 'gun' || !first ? { ...h, tap() {} } : h,
      first && { x: first.pos.x - pilot.pos.x, z: first.pos.z - pilot.pos.z });
    const flank = passAcross(h);
    let nextCatch = 30, nextPin = 0;
    for (let i = 0; i < 4500 && state.run.phase === 'active' && pilot.alive; i++) {
      const foes = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival')
        .sort((a, b) => range(a) - range(b));
      const sniper = foes.find(isLancer);
      const line = state.player.tether;
      const core = line?.active ? state.entities.get(line.targetId) : null;
      // Fight the Wasps first. Give the swing 40 s to reach a sniper, then
      // finish with the gun so the ledger can settle even after a miss.
      const hunting = play !== 'gun' && !row.rockKill && i < 2400;
      if (!hunting && i >= 360) {
        if (!foes[0]) { step(); continue; }
        if (row.gunsAt == null) {
          row.gunsAt = i;
          for (const key of ['KeyW', 'KeyA', 'KeyX']) h.up(key);
          send({ type: 'mousedown', button: 0, cursorWorld: aimAt(foes[0].pos) });
        }
        aimAt(gunLead(h, foes[0]));
        if (i % 6 === 0) flank(foes[0], i % 360 < 180 ? 1 : -1);
      } else {
        const target = hunting ? foes.find(e => !isLancer(e)) : foes[0];
        const loaded = core?.type === 'asteroid';
        const cut = play === 'cut' && loaded && sniper && crossing(state, core, sniper);
        trace(core, sniper, loaded, cut);
        const center = sniper && { x: sniper.pos.x + sniper.vel.x * 0.45 + 80, z: sniper.pos.z + sniper.vel.z * 0.45 };
        sweep({ target: target ?? sniper, fire: !!target, center, letGo: cut });
        if (cut) nextCatch = i + 45;
        else if (hunting && i >= nextCatch && !loaded) {
          const rock = nearestRock();
          if (core || (rock && range(rock) < 260)) {
            tap('KeyF', (core ?? rock).pos);
            nextCatch = i + 30;
          }
        } else if (play === 'cut' && loaded && sniper && i >= nextPin && range(sniper) < massSeedStakeReach(pilot, state)) {
          tap('Digit3', sniper.pos);
          nextPin = i + 120;
        }
      }
      step();
    }
    finish();
    Object.assign(row, { phase: state.run.phase, alive: pilot.alive && pilot.hull > 0, hull: Math.round(pilot.hull), ticks: tick() });
    row.missed = longShotsResult(row);
    row.earned = row.missed === null;
    row.summary = ['R7 ' + play, row.phase, row.kills + ' kills', row.cover.length + ' Lancer shots hit rock',
      row.catches.length + ' catches', row.contacts.length + ' rock contacts',
      row.rockKill && (row.rockKill.caught ? 'roped rock' : 'loose rock') + ' killed Lancer at t' + row.rockKill.tick,
      row.missed ?? rule.line + ' +35 Scrap'].filter(Boolean).join(' · ');
    return row;
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const info = console.info;
  try {
    console.info = console.error;
    for (const play of ['gun', 'swing', 'cut']) {
      const row = await roundSeven(play);
      console.log(JSON.stringify(row));
      if (play === 'swing' && row.earned && row.rockKill?.caught) break;
    }
  } finally { console.info = info; }
}
