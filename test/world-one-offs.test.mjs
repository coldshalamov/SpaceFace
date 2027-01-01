// PQ-143.02 — six texture one-offs. The set pieces are non-systemic by design: no mission, no
// scan gate, no economy hook — the assertion set therefore pins the three things the leaf's
// done-when names: they are AUTHORED (always exactly where the data says, no seed/epoch), they
// are PLACED AND REACHABLE on the default route (anchors resolve inside the starting sectors'
// radius, against real station/gate rows), and they are REAL (every placeId has its packaged
// prop on disk; the fast courier flies a role whose live speed really is far too fast).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { sweepCollisionProxyInto } from '../src/core/collisionProxySweep.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createGameState } from '../src/core/gameState.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { WORLD_ONE_OFFS } from '../src/data/worldOneOffs.js';
import { AUTHORED_DOCK_RUMORS } from '../src/data/frontierRumors.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { LAMPLIGHTER } from '../src/data/lamplighter.js';
import { NAMED_LANE_CONTACTS } from '../src/data/laneContacts.js';
import { SECTORS } from '../src/data/sectors.js';
import { SHEPHERD12 } from '../src/data/shepherd12.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { sectorLocalToGlobalForSector, sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { world } from '../src/systems/world.js';
import { stableRecordId, RECORD_KIND } from '../src/world/worldRecords.js';
import { dressingStaticLayerFor } from '../src/world/solidDressing.js';
import { TRAFFIC_ROLES } from '../src/systems/traffic.js';

const SECTOR_BY_ID = new Map(SECTORS.map((s) => [s.id, s]));
const PLACES_DIR = fileURLToPath(new URL('../assets/ships/release/parts/places/', import.meta.url));

test('the placed one-offs exist, plus the too-fast courier', () => {
  const courier = NAMED_LANE_CONTACTS.find((c) => c.id === 'lane_cinder_run_courier');
  assert.ok(courier, 'the named express courier still lives in laneContacts.js');
  const ids = WORLD_ONE_OFFS.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length, 'one-off ids are unique');
  for (const id of ['oneoff_abandoned_tug', 'oneoff_strut_shrine', 'oneoff_ram_pirate',
    'oneoff_old_pod_field', 'oneoff_great_tanker', 'oneoff_runaway_ladle',
    'oneoff_cracker_loose_ore_tub']) {
    assert.ok(ids.includes(id), `required set piece ${id} exists`);
  }
});

test('CV-QUIET: the flight between jobs is a place, not a loading corridor', () => {
  // A detour is worth one of four things in this universe. All four are on the default route, all
  // four are in the OPEN TRANSIT rather than beside the place they were anchored from, and no two
  // are the same kind of detour - the thin answer is four flavours of wreckage.
  const KINDS = Object.freeze({
    body: 'oneoff_spare_keg',
    job: 'oneoff_half_shift',
    signal: 'oneoff_answering_buoy',
    joke: 'oneoff_the_settling',
  });
  const byId = new Map(WORLD_ONE_OFFS.map((o) => [o.id, o]));
  for (const [kind, id] of Object.entries(KINDS)) {
    assert.ok(byId.has(id), `the default route has a detour that is ${kind}: ${id}`);
  }

  for (const id of Object.values(KINDS)) {
    const oneOff = byId.get(id);
    assert.equal(oneOff.sectorId, 'sector_helios_prime',
      `${id} is on the default route, in the start sector`);
    const sector = SECTOR_BY_ID.get(oneOff.sectorId);
    const anchorPos = world._oneOffAnchorPos(sector, oneOff.anchor);
    const off = Math.hypot(oneOff.offsetLocal.x, oneOff.offsetLocal.z);
    assert.ok(off > 200,
      `${id} is ${off.toFixed(0)} WU off its anchor - out on the leg, not station dressing`);
  }

  // A body is a body: ropeable, with mass the existing rope/shove can actually feel.
  const body = byId.get(KINDS.body);
  assert.ok(body.physicalBody && body.physicalBody.mass > 0,
    `${KINDS.body} carries a physical body, not a billboard`);

  // A job already underway reads as a worksite: more than one prop, mid-task.
  const job = byId.get(KINDS.job);
  assert.ok(job.cluster && job.cluster.props.length >= 2,
    `${KINDS.job} is a worksite with parts, not one prop`);

  // A signal is readable furniture.
  const signal = byId.get(KINDS.signal);
  assert.ok(signal.cluster && signal.cluster.props.length >= 1,
    `${KINDS.signal} has its supporting furniture`);

  // A joke the physics tells is a shape in space - the spacing widens, so it reads as sorted.
  const joke = byId.get(KINDS.joke);
  assert.ok(joke.cluster && joke.cluster.props.length >= 3, `${KINDS.joke} is a scatter that reads`);
  const spacings = joke.cluster.props.map((p) => Math.hypot(p.dx, p.dz));
  for (let i = 1; i < spacings.length; i++) {
    assert.ok(spacings[i] > spacings[i - 1],
      `${KINDS.joke} spreads out with distance: heavy clumped, light strung out`);
  }

  // Every detour has a reason a stranger can read in one sentence.
  for (const id of Object.values(KINDS)) {
    assert.ok(byId.get(id).why && byId.get(id).why.length > 20, `${id} has a why`);
  }
});

test('every one-off is authored against a real anchor inside the sector radius', () => {
  for (const oneOff of WORLD_ONE_OFFS) {
    const sector = SECTOR_BY_ID.get(oneOff.sectorId);
    assert.ok(sector, `${oneOff.id}: sector ${oneOff.sectorId} must exist`);
    const anchorPos = world._oneOffAnchorPos(sector, oneOff.anchor);
    assert.ok(anchorPos, `${oneOff.id}: anchor ${oneOff.anchor.type}:${oneOff.anchor.id} must resolve in ${sector.id}`);
    const pos = {
      x: anchorPos.x + oneOff.offsetLocal.x,
      z: anchorPos.z + oneOff.offsetLocal.z,
    };
    const dist = Math.hypot(pos.x, pos.z);
    assert.ok(dist <= sector.worldRadius,
      `${oneOff.id} sits at ${dist.toFixed(0)} WU from origin, inside ${sector.id}'s ${sector.worldRadius} WU radius`);
    if (oneOff.cluster) {
      for (const part of oneOff.cluster.props) {
        const d = Math.hypot(pos.x + part.dx, pos.z + part.dz);
        assert.ok(d <= sector.worldRadius, `${oneOff.id} cluster part stays inside the sector radius`);
      }
    }
  }
});

test('CR-TEXTURE-1: every named sector has a reachable one-off', () => {
  const bySector = new Map();
  for (const oneOff of WORLD_ONE_OFFS) {
    if (!bySector.has(oneOff.sectorId)) bySector.set(oneOff.sectorId, []);
    bySector.get(oneOff.sectorId).push(oneOff);
  }
  for (const sector of SECTORS) {
    // Interior hosts (The Bolus) materialize their own volume and skip the one-off dressing pass.
    if (sector.interiorHost) continue;
    assert.ok(
      (bySector.get(sector.id) || []).length >= 1,
      `${sector.id} has no one-off — every named place gets one reachable surprise`,
    );
  }

  // Reachability: starter-pocket one-offs are on the default route (skyline); every other
  // sector reaches the same bar through an authored bar lead at one of its own stations,
  // so a stranger can dock, ask for rumors, and fly to the thing.
  const STARTER_POCKET = new Set([
    'sector_helios_prime', 'sector_ceres_belt', 'sector_tethys_junction',
    'sector_vesta_forge', 'sector_io_reach',
  ]);
  for (const sector of SECTORS) {
    if (STARTER_POCKET.has(sector.id) || sector.interiorHost) continue;
    const stations = sector.stations || [];
    assert.ok(
      stations.some((s) => AUTHORED_DOCK_RUMORS[s.id]),
      `${sector.id} has no authored bar lead at any of its stations`,
    );
  }
});

test('a frontier find has what its rumour promises, and a pilot can reach it', () => {
  const find = (id) => WORLD_ONE_OFFS.find((row) => row.id === id);
  const seat = (row) => {
    const station = world._oneOffAnchorPos(SECTOR_BY_ID.get(row.sectorId), row.anchor);
    return { x: station.x + row.offsetLocal.x, z: station.z + row.offsetLocal.z };
  };
  const goods = new Set(COMMODITIES.map((row) => row.id));
  for (const row of WORLD_ONE_OFFS) for (const pod of row.offerings ?? []) {
    assert.ok(goods.has(pod.commodityId), `${row.id}: ${pod.commodityId}`);
    for (const part of [{ dx: 0, dz: 0, radius: row.radius }, ...row.cluster.props]) {
      assert.ok(Math.hypot(pod.dx - part.dx, pod.dz - part.dz) > part.radius + 3, `${row.id}: ${pod.name} is stuck inside ${part.placeId ?? row.placeId}`);
    }
  }
  // The rumours say: take one; a stash; the regulars watch a ring; she still transmits.
  for (const id of ['oneoff_watchers_tithe', 'oneoff_double_take', 'oneoff_the_tide', 'oneoff_the_answer', 'oneoff_the_pin']) {
    assert.ok(find(id).offerings.length, id);
  }

  // Sedna: each pin lies straight on from the last and further off, and the ship lies past the sixth lamp.
  const pin = find('oneoff_the_pin'), at = seat(pin), pins = pin.cluster.props.filter((p) => p.placeId === 'place_lane_pin');
  const ship = pin.cluster.props.find((p) => p.placeId === 'place_dead_hulk'), way = Math.atan2(ship.dz, ship.dx);
  let last = { dx: 0, dz: 0 }, gap = 0;
  for (const p of pins.slice(0, 5)) {
    const step = Math.hypot(p.dx - last.dx, p.dz - last.dz);
    assert.ok(step > gap && Math.abs(Math.atan2(p.dz - last.dz, p.dx - last.dx) - way) < .03, [p.dx, p.dz]);
    last = p; gap = step;
  }
  const post = LAMPLIGHTER.post, home = sectorGlobalOrigin(pin.sectorId), run = LAMPLIGHTER.slotCount * LAMPLIGHTER.slotSpacing;
  const lamp = { x: post.x - home.x + Math.cos(LAMPLIGHTER.slotBearing) * run, z: post.z - home.z + Math.sin(LAMPLIGHTER.slotBearing) * run };
  assert.ok(Math.hypot(at.x + ship.dx - lamp.x, at.z + ship.dz - lamp.z) < 150, 'the last lamp lights the ship');

  // Orcus: a ring is a ring. One radius, even steps, and one empty place for the cargo.
  const tide = find('oneoff_the_tide'), ring = [...tide.cluster.props, ...tide.offerings];
  for (const p of ring) assert.ok(Math.abs(Math.hypot(p.dx, p.dz) - SHEPHERD12.ringRadius) < 1);
  assert.equal(ring.length, SHEPHERD12.ringPlaces);
  assert.ok(Math.abs(Math.atan2(tide.offerings[0].dz, tide.offerings[0].dx) - SHEPHERD12.ringStart) < .02, 'the cargo lies in the open place');
  // Each piece fills most of its own place, so the ring reads as one thing, and the way in is wider than a hull.
  const place = 2 * Math.PI * SHEPHERD12.ringRadius / ring.length;
  for (const p of tide.cluster.props) {
    const row = modelTruthRow(p.placeId), [x, , z] = row.bounds.size, k = p.radius / row.gameplay.entityRadius;
    assert.ok(Math.max(x, z) * k > place * .62 && Math.max(x, z) * k < place, [p.placeId, Math.max(x, z) * k, place]);
  }
  const turns = ring.map((p) => Math.atan2(p.dz, p.dx)).sort((a, b) => a - b);
  for (const [i, a] of turns.entries()) {
    const step = (turns[(i + 1) % turns.length] - a + Math.PI * 2) % (Math.PI * 2);
    assert.ok(Math.abs(step - Math.PI * 2 / ring.length) < .02);
  }
});

test('every placed one-off prop is real packaged art on disk, and the spin is texture-quiet', () => {
  for (const oneOff of WORLD_ONE_OFFS) {
    assert.ok(existsSync(`${PLACES_DIR}${oneOff.placeId}.glb`),
      `${oneOff.id}: ${oneOff.placeId}.glb must be packaged`);
    if (oneOff.cluster) {
      for (const part of oneOff.cluster.props) {
        assert.ok(existsSync(`${PLACES_DIR}${part.placeId}.glb`), `${oneOff.id} cluster: ${part.placeId}.glb must be packaged`);
      }
    }
    if (oneOff.spin) {
      assert.ok(oneOff.spin > 0 && oneOff.spin <= 0.5,
        `${oneOff.id}: spin ${oneOff.spin} rad/s reads as a slow tumble, not a carnival ride`);
    }
  }
});

test('the courier is far too fast: her role flies at liner sprint, not courier cruise', () => {
  const courier = NAMED_LANE_CONTACTS.find((c) => c.id === 'lane_cinder_run_courier');
  const express = TRAFFIC_ROLES[courier.role];
  assert.ok(express && express.express === true, 'the courier must fly the express role (live V3 boost intent)');
  const ordinary = TRAFFIC_ROLES.courier;
  assert.ok(express.speed >= ordinary.speed * 3,
    `express ${express.speed} WU/s must be far too fast against courier cruise ${ordinary.speed} WU/s`);
  // She is a deterministic fixture of the START sector only: never in a generic pick pool
  // (adding her to Ceres's pool displaced that sector's authored cast), so her sector list is
  // exactly the start sector and traffic.js stamps her own dedicated slot there.
  assert.deepEqual([...courier.sectorIds], ['sector_helios_prime'],
    'the courier is a fixture of the start sector, not a pool pick');
});

function bootOneOffHarness() {
  const spawned = [];
  let nextId = 9001;
  const entities = new Map();
  const entityList = [];
  const system = Object.create(world);
  system.helpers = {
    spawnEntity(spec) {
      const ent = {
        id: nextId++,
        type: spec.type,
        pos: { ...spec.pos },
        rot: spec.rot,
        angVel: spec.angVel,
        radius: spec.radius,
        mass: spec.mass,
        collides: spec.collides,
        physicsBody: spec.physicsBody && { ...spec.physicsBody },
        data: { ...spec.data },
      };
      spawned.push(ent);
      entities.set(ent.id, ent);
      entityList.push(ent);
      return ent;
    },
  };
  system.state = { entities, entityList, meta: { seed: 47 } };
  // One-off props are dressing rows (insertDressingRow → state.world.dressing), not live
  // spawnEntity actors — the assertions read the table the props actually land in.
  const dressingRows = () => (system.state.world && system.state.world.dressing
    ? system.state.world.dressing.rows : []);
  return { system, spawned, dressingRows, entities };
}

test('Continue keeps the Settling turning across new ids and leaves the solid Answering Buoy to physics', () => {
  const sector = SECTOR_BY_ID.get('sector_helios_prime');
  function spawn(saved, nextEntityId) {
    const { system, dressingRows } = bootOneOffHarness();
    const state = system.state = { ...createGameState(47), ...system.state, nextEntityId };
    state.world.currentSectorId = sector.id;
    if (saved) system.deserialize(saved);
    state.world.activeSector = { pois: [], stations: [], gates: [], dressing: [] };
    system._spawnWorldOneOffs(sector, state.world.activeSector);
    const find = name => dressingRows().find(row => row.data.name.startsWith(name));
    return { system, spinner: find('The Settling'), buoy: find('The Answering Buoy'),
      tick: () => system._tickWorldOneOffSpin(1 / 60, state) };
  }
  const original = spawn(null, 101);
  const start = original.spinner.rot, solidStart = original.buoy.rot;
  for (let i = 0; i < 450; i++) original.tick();
  assert.notEqual(original.spinner.rot, start);
  const saved = JSON.parse(JSON.stringify(original.system.serialize()));
  const loaded = spawn(saved, 301);
  assert.notEqual(loaded.spinner.id, original.spinner.id);
  assert.equal(loaded.spinner.rot, original.spinner.rot);
  original.tick();
  loaded.tick();
  assert.equal(loaded.spinner.rot, original.spinner.rot);
  assert.deepEqual(Object.keys(saved.oneOffYaw), ['oneoff_the_settling']);
  const forged = spawn({ ...saved, oneOffYaw: { oneoff_the_settling: 'bad', oneoff_answering_buoy: 7 } }, 401);
  assert.equal(forged.buoy.rot, solidStart);
  assert.equal(forged.spinner.rot, start);
  delete saved.oneOffYaw;
  assert.equal(spawn(saved, 501).spinner.rot, start, 'old saves have the authored starting angle');
});

test('the Answering Buoy keeps native and projectile collision aligned through a yaw-only spin', async () => {
  const { system, dressingRows } = bootOneOffHarness();
  const state = system.state;
  const sector = SECTOR_BY_ID.get('sector_helios_prime');
  const active = { pois: [], stations: [], gates: [], dressing: [] };
  system._spawnWorldOneOffs(sector, active);
  state.world.activeSector = active;
  const source = WORLD_ONE_OFFS.find(row => row.id === 'oneoff_answering_buoy');
  const buoy = dressingRows().find(row => row.data.name === source.name);
  assert.ok(buoy?.collides);
  assert.deepEqual(buoy.pos, { x: 1890, z: 690 });

  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const statics = [];
  const dt = 1 / 60;
  const sync = () => {
    const layer = dressingStaticLayerFor(state, statics);
    owner.syncFromEntityLayers(layer.statics, [], layer.staticVersion, null, { budgetMints: false });
    owner.step(dt);
    return owner.records.get(buoy.id);
  };
  try {
    const original = sync();
    const body = original.body;
    const handle = body.handle;
    const originalTranslation = body.translation();
    const originalRotation = body.rotation();
    const segmentHits = (record, z) => {
      const start = { x: 1855, z };
      const end = { x: 1925, z };
      const ray = new owner.RAPIER.Ray({ ...start, y: 0 }, { x: 1, y: 0, z: 0 });
      const nativeHit = record.colliders.some(collider => collider.castRay(ray, 70, true) >= 0);
      const projectileHit = sweepCollisionProxyInto({}, buoy, resolveCollisionProxyManifest(buoy), start, end);
      return [nativeHit, projectileHit];
    };
    assert.deepEqual(segmentHits(original, 690), [false, false]);
    assert.deepEqual(segmentHits(original, 684), [true, true]);

    for (let tick = 0; tick < 600; tick++) system._tickWorldOneOffSpin(dt, state);
    const spun = sync();
    assert.equal(spun, original);
    assert.equal(spun.body, body);
    assert.equal(spun.body.handle, handle);
    assert.deepEqual(body.translation(), originalTranslation);
    assert.deepEqual(buoy.pos, { x: 1890, z: 690 });
    const rotation = body.rotation();
    assert.notDeepEqual(rotation, originalRotation);
    const nativeYaw = -Math.atan2(2 * rotation.w * rotation.y, 1 - 2 * rotation.y * rotation.y);
    assert.ok(Math.abs(nativeYaw - buoy.rot) < 1e-6, 'native rotation follows authored yaw');
    assert.equal(spun.snapshot.yaw, Math.round(buoy.rot / owner.quantum) * owner.quantum);
    assert.deepEqual(segmentHits(spun, 690), [true, true]);
    assert.deepEqual(segmentHits(spun, 684), [false, false]);
  } finally {
    owner.dispose();
  }
});

test('the world spawns the one-offs verbatim on sector activation, and spins the tug', () => {
  const { system, dressingRows, entities } = bootOneOffHarness();

  // Ceres Belt: the tug, the shrine, the ram, and the pod-field cluster (1 hero + 7 shells).
  const ceres = SECTOR_BY_ID.get('sector_ceres_belt');
  const activeCeres = { pois: [], stations: [], gates: [], dressing: [] };
  system._spawnWorldOneOffs(ceres, activeCeres);
  const ceresOneOffs = WORLD_ONE_OFFS.filter((o) => o.sectorId === ceres.id);
  const ceresRows = ceresOneOffs.reduce((total, o) => total + 1 + (o.cluster ? o.cluster.props.length : 0), 0);
  assert.equal(activeCeres.dressing.length, ceresRows, 'each Ceres one-off and cluster part materializes');
  for (const prop of dressingRows()) {
    assert.equal(prop.data.worldOneOff, true,
      'every one-off prop carries the additive-dressing flag the PQ-020 census classifies by');
  }
  const tug = [...entities.values()].find((e) => e.data.name === 'The Long Berth — an abandoned yard tug');
  assert.ok(tug, 'the abandoned tug spawns as a live physical body');
  assert.equal(tug.type, 'wreck');
  assert.equal(tug.collides, true);
  assert.equal(tug.data.masslineTetherable, true);
  const station = ceres.stations.find((s) => s.id === 'station_ceres');
  // Entities and dressing rows live in galactic-global space; the authored anchor pos is
  // sector-local (Ceres sits at a non-zero galactic origin), so the pin composes the same
  // hop the spawn pass must make.
  const stationGlobal = sectorLocalToGlobalForSector(station.pos, ceres.id);
  assert.equal(tug.pos.x, stationGlobal.x - 260, 'the tug sits exactly where the data says, no rng');
  assert.equal(tug.pos.z, stationGlobal.z + 240);
  assert.equal(tug.rot, 2.1);
  const shrine = dressingRows().find((e) => e.data.name === 'The Strut Shrine');
  assert.ok(shrine, 'the strut shrine spawns');
  assert.equal(shrine.pos.x, stationGlobal.x + 980, 'the shrine hangs across the refinery approach');
  assert.equal(shrine.pos.z, stationGlobal.z + 1140);

  // The tug's authored spin is angular velocity owned by physics; it is no longer a render-only
  // mutation in the dressing spin list.
  assert.equal(tug.angVel, 0.32);
  assert.equal(activeCeres.worldOneOffSpins, undefined, 'the physical tug is not double-spun as dressing');
  const rotBefore = new Map(dressingRows().map((p) => [p.id, p.rot]));
  system._tickWorldOneOffSpin(1, { world: { activeSector: activeCeres } });
  for (const prop of dressingRows()) {
    assert.equal(prop.rot, rotBefore.get(prop.id),
      `${prop.data.name || prop.data.placeId} must never be spun`);
  }

  // Helios Prime: the great tanker plus the four CV-QUIET lane detours and their furniture.
  const helios = SECTOR_BY_ID.get('sector_helios_prime');
  const activeHelios = { pois: [], stations: [], gates: [], dressing: [] };
  system._spawnWorldOneOffs(helios, activeHelios);
  const heliosOneOffs = WORLD_ONE_OFFS.filter((o) => o.sectorId === 'sector_helios_prime');
  const expectedRows = heliosOneOffs.reduce((total, o) => total + 1 + (o.cluster ? o.cluster.props.length : 0), 0);
  assert.equal(activeHelios.dressing.length, expectedRows,
    'every Helios one-off and every cluster part lands as dressing');
  const tub = [...entities.values()].find((e) => e.data && e.data.oneOffId === 'oneoff_cracker_loose_ore_tub');
  assert.ok(tub && tub.type === 'wreck' && tub.collides && tub.data.masslineTetherable,
    'the loose ore tub materializes as a physical, tetherable body');
  // The spare keg is a physical body, so its tumble is its own angVel and it is never double-spun
  // as dressing. Only the two non-physical tumbling detours join the spin list.
  assert.ok(activeHelios.worldOneOffSpins, 'the tumbling detours spin as dressing');
  assert.equal(activeHelios.worldOneOffSpins.length, 2,
    'exactly the two non-physical tumbling detours are spun as dressing');
  const spunNames = activeHelios.worldOneOffSpins
    .map((row) => {
      const prop = dressingRows().find((p) => p.id === row.id);
      return (prop && prop.data && prop.data.name) || '';
    })
    .sort();
  assert.equal(spunNames.length, 2);
  assert.ok(spunNames.some((n) => n.includes('Answering Buoy')), 'the signal tumbles slowly');
  assert.ok(spunNames.some((n) => n.includes('Settling')), 'the joke tumbles slowly');
  const keg = [...entities.values()].find((e) => e.data && e.data.oneOffId === 'oneoff_spare_keg');
  assert.ok(keg && keg.angVel === 0.12, 'the spare keg tumbles as its own physical body');
});

test('D176: a non-origin sector spawns its one-off in its own space, not beside Helios', () => {
  // The defect signature: anchor + offset composed local-as-global put Vesta's Runaway
  // Ladle at sector-local coordinates in galactic space instead of Vesta's (0,16384) slab.
  const { system, entities } = bootOneOffHarness();
  const vesta = SECTOR_BY_ID.get('sector_vesta_forge');
  const origin = sectorGlobalOrigin(vesta.id);
  assert.ok(Math.abs(origin.x) + Math.abs(origin.z) > 1000,
    'Vesta is a non-origin sector - this pin cannot pass on a 0,0 origin');
  const active = { pois: [], stations: [], gates: [], dressing: [] };
  system._spawnWorldOneOffs(vesta, active);
  const ladle = [...entities.values()].find((e) => e.data && e.data.oneOffId === 'oneoff_runaway_ladle');
  assert.ok(ladle, 'the Runaway Ladle spawns as a live body');
  const anchor = vesta.stations.find((s) => s.id === 'station_forge');
  const anchorGlobal = sectorLocalToGlobalForSector(anchor.pos, vesta.id);
  // The offset was deliberately moved clear of HOOK-LEFT's Fin-3 in 37cd2e4d0e95.
  assert.equal(ladle.pos.x, anchorGlobal.x - 768, 'the ladle berths beside Forge Foundry in Vesta space');
  assert.equal(ladle.pos.z, anchorGlobal.z + 412);
  // And the dressing rows the map/renderer read carry the same global frame.
  const rows = (system.state.world && system.state.world.dressing
    ? system.state.world.dressing.rows : []);
  for (const row of rows) {
    const localD = Math.hypot(row.pos.x - origin.x, row.pos.z - origin.z);
    assert.ok(localD <= vesta.worldRadius,
      `${row.data && row.data.name}: dressing row must sit inside Vesta's radius, not at origin ${Math.hypot(row.pos.x, row.pos.z).toFixed(0)}`);
  }
});

test('D176: a body stranded at the pre-fix spot re-seats; a hauled wreck keeps its pose', () => {
  const vesta = SECTOR_BY_ID.get('sector_vesta_forge');
  const ladleOff = WORLD_ONE_OFFS.find((o) => o.id === 'oneoff_runaway_ladle');
  const anchor = vesta.stations.find((s) => s.id === 'station_forge');
  const buggyLocal = { x: anchor.pos.x + ladleOff.offsetLocal.x, z: anchor.pos.z + ladleOff.offsetLocal.z };
  const trueGlobal = sectorLocalToGlobalForSector(buggyLocal, vesta.id);
  const recordId = stableRecordId(47, vesta.id, RECORD_KIND.WRECK, `worldOneOff:${ladleOff.id}`);

  // The stranded case: a live record-carrier parked exactly at the pre-D176 local-as-global
  // coordinates was never player-moved — re-materialize re-seats it beside its anchor.
  {
    const { system, entities } = bootOneOffHarness();
    const stranded = {
      id: 42, type: 'wreck', alive: true,
      pos: { x: buggyLocal.x, z: buggyLocal.z },
      vel: { x: 0, z: 0 },
      data: { worldRecordId: recordId, placeId: ladleOff.placeId },
    };
    entities.set(stranded.id, stranded);
    system.state.entityList.push(stranded);
    system._spawnWorldOneOffs(vesta, { pois: [], stations: [], gates: [], dressing: [] });
    assert.equal(stranded.pos.x, trueGlobal.x, 'the stranded ladle re-seats in Vesta space');
    assert.equal(stranded.pos.z, trueGlobal.z);
    assert.equal(stranded.flags.noInterp, true, 'the re-seat skips render interpolation');
    assert.equal(stranded.vel.x, 0, 'a re-seated body carries no leftover drift');
  }

  // The hauled case: a record-carrier a real tow moved 500 WU off the buggy spot keeps its
  // player-made pose — the window covers stranded drift, not deliberate hauls.
  {
    const { system, entities } = bootOneOffHarness();
    const hauled = {
      id: 43, type: 'wreck', alive: true,
      pos: { x: buggyLocal.x + 500, z: buggyLocal.z },
      vel: { x: 0, z: 0 },
      data: { worldRecordId: recordId, placeId: ladleOff.placeId },
    };
    entities.set(hauled.id, hauled);
    system.state.entityList.push(hauled);
    system._spawnWorldOneOffs(vesta, { pois: [], stations: [], gates: [], dressing: [] });
    assert.equal(hauled.pos.x, buggyLocal.x + 500,
      'a wreck the player hauled off the buggy spot is not yanked back');
    assert.equal(hauled.pos.z, buggyLocal.z);
  }
});

test('world.js owns the pass end to end: spawn on dressing, tick in update, reset on strip', () => {
  const source = readFileSync(fileURLToPath(new URL('../src/systems/world.js', import.meta.url)), 'utf8');
  assert.match(source, /import \{[^}]*\bWORLD_ONE_OFFS\b[^}]*\} from '\.\.\/data\/worldOneOffs\.js';/,
    'the one-off data is imported, not duplicated');
  // The materialize scheduler interleaves a yield marker between dressing passes; the pin is
  // that one-offs run in the same dressing sequence directly after wreck aftermath, not that
  // no scheduler beat sits between the calls.
  assert.match(source, /this\._spawnWreckAftermathDressing\(sector, active, paletteClass\);\s*\n\s*(?:yield 'materialize:dressing-wrecks';\s*\n\s*)?this\._spawnWorldOneOffs\(sector, active\);/,
    'the one-off pass runs with the other dressing passes on sector activation');
  assert.match(source, /this\._tickWorldOneOffSpin\(dt, state\);/,
    'the spin ticks inside world.update');
  assert.match(source, /active\.worldOneOffSpins = \[\];/,
    'the spin list resets with the sector dressing on deactivation');
});

test('every placed set piece resolves an authored body — a named prop can never go invisible', async () => {
  const { resolvePlaceFileForEntity } = await import('../src/render/partsLibrary.js');
  const { system, dressingRows } = bootOneOffHarness();

  for (const sector of SECTORS) {
    const active = { pois: [], stations: [], gates: [], dressing: [] };
    system._spawnWorldOneOffs(sector, active);
  }
  assert.ok(dressingRows().length >= 12, 'all one-off rows spawn across the sectors');
  for (const prop of dressingRows()) {
    const pid = String(prop.data.placeId || '');
    // CR-BERTH-2: the Afterwake slip's crib rows are procedural kit — `alien_growth_*` and
    // `machine_*` placeIds author geometry in buildFallbackPlaceProp, not a GLB file. The
    // census' no-invisible-prop law holds through the same prefix the renderer resolves on.
    if (pid.startsWith('alien_growth_') || pid.startsWith('machine_')) {
      assert.ok(
        prop.data.berthId != null || prop.data.worldOneOff === true || prop.data.poi === true
          || prop.data.landmark === true || prop.data.activityObjectSlotId != null,
        `${prop.data.name || pid} (${pid}) is a procedural prop — it must arrive on an authored claim`,
      );
      continue;
    }
    assert.ok(
      resolvePlaceFileForEntity({ type: 'fx', data: prop.data }),
      `${prop.data.name || prop.data.placeId} (${prop.data.placeId}) must resolve a place file`,
    );
  }

  // A landmark POI may name a body that lives only in the family maps: the marker is a
  // deliberate authored placement, so the family file must resolve — or the scanner leads the
  // player to a marker floating over empty space.
  assert.ok(
    resolvePlaceFileForEntity({
      type: 'fx',
      data: { poi: true, landmark: true, placeId: 'place_maintenance_gantry' },
    }),
    'a landmark POI naming a family-map body must still resolve its authored file',
  );

  // The gate stays shut for rows it was built for: an undecorated dressing row naming a family
  // id still resolves nothing — random census dressing must not leak into authored families.
  assert.equal(
    resolvePlaceFileForEntity({ type: 'fx', data: { placeId: 'place_maintenance_gantry' } }),
    null,
    'a bare dressing row without the family or set-piece flags stays unadmitted',
  );
});
