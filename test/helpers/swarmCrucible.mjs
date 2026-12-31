// One stock Hornet, the production Foundry party and ordinary controls.
// Run with node --import ./scripts/test-kit/register.mjs test/helpers/swarmCrucible.mjs
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../../src/data/redBarrel.js';
import { PL66_DETONATED_EVENT } from '../../src/systems/plants/pl66RedBarrels.js';
import { openingFlight } from './swarmOpeningFlight.mjs';

const rush = { prime: true, drive: 27, turn: 'KeyD', boost: true, cut: 112 };
const plays = {
  shoot: { gun: true },
  crack: { prime: true, drive: 27, turn: 'KeyD', cut: 112 },
  rush,
  short: { ...rush, reel: true },
  miss: { drive: 0, turn: 'KeyD', cut: 82 },
  crate: { crate: true, drive: 0, turn: 'KeyA', cut: 80 },
  tow: { drive: 0, ticks: 335 },
  throw: { drive: 0, cut: 162, ticks: 313 },
  big: { drive: 0, cut: 162, ticks: 313, big: true },
};

export async function flyCrucible(play) {
  const script = plays[play];
  assert.ok(script, play);
  const flight = await openingFlight({ production: true, big: !!script.big });
  try { return perform(flight, play, script); }
  finally { flight.close(); }
}

function perform({ state, bus, pilot, aimAt, hold, tap, up, send, step }, play, script) {
  const target = state.entityList.find(e => e.alive && (script.crate
    ? e.data?.propRole === 'spill_crate' : e.data?.hazardTotemSpot === 'fire_wing_west'));
  assert.ok(target, play);
  const throws = [], cues = [], trails = [];
  const stats = { play, big: !!script.big, cracks: 0, paid: 0, hurt: 0, burnHits: 0, lightBurnKills: 0 };
  bus.on('massline:throw', e => throws.push(e));
  bus.on('tether:cut', e => {
    if (e.targetId !== target.id) return;
    stats.cut = state.tick;
    stats.speed = Math.hypot(target.vel.x, target.vel.z);
    stats.angle = Math.atan2(target.vel.z, target.vel.x);
  });
  bus.on('audio:cue', e => {
    if (e.id === 'massline.throw') cues.push(e);
    if (e.id === 'sfx_crucible_crack') stats.cracks++;
  });
  bus.on('presentation:vfxCue', e => { if (e.id === 'massline.throw') trails.push(e); });
  bus.on('hazard:fireWake', e => {
    if (e.entityId === target.id && e.points.length) stats.lastWake = e.points.at(-1).tick;
  });
  bus.on('combat:damage', e => {
    if (e.targetId === pilot.id) stats.hurt += (e.hullDamage || 0) + (e.shieldDamage || 0);
    else if (e.attackerId === pilot.id && e.origin?.kind === 'status' && e.hullDamage > 0) {
      stats.firstBurn ??= state.tick;
      stats.burnHits++;
    }
  });
  bus.on('light:killed', e => {
    // A light batch has one payment receipt for all credited deaths.
    if (e.count > 1) stats.paid += e.count - 1;
    for (const row of e.rows) if (row.credited && row.cause === 'fire') {
      stats.firstBurn ??= state.tick;
      stats.lightBurnKills++;
    }
  });
  bus.on(PL66_DETONATED_EVENT, e => {
    if (e.barrelId !== target.id) return;
    stats.burst = { tick: state.tick, cause: e.cause, gap: Math.hypot(e.pos.x - pilot.pos.x, e.pos.z - pilot.pos.z) };
  });
  bus.on('run:awarded', e => { if (e.reason === 'kill') stats.paid++; });
  for (let i = 0; i < (script.ticks || 220) && state.run.phase === 'active'; i++) {
    if (!script.gun) {
      if (i === 0) hold('KeyF', target.pos);
      if (i === 1) {
        up('KeyF');
        assert.equal(state.player.tether?.targetId, target.id);
      }
    }
    if (script.gun && target.alive) {
      const point = aimAt(target.pos);
      if (!i) send({ type: 'mousedown', button: 0, cursorWorld: point });
    }
    if (script.prime && (i === 2 || i === 6)) {
      send({ type: i === 2 ? 'mousedown' : 'mouseup', button: 0, cursorWorld: aimAt(target.pos) });
    }
    if (i === script.drive) {
      if (script.prime) {
        assert.equal(stats.cracks, 1);
        assert.ok(firePotDamage(target) >= CRUCIBLE_RUPTURE.primeDamage);
        assert.ok(firePotDamage(target) < CRUCIBLE_RUPTURE.burstDamage);
      }
      hold('KeyW');
      if (script.turn) hold(script.turn);
      if (script.boost) hold('ShiftLeft');
      if (script.reel) hold('BracketLeft');
    }
    if (i === script.cut && target.alive) tap('KeyF', target.pos);
    step();
    if (script.gun && stats.burst?.tick === state.tick) send({ type: 'mouseup', button: 0 });
    if (stats.burst && state.tick - stats.burst.tick > 6) break;
    if (script.crate && stats.cut) break;
  }
  assert.deepEqual([throws.length, cues.length, trails.length], stats.cut ? [1, 1, 1] : [0, 0, 0]);
  if (stats.cut) {
    const [fling] = throws;
    assert.equal(fling.payloadId, target.id);
    assert.equal(fling.physicsEarned, true);
    assert.deepEqual(fling.impulses, []);
    assert.equal(fling.exitSpeed, stats.speed);
    assert.equal(trails[0].direction, stats.angle);
    if (stats.burst) stats.freeTicks = stats.burst.tick - stats.cut;
  }
  stats.intact = !!target.alive;
  stats.pilotSpeed = Math.hypot(pilot.vel.x, pilot.vel.z);
  return stats;
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const play of Object.keys(plays)) console.log(JSON.stringify(await flyCrucible(play)));
}
