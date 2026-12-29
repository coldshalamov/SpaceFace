import test from 'node:test';
import assert from 'node:assert/strict';
import { pitchedVolleyLineOfSight, witnessLineOfSight } from '../src/combat/lineOfSight.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { WEAPON_BY_ID, npcWeaponDef } from '../src/data/weapons.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { missions } from '../src/systems/missions.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { weapons } from '../src/systems/weapons.js';
import { world } from '../src/systems/world.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';
import { helios } from './helpers/adventureMarks.mjs';

async function accept(t, x, z, { seed = 543, heading = 0, fly = true, y = 0, shooterY = 0 } = {}) {
  const helm = [input, actions, flightV3, physics, combat, tetherGameplay, masslineThrow, weapons];
  const sim = createSimulation({ seed, systems: [...helm, missions, world],
    updateOrder: fly ? helm : helm.filter(s => s !== flightV3 && s !== weapons) });
  const { state, registry, bus } = sim;
  t.after(() => { registry.get('physics')._disableSg02DynamicAuthority(); sim.dispose(); });
  const dock = helios(), sector = SECTORS.find(row => row.id === dock.sectorId);
  state.mode = 'flight';
  state.world.currentSectorId = sector.id;
  state.story.beatIndex = 1;
  Object.assign(state.settings.gameplay, { steeringView: 'overhead', controlScheme: 'pilot',
    steeringViewChosen: true, physicsBackend: 'rapier-dynamic' });
  const starter = NEW_GAME_STARTERS.find(row => row.id === 'starter_hitch');
  const fittings = fittingsFromDefaultModules(starter.shipId, starter.fittedModules);
  const pilot = sim.spawn(makeShipEntitySpec(starter.shipId, { team: 0, isPlayer: true,
    factionId: 'faction_free', player: state.player, fittings, rot: heading,
    pos: { x: -1760 + x, z: -1260 + z } }));
  state.playerId = pilot.id;
  Object.assign(state.player, { credits: 5000, activeShipIndex: 0, ownedShips: [{ defId: starter.shipId, fittings }] });
  sim.spawn({ type: 'station', pos: { ...dock.pos }, radius: 80, hull: 1000, data: { stationId: dock.id } });
  const field = registry.get('world'), owner = registry.get('missions');
  const active = state.world.activeSector = field._emptySectorBag();
  const pois = sector.pois.filter(row => row.id === 'poi_helios_yard' || row.id === 'poi_helios_whistle');
  field._spawnPOIs({ ...sector, pois }, active, {}, () => .5);
  bus.flush();
  const hulk = state.entityList.find(e => e.data?.poiId === 'poi_helios_yard');
  assert.equal(hulk.data.collisionProxy, 'skin:place_dead_hulk');
  assert.equal(hulk.collides, true);
  state.missions.starterJobStep = { starter_hitch: 3 };
  const card = owner.ensureBoard(dock.id).slots.find(o => o.params?.starterJobId === 'starter_hitch' && o.params.starterStep === 4);
  assert.equal(card.params.variant, 'open_pull');
  assert.match(card.brief, /Wren.*Tern.*Helios.*reel/);
  assert.equal(owner.acceptMission(card.id), true);
  bus.flush();
  const mission = state.missions.active.find(m => m.params?.starterJobId === 'starter_hitch');
  const cast = mission.targetEntityIds.map(id => state.entities.get(id));
  assert.equal(cast.length, 4);
  assert.deepEqual(cast.map(e => e.data.missionTargetSlot), [0, 1, 2, 3]);
  assert.deepEqual(cast.slice(0, 2).map(e => e.data.name), ['Wren · life pod', 'Tern · life pod']);
  assert.ok(cast.slice(0, 2).every(e => e.mass === 10 && e.data.packagedPropFile === 'places/place_47a_rescue_capsule.glb'));
  if (!fly) {
    pilot.pos.y = y;
    pilot._chaseFlight = y !== 0;
    for (const guard of cast.slice(2)) {
      guard.rot = Math.atan2(pilot.pos.z - guard.pos.z, pilot.pos.x - guard.pos.x);
      guard.pos.y = shooterY;
      guard._chaseFlight = shooterY !== 0;
    }
  }
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const send = d => registry.get('input').ingestLaneDomEvent(d);
  let cursor;
  function aim(target) {
    cursor = { ...target.pos, active: true, screenX: 645, screenY: 605 };
    send({ type: 'pointermove', clientX: 645, clientY: 605, overFlightCanvas: true });
    send({ type: 'cursorProjection', ...target.pos, tetherPointer: cursor });
  }
  function key(code, down = true) {
    send(down ? flightKeyDownDescriptor(state, { code }, () => cursor) : flightKeyUpDescriptor({ code }));
  }
  function grab(pod) {
    aim(pod);
    sim.step();
    key('KeyF');
    sim.step();
    key('KeyF', false);
    sim.step();
    assert.equal(state.player.tether.targetId, pod.id);
    assert.equal(owner._missionWaypoint(mission).stationId, dock.id);
  }
  return { sim, state, pilot, hulk, owner, mission, cast, aim, key, grab, send };
}

// Both real Wasp firing positions are occluded on the far side of the frame.
// Keep the same pilot 112 WU down the aisle to prove an open line still hurts.
for (const [x, z, guard, y, shooterY, clear] of [
  [0, -49, 2, 0, 0, false], [0, -49, 3, 0, 0, false], [112, -54, 3, 0, 0, true],
  [0, -49, 2, -41, 0, true], [0, -49, 2, 41, 0, true], [0, -49, 2, -41, 164, false],
]) {
  test(`Outer Yard Wasp ${guard - 1} at height ${shooterY} fires at (${x}, ${y}, ${z}) and hits the ${clear ? 'pilot' : 'frame'}`, async t => {
    const { sim, state, pilot, hulk, cast } = await accept(t, x, z, { fly: false, y, shooterY });
    const foe = cast[guard];
    assert.deepEqual([foe.pos.x - hulk.pos.x, foe.pos.z - hulk.pos.z], guard === 2 ? [-77, 205] : [89, 268]);
    const theta = Math.atan2(pilot.pos.z - foe.pos.z, pilot.pos.x - foe.pos.x);
    const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
    const mount = { ...npcWeaponDef(def), defId: def.id, slotIndex: 0, gimbalArc: 1.2 };
    foe.rot = theta;
    foe.data.weapons = [mount];
    sim.runTicks(2);
    const hits = [], damage = [];
    sim.bus.on('projectile:hit', p => hits.push(p.targetId));
    sim.bus.on('combat:damage', p => { if (p.targetId === pilot.id) damage.push(p.applied); });
    if (!y) assert.equal(witnessLineOfSight(state, foe, pilot.pos, [pilot.id]), clear);
    sim.registry.get('weapons')._serviceProjectileWeapon(foe, mount, def, false, 100, 1 / 60, state, theta, pilot);
    const bolt = state.entityList.find(e => e.type === 'projectile' && e.alive);
    assert.equal(pitchedVolleyLineOfSight(state, foe, pilot.pos, [pilot.id],
      [{ from: bolt.pos, to: pilot.pos, radius: bolt.radius }]), clear);
    sim.runTicks(59);
    assert.deepEqual(hits, [clear ? pilot.id : hulk.id]);
    assert.equal(damage.some(hp => hp > 0), clear);
  });
}

test('the measured wreck screens a crossing shot but leaves space below and above the keel', async t => {
  const { state, hulk, pilot, cast } = await accept(t, 0, -49, { fly: false });
  const foe = cast[2], half = hulk.data.sensorHalfHeight;
  const clear = (a, b) => pitchedVolleyLineOfSight(state, foe, pilot.pos, [pilot.id], [{
    from: { ...foe.pos, y: a }, to: { ...pilot.pos, y: b }, radius: 1,
  }]);
  const deep = Math.ceil(half) + 4;
  assert.ok(deep < hulk.radius);
  assert.equal(clear(-deep, -deep), true);
  assert.equal(clear(deep, deep), true);
  assert.equal(clear(-deep, -half / 3), false);
  assert.equal(clear(deep * 4, -deep), false);
  // An unmarked landmark retains its ordinary radius.
  delete hulk.data.sensorHalfHeight;
  assert.equal(clear(-deep, -deep), false);
});

for (const [index, x, z, chase] of [[0, 227, 28, false], [1, 0, -49, false], [1, 0, -49, true]]) {
  test(`a stock Hitch can Rope ${index ? 'Tern under cover' : 'Wren in the open'} and leave in ${chase ? 'Chase' : 'overhead'}`, async t => {
    const { sim, state, pilot, hulk, cast, key, grab, mission } = await accept(t, x, z);
    const pod = cast[index];
    const impacts = [];
    sim.bus.on('physics:impact', e => {
      const pair = [e.aId, e.bId];
      if (pair.includes(hulk.id) && (pair.includes(pilot.id) || pair.includes(pod.id))) impacts.push(e);
    });
    grab(pod);
    if (chase) assert.equal(toggleSteeringView(state, sim.bus), true);
    key('KeyW');
    sim.runTicks(150);
    assert.ok(pod.pos.x > hulk.pos.x + 80);
    assert.equal(state.player.tether.targetId, pod.id);
    assert.deepEqual(impacts, []);
    assert.equal(mission.status, 'active');
  });
}

test('the yard remembers losses and pays a real reel only after the screen is down', async t => {
  const { sim, state, pilot, cast, owner, mission, key, grab } = await accept(t, 0, -49);
  const [wren, tern, ...guards] = cast, paid = [];
  sim.bus.on('mission:completed', e => { if (e.missionId === mission.id) paid.push(e.completionMethod); });
  grab(tern);
  const reel = () => {
    key('BracketLeft');
    sim.runTicks(4);
    key('BracketLeft', false);
    sim.step();
  };
  reel();
  assert.deepEqual(paid, []);
  for (const e of [wren, ...guards]) {
    e.alive = false;
    sim.bus.emit('entity:killed', { id: e.id, killerId: pilot.id, type: e.type });
    sim.bus.emit('entity:destroyed', { id: e.id, type: e.type, entity: e, pos: { ...e.pos } });
    sim.bus.flush();
  }
  assert.deepEqual(mission.completedTargetSlots, [0, 2, 3]);
  owner._spawnTargetsFor(mission);
  assert.deepEqual(mission.targetEntityIds, [tern.id]);
  const receipt = { actorId: pilot.id, targetId: tern.id, attachmentId: state.player.tether.attachmentId };
  sim.bus.emit('tether:reel', { ...receipt, before: 46, after: 49 });
  sim.bus.emit('tether:reel', { ...receipt, before: 46, after: 43, attachmentId: 'retired' });
  sim.bus.flush();
  assert.deepEqual(paid, []);
  reel();
  assert.deepEqual(paid, ['corridor_pull']);
});
