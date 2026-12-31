import test from 'node:test';
import assert from 'node:assert/strict';
import { FLIGHT_PASSAGES, passagePoint, passageBest, passageFreight, PASSAGE_ENTRY, PASSAGE_EXIT, PASSAGE_DEPTH } from '../src/data/flightPassages.js';
import { SECTORS } from '../src/data/sectors.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { chartZoneAt } from '../src/data/sectorZones.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world } from '../src/systems/world.js';
import { combat } from '../src/systems/combat.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { stepChaseFlight, levelChaseFlight } from '../src/core/flight/chaseFlight.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { heightSweep } from '../src/core/physics/projectileSweep.js';
import { approachPassage, materializePassage } from '../src/world/flightPassageLayout.js';
import { observePassage } from '../src/world/flightPassageRun.js';
import { dropDressingSector } from '../src/world/dressingTable.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { missions } from '../src/systems/missions.js';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';

function rig(site) {
  const state = createGameState(47), bus = createBus(), helpers = {};
  const ctx = { state, bus, helpers };
  Object.create(core).init(ctx);
  const sys = Object.assign(Object.create(world), ctx);
  const sector = SECTORS.find(s => s.id === site.sectorId);
  state.mode = 'flight';
  state.world.currentSectorId = sector.id;
  state.world.sectors = { [sector.id]: sector };
  const active = state.world.activeSector = sys._emptySectorBag();
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), sector.id);
  const ship = helpers.spawnEntity(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, pos: at(0, PASSAGE_ENTRY), rot: site.rot + Math.PI / 2,
  }));
  state.playerId = ship.id;
  materializePassage(sys, sector, active);
  const rows = state.world.dressing.rows.filter(e => e.data.passageId === site.id);
  const load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  return { state, ctx, ship, active, rows, load, at, sys, sector, bus };
}

test('every sector charts the open mouth and mounts one physical, recoverable load with its own stable ID', () => {
  assert.deepEqual(FLIGHT_PASSAGES.map(s => s.sectorId).sort(), SECTORS.map(s => s.id).sort());
  assert.equal(new Set(FLIGHT_PASSAGES.map(s => s.name)).size, SECTORS.length);
  for (const site of FLIGHT_PASSAGES) {
    const { rows, at, sys, sector, active, state, load } = rig(site);
    assert.equal(chartZoneAt(site.sectorId, site.entry.x, site.entry.z)?.id, 'zone_' + site.id);
    assert.equal(site.spans[0][1], 0);
    assert.deepEqual(site.bars[0].slice(1, 3), [0, 0]);
    assert.ok(site.flank.length >= 2);
    assert.ok(['shield', 'boost', 'charge'].includes(site.tactic));
    materializePassage(sys, sector, active);
    assert.equal(rows.length, site.bars.length);
    for (const [i, row] of rows.entries()) {
      const [, x, z] = site.bars[i];
      const pt = passagePoint(site, x, z);
      assert.ok(Math.hypot(pt.x, pt.z) + row.radius < sector.worldRadius, site.name);
      assert.deepEqual(row.pos, at(x, z));
      assert.ok(row.collides && resolveCollisionProxyManifest(row), row.data.worldRecordId);
      assert.equal(!!row.data.passageKeel, x === 0);
    }
    assert.equal(load.mass, site.load[3]);
    assert.ok(load.data.masslineTetherable && load.data.worldRecordId && load.mass < 100);
    assert.equal(load.data.salvagePool[site.load[5]], site.load[6]);
    assert.equal(state.entityList.filter(e => e.data?.oneOffId === site.id + '_load').length, 1);
    const totalRows = state.world.dressing.rows.length;
    assert.equal(dropDressingSector(state, sector.id), totalRows);
    assert.equal(state.world.dressing.rows.length, 0);
  }
});

const still = { x: 0, y: 0, z: 0 };
const approach = [0, PASSAGE_ENTRY], exit = [0, PASSAGE_EXIT];

test('pilots can wait at the chart handoff and study the entrance clear of the local burn', () => {
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    const sector = SECTORS.find(s => s.id === site.sectorId);
    for (const zone of sector.hazards || []) {
      if (zone.type !== 'radiation' || !zone.center) continue;
      // The flight director brakes 38 m before the white lights. Cover
      // the entire starting circle to allow for coasting and large hulls.
      for (const z of [PASSAGE_ENTRY - 38, PASSAGE_ENTRY, ...(site.flank ? [PASSAGE_EXIT] : [])]) {
        const pt = passagePoint(site, 0, z);
        const clearance = Math.hypot(pt.x - zone.center.x, pt.z - zone.center.z) - zone.radius;
        assert.ok(clearance >= 72, site.name + ' at ' + z + ' has ' + clearance + ' m');
      }
    }
  }
});

test('Adventure spends no remote body IDs on entry and opens each run once on approach, clear of fixed terrain', () => {
  const state = createGameState(73311), bus = createBus(), helpers = {};
  state.mode = 'flight';
  state.meta.seed = 73311;
  const ctx = { state, bus, helpers, registry: null };
  Object.create(core).init(ctx);
  const pilot = helpers.spawnEntity(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, pos: { x: 0, z: 0 },
  }));
  state.playerId = pilot.id;
  const sys = Object.create(world);
  sys.init(ctx);
  const blocked = [];
  for (const site of FLIGHT_PASSAGES) {
    sys.enterSector(site.sectorId);
    const rows = state.world.dressing.rows;
    const loads = () => state.entityList.filter(e => e.data?.oneOffId === site.id + '_load');
    assert.equal(loads().length, 0, site.name + ' minted a load at entry');
    Object.assign(pilot.pos, sectorLocalToGlobalForSector(passagePoint(site, 0, -1700), site.sectorId));
    const nextId = state.nextEntityId;
    approachPassage(sys);
    assert.equal(state.nextEntityId, nextId);
    assert.ok(!rows.some(e => e.data.passageId === site.id));
    Object.assign(pilot.pos, sectorLocalToGlobalForSector(site.entry, site.sectorId));
    approachPassage(sys);
    approachPassage(sys);
    assert.equal(loads().length, 1, site.name);
    assert.equal(rows.filter(e => e.data.passageId === site.id).length, site.bars.length);
    const points = [approach, ...site.flank, exit, approach].map(([x, z]) =>
      sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId));
    for (const p of points) {
      if (!state.world.sectors[site.sectorId].interiorHost) assert.equal(sectorMembershipAtGlobal(p), site.sectorId);
    }
    for (const e of [...rows, ...state.entityList, ...(state.world.asteroidField?.rocks || [])]) {
      if (!e.pos || e.alive === false || e.collides === false || e.physicsBody === false
        || e.type === 'ship' || e.data?.passageId || e.data?.oneOffId === site.id + '_load') continue;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], dx = b.x - a.x, dz = b.z - a.z;
        const x = e.pos.x - a.x, z = e.pos.z - a.z;
        const t = Math.min(1, Math.max(0, (x * dx + z * dz) / (dx * dx + dz * dz)));
        if (Math.hypot(x - t * dx, z - t * dz) < (e.radius || 0) + 16) {
          blocked.push([site.name, i, e.data?.name || e.type]);
          break;
        }
      }
    }
  }
  assert.deepEqual(blocked, []);
});

test('Rapier Kestrel hits every horizontal span at combat height, clears the dive and each turn of the bypass', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const problems = [];
  let revision = 0;
  try {
    for (const site of FLIGHT_PASSAGES) {
      const { ship, rows, load, at } = rig(site);
      const route = [approach, ...site.flank, exit];
      function cast(a, b, height) {
        const start = at(...a), end = at(...b);
        const v = { x: end.x - start.x, y: 0, z: end.z - start.z };
        const pilot = { ...ship, pos: start, id: 900000 + ++revision, rot: Math.atan2(v.z, v.x) };
        owner.syncFromEntityLayers(rows, [pilot, load], revision, null, { budgetMints: false });
        const hull = owner.records.get(pilot.id);
        assert.equal(hull.proxyId, 'skin:ship_kestrel:polygon');
        const hits = [];
        for (const e of [...rows, load]) {
          const rec = owner.records.get(e.id);
          assert.ok(rec?.colliders.length, site.name + ' ' + e.id);
          if (rec.colliders.some(c => hull.colliders.some(h => {
            const pos = h.translation();
            pos.y += height;
            return c.castShape(still, h.shape, pos, h.rotation(), v, 0, 1, true);
          }))) hits.push(e.data.worldRecordId);
        }
        return hits;
      }
      const level = cast(approach, exit, 0);
      if (level.length !== site.spans.length) problems.push([site.name, 'level', level]);
      const low = cast(approach, exit, PASSAGE_DEPTH);
      if (low.length) problems.push([site.name, 'dive', low]);
      for (let i = 1; i < route.length; i++) {
        const hits = cast(route[i - 1], route[i], 0);
        if (hits.length) problems.push([site.name, 'turn', i, hits]);
      }
      // A later sector may reuse the same numeric IDs. Retire the old bodies.
      owner.syncFromEntityLayers([], [], ++revision, null, { budgetMints: false });
    }
  } finally { owner.dispose(); }
  assert.deepEqual(problems, []);
});

test('the freight and a pilot alongside have a way out to the nearest start, clear of the real hulls', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry:false });
  let revision = 0;
  try {
    for (const site of FLIGHT_PASSAGES) {
      const { ship, rows, load, at } = rig(site);
      owner.syncFromEntityLayers(rows, [ship, load], ++revision, null, { budgetMints:false });
      const body = owner.records.get(ship.id).body.translation();
      const shapes = rows.flatMap(row => owner.records.get(row.id).colliders);
      const path = site.towPath;
      assert.deepEqual(path[0], site.load.slice(1, 3));
      assert.deepEqual(path.at(-1), [0, site.load[2] > 0 ? PASSAGE_EXIT + 30 : PASSAGE_ENTRY - 30]);
      let width = Infinity;
      function check([x, z], [tx, tz]) {
        // Sample every four metres. Even midway between samples this
        // reserves at least 22 m about the centre for a 12 m load.
        const n = Math.ceil(Math.hypot(tx - x, tz - z) / 4);
        for (let i = 0; i <= n; i++) {
          const p = at(x + (tx - x) * i/n, z + (tz - z) * i/n);
          const from = { x:p.x - ship.pos.x + body.x, y:body.y, z:p.z - ship.pos.z + body.z };
          for (const shape of shapes) {
            const q = shape.projectPoint(from, true).point;
            width = Math.min(width, Math.hypot(q.x - from.x, q.y - from.y, q.z - from.z));
          }
        }
      }
      for (let i = 1; i < path.length; i++) check(path[i - 1], path[i]);
      const [x, z] = path[0];
      check([x - 30 * Math.sign(x), z], path[1]);
      assert.ok(width >= 24, site.name + ' clearance ' + width);
      owner.syncFromEntityLayers([], [], ++revision, null, { budgetMints:false });
    }
  } finally { owner.dispose(); }
});

test('the monoliths stop ships and fire at the same faces above and below the combat plane', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry:false });
  let revision = 0, stones = 0;
  try {
    for (const site of FLIGHT_PASSAGES) {
      const rows = rig(site).rows.filter(row => row.data.passageStoneScale);
      if (!rows.length) continue;
      owner.syncFromEntityLayers(rows, [], ++revision, null, { budgetMints:false });
      for (const row of rows) {
        const tag = row.data.worldRecordId;
        const rec = owner.records.get(row.id);
        assert.equal(rec.colliders.length, 1, tag);
        const manifest = resolveCollisionProxyManifest(row);
        stones++;
        for (const f of [-1.1, -.4, 0, .4, 1.1]) {
          const y = f * row.radius;
          const start = { x:row.pos.x - 120, y, z:row.pos.z - 90 };
          const end = { x:row.pos.x + 120, y, z:row.pos.z + 90 };
          const ray = new owner.RAPIER.Ray(start, { x:.8, y:0, z:.6 });
          const native = rec.colliders[0].castRayAndGetNormal(ray, 300, true);
          const bolt = {};
          const hit = heightSweep(bolt, row, manifest, start, end, 0, row.radius, false);
          assert.equal(hit, Math.abs(f) < 1, tag);
          assert.equal(!!native, hit, tag);
          if (!hit) continue;
          // Float32 world coordinates, including sectors far from the origin.
          assert.ok(Math.abs(native.timeOfImpact - bolt.t * 300) < .25, tag + ' ' + f);
          assert.ok(Math.abs(Math.hypot(bolt.nx, bolt.ny, bolt.nz) - 1) < .0001, tag);
        }
      }
      owner.syncFromEntityLayers([], [], ++revision, null, { budgetMints:false });
    }
  } finally { owner.dispose(); }
  assert.equal(stones, 42);
});

function instrument(f) {
  Object.create(flightV3).init(f.ctx);
  Object.create(combat).init(f.ctx);
  Object.assign(f.ship, { shield: 0, shieldMax: 100, cap: 0, capMax: 100, boost: { energy: 0, max: 100 } });
  const events = [];
  f.bus.on('flight:passage', e => events.push(e));
  return events;
}

function traverse(f, points, y, speed = 168) {
  const { ship, at, state, bus } = f;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0, y0 = y] = points[i - 1] || points[i], [x1, z1, y1 = y] = points[i];
    const count = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 30 / speed));
    for (let j = 1; j <= count; j++) {
      const t = j / count;
      Object.assign(ship.pos, at(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t), { y:y0 + (y1 - y0) * t });
      state.simTime += 1 / 30;
      state.tick += 2;
      observePassage(state, bus);
    }
  }
}

test('either direction pays through the real resource owners, including a swept fast pass, with no echo or instant farming', () => {
  for (const site of FLIGHT_PASSAGES) for (const reverse of [false, true]) {
    const f = rig(site), events = instrument(f);
    const path = reverse ? [exit, approach] : [approach, exit];
    const amount = () => f.ship.shield + f.ship.cap + f.ship.boost.energy;
    traverse(f, path, PASSAGE_DEPTH, 530);
    assert.equal(events[0]?.route, 'dive', site.name);
    assert.equal(amount(), 35);
    f.bus.emit('flight:passage', events[0]);
    assert.equal(amount(), 35);
    traverse(f, path.reverse(), PASSAGE_DEPTH);
    assert.equal(amount(), 35);
    f.state.simTime += 20;
    const level = [approach, ...site.flank, exit];
    traverse(f, reverse ? level.reverse() : level, 0);
    assert.equal(events.at(-1)?.route, 'flank', site.name);
    assert.equal(amount(), 55);
  }
});

test('the Freight Lift fills boost only for a live tow through the blue gap, from either end', () => {
  const site = FLIGHT_PASSAGES[0];
  for (const dir of [1, -1]) for (const fault of [null, 'wide', 'cut']) {
    const f = rig(site), credits = instrument(f), calls = [];
    const { ship, load, bus, state, at } = f;
    const id = 414;
    state.player.tether = { active:true, attachmentId:id, targetId:load.id };
    state.combat.attachments.byId[id] = { id, state:'active', ownerId:ship.id,
      ownerGeneration:ship.occupantGeneration, targetId:load.id, targetGeneration:load.occupantGeneration };
    bus.on('toast', e => calls.push(e));
    for (let z = -240; z <= 260; z += 5) {
      Object.assign(ship.pos, at(0, dir * z), { y:PASSAGE_DEPTH });
      Object.assign(load.pos, at(fault === 'wide' ? 53 : 0, dir * (z - 30)), { y:PASSAGE_DEPTH });
      if (fault === 'cut' && z === 100) state.player.tether.active = false;
      state.simTime += 1 / 30;
      observePassage(state, bus);
    }
    assert.equal(ship.boost.energy, fault ? 35 : 100);
    assert.equal(calls[0].text.startsWith('Full boost '), !fault);
    assert.equal(admitReceipt({ ...calls[0], state, combat:true }).admit, true);
    assert.equal(credits.length, 1);
    ship.boost.energy = 0;
    bus.emit('flight:passage', credits[0]);
    assert.equal(ship.boost.energy, 0);
  }
});

test('the last body through stops the tow clock, with one refill and no credit for a cut or skipped gate', () => {
  const site = FLIGHT_PASSAGES[2];
  function run(fault, prior) {
    const f = rig(site), events = instrument(f), calls = [];
    const { ship, load, bus, state, at } = f;
    const id = 414;
    const line = { id, state:'active', ownerId:ship.id, ownerGeneration:ship.occupantGeneration,
      targetId:load.id, targetGeneration:load.occupantGeneration };
    state.player.tether = { active:true, attachmentId:id, targetId:load.id };
    state.combat.attachments.byId[id] = line;
    if (prior) {
      state.story.flags[site.id + '_dive_tow_t'] = prior.tons;
      state.story.flags[site.id + '_dive_tow_cs'] = prior.cs;
    }
    bus.on('toast', e => calls.push(e));
    const read = () => passageFreight(state, site, 'dive');
    for (let z = -260; z <= 240; z += 5) {
      Object.assign(ship.pos, at(0, z), { y:-55 });
      Object.assign(load.pos, at(0, z - 50), { y:fault === 'skip' && z === 50 ? 0 : -55 });
      if (z === 180 && fault === 'cut') state.player.tether.active = false;
      if (z === 0 && fault === 'replace') state.combat.attachments.byId[id] = { ...line };
      if (z === -30 && fault === 'wrong life') line.targetGeneration++;
      if (z === 40 && fault === 'jump') load.pos.x += 400;
      if (z === 75 && fault === 'dead') load.alive = false;
      state.simTime += 1 / 30;
      state.tick += 2;
      observePassage(state, bus);
      if (z === -260) assert.deepEqual(state.passageLampView?.load, { beams:0, turns:0, hoops:0 });
      if (z === -85) {
        assert.equal(state.passageLampView.beams, 1);
        assert.equal(state.passageLampView.load.beams, 0);
      }
      if (z === 180) {
        assert.equal(events.length, 1);
        assert.deepEqual(read(), prior || null, 'pilot alone cannot finish for the trailing load');
        if (!fault) assert.equal(state.passageLampView.load.beams, 3);
        if (fault === 'cut') assert.equal(state.passageLampView, null);
      }
    }
    assert.equal(events.length, 1);
    if (fault === 'skip') assert.ok(calls.some(e => e.text === 'Tow missed 2'));
    if (!fault) {
      const tow = calls.find(e => e.text.startsWith('Tow '));
      assert.ok(tow);
      assert.equal(admitReceipt({ ...tow, state, combat:true }).admit, true);
      assert.ok(read().cs > passageBest(state, site, 'dive'));
    }
    return read();
  }
  const record = run();
  assert.equal(record.tons, 41);
  assert.deepEqual(run(null, { tons:33, cs:111 }), record, 'weight before speed');
  assert.deepEqual(run(null, { tons:41, cs:record.cs + 10 }), record, 'time breaks ties');
  const heavier = { tons:55, cs:803 };
  assert.deepEqual(run(null, heavier), heavier);
  for (const fault of ['cut', 'skip', 'replace', 'wrong life', 'jump', 'dead']) assert.equal(run(fault), null, fault);
});

test('the entrance can be studied at rest, then a timed low pass posts a readable callout and a saved record', () => {
  const site = FLIGHT_PASSAGES[0];
  const f = rig(site), credits = instrument(f), calls = [];
  const { state, bus } = f;
  bus.on('toast', payload => calls.push(payload));
  assert.equal(passageBest(state, site, 'dive'), 0);
  for (let i = 0; i < 674; i++) traverse(f, [approach], 0);
  traverse(f, [approach, exit], PASSAGE_DEPTH, 125);
  assert.equal(calls.length, 1);
  const best = passageBest(state, site, 'dive');
  assert.ok(best > 280 && best < 300);
  assert.match(calls[0].text, /^Dive 2\.\d{2}s \+boost$/);
  assert.equal(admitReceipt({ ...calls[0], state, combat:true }).admit, true);
  traverse(f, [exit, approach], PASSAGE_DEPTH, 210);
  const faster = passageBest(state, site, 'dive');
  assert.ok(faster > 0 && faster < best);
  assert.equal(credits.length, 1, 'the time improves during the recharge without paying twice');
  assert.match(calls[1].text, /best$/);
  traverse(f, [approach, exit], PASSAGE_DEPTH, 115);
  assert.equal(passageBest(state, site, 'dive'), faster);
  assert.doesNotMatch(calls[2].text, /best|boost/);
  traverse(f, [exit, ...site.flank.slice().reverse(), approach], 0, 130);
  assert.ok(passageBest(state, site, 'flank') > best);
  const save = Object.assign(Object.create(missions), f.ctx).serialize();
  const resume = rig(site);
  Object.assign(Object.create(missions), resume.ctx).deserialize(JSON.parse(JSON.stringify(save)));
  for (const route of ['dive','flank']) {
    assert.equal(passageBest(resume.state, site, route), passageBest(state, site, route));
    assert.equal(passageBest(resume.state, FLIGHT_PASSAGES[1], route), 0);
  }
});

test('the flight worker sends each earned light once, from either end, and clears an interrupted run', async t => {
  const { page, worker, flush } = await workerIntentLane(t);
  const { state, registry, runtime } = worker, site = FLIGHT_PASSAGES[2];
  state.mode = page.state.mode = 'flight';
  state.world.currentSectorId = site.sectorId;
  const owner = registry.get('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  const ship = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, player: state.player, team: 0, pos: at(0, PASSAGE_ENTRY),
  }));
  state.playerId = ship.id;
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  const f = { state, ship, at, bus:worker.bus };
  for (const dir of [1, -1]) {
    traverse(f, [dir > 0 ? approach : exit, [0, -dir * 56]], -62, 420);
    await flush();
    const first = state.passageLampView;
    assert.deepEqual(page.state.passageLampView, { id:site.id, dir, beams:1, turns:0, hoops:0 });
    traverse(f, [[0, -dir * 52]], -62);
    assert.equal(state.passageLampView, first);
    traverse(f, [[0, -dir * 52], [0, dir * 62]], -62);
    await flush();
    assert.equal(page.state.passageLampView.beams, 2);
    state.nav.autopilot.active = true;
    observePassage(state, worker.bus);
    await flush();
    assert.equal(page.state.passageLampView, null);
    state.nav.autopilot.active = false;
  }
  const load = state.entityList.find(e => e.data?.oneOffId === site.id + '_load');
  const id = 461;
  state.player.tether = { active:true, targetId:load.id, attachmentId:id };
  state.combat.attachments.byId[id] = { id, state:'active', ownerId:ship.id,
    ownerGeneration:ship.occupantGeneration, targetId:load.id, targetGeneration:load.occupantGeneration };
  for (let z = -260; z <= -80; z += 10) {
    Object.assign(load.pos, at(0, z - 40), { y:-62 });
    traverse(f, [[0, z]], -62);
  }
  await flush();
  assert.equal(page.state.passageLampView.beams, 1);
  assert.deepEqual(page.state.passageLampView.load, { beams:0, turns:0, hoops:0 });
  Object.assign(load.pos, at(0, -85), { y:-62 });
  traverse(f, [[0, -55]], -62);
  await flush();
  assert.equal(page.state.passageLampView.load.beams, 1);
  state.player.tether.active = false;
  observePassage(state, worker.bus);
  await flush();
  assert.equal(page.state.passageLampView.load, undefined);
});

test('the first missed gate counts from the entrance without treating ordinary flyovers as attempts', () => {
  for (const reverse of [false, true]) {
    const site = FLIGHT_PASSAGES[2], f = rig(site), events = instrument(f), calls = [];
    const start = reverse ? exit : approach, end = reverse ? approach : exit;
    f.bus.on('toast', e => calls.push(e));
    traverse(f, [start, end], 80);
    traverse(f, [end, start], -29);
    assert.deepEqual(calls.map(e => e.text), ['Missed beam 1']);
    const d = reverse ? -1 : 1;
    traverse(f, [start, [0, -d*70], [57, 0], [0, d*70], end], -56);
    const bends = reverse ? [...site.flank].reverse() : site.flank;
    traverse(f, [start, bends[0], [0, 35], bends[3], end], 0);
    assert.deepEqual(calls.map(e => e.text), ['Missed beam 1', 'Missed beam 2', 'Missed turn 2']);
    assert.ok(calls.every(e => admitReceipt({ ...e, state:f.state, combat:true }).admit));
    assert.equal(events.length, 0);
  }
});

test('a crest needs the height and width of each green aperture in order, in either direction', () => {
  const crests = FLIGHT_PASSAGES.filter(site => site.crest);
  assert.equal(crests.length, 6);
  for (const site of crests) for (const reverse of [false, true]) {
    const path = [approach, ...site.crest.map(([z, y]) => [0, z, y]), exit];
    if (reverse) path.reverse();
    const f = rig(site), events = instrument(f);
    // A collision-free cruise high above the deck is not the manoeuvre.
    traverse(f, [path[0], path.at(-1)], 143);
    assert.equal(events.length, 0, site.name);
    const miss = path.map(p => [...p]);
    const messages = [];
    f.bus.on('toast', e => messages.push(e.text));
    miss[2][0] = 38;
    traverse(f, miss, 0);
    assert.equal(messages.at(-1), 'Missed hoop 2');
    assert.equal(events.length, 0);
    miss[2][0] = 0;
    miss[2][2] -= 40;
    traverse(f, miss, 0);
    assert.equal(events.length, 0);
    traverse(f, path, 0, 440);
    assert.equal(events[0]?.route, 'crest', site.name);
    assert.equal(f.ship.shield + f.ship.cap + f.ship.boost.energy, 50);
    assert.ok(passageBest(f.state, site, 'crest') > 0);
    assert.equal(passageBest(f.state, site, 'dive'), 0);
  }
});

test('autopilot, a flyover, skipping a turn, teleport and a dead hull do not count', () => {
  const f = rig(FLIGHT_PASSAGES[2]), events = instrument(f);
  f.state.nav.autopilot.active = true;
  traverse(f, [approach, exit], PASSAGE_DEPTH);
  f.state.nav.autopilot.active = false;
  traverse(f, [approach, exit], 70);
  traverse(f, [exit, [-290, 5], approach], 0);
  traverse(f, [approach, exit], PASSAGE_DEPTH, 30000);
  f.ship.alive = false;
  traverse(f, [exit, approach], PASSAGE_DEPTH);
  assert.deepEqual(events, []);
});

for (const y of [-52, 92]) test('release and switching overhead hold Y ' + y + ' until clear of the deck', () => {
  const f = rig(FLIGHT_PASSAGES[2]), { ship, state, at } = f;
  Object.assign(ship.pos, at(0, 0), { y });
  ship.vel.y = 0;
  for (let i = 0; i < 60; i++) {
    if (i < 30) stepChaseFlight(ship, state, { turn: 0 }, 0, 1 / 60, 1);
    else levelChaseFlight(ship, 1 / 60, state);
    assert.equal(ship.vel.y, 0);
  }
  stepChaseFlight(ship, state, { turn: 0 }, -Math.sign(y), 1 / 60, 1);
  assert.ok(ship.vel.y * y < 0, 'manual pitch can always return to the deck');
  ship.vel.y = 0;
  Object.assign(ship.pos, at(...exit));
  levelChaseFlight(ship, 1 / 60, state);
  assert.ok(ship.vel.y * y < 0);
});
