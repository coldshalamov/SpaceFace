import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { distXZ } from '../src/core/math.js';
import { PASSAGE_BY_SECTOR, passagePoint } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { bindPlants, loadPlants } from '../src/runtime/plantRuntime.js';
import { passageWork } from '../src/systems/plants/passageWork.js';
import { actions } from '../src/systems/actions.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { factions } from '../src/systems/factions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { scanner } from '../src/systems/scanner.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { isAttachable } from '../src/systems/tetherAcquisition.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';
import { flightDestinationSurface, objectiveMarkerStep, resolveFlightGuidance } from '../src/ui/hud.js';
import { resolveMinimapObjective } from '../src/ui/chart/chartMinimap.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

const SHOAL = 'sector_nereid_shoal', CUT = 'sector_hyperion_cut', EXPANSE = 'sector_charon_expanse';

// Fixed-step, real scanner and Rope, including the native shape of every beam.
// The test pilot gets steering impulses. The loose piece gets none from the test.
async function room(t, id, bindings = {}, spare = false) {
  const work = Object.create(passageWork);
  const plants = bindPlants([work]);
  const flight = [input, actions, ...(spare ? [flightV3] : []), physics, combat, tetherGameplay, masslineThrow, collisionConsequences,
    masslineImpacts, scanner, plants];
  const sim = createSimulation({ seed: 4242, systems: [...flight, world, factions], updateOrder: flight });
  const { state, bus, registry } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  const site = PASSAGE_BY_SECTOR[id], vault = VAULT_BY_SECTOR[id];
  const pos = (x, z, base = site) => sectorLocalToGlobalForSector(passagePoint(base, x, z), id);
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.ui.corridorFirstDocked = true;
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.controls.bindings = bindings;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = id;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const ship = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: pos(0, -260),
    rot: spare ? site.rot - Math.PI / 2 : 0,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = ship.id;
  materializePassage(owner, SECTORS.find(s => s.id === id), active);
  bus.flush();
  let load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  if (spare) {
    // A later visit, with the one-off no longer available. A nearby loose
    // hulk can do the work. The pilot faces the pump with the hulk astern.
    sim.helpers.removeEntity(load.id);
    load = sim.spawn({ type: 'wreck', pos: pos(0, -178), vel: { x: 0, z: 0 },
      mass: 32, radius: 10, hull: 200, hullMax: 200, physicsBody: { shape: 'capsule', mass: 32 },
      data: { persistenceOwner: 'aftermathWrecks' } });
  }
  const ring = () => state.entityList.find(e => e.alive && e.data?.passageShift);
  const messages = [], rep = [], logs = [], flings = [];
  bus.on('toast', e => messages.push(e.text));
  bus.on('faction:repDelta', e => rep.push(e));
  bus.on('comms:log', e => logs.push(e));
  bus.on('massline:throw', e => flings.push(e));
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  function tap(code) {
    const point = { ...load.pos, active: true, screenX: 960, screenY: 320 };
    send({ type: 'pointermove', clientX: 960, clientY: 320 });
    send({ type: 'cursorProjection', ...load.pos, tetherPointer: point });
    sim.step();
    send(flightKeyDownDescriptor(state, { code }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code }));
    sim.step();
  }
  const pulse = () => tap(bindings.scanPulse?.[0] || 'KeyC');
  const rope = () => tap(bindings.tether?.[0] || 'KeyF');
  function local(body) {
    const center = pos(0, 0), x = body.pos.x - center.x, z = body.pos.z - center.z;
    return [x * site.cos + z * site.sin, z * site.cos - x * site.sin,
      Math.hypot(body.vel?.x || 0, body.vel?.z || 0)].map(n => Math.round(n));
  }
  function status() {
    return JSON.stringify({ ship: local(ship), load: local(load), ring: ring() && local(ring()),
      held: state.player.tether?.active, now: Math.round(state.simTime), msg: messages.at(-1)?.slice(-42) });
  }
  function steer(destination, speed = 92) {
    const dx = destination.x - ship.pos.x, dz = destination.z - ship.pos.z;
    const gain = Math.min(2.6, speed / Math.max(1, Math.hypot(dx, dz)));
    const x = dx * gain - ship.vel.x, z = dz * gain - ship.vel.z;
    const correction = ship.mass * Math.min(0.32, 3.8 / Math.max(0.01, Math.hypot(x, z)));
    sim.helpers.combatPhysics.applyImpulse({ entityId: ship.id, impulse: { x: x * correction, z: z * correction } });
    sim.step();
  }
  function go(destination, radius = 10, speed = 92) {
    for (let i = 0; i < 1300 && distXZ(ship.pos, destination) > radius; i++) steer(destination, speed);
    assert.ok(distXZ(ship.pos, destination) <= radius, 'go ' + local({ pos: destination }) + ' ' + status());
  }
  sim.runTicks(15);
  assert.equal(ring(), undefined);
  assert.ok(messages.at(-1)?.includes('pulse ' + (bindings.scanPulse?.[0]?.slice(3) || 'C') + ' here'));
  return { sim, state, ship, site, load, ring, messages, rep, logs, flings, pulse, rope, pos, vault, go, steer, status, send };
}

test('only the Adventure door registers the three jobs, once even in a combined simulation', async () => {
  for (const [door, count] of [['flight', 1], ['swarm', 0], [null, 1]]) {
    const { children } = await loadPlants(door);
    assert.equal(children.filter(c => c === passageWork).length, count);
  }
});

test('Nereid crosses the vault at deck height, then pursues a live echo and returns to the Quay', async t => {
  const { sim, state, ship, site, ring, rep, logs, pulse, pos, vault, go, steer, status } = await room(t, SHOAL);
  const original = state.nav.waypoint = { kind: 'zone', label: site.name, pos: pos(0, -260) };
  pulse();
  assert.ok(ring(), status());
  assert.equal(isAttachable(ring(), ship.id, state), false, 'the gold light cannot steal a latch');
  const view = resolveFlightGuidance(state);
  assert.equal(view.goal.pos.x, ring().pos.x);
  assert.equal(view.waypoint.presentationEntityId, ring().id);
  assert.equal(view.waypoint.targetEntityId, undefined);
  assert.equal(objectiveMarkerStep(state, view.waypoint.label), 'Night Dispatch');
  assert.equal(resolveMinimapObjective(state, null, view).waypointPos.x, ring().pos.x);
  assert.match(flightDestinationSurface(state, view.command).line, /C pulse inside gold/);
  const first = { ...ring().pos };
  sim.runTicks(483);
  pulse();
  assert.deepEqual({ ...ring().pos }, first, 'even another scan from the starting point cannot supply a second bearing');
  for (const [x, z] of [[0,-260],[-88,-118],[-105,-70],[-48,-28],[15,23],[90,34],[107,86],[98,124]]) {
    go(pos(x, z, vault));
  }
  assert.ok(distXZ(ship.pos, ring().pos) < 84, status());
  pulse();
  const echo = { ...ring().pos };
  assert.ok(distXZ(echo, first) > 200, status());
  assert.equal(resolveFlightGuidance(state).goal.pos.x, echo.x);
  go(pos(59, 261, vault));
  for (let i = 0; i < 620; i++) steer(ring().pos);
  assert.ok(distXZ(echo, ring().pos) > 100, status());
  assert.ok(distXZ(ship.pos, ring().pos) < 84, status());
  pulse();
  assert.equal(ring(), undefined, status());
  assert.equal(state.nav.waypoint, original);
  assert.equal(resolveFlightGuidance(state).waypoint, original);
  assert.equal(rep.length, 1);
  assert.equal(logs.length, 1);
  assert.ok(state.factions.faction_free.rep > 0);
  const firstTime = state.story.flags.passage_nereid_shoal_shift_best_ms;
  assert.ok(firstTime > 16000);
  go(pos(30, 340));
  go(pos(0, 241));
  for (const [x, z] of [[75,202],[141,143],[152,-48],[0,-105],[0,-260]]) go(pos(x, z));
  // Start from the other entrance on the return flight, using the Quay's
  // upper path. Another completed case may beat the time, never farm standing.
  go(pos(0, -260, vault));
  pulse();
  assert.ok(distXZ(ring().pos, pos(0, 235)) < 1, status());
  go(pos(0, -260));
  for (const [x, z] of [...site.flank, [0, 241]]) go(pos(x, z));
  pulse();
  go(pos(-26, 325));
  for (let i = 0; i < 620; i++) steer(ring().pos);
  pulse();
  assert.equal(ring(), undefined, status());
  assert.equal(rep.length, 1);
  assert.equal(logs.length, 1);
  assert.ok(state.story.flags.passage_nereid_shoal_shift_best_ms <= firstTime);
});

test('Hyperion requires an actual free-flight impact run by the flung bucket', async t => {
  const { sim, state, load, ring, rep, flings, messages, pulse, rope, pos, go, steer, status } =
    await room(t, CUT, { scanPulse: ['KeyJ'], tether: ['KeyK'] });
  pulse();
  assert.ok(ring(), status());
  const goal = { ...ring().pos };
  sim.runTicks(15);
  const pickup = resolveFlightGuidance(state);
  assert.equal(pickup.waypoint.presentationEntityId, load.id, status());
  assert.match(pickup.waypoint.reason, /K latch Auger bucket/);
  for (const [x, z] of [[117,-98],[162,-28],[162,143],[104,211],[-74,171],[-102,120]]) go(pos(x, z));
  rope();
  assert.equal(state.player.tether?.targetId, load.id, status());
  go(pos(-114, 200), 15, 55);
  assert.equal(resolveFlightGuidance(state).waypoint.presentationEntityId, ring().id);
  go(pos(-328, 219), 15, 65);
  assert.ok(messages.some(m => m.includes('K latch the Auger bucket')), status());
  assert.ok(messages.some(m => m.includes('K release toward gold')), status());
  const aim = pos(-365, -153);
  for (let i = 0; i < 420 && distXZ(load.pos, ring().pos) > 176; i++) steer(aim, 76);
  assert.equal(rep.length, 0);
  assert.ok(distXZ(load.pos, goal) > 100);
  rope();
  assert.equal(flings.at(-1)?.payloadId, load.id, status());
  for (let i = 0; i < 250 && !rep.length; i++) steer(aim, 60);
  assert.equal(rep.length, 1, status());
  assert.equal(ring(), undefined);
  assert.equal(load.alive, true);
  assert.equal(load.data.salvagePool.cmdty_ore_titanium, 2);
  assert.ok(state.factions.faction_dmc.rep > 0);
  go(pos(-250,-260));
  go(pos(0,-260));
  assert.ok(distXZ(load.pos, goal) <= 84, status());
  assert.ok(Math.hypot(load.vel.x, load.vel.z) < 2, status());
  pulse();
  assert.ok(ring(), status());
  sim.bus.emit('massline:throw', flings[0]);
  sim.runTicks(24);
  assert.equal(rep.length, 1);
  assert.ok(ring(), status());
});

test('Charon weighs the load at the intake, holds for two seconds and leaves the arm recoverable', async t => {
  const { sim, state, load, ring, rep, pulse, rope, pos, go, steer, status } = await room(t, EXPANSE);
  pulse();
  assert.ok(ring(), status());
  const goal = { ...ring().pos };
  let pressureAt;
  sim.bus.on('toast', e => { if (e.text?.includes('Pressure rising')) pressureAt = state.simTime; });
  go(pos(32, -104));
  rope();
  assert.equal(state.player.tether?.targetId, load.id, status());
  go(pos(-12, -230), 16, 34);
  go(pos(-42, -448), 15, 28);
  assert.equal(rep.length, 0);
  for (let i = 0; i < 700 && !rep.length; i++) steer(pos(-36, -448), 6);
  assert.equal(rep.length, 1, status());
  assert.ok(state.simTime - pressureAt >= 2);
  assert.equal(ring(), undefined);
  assert.ok(distXZ(load.pos, goal) <= 84);
  assert.ok(Math.hypot(load.vel.x, load.vel.z) <= 8);
  assert.equal(load.data.salvagePool.cmdty_ore_copper, 4);
  go(pos(0,-260), 16, 37);
  pulse();
  assert.ok(ring(), status());
});

test('a borrowed pulse, autopilot approach and mission-pinned arm cannot advance a shift', async t => {
  const { sim, state, ship, load, ring, pulse, rope, go, pos, messages, status } = await room(t, EXPANSE);
  sim.bus.emit('scan:pulse', { source: 'player-scanner', scannerId: ship.id, scannerGeneration: ship.occupantGeneration,
    seq: 1, simTime: state.simTime, pos: { ...ship.pos } });
  assert.equal(ring(), undefined);
  state.nav.autopilot.active = true;
  pulse();
  assert.equal(ring(), undefined);
  state.nav.autopilot.active = false;
  sim.runTicks(500);
  load.data.missionPinned = true;
  pulse();
  assert.ok(ring(), status());
  go(pos(32, -104));
  rope();
  sim.runTicks(20);
  assert.ok(messages.some(m => m.includes('bring a loose 15–94 t wreck')));
  assert.ok(!messages.some(m => /irrigation arm|tow into gold/.test(m)));
  sim.bus.emit('sector:exit', { sectorId: EXPANSE });
  assert.equal(ring(), undefined);
  assert.equal(state.story.flags?.passage_charon_expanse_shift_best_ms, undefined);
});

test('Charon after salvage, using only the stock C, F, W and X controls with a loose hulk', async t => {
  const { sim, state, ship, load, ring, rep, pulse, rope, messages, send, status } = await room(t, EXPANSE, {}, true);
  pulse();
  sim.runTicks(15);
  assert.ok(messages.some(m => m.includes('bring a loose 15–94 t wreck')), status());
  const goal = { ...ring().pos };
  rope();
  sim.runTicks(18);
  assert.equal(state.player.tether?.targetId, load.id, status());
  assert.ok(messages.some(m => m.includes('X brake')), status());
  const key = (code, held) => send(held ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  let throttle = false;
  for (let i = 0; i < 1200 && distXZ(ship.pos, goal) > 54; i++) {
    const forward = Math.hypot(ship.vel.x, ship.vel.z) < 27;
    if (forward !== throttle) { throttle = forward; key('KeyW', forward); }
    sim.step();
  }
  key('KeyW', false);
  key('KeyX', true);
  sim.runTicks(240);
  key('KeyX', false);
  assert.equal(rep.length, 1, status());
  assert.ok(load.alive && distXZ(load.pos, goal) < 84);
  assert.equal(state.player.tether.targetId, load.id);
});
