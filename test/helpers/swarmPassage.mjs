// Rush Hour from the ordinary R16 checkpoint. No injected traffic or kills.
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { playerAimLeadSpeed } from '../../src/combat/aimAssist.js';
import { gunLead, passAcross } from './swarmGunPass.mjs';

const wave = 16, seed = 73311;
const rule = swarmCourseFor(wave, 'helios_core').flourish;

export function passageResult(row) {
  if (!row.departures.some(d => d.count > 0)) return 'no loaded departure';
  if (row.contacts.length) return 'hit by freight';
  if (row.hits.length) return 'pilot hit freight';
  if (row.phase !== 'cleanup' || !row.alive) return 'round not cleared';
  if (row.strings !== row.departures.length) return 'departure count disagrees with ledger';
  if (row.freightStruck !== 0) return 'missing clean passage credit';
  if (row.bonuses.length !== 1 || row.bonuses[0].credits !== 80 || row.bonuses[0].line !== rule.line) {
    return 'missing or incorrect payment';
  }
  return null;
}

// Hold the trigger up when a moving car will cross the shot, including
// a short distance past the target in case the shot misses.
export function blockedShot(pilot, aim, speed, cars) {
  const x = aim.x - pilot.pos.x, z = aim.z - pilot.pos.z;
  const d = Math.hypot(x, z);
  if (!d || !(speed > 0)) return true;
  return cars.some(car => {
    const dx = car.pos.x - pilot.pos.x, dz = car.pos.z - pilot.pos.z;
    const vx = pilot.vel.x + speed * x / d - car.vel.x;
    const vz = pilot.vel.z + speed * z / d - car.vel.z;
    const t = Math.max(0, Math.min((d + 120) / speed, (dx * vx + dz * vz) / (vx * vx + vz * vz || 1)));
    return Math.hypot(dx - vx * t, dz - vz * t) < (car.radius ?? 24) + 16;
  });
}

export async function runPassage() {
  const { openingFlight } = await import('./swarmOpeningFlight.mjs');
  const h = await openingFlight({ production: true, seed, wave });
  const { pilot, state, bus, step, aimAt, send } = h;
  try {
    const start = state.tick, tick = () => state.tick - start;
    const row = { wave, seed, departures: [], contacts: [], hits: [], heldTicks: 0, bonuses: [] };
    bus.on('freight:departed', e => {
      if (e.wave !== wave || !(e.count > 0) || e.members?.length !== e.count) return;
      row.departures.push({ tick: tick(), string: e.stringId, count: e.count, dir: e.dir });
    });
    bus.on('freight:contact', e => {
      if (e.player) row.contacts.push({ tick: tick(), string: e.stringId });
    });
    bus.on('combat:damage', e => {
      if (e.attackerId !== pilot.id) return;
      const string = state.entities.get(e.targetId)?.data?.freightString;
      if (string != null) row.hits.push({ tick: tick(), string, box: e.targetId });
    });
    bus.on('swarm:roundFacts', e => {
      if (e.wave !== wave) return;
      const { module, freightStruck, freightKills, turnAtS } = e.facts;
      Object.assign(row, { strings: module?.strings, freightStruck, freightKills, turnAtS });
    });
    bus.on('run:awarded', e => {
      if (e.wave === wave && e.reason === 'swarm:flourish') row.bonuses.push({ line: e.causePhrase, credits: e.credits });
    });
    const flank = passAcross(h);
    let shooting = false;
    h.tap('KeyD');
    for (let i = 0; i < 5400 && pilot.alive && state.run.phase === 'active'; i++) {
      let foe, range = Infinity;
      const cars = [];
      for (const e of state.entityList) {
        if (!e.alive) continue;
        if (e.data?.freightString != null) cars.push(e);
        if (e.type !== 'ship' || e.data?.runCohort !== 'survival') continue;
        const d = Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
        if (d < range) { foe = e; range = d; }
      }
      if (foe && i % 6 === 0) flank(foe, i % 360 < 180 ? 1 : -1);
      const aim = foe && aimAt(gunLead(h, foe));
      const fire = !!aim && !blockedShot(pilot, aim, playerAimLeadSpeed(state), cars);
      if (aim && !fire) row.heldTicks++;
      if (fire !== shooting) {
        send({ type: fire ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aim });
        shooting = fire;
      }
      step();
    }
    Object.assign(row, { ticks: tick(), phase: state.run.phase, alive: !!pilot.alive && pilot.hull > 0, hull: Math.round(pilot.hull) });
    row.missed = passageResult(row);
    row.earned = row.missed === null;
    row.summary = ['R16', row.phase, row.departures.length + ' departures', row.contacts.length + ' collisions',
      row.heldTicks + ' ticks holding fire', row.missed ?? rule.line + ' +80 Scrap'].join(' · ');
    return row;
  } finally { h.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await runPassage()));
