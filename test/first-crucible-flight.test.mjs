// Exercise the public Foundry setup with the worker schedule, full opening party and a stock Hornet.
// A supplied world pointer stands in for the projection checked by foundry-opening-camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../src/data/redBarrel.js';
import { PL66_DETONATED_EVENT } from '../src/systems/plants/pl66RedBarrels.js';

for (const big of [false, true]) test((big ? 'Big swarm' : 'Swarm') + ' can use the first Crucible from the starting seat', async t => {
  const { state, bus, pilot, aimAt, hold, up, send, step, close } = await openingFlight({ production: true, big });
  t.after(close);
  const pot = state.entityList.find(e => e.alive && e.data?.hazardTotemSpot === 'fire_wing_west');
  assert.ok(pot, 'west pot in the court');
  const initialGap = Math.hypot(pot.pos.x - pilot.pos.x, pot.pos.z - pilot.pos.z);
  assert.ok(initialGap > CRUCIBLE_RUPTURE.radius, 'a blind shot cannot detonate a pot under the pilot');
  const aim = () => aimAt(pot.pos);
  const bursts = [], cracks = [], hits = [];
  let shots = 0, intercepted = 0;
  bus.on(PL66_DETONATED_EVENT, e => { if (e.barrelId === pot.id) bursts.push(e); });
  bus.on('combat:damage', e => { if (e.targetId === pot.id && e.attackerId === pilot.id) hits.push(state.tick); });
  bus.on('audio:cue', e => { if (e.id === 'sfx_crucible_crack') cracks.push(state.tick); });
  bus.on('combat:fire', e => { if (e.ownerId === pilot.id) shots++; });
  bus.on('projectile:hit', e => {
    if (e.ownerId === pilot.id && String(e.targetId).startsWith('light:')) intercepted++;
  });
  const start = state.tick;
  hold('KeyF', pot.pos);
  step();
  up('KeyF');
  step();
  assert.equal(state.player.tether?.targetId, pot.id, 'the marked pot wins the catch');
  send({ type: 'mousedown', button: 0, cursorWorld: aim() });
  for (let i = 0; i < 300 && pot.alive; i++) {
    aim();
    step();
  }
  send({ type: 'mouseup', button: 0 });
  t.diagnostic(JSON.stringify({ ticks: state.tick - start, initialGap, shots, intercepted,
    hitTicks: hits, damage: firePotDamage(pot), crackTicks: cracks }));
  assert.ok(hits.length > 1, 'the pilot has a chance to stop firing after the crack');
  assert.equal(cracks.length, 1);
  assert.equal(bursts.length, 1);
  assert.equal(bursts[0].cause, 'shot');
  assert.ok(cracks[0] < hits.at(-1));
  assert.equal(bursts[0].blastRadius, CRUCIBLE_RUPTURE.radius);
});
