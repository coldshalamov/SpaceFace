import assert from 'node:assert/strict';
import test from 'node:test';
import { haulKillTag } from '../src/combat/killCausality.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { resolveArenaFloorLaw } from '../src/systems/foundryHallRuntime.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { swarmRepairAmount, SWARM_REPAIR_INTERVAL_HURT } from '../src/systems/swarmSupply.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';

function inLane(sim) {
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 148, z: 0 });
  spec.rot = Math.PI;
  spec.data.ai.huntPlayer = true;
  Object.assign(spec.data, { runCohort: 'survival', runWave: sim.state.run.wave });
  return sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(sim.state)));
}

async function contact(t, { radius = 7, mass = 10, z = -119, speed = 120 } = {}) {
  const h = await openingFlight({ course: false });
  t.after(h.close);
  const { sim, state, bus } = h;
  const crate = sim.spawn({ type: 'payload', pos: { x: 148, z }, vel: { x: 0, z: speed },
    radius, mass, hull: 200, hullMax: 200, collides: true, data: { payloadType: 'freight' },
    physicsBody: { schemaVersion: 1, mass, radius, inertiaY: mass * radius ** 2 / 2,
      material: 'payload', dynamic: true, ccd: true, revision: 0 } });
  const wasp = inLane(sim);
  const kills = [], awards = [], cells = [], pickups = [];
  bus.on('entity:killed', e => { if (e.id === wasp.id) kills.push(e); });
  bus.on('run:awarded', e => { if (e.reason === 'kill') awards.push(e); });
  bus.on('entity:spawned', e => { if (e.entity?.data?.chargeCell) cells.push(e.entity); });
  bus.on('pickup:collected', e => { if (e.kind === 'charge_cell') pickups.push({ ...e }); });
  noteSwarmPilotAction(state);
  return { ...h, crate, wasp, kills, awards, cells, pickups };
}

for (const cut of [true, false]) test(`F ${cut ? 'cut' : 'held'} crate kill pays one cell that a Hornet can scoop off the deck`, async t => {
  const { state, pilot, crate, wasp, kills, awards, cells, pickups, tap, hold, step } = await contact(t);
  tap('KeyF', crate.pos); step();
  tap('BracketRight'); step();
  assert.equal(state.player.tether?.targetId, crate.id);
  for (let i = 0; i < 120 && crate.pos.z < -76; i++) step();
  if (cut) tap('KeyF', wasp.pos);
  for (let i = 0; i < 130 && wasp.alive; i++) step();
  assert.equal(kills.length, 1);
  assert.equal(kills[0].killerId, pilot.id);
  assert.equal(haulKillTag(kills[0]), cut ? 'haul_throw' : 'haul_ball');
  assert.equal(kills[0].presentation.surface, null, 'freight has no terrain or craft surface');
  assert.ok(awards[0]?.roomPay > 1);
  assert.equal(cells.length, 1);
  const cell = cells[0], law = resolveArenaFloorLaw(state);
  pilot.cap = 45;
  hold('KeyW');
  if (cut) hold('ShiftLeft');
  for (let i = 0; i < 155 && cell.alive; i++) step();
  assert.equal(pickups.length, 1);
  const receipt = pickups[0];
  assert.equal(receipt.pickupId, cell.id);
  assert.equal(receipt.collectorId, pilot.id);
  assert.ok(receipt.chargeRestored > 0 && receipt.chargeRestored <= cell.data.chargeCell.charge);
  assert.equal(pilot.cap, pilot.capMax);
  assert.ok(pilot.vel.x > (cut ? 200 : 100), 'scooped during an actual pass');
  assert.ok(receipt.pos.y >= law.floorTopY && receipt.pos.y <= law.floorTopY + cell.radius);
  assert.ok(pilot.pos.y - receipt.pos.y > pilot.radius + cell.radius, 'a deck cell is beyond spherical contact');
  assert.ok(Math.hypot(pilot.pos.x - receipt.pos.x, pilot.pos.z - receipt.pos.z) <= pilot.radius + cell.radius);
  assert.equal(cell.alive, false);
});

test('an unheld crate crossing the same line cannot mint a charge cell', async t => {
  // A taller crate makes real contact with the hovering Wasp even without the line lifting it.
  const { sim, bus, wasp, crate, step, kills, cells } = await contact(t, { radius: 16, mass: 55, z: -60, speed: 275 });
  let closing = 0;
  bus.on('physics:impact', e => {
    if ((e.aId === crate.id && e.bId === wasp.id) || (e.bId === crate.id && e.aId === wasp.id))
      closing = Math.max(closing, e.preSolveClosingSpeed);
  });
  for (let i = 0; i < 20; i++) step();
  assert.ok(closing > 200);
  // Uncaused contacts are normally harmless. Submit an uncredited fatality to the same death owner too.
  if (wasp.alive) sim.registry.get('combat').kill(wasp, null, { origin: { kind: 'collision', id: crate.id, tag: 'environment' } });
  assert.equal(kills.length, 1);
  assert.equal(kills[0].presentation.playerCaused, false);
  assert.equal(cells.length, 0);
});

test('the scoop reaches only the same deck footprint from the normal hover lane', async t => {
  const { sim, state, pilot, wasp, step, cells, pickups } = await contact(t);
  const owner = sim.registry.get('combat'), law = resolveArenaFloorLaw(state);
  owner.kill(wasp, pilot.id, { origin: { kind: 'massline_whip' } });
  for (let i = 0; i < 30; i++) step();
  const [cell] = cells;
  const deckY = cell.pos.y;
  assert.ok(deckY >= law.floorTopY && deckY <= law.floorTopY + cell.radius);
  const tryAt = (pilotY, cellY, offset = 0) => {
    Object.assign(pilot.pos, { x: cell.pos.x + offset, z: cell.pos.z, y: pilotY });
    cell.pos.y = cellY;
    owner._updateChargeCells(state);
  };
  tryAt(law.hoverY, deckY); // Already full.
  pilot.cap = 1;
  tryAt(law.hoverY, deckY, pilot.radius + cell.radius + 0.1);
  tryAt(law.hoverY, law.floorTopY - 1);
  tryAt(law.hoverY, law.floorTopY + cell.radius + 1);
  tryAt(law.hoverY, law.hoverY + 50);
  tryAt(law.hoverY + 10, deckY);
  assert.equal(pickups.length, 0);
  assert.equal(cell.alive, true);
  tryAt(law.hoverY, deckY);
  assert.equal(pickups.length, 1);
});

test('held primary tracks a Wasp through both hits and boost collects the earned repair once', async t => {
  const { sim, state, pilot, bus, send, aimAt, hold, step, close } = await openingFlight({ course: false });
  t.after(close);
  assert.equal(pilot.shieldMax, SHIP_BY_ID.get('ship_hornet').shield);
  assert.deepEqual(state.player.ownedShips[state.player.activeShipIndex].fittings.filter(Boolean), ['wpn_autocannon_s']);
  assert.equal(state.run.telemetry.newPilot, 1);
  const repairs = [], scoops = [], hits = [];
  bus.on('swarm:supplyDropped', e => repairs.push(e.id));
  bus.on('swarm:supplyCollected', e => scoops.push(e));
  bus.on('projectile:hit', e => { if (e.ownerId === pilot.id) hits.push(e.targetId); });
  const wounded = 45;
  pilot.hull = wounded;
  for (let i = 0; i < SWARM_REPAIR_INTERVAL_HURT; i++) {
    const wasp = inLane(sim);
    if (!i) send({ type: 'mousedown', button: 0, cursorWorld: aimAt(wasp.pos) });
    for (let tick = 0; wasp.alive && tick < 80; tick++) {
      aimAt(wasp.pos);
      step();
      assert.equal(state.input.aimIntentActive, true, 'the held trigger keeps socket convergence');
    }
    assert.equal(wasp.alive, false);
    if (!i) assert.deepEqual(hits, [wasp.id, wasp.id]);
    assert.equal(repairs.length, i + 1 === SWARM_REPAIR_INTERVAL_HURT ? 1 : 0);
  }
  send({ type: 'mouseup', button: 0 });
  assert.equal(pilot.hull, wounded, 'the drop itself is no heal');
  hold('KeyW'); hold('ShiftLeft');
  for (let tick = 0; tick < 100 && !scoops.length; tick++) step();
  assert.ok(pilot.vel.x > 200);
  assert.deepEqual(scoops.map(e => e.id), repairs);
  assert.equal(pilot.hull, wounded + swarmRepairAmount(pilot.hullMax, state.run));
});
