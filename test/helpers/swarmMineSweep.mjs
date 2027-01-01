// Breadcrumbs. No ranks from earlier waves. The Swarm door supplies the stock
// Hornet and autocannon, then the worker takes F, W/A/X and mouse input.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/swarmMineSweep.mjs --clear
// --big enables Big. --gun flies the same policy without F. Without --clear,
// stop on the third sweep, and make no claim about the end-of-round bonus.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { listMines } from '../../src/systems/mines.js';
import { SWARM_EVENT_MINE_OWNER } from '../../src/systems/swarmEvents.js';
import { openingFlight } from './swarmOpeningFlight.mjs';
import { waspSweep } from './swarmWaspSweep.mjs';

// This timed round has no native crowd even on Big. Separate the six
// team-coloured mines from hostile Jackal salvos. Body IDs can be reused.
function minefield({ state, pilot }, tick) {
  const byId = new Map(), friendly = new Set(), jackals = new Set();
  const stats = { reused: 0 };
  function sample() {
    const enemies = [];
    for (const mine of listMines(state)) {
      const id = mine.id, gen = mine.occupantGeneration;
      const lives = mine.team === pilot.team ? friendly : jackals;
      if (!lives.has(gen)) {
        lives.add(gen);
        const first = byId.get(id);
        if (first && first.gen !== gen) {
          stats.reused++;
          stats.example ??= { id, first, next: { tick: tick(), gen } };
        }
        byId.set(id, { tick: tick(), gen });
      }
      if (lives === jackals && !mine.data.playerThrown && !mine.data.playerPushed) enemies.push(mine);
    }
    return enemies;
  }
  return { sample, seen: () => ({ friendly: friendly.size, hostile: jackals.size, ...stats }) };
}

function tally({ bus, pilot, state }, tick) {
  const result = { shots: 0, firstWreck: null, largest: 0, sweeps: [], looseStrikes: 0, pilotMineHits: 0, awards: [] };
  const spent = new Set(), triggered = [], disarmed = [];
  function life(e) {
    assert.ok(Number.isInteger(e.mineGeneration), 'full mines stamp their occupant generation');
    assert.equal(e.mineGeneration, state.entities.get(e.mineId)?.occupantGeneration);
    return [e.mineId, e.mineGeneration].join('/');
  }
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) result.shots++; });
  bus.on('haul:grew', e => {
    result.firstWreck ??= tick();
    result.largest = Math.max(result.largest, e.count);
  });
  const drift = [];
  bus.on('mines:placed', e => {
    if (e.ownerId === SWARM_EVENT_MINE_OWNER) drift.push({ tick: tick(), id: e.mineId, ...e.pos });
  });
  bus.on('swarm:event', e => {
    if (e.verb !== 'spend' || e.eventId !== 'mine_drift') return;
    const placed = drift.filter(m => m.tick === tick());
    result.drift = { tick: tick(), requested: e.requested, reported: e.mines, placed };
    assert.equal(placed.length, e.mines, 'the drift card reports the live mines it added');
  });
  bus.on('mines:struck', e => {
    if (!e.sweptByHaul) { result.looseStrikes++; return; }
    const mine = state.entities.get(e.mineId);
    assert.notEqual(mine.team, pilot.team, 'the friendly drift cannot count toward a sweep');
    const haul = e.custody === 'line' ? state.haul : state.haulFlying;
    result.sweeps.push({ tick: tick(), mine: e.mineId, gen: e.mineGeneration, owner: e.ownerId, by: e.bodyType,
      custody: e.custody, load: haul?.ships.length, speed: Math.round(e.speed) });
    spent.add(life(e));
  });
  bus.on('mines:triggered', e => {
    if (e.struck && e.damage === 0) triggered.push(life(e));
  });
  bus.on('mines:detonated', e => {
    if (e.struck && e.damage === 0) disarmed.push(life(e));
    if (e.targetId === pilot.id) result.pilotMineHits++;
  });
  bus.on('swarm:roundFacts', e => { result.ledger = e.facts.module?.minesSwept ?? 0; });
  bus.on('run:awarded', e => {
    if (e.reason === 'swarm:flourish') result.awards.push({ wave: e.wave, line: e.causePhrase, credits: e.credits });
  });
  function finish() {
    assert.equal(result.sweeps.length, spent.size, 'one sweep per mine life');
    assert.deepEqual(triggered, [...spent], 'every swept fuse spent safely, once');
    assert.deepEqual(disarmed, triggered);
    if (result.ledger != null) {
      assert.equal(result.ledger, spent.size);
      assert.deepEqual(result.awards, spent.size >= 3 ? [{ wave: 8, line: 'Swept three mines.', credits: 40 }] : []);
    }
    return { ...result, ticks: tick(), phase: state.run.phase, alive: pilot.alive,
      shield: Math.round(pilot.shield), hull: Math.round(pilot.hull) };
  }
  return { result, finish };
}

// Fly alongside a crossing instead of through the proximity fuse. A Jackal
// can drop a mine from a moving wreck, so lead the nearest projected lane.
function interception(pilot, mines, now) {
  let best, distance = 460;
  for (const mine of mines) {
    const warning = Math.max(0, (mine.data.armedAt || 0) - now);
    const lead = Math.max(warning, 0.75);
    const x = mine.pos.x + lead * mine.vel.x, z = mine.pos.z + lead * mine.vel.z;
    const dx = pilot.pos.x - x, dz = pilot.pos.z - z;
    const d = Math.hypot(dx, dz) || 1;
    if (d >= distance) continue;
    distance = d;
    best = { x: x + dx / d * 85, z: z + dz / d * 85 };
  }
  return best;
}

export async function mineSweep({ seed = 73311, big = false, gun = false, clear = false } = {}) {
  const h = await openingFlight({ production: true, wave: 8, big, seed });
  const { sim, state, pilot, step } = h;
  try {
    const start = state.tick, time = () => state.tick - start;
    const range = e => Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z);
    const tracker = minefield(h, time);
    const { result, finish } = tally(h, time);
    // Keep the same turn for both controls. Only the sweep takes the pebble.
    const sweep = waspSweep(gun ? { ...h, tap() {} } : h, { x: 0, z: 88 });
    const wave = sim.registry.get('survivalWave');
    const row = { seed, big: state.settings.gameplay.lightSwarm === true, play: gun ? 'gun' : 'sweep',
      clock: wave._durationTicks, plannedLight: wave._light?.total ?? 0 };
    assert.equal(row.big, big);
    assert.equal(row.plannedLight, 0, 'R8 now admits a crowd, check both native and full mines');
    let center;
    while (state.run.phase === 'active' && pilot.alive && time() <= row.clock + 60) {
      // Leave the Jackals alone until their third mine is off the board.
      const hunting = result.sweeps.length < 3;
      const target = state.entityList.filter(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival'
        && (!hunting || e.data.lootTableId !== 'mine_layer_jackal')).sort((a, b) => range(a) - range(b))[0];
      if (time() % 6 === 0) {
        const nearby = tracker.sample();
        center = hunting && (gun || state.haul?.ships.length) ? interception(pilot, nearby, state.simTime) : null;
      }
      sweep({ target, fire: !!target, center });
      step();
      if (!clear && result.sweeps.length >= 3) break;
    }
    return { ...row, mines: tracker.seen(), ...finish() };
  } finally { h.close(); }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = new Set(process.argv.slice(2));
  const gun = args.has('--gun'), clear = args.has('--clear');
  // The temporary-flight save guard logs to info. Keep stdout machine-readable.
  const info = console.info;
  try {
    console.info = console.error;
    const result = await mineSweep({ big: args.has('--big'), gun, clear });
    console.log(JSON.stringify(result));
    assert.ok(result.shots > 0);
    assert.ok(gun ? result.firstWreck === null && !result.sweeps.length : result.sweeps.length >= 3);
    if (clear) assert.ok(result.alive && result.ledger != null, 'the pilot made it to the bell');
  } finally { console.info = info; }
}
