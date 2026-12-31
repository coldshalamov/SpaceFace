import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { FLIGHT_PASSAGES, passagePoint, passageFreight } from '../src/data/flightPassages.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector, RESIDENCY_TIER } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { actions } from '../src/systems/actions.js';
import { cargo } from '../src/systems/cargo.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { mining } from '../src/systems/mining.js';
import { salvageActions } from '../src/systems/salvageActions.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { world } from '../src/systems/world.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';
import { observePassage } from '../src/world/flightPassageRun.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';

// Stage a fitted starter beside the surveyed load. Only the flight cases run
// physics. Save checks round-trip the world owner's JSON into a fresh simulation.
function rig(site, { flying = false, helm = false, saved, hull = NEW_GAME.shipId } = {}) {
  const flight = flying
    ? [input, actions, ...(helm ? [flightV3] : []), physics, combat, tetherGameplay, masslineThrow, collisionConsequences, masslineImpacts]
    : [];
  const sim = createSimulation({ seed: 4242, systems: [...flight, world, mining, salvageActions, cargo],
    updateOrder: flight });
  const { state, registry, bus } = sim;
  const sector = SECTORS.find(s => s.id === site.sectorId);
  const owner = registry.get('world');
  state.mode = 'flight';
  state.settings.gameplay.controlScheme = 'pilot';
  if (helm) Object.assign(state.settings.gameplay, { steeringView:'overhead', steeringViewChosen:true });
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.player.cargo.capVolume = NEW_GAME.cargoCapacity;
  state.world.currentSectorId = sector.id;
  if (saved) owner.deserialize(JSON.parse(JSON.stringify(saved)));
  const active = state.world.activeSector = owner._emptySectorBag();
  const [, x, z] = site.load;
  const near = passagePoint(site, x - Math.sign(x) * (flying && hull === NEW_GAME.shipId ? 30 : 50), z);
  const ship = sim.spawn(makeShipEntitySpec(hull, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free',
    pos: sectorLocalToGlobalForSector(near, sector.id),
    ...(helm ? { rot:site.rot + Math.PI / 2 } : {}),
    fittings: fittingsFromDefaultModules(hull, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = ship.id;
  if (saved) owner._rematerializeSectorRecords(sector.id, active, RESIDENCY_TIER.FULL, { restoreDurableRecords: true });
  materializePassage(owner, sector, active);
  bus.flush();
  const load = state.entityList.find(e => e.alive && e.data?.oneOffId === site.id + '_load');
  const pickups = () => state.entityList.filter(e => e.alive && e.type === 'pickup');
  const copies = id => state.entityList.filter(e => e.alive &&
    (e.data?.worldRecordId === id || e.data?.oneOffId === site.id + '_load'));
  function dispose() {
    registry.get('physics')?._disableSg02DynamicAuthority();
    sim.dispose();
  }
  return { sim, owner, ship, load, pickups, copies, beam: registry.get('mining'), dispose };
}

async function grabLoad(site, { sim, load }) {
  const { state, registry } = sim;
  assert.equal(await registry.get('physics').prepareBackend(state, {}), true);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const point = { ...load.pos, active: true, screenX: 960, screenY: 320 };
  send({ type: 'pointermove', clientX: 960, clientY: 320 });
  send({ type: 'cursorProjection', ...load.pos, tetherPointer: point });
  sim.step();
  function tapF() {
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    sim.step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    sim.step();
  }
  tapF();
  assert.equal(state.player.tether.targetId, load.id, site.name);
  return tapF;
}

async function throwLoad(site, f) {
  const { sim, ship, load } = f, { state } = sim;
  const released = [];
  sim.bus.on('massline:throw', event => released.push(event));
  const tapF = await grabLoad(site, f);
  const start = { ...load.pos };
  // Propulsion on the pilot alone. The native Line has to accelerate the cargo.
  const pull = -Math.sign(site.load[1]) * ship.mass * 3.4;
  for (let i = 0; i < 28; i++) {
    sim.helpers.combatPhysics.applyImpulse({
      entityId: ship.id, impulse: { x: pull * site.cos, z: pull * site.sin },
    });
    sim.step();
  }
  assert.ok(Math.hypot(load.pos.x - start.x, load.pos.z - start.z) > 3, site.name);
  tapF();
  sim.runTicks(2);
  assert.equal(state.player.tether.active, false, site.name);
  assert.deepEqual(released.map(e => e.payloadId), [load.id], site.name);
  assert.equal(released[0].payloadGeneration, load.occupantGeneration);
}

test('F grabs, pulls and throws each passage and vault prize, and a moved prize returns once at its saved pose', async () => {
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    const f = rig(site, { flying: true });
    let saved, pos;
    const id = f.load.data.worldRecordId;
    try {
      await throwLoad(site, f);
      pos = { ...f.load.pos };
      saved = f.owner.serialize();
    } finally { f.dispose(); }
    const back = rig(site, { saved });
    try {
      assert.equal(back.copies(id).length, 1, site.name);
      assert.equal(back.load.data.worldRecordId, id);
      assert.deepEqual({ ...back.load.pos }, pos, site.name);
      assert.equal(back.load.mass, site.load[3]);
    } finally { back.dispose(); }
  }
});

test('the former far-side apron berth still supports an overhead tow and return dive in Chase', async t => {
  const site = FLIGHT_PASSAGES[0];
  const prior = rig(site);
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  Object.assign(prior.load.pos, at(-86, 74));
  const saved = prior.owner.serialize();
  prior.dispose();
  const f = rig(site, { flying:true, helm:true, saved });
  t.after(f.dispose);
  const { sim, ship, load } = f, { state, bus } = sim;
  assert.deepEqual({ ...load.pos }, { ...at(-86, 74), y:0 });
  Object.assign(ship.pos, at(-56, 74));
  const keys = sim.registry.get('input'), held = new Set();
  const key = (code, pressed) => {
    if (held.has(code) === pressed) return;
    if (pressed) held.add(code);
    else held.delete(code);
    keys.ingestLaneDomEvent(pressed ? flightKeyDownDescriptor(state, { code }) : flightKeyUpDescriptor({ code }));
  };
  function steer(drive, brake, yaw) {
    key('KeyW', drive);
    key('KeyX', brake);
    key('ArrowRight', yaw > .019);
    key('ArrowLeft', yaw < -.019);
  }
  const step = () => { sim.step(); observePassage(state, bus); };
  const speed = () => Math.hypot(ship.vel.x, ship.vel.z);
  const delta = heading => {
    const a = heading - ship.rot - ship.angVel * .14;
    return Math.atan2(Math.sin(a), Math.cos(a));
  };
  await grabLoad(site, f);
  key('BracketLeft', true);
  sim.runTicks(56);
  key('BracketLeft', false);
  const end = sectorLocalToGlobalForSector(passagePoint(site, 0, 270), site.sectorId);
  for (let i = 0; i < 560; i++) {
    const x = end.x - ship.pos.x, z = end.z - ship.pos.z, distance = Math.hypot(x, z);
    if (distance <= 13 && speed() < 15) break;
    const yaw = delta(Math.atan2(z - ship.vel.z * .29, x - ship.vel.x * .29));
    const cap = Math.min(57, Math.sqrt(96 * Math.max(distance - 4, 2)));
    const brake = speed() > cap + 4 || (speed() > 8 && Math.abs(yaw) > .92);
    const drive = !brake && speed() < cap + 1 && Math.abs(yaw) < .16;
    steer(drive, brake, drive ? 0 : yaw);
    step();
  }
  for (let i = 0; i < 250; i++) {
    const yaw = delta(site.rot - Math.PI / 2);
    if (speed() < 2 && Math.abs(yaw) < .022 && Math.abs(ship.angVel) < .13) break;
    steer(false, true, yaw);
    step();
  }
  steer(false, false, 0);
  assert.equal(toggleSteeringView(state, bus), true);
  step();
  key('KeyW', true);
  for (let i = 0; i < 434 && !passageFreight(state, site, 'dive'); i++) step();
  const result = passageFreight(state, site, 'dive');
  assert.equal(result?.tons, 24);
  assert.equal(state.player.tether.targetId, load.id);
  assert.ok(ship.pos.y < -40 && load.pos.y < -40 && ship.hull === ship.hullMax);
});

test('holding reel in on a freight drum leaves room for the pilot and cargo at full draw', async () => {
  const site = WRECK_VAULTS.at(-1);
  for (const hull of [NEW_GAME.shipId, 'ship_ironback']) {
    const f = rig(site, { flying: true, hull }), { sim, ship, load } = f, { state } = sim;
    try {
      await grabLoad(site, f);
      const line = state.combat.attachments.byId[state.player.tether.attachmentId];
      const start = line.restLength;
      sim.registry.get('input').ingestLaneDomEvent(flightKeyDownDescriptor(state, { code: 'BracketLeft' }));
      sim.runTicks(120);
      assert.equal(state.player.tether.targetId, load.id);
      assert.ok(line.restLength < start, hull);
      assert.equal(line.restLength, ship.radius + load.radius, hull);
    } finally { f.dispose(); }
  }
});

test('a quarry hopper sinks with the pilot, remains under the deck across a revisit and floats back after F', async () => {
  const site = WRECK_VAULTS[0];
  const f = rig(site, { flying: true }), { sim, ship, load } = f;
  let saved, depth;
  try {
    Object.assign(ship, { _chaseFlight: true, _chaseFloorY: -72, _chaseCeilingY: 144 });
    ship.pos.y = -67;
    const tapF = await grabLoad(site, f);
    assert.ok(load.pos.y < 0 && load.pos.y > -5, 'no teleport on grab');
    sim.runTicks(90);
    depth = load.pos.y;
    assert.ok(Math.abs(depth + 67) < 1 && Math.abs(ship.pos.y + 67) < 1);
    saved = f.owner.serialize();
    tapF();
    assert.equal(sim.state.player.tether.active, false);
    assert.ok(load.pos.y < -60, 'no teleport on release');
    sim.runTicks(145);
    assert.equal(load.pos.y, 0);
    assert.equal(load.vel.y, 0);
  } finally { f.dispose(); }
  const back = rig(site, { saved, flying: true });
  try {
    assert.equal(back.load.pos.y, depth);
    assert.equal(await back.sim.registry.get('physics').prepareBackend(back.sim.state, {}), true);
    back.sim.runTicks(160);
    assert.equal(back.load.pos.y, 0);
  } finally { back.dispose(); }
});

test('a loose load beneath the solid quarry rail cannot rise through its roof', async () => {
  const site = WRECK_VAULTS[0];
  const f = rig(site, { flying: true }), { sim, load } = f;
  try {
    const roof = sectorLocalToGlobalForSector(passagePoint(site, -74, -87), site.sectorId);
    Object.assign(load.pos, { ...roof, y: -68 });
    assert.equal(await sim.registry.get('physics').prepareBackend(sim.state, {}), true);
    let highest = -68;
    for (let t = 0; t < 150; t++) {
      sim.step();
      highest = Math.max(highest, load.pos.y);
      assert.ok(load.pos.y < -8, 'at tick ' + t + ' reached ' + load.pos.y);
    }
    assert.ok(highest > -60, 'it did not attempt to rise');
  } finally { f.dispose(); }
});

test('a released Freight Lift tub strikes a crossing pirate and credits the pilot for the damage', async () => {
  const site = FLIGHT_PASSAGES.find(s => s.sectorId === NEW_GAME.startingSectorId);
  const f = rig(site, { flying: true }), { sim, load, ship } = f;
  try {
    await throwLoad(site, f);
    // A perpendicular crossing 0.46 s down the free-flight path, behind the pilot.
    const target = sim.spawn(makeShipEntitySpec('ship_kestrel', {
      team: 1, factionId: 'faction_pirates', rot: site.rot - Math.PI / 2,
      pos: { x: load.pos.x + 0.46 * load.vel.x - 48 * site.sin,
        z: load.pos.z + 0.46 * load.vel.z + 48 * site.cos },
    }));
    target.data.ai = { hostileTeams: [0] };
    Object.assign(target.vel, { x: 104 * site.sin, z: -104 * site.cos });
    const damage = [];
    sim.bus.on('combat:damage', event => damage.push({ ...event }));
    sim.runTicks(41);
    assert.ok(damage.some(e => e.targetId === target.id && e.impactorId === load.id
      && e.attackerId === ship.id && e.applied > 0 && e.origin.kind === 'collision'));
  } finally { f.dispose(); }
});

test('an interrupted cut releases nothing, each finished cut pays its manifest once even across reloads', () => {
  const tool = { dps: 18, range: 180, directToCargo: false };
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    const [, , , , , commodity, amount] = site.load;
    const f = rig(site), id = f.load.data.worldRecordId;
    let interrupted, claimed;
    try {
      assert.equal(f.load.data.salvageAction.label, 'Unseal Cargo');
      f.sim.state.player.targetId = f.load.id;
      f.beam._runPlayerBeam(f.ship, tool, 3, f.sim.state);
      assert.equal(f.load.data.salvageTimeLeft, 3, site.name);
      assert.equal(f.pickups().length, 0, site.name);
      assert.equal(f.load.alive, true, site.name);
      interrupted = f.owner.serialize();
    } finally { f.dispose(); }
    const back = rig(site, { saved: interrupted });
    try {
      const { beam, load, ship, sim } = back;
      assert.equal(back.copies(id).length, 1, site.name);
      assert.deepEqual(load.data.salvagePool, { [commodity]: amount });
      sim.state.player.targetId = load.id;
      beam._runPlayerBeam(ship, tool, 6, sim.state);
      // Even a stale drain against the spent body must not issue a second batch.
      beam._drainWreck(ship, load, 18, 6);
      assert.equal(back.copies(id).length, 0, site.name);
      assert.equal(back.pickups().length, 1, site.name);
      const [batch] = back.pickups();
      assert.equal(batch.data.worldLoadSource.recordId, id);
      assert.equal(batch.data.commodityId, commodity, site.name);
      assert.equal(batch.data.amount, amount, site.name);
      assert.equal(beam._collectPickupViaEvent(batch, ship).accepted, amount, site.name);
      assert.equal(sim.state.player.cargo.items[commodity], amount);
      assert.equal(back.pickups().length, 0);
      claimed = back.owner.serialize();
      assert.equal(claimed.records.byId[id].retentionClass, 'permanent');
      assert.equal(claimed.records.byId[id].alive, false);
    } finally { back.dispose(); }
    const revisit = rig(site, { saved: claimed });
    try {
      assert.equal(revisit.copies(id).length, 0, site.name);
    } finally { revisit.dispose(); }
  }
});
