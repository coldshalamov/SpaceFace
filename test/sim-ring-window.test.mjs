// The ring of full-price bodies follows the player's window, and a ship with a job may rest beyond it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { takeDirectRuntime } from '../src/testing/bots/harness.js';
import { SIM_WINDOW_WIDEST, noteSimWindow, simWindowOf, simWindowStep } from '../src/world/simWindow.js';
import { serializeMeta, restoreMeta } from '../src/save/sections/meta.js';
import { coastingStats } from '../src/world/coasting.js';
import { isCoasting } from '../src/world/activityAdmission.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { askForNativePose, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';

const DT = 1 / 60;

test('a window rounds up to the next named shape', () => {
  assert.equal(simWindowStep(1920, 1080), 0);
  assert.equal(simWindowStep(1080, 1920), 0);
  assert.equal(simWindowStep(1920, 970), 1);
  assert.equal(simWindowStep(3440, 1440), 1);
  assert.equal(simWindowStep(5120, 1440), 2);
  assert.equal(simWindowStep(5760, 1080), SIM_WINDOW_WIDEST);
  assert.equal(simWindowStep(9000, 1000), SIM_WINDOW_WIDEST);
  assert.equal(simWindowStep(0, 0), null);
});

test('the step stays with the run, only grows, and survives a save', () => {
  const state = { meta: { seed: 1 } };
  assert.equal(simWindowOf(state), null, 'no window named');
  noteSimWindow(state, 0, 0);
  assert.equal('simWindow' in serializeMeta({ state }), false, 'and leaves the save as it was');
  noteSimWindow(state, 1920, 1080);
  noteSimWindow(state, 5120, 1440);
  noteSimWindow(state, 1280, 720);
  assert.equal(simWindowOf(state), 2);
  const loaded = { state: { meta: { seed: 1 } } };
  restoreMeta(loaded, serializeMeta({ state }));
  assert.equal(simWindowOf(loaded.state), 2);
  restoreMeta(loaded, { seed: 1, simWindow: 99 });
  assert.equal(simWindowOf(loaded.state), null);
});

test('a flight in an ordinary window rests what is out of reach and keeps every throw solid', async (t) => {
  const host = await createSimTestHost({ seed: 73311, initExtra: { viewport: { w: 1920, h: 1080 } } });
  t.after(() => host.dispose());
  await host.send(2);
  const { state } = host;
  assert.equal(simWindowOf(state), 0);
  await host.send(1, { kind: 'viewport', w: 3440, h: 1440 });
  await host.send(1, { kind: 'viewport', w: 1920, h: 1080 });
  assert.equal(simWindowOf(state), 1, 'widened in play, and not narrowed again');

  const rt = takeDirectRuntime(host.lane);
  const step = n => { for (let i = 0; i < n; i++) rt.step(DT); };
  step(120);
  const player = state.entities.get(state.playerId);
  const away = e => Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
  const resting = state.entityList.filter(isCoasting);
  assert.ok(resting.length >= 8 && resting.length === coastingStats(state).coasting);
  for (const e of resting) assert.ok(away(e) > coastingStats(state).reach, `${e.type} ${e.id} rests inside the ring`);
  const worker = resting.find(e => e.data?.jobId && state.npcJobs.byId[e.data.jobId]);
  assert.ok(worker, 'a ship with a job may rest');
  assert.equal(worker.activity.pinnedExact, true, 'and is still held in the world');

  // The pilot turns on it.
  player.data.combat.targetId = worker.id;
  step(2);
  assert.equal(isCoasting(worker), false);
  player.data.combat.targetId = null;
  step(200);
  assert.equal(isCoasting(worker), false, 'and it stays exact after he looks away');

  host.registry.get('world').relocatePlayerInSector({ x: 9000, z: -9000 }, { reason: 'test' });
  step(60);
  const { x, z } = state.entities.get(state.playerId).pos;
  const crate = dx => rt.spawn({ type: 'payload', team: 0, radius: 8, mass: 40, hull: 900, hullMax: 900, collides: true,
    pos: { x: x + dx, z }, vel: { x: 0, z: 0 }, rot: 0, data: { tetherable: true, durable: true }, physicsBody: { mass: 40, radius: 8, dynamic: true } });
  const load = crate(60), mark = crate(2060);
  step(2);
  stampPlayerThrow(state, load);
  queuePhysicsImpulse(load, { x: 40 * 300, y: 0, z: 0 });
  for (let i = 0; i < 480 && !(mark.vel.x > 5); i++) step(1);
  assert.ok(mark.vel.x > 5, 'a throw still lands 2,000 units out');

  const miss = crate(-60);
  step(2);
  stampPlayerThrow(state, miss);
  queuePhysicsImpulse(miss, { x: -40 * 300, y: 0, z: 0 });
  step(400);
  assert.ok(away(miss) > 1800);
  assert.equal(miss._physicsPartition, 2);
  miss.data.thrownByPlayerUntil = state.simTime - 61;
  for (let i = 0; i < 40 && miss._physicsPartition === 2; i++) step(10);
  assert.notEqual(miss._physicsPartition, 2, 'one that hit nothing lets go a minute later');
});

test('a resting body answers a push, and a job that asks where a ship is gets the solver back', async (t) => {
  const host = await createSimTestHost({ seed: 90210, initExtra: { viewport: { w: 1920, h: 1080 } } });
  t.after(() => host.dispose());
  await host.send(150);
  const { state } = host;
  const rock = state.entityList.find(e => e.type === 'asteroid' && isCoasting(e));
  const ship = state.entityList.find(e => e.type === 'ship' && isCoasting(e));
  assert.ok(rock && ship);
  const before = rock.vel.x;
  for (let i = 0; i < 20; i++) {
    queuePhysicsImpulse(rock, { x: (rock.physicsBody?.mass || rock.mass) * 0.5, y: 0, z: 0 }, { kind: 'test_wind' });
    await host.send(1);
  }
  assert.ok(rock.vel.x - before > 5, `the rock moved by ${rock.vel.x - before}`);
  const port = host.runtime.getHelpers().combatPhysics;
  const speed = ship.vel.x;
  assert.equal(port.applyImpulse({ entityId: ship.id, impulse: { x: ship.physicsBody.mass * 40, y: 0, z: 0 } }), true, 'a hit is taken');
  await host.send(3);
  assert.ok(ship.vel.x - speed > 20, `the hit moved it by ${ship.vel.x - speed}`);
  await host.send(420);
  assert.ok(isCoasting(ship), 'and it goes back to rest');
  askForNativePose(ship, state.simTime);
  await host.send(3);
  assert.equal(isCoasting(ship), false);
  assert.ok(host.registry.get('physics')._sg02.records.get(ship.id)?.body, 'its body is there to read');

  const [a, b] = state.entityList.filter(e => e.type === 'asteroid' && isCoasting(e));
  const line = () => port.createAttachment({ attachmentId: 'ring-line', defId: 'tether_standard', ownerId: a.id, targetId: b.id,
    sourceWorld: { ...a.pos }, targetWorld: { ...b.pos }, tick: state.tick });
  assert.equal(line(), false);
  await host.send(3);
  assert.ok(line(), 'a line between two resting bodies holds on the next try');

  const rider = state.entityList.find(e => e.type === 'ship' && isCoasting(e) && Math.hypot(e.vel.x, e.vel.z) > 5);
  assert.ok(rider);
  const pace = Math.hypot(rider.vel.x, rider.vel.z), axis = { x: rider.vel.x / pace, z: rider.vel.z / pace };
  const ring = { globalPos: { ...rider.pos }, axis, throwPerp: { x: -axis.z, z: axis.x }, length: 400, radius: 200 };
  assert.equal(host.registry.get('travelLanes')._boostSlingBody(rider, 0.5, pace + 100, ring), true);
  await host.send(3);
  const ridden = Math.hypot(rider.vel.x, rider.vel.z);
  assert.ok(ridden > pace + 20, `a resting ship rides the sling: ${pace} to ${ridden}`);
});

test('the game\'s own step names the window', async (t) => {
  const live = await createSimTestHost({ seed: 90210, initExtra: { viewport: { w: 1920, h: 1080 }, combatDrawTransport: true },
    hostOptions: { onFlightCommit: () => true, poseTableOwnsTransforms: () => true } });
  t.after(() => live.dispose());
  assert.ok(live.host.liveStep);
  await live.send(150);
  assert.equal(simWindowOf(live.state), 0);
  assert.ok(coastingStats(live.state).coasting > 0);
});

test('a flight that names no window rests nothing', async (t) => {
  const bare = await createSimTestHost({ seed: 90210 });
  t.after(() => bare.dispose());
  await bare.send(150);
  assert.equal('simWindow' in bare.state.meta, false);
  assert.equal(bare.state.entityList.some(isCoasting), false);
});
