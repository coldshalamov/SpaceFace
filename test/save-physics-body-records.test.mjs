// The save envelope's physics section is schema-5 body records, not a Rapier snapshot. Real owner,
// real Rapier; legacy payloads come from test/fixtures (captured from the retired exporter at HEAD
// f173c4f2834, not hand-made).
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { session } from './helpers/continueFlight.mjs';
import { campaignStore } from './helpers/campaignStore.mjs';
import { createSg02DynamicBodyOwner, normalizePhysicsSavePayload } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { save } from '../src/save/saveSystem.js';
import { validatePhysicsSavePayload } from '../src/save/physicsSaveValidation.js';
import { handleSaveWorkerRequestAsync } from '../src/save/saveWorker.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';

const DT = 1 / 60;
const clone = v => JSON.parse(JSON.stringify(v));
const fixture = name => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

function actor(id, x, z, o = {}) {
  const r = o.r || 3, mass = o.mass || 24;
  return { id, type: o.type || 'asteroid', alive: true, isPlayer: !!o.isPlayer, radius: r, mass,
    pos: { x, z }, prevPos: { x, z }, vel: { x: o.vx || 0, z: o.vz || 0 }, rot: o.rot || 0, angVel: o.w || 0,
    data: o.type === 'ship' ? { defId: 'ship_kestrel' } : {}, flags: {},
    physicsBody: { schemaVersion: 1, radius: r, mass, inertiaY: mass * 2, dynamic: true, shape: 'ball', ccd: false, revision: 0 } };
}
function field(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(actor(i + 1, (i % 11) * 40 - 200, Math.floor(i / 11) * 40 - 200, {
      type: i < 2 ? 'ship' : 'asteroid', isPlayer: i === 0, r: i < 2 ? 4 : 3 + (i % 5),
      vx: i % 3 === 0 ? 14 + (i % 7) : 0, vz: i % 4 === 0 ? -9 : 0, w: i % 5 === 0 ? 0.8 : 0, rot: (i % 7) * 0.3 }));
  }
  return out;
}
async function world(entities, { law = null } = {}) {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  if (law) owner.setFloorLaw(law);
  owner.syncFromEntities(entities);
  return owner;
}
function run(owner, entities, ticks) {
  for (let i = 0; i < ticks; i++) { owner.syncFromEntities(entities); owner.step(DT); owner.drainContactImpacts(); }
}
function facade(owner, entities) {
  const state = createGameState(44);
  state.mode = 'flight'; state.tick = 12;
  state.entityList = entities; state.entities = new Map(entities.map(e => [e.id, e]));
  state.playerId = entities[0]?.id;
  const system = Object.create(physics);
  system.init({ state, bus: createBus(), helpers: {} });
  system._sg02 = owner;
  return system;
}
const identity = ids => new Map(ids.map(id => [String(id), id]));
const poseOf = e => [e.pos.x, e.pos.z, e.vel.x, e.vel.z, e.rot, e.angVel];

test('121-body save: the physics read is a pure table read, <= 1 ms, and the capture slice <= 4 ms cold and warm', async () => {
  const ents = field(121), owner = await world(ents);
  try {
    run(owner, ents, 120);
    const system = facade(owner, ents);
    const harness = Object.create(save);
    harness.state = system.state;
    harness.registry = { get: name => (name === 'physics' ? system : null) };
    const slice = () => { const t = performance.now(); const p = harness._serializeNativePhysics(); return { ms: performance.now() - t, p }; };
    const cold = slice();
    assert.equal(cold.p.schema, 5);
    assert.equal(Object.keys(cold.p.bodies).length, 121);
    assert.ok(cold.ms <= 4, `cold capture slice ${cold.ms.toFixed(2)} ms`);
    let warmWorst = 0, readWorst = 0;
    for (let i = 0; i < 8; i++) {
      warmWorst = Math.max(warmWorst, slice().ms);
      const t = performance.now(); system.serialize(); readWorst = Math.max(readWorst, performance.now() - t);
    }
    assert.ok(warmWorst <= 4, `warm capture slice ${warmWorst.toFixed(2)} ms`);
    assert.ok(readWorst <= 1, `physics read ${readWorst.toFixed(3)} ms`);
    assert.equal(validatePhysicsSavePayload(cold.p).ok, true);
    assert.ok(JSON.stringify(cold.p).length < 64 * 1024, 'body records are tens of KB, not a solver snapshot');
    console.log(`# 121 bodies: cold ${cold.ms.toFixed(2)} ms, warm worst ${warmWorst.toFixed(2)} ms, read ${readWorst.toFixed(3)} ms, ${JSON.stringify(cold.p).length} bytes`);
  } finally { owner.dispose(); }
});

test('saving a permanently awake pilot skips the native sleep query', async t => {
  const entities = field(2), owner = await world(entities);
  try {
    run(owner, entities, 2);
    const pilot = owner.records.get(1);
    assert.equal(pilot._createdCanSleep, false);
    const sleep = t.mock.method(pilot.body, 'isSleeping');
    assert.equal(owner.exportBodyRecords().bodies[1].sleeping, false);
    assert.equal(sleep.mock.callCount(), 0);
  } finally { owner.dispose(); }
});

test('a planar save skips the empty line iterator and reads each recoil source once', async t => {
  const entities = field(12), owner = await world(entities);
  try {
    const system = facade(owner, entities);
    const iterator = t.mock.method(owner.attachments, Symbol.iterator);
    let reads = 0;
    for (const entity of entities) {
      const body = entity.physicsBody;
      Object.defineProperty(entity, 'physicsBody', { configurable: true, get() { reads++; return body; } });
    }
    const native = owner.exportBodyRecords();
    const nativeReads = reads;
    reads = 0;
    const saved = system.serialize();
    assert.deepEqual(saved, native, 'a quiet field needs no recoil sidecar');
    assert.equal(reads - nativeReads, entities.length, 'one recoil check per entity');
    assert.equal(iterator.mock.callCount(), 0);
    assert.deepEqual(saved.attachments, {});
    assert.deepEqual(saved.attachmentOrder, []);
  } finally { owner.dispose(); }
});

test('export is pure: it does not touch the live world and repeated exports are identical', async () => {
  const ents = field(40), owner = await world(ents);
  try {
    run(owner, ents, 60);
    const world0 = owner.world, a = clone(owner.exportBodyRecords()), b = clone(owner.exportBodyRecords());
    assert.equal(owner.world, world0);
    assert.deepEqual(a, b);
    assert.deepEqual(a.bodyOrder, [...owner.records.keys()].map(String));
  } finally { owner.dispose(); }
});

test('a rejected native reload leaves the live pose, momentum and tow endpoints untouched', async () => {
  const ents = field(2), owner = await world(ents);
  try {
    assert.ok(owner.createAttachment({ attachmentId: 'tow', ownerId: 1, targetId: 2, restLength: 40 }));
    const records = owner.exportBodyRecords();
    Object.assign(records.bodies[1], { x: 71, z: 82, vx: 5, vz: -6, yaw: 1.3, wy: 0.15 });
    const before = clone(ents), liveWorld = owner.world, line = owner.attachments.get('tow');
    Object.defineProperty(ents[1], 'physicsSleeping', { value: true, writable: false });
    assert.throws(() => owner.rebuildWorldFromEntities(ents, {
      bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity([1, 2]),
    }), /entity_mirror_not_writable/);
    assert.equal(owner.world, liveWorld);
    assert.equal(owner.attachments.get('tow'), line);
    assert.deepEqual(poseOf(ents[0]), poseOf(before[0]));
    assert.deepEqual(ents[0].prevPos, before[0].prevPos);
    assert.equal(ents[1].physicsSleeping, true);
  } finally { owner.dispose(); }
});

test('a pose setter that stores then throws rolls back its own write and earlier body changes', async () => {
  const ents = field(2), owner = await world(ents);
  try {
    const records = owner.exportBodyRecords(), before = clone(ents), liveWorld = owner.world;
    Object.assign(records.bodies[1], { x: 45, z: 89, vx: 23, wy: 1.2 });
    records.bodies[2].yaw = 2;
    let rot = ents[1].rot;
    Object.defineProperty(ents[1], 'rot', {
      get: () => rot,
      set(value) {
        rot = value;
        if (rot === 2) throw new Error('late pose failure');
      },
    });
    assert.throws(() => owner.rebuildWorldFromEntities(ents, {
      bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity([1, 2]),
    }), /late pose failure/);
    assert.equal(owner.world, liveWorld);
    assert.deepEqual(ents.map(poseOf), before.map(poseOf));
    assert.deepEqual(ents[0].prevPos, before[0].prevPos);
  } finally { owner.dispose(); }
});

test('a superseded row cannot copy stale scratch transforms onto a new body life', async () => {
  const ents = field(1), owner = await world(ents);
  try {
    const drive = owner.rebuildWorldFromEntitiesSteps(ents, {
      bodyRecords: owner.exportBodyRecords(), bodyRecordsTick: 12, entityIdRemap: identity([1]),
    });
    for (const beat of drive) if (beat === 'native-rebuild-mirrored') {
      const ship = ents[0];
      ship.occupantGeneration = 2;
      ship.pos.x = 91;
      ship.vel.x = 52;
      ship.rot = 0.7;
    }
    assert.deepEqual([ents[0].pos.x, ents[0].vel.x, ents[0].rot], [91, 52, 0.7]);
  } finally { owner.dispose(); }
});

test('saved poses win over coincident spawn nudges and the line binds to the published entities', async () => {
  const ents = field(2), owner = await world(ents);
  try {
    assert.ok(owner.createAttachment({ attachmentId: 'tow', ownerId: 1, targetId: 2, restLength: 40 }));
    const records = owner.exportBodyRecords(), expected = poseOf(ents[1]);
    Object.assign(ents[1].pos, ents[0].pos);
    owner.rebuildWorldFromEntities(ents, {
      bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity([1, 2]),
    });
    assert.deepEqual(poseOf(ents[1]), expected);
    assert.deepEqual(ents[1].prevPos, ents[1].pos);
    const line = owner.attachments.get('tow');
    assert.equal(line.ownerEntity, ents[0]);
    assert.equal(line.targetEntity, ents[1]);
  } finally { owner.dispose(); }
});

test('a planar reload preserves the exact native heading and still corrects a one-ULP yaw change', async t => {
  const entities = [actor(1, 0, 0, { rot: Math.PI / 2 }), actor(2, 40, 0, { rot: 0.5 })];
  const owner = await world(entities);
  t.after(() => owner.dispose());
  const heading = id => {
    const q = owner.records.get(id).body.rotation();
    return [q.y, q.w];
  };
  const original = entities.map(e => heading(e.id));
  const records = clone(owner.exportBodyRecords());
  const loaded = clone(entities);
  loaded[1].rot += 2 ** -24; // Next f32 after 0.5, enough to move the native rotation.
  assert.notEqual(Math.fround(-Math.sin(loaded[1].rot / 2)), original[1][0]);
  owner.rebuildWorldFromEntities(loaded, { bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity([1, 2]) });
  owner.syncFromEntities(loaded);
  assert.equal(loaded[1].rot, entities[1].rot);
  assert.deepEqual(heading(2), original[1], 'a regenerated body takes the saved heading');
  assert.deepEqual(heading(1), original[0], 'an unchanged descriptor must not be normalized twice');
});

test('reload rebuilds Rapier on the one path and replays identically N times', async () => {
  const ents = field(60), source = await world(ents);
  try {
    run(source, ents, 90);
    const records = clone(source.exportBodyRecords()), saved = clone(ents);
    const runs = [];
    for (let n = 0; n < 3; n++) {
      const loaded = clone(saved), owner = await world([]);
      try {
        for (const e of loaded) {
          e.vel.x = 0; e.vel.z = 0; e.rot = 0; e.angVel = 0;
        }
        owner.rebuildWorldFromEntities(loaded, { bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity(loaded.map(e => e.id)) });
        assert.equal(owner.records.size, 60);
        for (const e of loaded) {
          const row = records.bodies[String(e.id)];
          assert.deepEqual(poseOf(e), [row.x, row.z, row.vx, row.vz, row.yaw, row.wy],
            'a regenerated entity receives the planar pose and momentum its body record saved');
        }
        run(owner, loaded, 60);
        runs.push(loaded.map(poseOf));
      } finally { owner.dispose(); }
    }
    assert.deepEqual(runs[1], runs[0]);
    assert.deepEqual(runs[2], runs[0]);
  } finally { source.dispose(); }
});

test('a floor save reads the current pose once, including corrections after the step', async () => {
  const law = { ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 2600, halfZ: 2000 };
  const ents = field(121), owner = await world(ents, { law });
  try {
    run(owner, ents, 2);
    const rec = owner.records.get(3), body = rec.body;
    // Floor rescue and speed limiting can write to Rapier after the post-step table.
    body.setTranslation({ x: 3, y: 12.75, z: -5 }, true);
    body.setLinvel({ x: 2, y: -0.35, z: -7 }, true);
    body.setRotation({ x: 0.1, y: -0.2, z: 0.3, w: 0.9 }, true);
    body.setAngvel({ x: 0.5, y: -1.25, z: 0.75 }, true);

    // Keep the separate sleep verdict out of the pose read count.
    let reads = 0, saved;
    rec.body = Object.create(body, {
      handle: { get() { reads++; return body.handle; } },
      isSleeping: { value: () => body.isSleeping() },
    });
    try { saved = owner.exportBodyRecords(); } finally { rec.body = body; }
    assert.equal(reads, 1);
    let floors = 0;
    for (const [id, record] of owner.records) {
      if (!record.floorBody) { assert.equal(saved.bodies[id].floor, undefined); continue; }
      const b = record.body, q = b.rotation(), w = b.angvel();
      assert.deepEqual(saved.bodies[id].floor, {
        y: b.translation().y, vy: b.linvel().y, q: [q.x, q.y, q.z, q.w], w: [w.x, w.y, w.z],
      });
      floors++;
    }
    assert.equal(floors, 119);
  } finally { owner.dispose(); }
});

test('3D floor bodies keep height, tilt, spin and sleep through a reload', async () => {
  const law = Object.freeze({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 2600, halfZ: 2000 });
  const rock = (id, x) => ({ ...actor(id, x, 0, { r: 10, mass: 250 }), physicsBody: { schemaVersion: 1, radius: 10, mass: 250, inertiaY: 40000, dynamic: true, ccd: true, revision: 0 } });
  const ents = [rock(1, 0), rock(2, 300), rock(3, 600)];
  const source = await world(ents, { law });
  try {
    run(source, ents, 600);
    const records = clone(source.exportBodyRecords());
    const floorRows = Object.values(records.bodies).filter(r => r.floor);
    assert.equal(floorRows.length, 3, 'every loose body is a floor body here');
    assert.ok(Object.values(records.bodies).some(r => r.sleeping), 'a settled floor body is asleep in the record');
    const loaded = clone(ents), owner = await world([], { law });
    try {
      owner.rebuildWorldFromEntities(loaded, { bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity([1, 2, 3]) });
      let slept = 0;
      for (const e of loaded) {
        const saved = records.bodies[String(e.id)], rec = owner.records.get(e.id);
        assert.equal(rec.floorBody, true);
        const t = rec.body.translation();
        assert.ok(Math.abs(t.y - saved.floor.y) < 1e-4, `height ${t.y} vs ${saved.floor.y}`);
        const q = rec.body.rotation();
        assert.ok(Math.abs(q.w - saved.floor.q[3]) < 1e-5);
        const resting = saved.vx === 0 && saved.vz === 0 && saved.wy === 0 && saved.floor.vy === 0 && saved.floor.w.every(v => v === 0);
        if (saved.sleeping && resting) { slept++; assert.equal(rec.body.isSleeping(), true, 'a resting sleeper reloads asleep'); }
      }
      assert.ok(slept >= 1, 'at least one body settled and slept');
    } finally { owner.dispose(); }
  } finally { source.dispose(); }
});

test('legacy schema-4 payload captured from the retired exporter loads onto the rebuild path', async () => {
  const { planar121 } = fixture('physics-save-schema4.json');
  assert.equal(planar121.payload.schema, 4);
  const norm = normalizePhysicsSavePayload(planar121.payload);
  assert.equal(norm.rows.size, 121);
  assert.equal(norm.rows.get('1').isPlayer, true);
  const payload = clone(planar121.payload), ents = clone(planar121.entities).map(e => ({ ...actor(e.id, e.pos.x, e.pos.z), ...e, prevPos: { ...e.pos }, data: e.type === 'ship' ? { defId: 'ship_kestrel' } : {}, flags: {}, isPlayer: e.id === 1 }));
  payload.bodies['1'].contactEpisode = { lastTick: 100, cumulativeDeltaV: 4 };
  const owner = await world([]);
  try {
    owner.rebuildWorldFromEntities(ents, { bodyRecords: payload, bodyRecordsTick: 101, entityIdRemap: identity(ents.map(e => e.id)) });
    assert.equal(owner.records.size, 121);
    const rec = owner.records.get(1);
    assert.equal(rec._playerContactLastTick, 100);
    assert.equal(rec._playerContactCumulativeDeltaV, 4);
  } finally { owner.dispose(); }
});

test('legacy schema-3 payload loads too, and null / recoil-only / unknown shapes rebuild from scalars', async () => {
  const { planarSmall } = fixture('physics-save-schema3.json');
  assert.equal(planarSmall.payload.schema, 3);
  assert.equal(normalizePhysicsSavePayload(planarSmall.payload).rows.size, 6);
  for (const payload of [null, undefined, { anchoredRecoil: [] }, { schema: 1, snapshot: 'AAAA' }, { schema: 99 }]) {
    assert.equal(validatePhysicsSavePayload(payload).ok, true);
    assert.equal(normalizePhysicsSavePayload(payload), null);
    const ents = field(6), owner = await world([]);
    try {
      owner.rebuildWorldFromEntities(ents, { bodyRecords: payload, bodyRecordsTick: 12 });
      assert.equal(owner.records.size, 6);
    } finally { owner.dispose(); }
  }
});

test('hostile or malformed physics sections are refused before anything reads them', async () => {
  const ents = field(4), owner = await world(ents);
  try {
    run(owner, ents, 10);
    const good = clone(owner.exportBodyRecords());
    assert.equal(validatePhysicsSavePayload(good).ok, true);
    const bad = mutate => { const p = clone(good); mutate(p); return validatePhysicsSavePayload(p).ok; };
    assert.deepEqual(normalizePhysicsSavePayload(good).impactContacts, []);
    const pair = ['1', '2', 9.5];
    const saved = { ...good, impactContacts: [pair.slice()] };
    const retained = normalizePhysicsSavePayload(saved);
    saved.impactContacts[0][2] = 20;
    assert.deepEqual(retained.impactContacts, [pair], 'no late mutation of a parked restore');
    for (const contacts of [null, {}, [pair, pair], [['1', '1', 1]], [['2', '1', 1]],
      [['1', 'absent', 0]], [[1, '2', 0]], [['1', '2']], [['1', '2', -1]], [['1', '2', Infinity]]]) {
      assert.equal(bad(p => { p.impactContacts = contacts; }), false, JSON.stringify(contacts));
    }
    assert.equal(bad(p => { p.bodies['1'].x = NaN; }), false, 'JSON drops NaN to null, which is not a finite x');
    assert.equal(bad(p => { p.bodies['1'].x = 'one'; }), false);
    assert.equal(bad(p => { p.bodyOrder.pop(); }), false, 'order and bodies must agree');
    assert.equal(bad(p => { p.bodyOrder[1] = p.bodyOrder[0]; }), false);
    assert.equal(bad(p => { p.bodies['1'].extra = 1; }), false);
    assert.equal(bad(p => { p.attestations = {}; }), false, 'mixed formats');
    assert.equal(bad(p => { p.backend = 'other'; }), false);
    assert.equal(bad(p => { p.bodies['1'].contactEpisode = { lastTick: -1, cumulativeDeltaV: 0 }; }), false);
    assert.equal(bad(p => { p.bodies['1'].massScale = 0; }), false);
    assert.equal(bad(p => { p.bodies['1'].floor = { y: 1, vy: 0, q: [0, 0, 0], w: [0, 0, 0] }; }), false);
    const many = clone(good);
    for (let i = 0; i < 2100; i++) { many.bodyOrder.push('x' + i); many.bodies['x' + i] = many.bodies['1']; }
    assert.equal(validatePhysicsSavePayload(many).ok, false, 'more than 2048 bodies');
    const accessor = clone(good); Object.defineProperty(accessor, 'schema', { get: () => 5, enumerable: true });
    assert.equal(validatePhysicsSavePayload(accessor).reason, 'physics_save_accessor');
    const cyc = clone(good); cyc.bodies['1'].self = cyc;
    assert.equal(validatePhysicsSavePayload(cyc).ok, false);
    const proto = clone(good); Object.setPrototypeOf(proto.bodies['1'], { polluted: true });
    assert.equal(validatePhysicsSavePayload(proto).ok, false);
    assert.equal(validatePhysicsSavePayload([]).ok, false);
    assert.equal(validatePhysicsSavePayload('x').ok, false);
    // A body claim that does not match the loaded entity changes nothing about that entity.
    const loaded = clone(ents); loaded[0].isPlayer = false;
    const target = await world([]);
    try {
      const forged = clone(good); forged.bodies['1'].contactEpisode = { lastTick: 5, cumulativeDeltaV: 9 };
      forged.bodies['2'].x += 1;
      target.rebuildWorldFromEntities(loaded, { bodyRecords: forged, bodyRecordsTick: 12, entityIdRemap: identity([1, 2, 3, 4]) });
      assert.equal(target.records.get(1)._playerContactLastTick ?? null, null, 'a non-player gets no player contact budget');
    } finally { target.dispose(); }
  } finally { owner.dispose(); }
});

test('worker refuses malformed physics with the same verdict as the host', async () => {
  const physics = { schema: 5, attestations: [] };
  const result = await handleSaveWorkerRequestAsync({
    id: 13, type: 'encode', payload: { data: { physics } },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, validatePhysicsSavePayload(physics).reason);
  assert.equal(result.json, undefined);
});

test('Continue restores a saved tow in combat and on the physical bodies', async t => {
  const flight = await session();
  t.after(() => flight.dispose());
  const { state, saver, owner } = flight;
  saver.helpers.saveFileStore = (await campaignStore(t)).store;
  const id = state.player.tether.attachmentId;
  owner.update(DT, state);
  assert.ok(owner._sg02.attachments.has(id));
  assert.ok(await saver.saveAsync('quick'));
  assert.ok(await saver.load('quick'));
  const line = state.combat.attachments.byId[id];
  assert.equal(line.state, 'active');
  assert.equal(line.ownerId, state.playerId);
  assert.equal(line.targetId, state.player.tether.targetId);
  assert.equal(state.entities.get(line.targetId).data.name, 'Old rock');
  assert.equal(owner._sg02.attachments.size, 1);
  assert.ok(owner._sg02.attachments.has(id));
});

test('a rigid latch mount (rest length 0) keeps rest length 0 through a body-record reload', async () => {
  const ents = [actor(1, 0, 0, { type: 'ship', isPlayer: true, r: 4 }), actor(2, 12, 0, { r: 3 })];
  const source = await world(ents);
  try {
    assert.ok(source.createAttachment({ attachmentId: 'latch-1', defId: 'rigid_latch', ownerId: 1, targetId: 2, restLength: 0 }), 'the mount is created');
    assert.equal(source.attachments.get('latch-1').restLength, 0, 'a finite zero rest length is kept at creation');
    run(source, ents, 5);
    const records = clone(source.exportBodyRecords()), saved = clone(ents);
    assert.equal(records.attachments['latch-1'].restLength, 0);
    const owner = await world([]);
    try {
      owner.rebuildWorldFromEntities(saved, { bodyRecords: records, bodyRecordsTick: 12, entityIdRemap: identity(saved.map(e => e.id)) });
      const restored = owner.attachments.get('latch-1');
      assert.ok(restored, 'the mount is restored');
      assert.equal(restored.restLength, 0, 'a rigid mount comes back rigid, not slack at the centre distance');
    } finally { owner.dispose(); }
  } finally { source.dispose(); }
});
