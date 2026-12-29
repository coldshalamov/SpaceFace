import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { ALL_KILL_MACHINE_BY_ID } from '../src/data/environmentalMachinery.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { bindPlants, FLIGHT_PLANT_STRIDE } from '../src/runtime/plantRuntime.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { environmentalMachinery } from '../src/systems/environmentalMachinery.js';
import { fields } from '../src/systems/fields.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { funnelReturn } from '../src/systems/plants/funnelReturn.js';
import { scanner } from '../src/systems/scanner.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';
import { passageJobWaypoint } from '../src/ui/passageJobGuidance.js';
import { resolveFlightGuidance } from '../src/ui/hud.js';
import { playerBearingLetter } from '../src/core/playerCompass.js';

const lip = ALL_KILL_MACHINE_BY_ID.proteus_funnel;
const { dir, perp, globalPos, sectorId } = lip;
const at = (along, across) => ({ x: globalPos.x + along * dir.x + across * perp.x,
  z: globalPos.z + along * dir.z + across * perp.z });
const project = v => [dir.x * v.x + dir.z * v.z, perp.x * v.x + perp.z * v.z];
function motion(e) {
  return [...project({ x: e.pos.x - globalPos.x, z: e.pos.z - globalPos.z }), ...project(e.vel)].map(Math.round);
}

async function prepare(t, start, stock = false, seed = 2121) {
  const plant = Object.create(funnelReturn);
  const play = [input, actions, ...(stock ? [flightV3] : []), terrainAnchors, environmentalMachinery, fields, physics, combat,
    tetherGameplay, masslineThrow, collisionConsequences, masslineImpacts, scanner, bindPlants([plant])];
  const sim = createSimulation({ seed, systems: [...play, world], updateOrder: play });
  const { state, registry, bus } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.simTime = start;
  state.run = { kind: 'adventure' };
  state.settings.gameplay.controlScheme = 'pilot';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = sectorId;
  state.world.sectors[sectorId] = SECTORS.find(s => s.id === sectorId);
  state.world.activeSector = { id: sectorId, ...registry.get('world')._emptySectorBag() };
  state.ui.corridorFirstDocked = true;
  const p = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: at(132, -122),
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = p.id;
  if (stock) {
    registry.get('world').enterSector(sectorId);
    Object.assign(p.pos, at(132, -122));
    p.rot = Math.atan2(perp.z, perp.x);
    bus.flush();
  }
  const notes = [], throws = [];
  bus.on('toast', e => notes.push(e.text));
  bus.on('massline:throw', e => throws.push(e));
  const send = e => registry.get('input').ingestLaneDomEvent(e);
  function tap(code, target = p) {
    const point = { ...target.pos, screenX: 900, screenY: 440, active: true };
    send({ type: 'pointermove', clientX: 900, clientY: 440 });
    send({ type: 'cursorProjection', ...target.pos, tetherPointer: point });
    sim.step();
    send(flightKeyDownDescriptor(state, { code }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code }));
    sim.step();
  }
  // The test steers only the Kestrel. The case moves solely by attachment,
  // release, accepted machine force and the return plate.
  function steer(goal, speed) {
    const dx = goal.x - p.pos.x, dz = goal.z - p.pos.z;
    const s = Math.min(2.5, speed / Math.max(1, Math.hypot(dx, dz)));
    const x = dx * s - p.vel.x, z = dz * s - p.vel.z;
    const f = p.mass * Math.min(0.32, 4 / Math.max(0.1, Math.hypot(x, z)));
    sim.helpers.combatPhysics.applyImpulse({ entityId: p.id, impulse: { x: x * f, z: z * f } });
    sim.step();
  }
  const box = () => state.entityList.find(e => e.alive && e.type === 'payload' && e.data?.runtimeOwner === plant.name);
  const mark = () => passageJobWaypoint(state, null);
  assert.ok(await registry.get('physics').prepareBackend(state, {}));
  sim.runTicks(14);
  return { sim, state, registry, p, tap, notes, throws, box, mark, steer, send };
}

async function cast(t, start, pace) {
  const { sim, state, registry, p, tap, notes, throws, box, mark, steer } = await prepare(t, start);
  assert.equal(box(), undefined);
  assert.ok(notes.some(m => m.includes('Funnel Lip · C pulse')), notes.join(' | '));
  tap('KeyC');
  const cargo = box();
  assert.ok(cargo, notes.join(' | '));
  assert.equal(cargo.data.physicalCustodyOnly, true);
  assert.equal(cargo.data.commodityId, undefined);
  assert.match(mark().reason, /F latch/);
  tap('KeyF', cargo);
  sim.runTicks(14);
  assert.equal(state.player.tether?.targetId, cargo.id);
  for (let i = 0; i < 120 && motion(cargo)[1] < -125; i++) steer(at(132, 110), pace);
  tap('KeyF', cargo);
  assert.equal(throws.at(-1)?.payloadId, cargo.id);
  const route = [motion(cargo)];
  const times = [state.simTime.toFixed(2)];
  const field = registry.get('fields');
  let peak = 0;
  const best = () => state.story.flags.proteus_funnel_return_speed;
  for (let i = 0; i < 205 && !best(); i++) {
    steer(at(36,-139), 75);
    const a = field.readAcceptedFieldAcceleration(cargo);
    if (a) peak = Math.max(peak, Math.hypot(a.ax, a.az));
    if (i % 25 === 0) { route.push(motion(cargo)); times.push(state.simTime.toFixed(2)); }
  }
  t.diagnostic(`release ${times[0]} s · peak force ${Math.round(peak)} m/s² · catch ${best() || 0} m/s`);
  if (start > 8) {
    assert.equal(peak, 0);
    assert.ok(!best());
    return;
  }
  assert.ok(best() > 150 && peak > 0);
  assert.ok(notes.some(m => m.includes('returns on calm')));
  for(let i = 0; i < 490; i++) {
    steer(at(30,-150), 25);
    if (i % 60 === 0) route.push(motion(cargo));
  }
  const [x, z, vx, vz] = motion(cargo);
  assert.ok(Math.hypot(x - 132, z + 204) < 15, JSON.stringify(route));
  assert.ok(Math.hypot(vx, vz) < 2);
}

test('a throw across the surge reaches gold and returns to the rack during calm', t => cast(t, 3.35, 90));
test('a slower late throw still reaches the receiver and comes back', t => cast(t, 4.25, 75));
test('the same throw across a calm funnel continues straight without credit', t => cast(t, 9, 90));

for (const seed of [4242,73311]) test('ordinary Proteus approach with C, F and W ' + seed, async t => {
  const { sim, state, p, tap, notes, box, mark, send } = await prepare(t, 3.3, true, seed);
  assert.equal(box(), undefined);
  tap('KeyC');
  const cargo = box();
  assert.ok(cargo, notes.join(' | '));
  assert.equal(resolveFlightGuidance(state).waypoint?.label, 'Bearer Sling');
  const manual = { kind: 'local', label: 'Keep this', pos: { ...p.pos } };
  assert.equal(passageJobWaypoint(state, manual), null);
  tap('KeyF', cargo);
  sim.runTicks(14);
  assert.equal(state.player.tether.targetId, cargo.id);
  assert.ok(mark().reason.includes(playerBearingLetter(perp.x, perp.z)));
  const trace = [motion(cargo), motion(p)];
  send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
  for (let i = 0; i < 140 && motion(cargo)[1] < -122; i++) sim.step();
  trace.push([state.simTime, mark()?.reason], motion(cargo), motion(p));
  tap('KeyF', cargo);
  send(flightKeyUpDescriptor({ code:'KeyW' }));
  for (let i = 0; i < 180 && !state.story.flags.proteus_funnel_return_speed; i++) {
    sim.step();
    if (i % 25 === 0) trace.push(motion(cargo));
  }
  assert.ok(state.story.flags.proteus_funnel_return_speed > 150, JSON.stringify(trace));
  assert.match(mark().reason, /returns on calm/);
  t.diagnostic(notes.at(-1));
  sim.bus.emit('sector:exit', { sectorId });
  assert.ok(!box());
  assert.equal(mark(), null);
});

test('only a live nearby scan starts a toss and shutting down the Lip retires the case', async t => {
  const { sim, state, registry, p, tap, box, mark } = await prepare(t, 1, true, 4242);
  sim.bus.emit('scan:pulse', { source: 'player-scanner', seq: 9876, scannerId: p.id,
    scannerGeneration: p.occupantGeneration, pos: { ...p.pos }, simTime: state.simTime });
  assert.equal(box(), undefined);
  tap('KeyC');
  const original = box();
  assert.ok(original);
  registry.get('scanner')._pulse(state, p, state.simTime);
  assert.equal(box().id, original.id);
  assert.equal(state.entityList.filter(e => e.alive && e.type === 'payload' && e.data?.runtimeOwner === 'funnelReturn').length, 1);
  tap('KeyF', original);
  assert.equal(state.player.tether.targetId, original.id);
  assert.ok(registry.get('environmentalMachinery').shutdownKillMachine(lip.id, 'player_shutdown'));
  sim.runTicks(FLIGHT_PLANT_STRIDE);
  assert.equal(mark(), null);
  assert.equal(box().id, original.id, 'a shutdown cannot delete a held load');
  tap('KeyF', original);
  sim.runTicks(FLIGHT_PLANT_STRIDE);
  assert.equal(box()?.id, undefined);
  registry.get('scanner')._pulse(state, p, state.simTime);
  assert.equal(box(), undefined);
  assert.ok(!state.story.flags.proteus_funnel_return_speed);
});
