// B0 CHAOS CONTROL: SF_PHYS_CHAOS=1 adds one fixed ball far outside every arena straight to the
// SG-02 owner's Rapier world. It is the yardstick every "plays the same" port is judged against, so
// it must (a) really sit in the stepped world, (b) be invisible to the owner's readback, census,
// snapshot export/adopt and body orders, (c) survive every world swap, and (d) be off by default.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import {
  physics,
  physicsChaosControlEnabled,
  physicsChaosControlBody,
  ensurePhysicsChaosControlBody,
  PHYSICS_CHAOS_CONTROL_POSITION,
  PHYSICS_CHAOS_CONTROL_RADIUS,
} from '../src/core/physics.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';

const DT = 1 / 60;
const clone = value => JSON.parse(JSON.stringify(value));

function ship(id, x, z, vx, vz) {
  return {
    id, type: 'ship', alive: true, isPlayer: id === 1, radius: 3, mass: 24,
    pos: { x, y: 0, z }, vel: { x: vx, y: 0, z: vz }, rot: 0, angVel: 0.4,
    data: { defId: 'ship_kestrel' }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 3, mass: 24, inertiaY: 48, dynamic: true, shape: 'ball', ccd: false, revision: 0 },
  };
}

function rock(id, x, z) {
  return {
    id, type: 'asteroid', alive: true, radius: 6, mass: 400,
    pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    data: {}, flags: {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 400, inertiaY: 800, dynamic: false, shape: 'ball', revision: 0 },
  };
}

function scene() {
  return [ship(1, 0, 0, 4, 1), ship(2, 80, 30, -3, 2), ship(3, -60, -40, 1, -5), rock(4, 200, 0), rock(5, -200, 90)];
}

async function rig(entities = scene()) {
  const state = createGameState(73);
  state.mode = 'flight';
  state.tick = 1;
  state.entityList = entities;
  state.entities = new Map(entities.map(entity => [entity.id, entity]));
  state.playerId = 1;
  const system = Object.create(physics);
  system.init({ state, bus: createBus(), helpers: {} });
  system._sg02 = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  return { state, system, get owner() { return system._sg02; } };
}

function run(r, ticks) {
  for (let i = 0; i < ticks; i++) {
    r.system._updateSg02DynamicAuthority(DT, r.state);
    r.state.tick++;
  }
}

function worldBodies(owner) {
  let n = 0;
  owner.world.forEachRigidBody(() => { n++; });
  return n;
}

function worldColliders(owner) {
  let n = 0;
  owner.world.forEachCollider(() => { n++; });
  return n;
}

// Everything the owner reports about itself, minus native handle strings.
function ownerView(r) {
  const owner = r.owner;
  const diag = owner.diagnostics();
  return {
    records: [...owner.records.keys()].map(String),
    dynamicOrder: Array.from(owner.dynamicRecords, rec => String(rec.entity.id)),
    colliders: owner.countColliders(),
    ccdBodies: owner.countCcdBodies(),
    diagColliders: diag.colliders,
    diagCcd: diag.ccdBodies,
    quantized: owner.quantizedSnapshot({ liveOnly: true }),
    sg02Bodies: r.system._diag.sg02Bodies,
    sg02DynamicBodies: r.system._diag.sg02DynamicBodies,
    poses: r.state.entityList.map(e => [e.id, e.pos.x, e.pos.z, e.vel.x, e.vel.z, e.rot]),
  };
}

function withChaos(on, fn) {
  const before = process.env.SF_PHYS_CHAOS;
  if (on) process.env.SF_PHYS_CHAOS = '1'; else delete process.env.SF_PHYS_CHAOS;
  const restore = () => { if (before === undefined) delete process.env.SF_PHYS_CHAOS; else process.env.SF_PHYS_CHAOS = before; };
  let out;
  try { out = fn(); } catch (err) { restore(); throw err; }
  if (out && typeof out.then === 'function') return out.finally(restore);
  restore();
  return out;
}

test('off by default: the switch reads the env per call and adds nothing', async () => {
  await withChaos(false, async () => {
    assert.equal(physicsChaosControlEnabled(), false);
    const r = await rig();
    try {
      run(r, 30);
      assert.equal(physicsChaosControlBody(r.owner), null);
      assert.equal(worldBodies(r.owner), r.owner.records.size, 'every world body is an owner record');
      const payload = r.system.serialize();
      assert.ok(payload && payload.bodyOrder.length === r.owner.records.size);
    } finally { r.owner.dispose(); }
  });
  await withChaos(true, async () => assert.equal(physicsChaosControlEnabled(), true));
  process.env.SF_PHYS_CHAOS = '0';
  try { assert.equal(physicsChaosControlEnabled(), false, 'only exactly "1" turns it on'); }
  finally { delete process.env.SF_PHYS_CHAOS; }
});

test('on: one fixed 0.5 ball far outside the arena rides the stepped world and the owner never sees it', async () => {
  const off = await withChaos(false, async () => { const r = await rig(); run(r, 90); return r; });
  const on = await withChaos(true, async () => { const r = await rig(); run(r, 90); return r; });
  try {
    const body = physicsChaosControlBody(on.owner);
    assert.ok(body, 'the chaos body is in the live world');
    assert.equal(worldBodies(on.owner), worldBodies(off.owner) + 1);
    assert.equal(worldColliders(on.owner), worldColliders(off.owner) + 1);
    assert.equal(body.isFixed(), true);
    assert.equal(body.isEnabled(), true);
    assert.equal(body.numColliders(), 1);
    const t = body.translation();
    assert.deepEqual({ x: t.x, y: t.y, z: t.z }, { ...PHYSICS_CHAOS_CONTROL_POSITION });
    const collider = body.collider(0);
    assert.equal(collider.shapeType(), on.owner.RAPIER.ShapeType.Ball);
    assert.equal(collider.radius(), PHYSICS_CHAOS_CONTROL_RADIUS);
    // It took a handle slot: the owner's bodies sit on different native handles than the off run.
    const handlesOff = [...off.owner.records.values()].map(rec => rec.body.handle);
    const handlesOn = [...on.owner.records.values()].map(rec => rec.body.handle);
    assert.notDeepEqual(handlesOn, handlesOff, 'the control really perturbs native handle order');
    // Readback, census and quantized snapshot: identical to the run without it.
    assert.deepEqual(ownerView(on), ownerView(off));
    assert.equal(on.owner.orchardAuthorityAvailable(), true);
    assert.equal(on.system._diag.sg02Ready, true);
    // Idempotent per world: further ticks never add a second body.
    await withChaos(true, async () => run(on, 30));
    await withChaos(false, async () => run(off, 30));
    assert.equal(physicsChaosControlBody(on.owner), body);
    assert.equal(worldBodies(on.owner), worldBodies(off.owner) + 1);
    assert.deepEqual(ownerView(on), ownerView(off));
  } finally { off.owner.dispose(); on.owner.dispose(); }
});

test('a raw export carries the chaos body; serialize lifts it out so the saved records match the entity world', async () => {
  await withChaos(true, async () => {
    const r = await rig();
    const fresh = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    try {
      run(r, 40);
      assert.ok(physicsChaosControlBody(r.owner));
      const raw = clone(r.owner.exportBodyRecords());
      assert.ok(raw.bodyOrder.length > r.owner.records.size - 1, 'the raw export lists every owner record');
      const payload = r.system.serialize();
      assert.ok(payload && payload.schema === 5);
      assert.equal(physicsChaosControlBody(r.owner), null, 'serialize removed it from the live world');
      assert.equal(worldBodies(r.owner), r.owner.records.size);
      const entities = clone(r.state.entityList);
      fresh.rebuildWorldFromEntities(entities, { bodyRecords: clone(payload), bodyRecordsTick: 0, entityIdRemap: new Map(entities.map(e => [String(e.id), e.id])) });
      assert.equal(fresh.records.size, r.owner.records.size, 'the lifted export rebuilds every entity body');
      run(r, 1);
      assert.ok(physicsChaosControlBody(r.owner), 'the next sync puts it back');
      assert.equal(worldBodies(r.owner), r.owner.records.size + 1);
    } finally { r.owner.dispose(); fresh.dispose(); }
  });
});

test('save-and-continue matches save-and-reload with the switch on, and the reload restores from body records', async () => {
  await withChaos(true, async () => {
    const live = await rig();
    try {
      run(live, 60);
      const before = live.owner.world;
      const payload = clone(live.system.serialize());
      assert.ok(payload && payload.schema === 5);
      assert.equal(live.owner.world, before, 'saving is a pure read: it does not replace the live world');
      assert.equal(physicsChaosControlBody(live.owner), null, 'the canonical world starts without it');
      assert.equal(payload.bodyOrder.length, live.owner.records.size);
      assert.deepEqual(payload.bodyOrder, [...live.owner.records.keys()].map(String));

      const loadedEntities = clone(live.state.entityList);
      const loaded = await rig(loadedEntities);
      try {
        loaded.state.tick = live.state.tick;
        loaded.system.deserialize(clone(payload), { deferNative: true });
        loaded.system.completeRestore({});
        assert.equal(loaded.state.physicsRuntime?.nativeRestore?.mode, 'body-records');
        assert.equal(loaded.state.physicsRuntime?.nativeRestore?.exact, true);
        run(live, 1); run(loaded, 1);
        assert.ok(physicsChaosControlBody(live.owner), 'continued world got it back before its first sync');
        assert.ok(physicsChaosControlBody(loaded.owner), 'loaded world got it before its first sync');
        assert.equal(worldBodies(live.owner), live.owner.records.size + 1);
        assert.equal(worldBodies(loaded.owner), loaded.owner.records.size + 1);
        run(live, 89); run(loaded, 89);
        assert.deepEqual(ownerView(loaded), ownerView(live), 'the reload continuation matches the straight run');
        // Native handle numbers are not part of the contract: a save is a pure read now, so the
        // live world keeps its organic slots while the reload mints fresh ones.
        assert.equal(loaded.owner.records.size, live.owner.records.size);
      } finally { loaded.owner.dispose(); }
    } finally { live.owner.dispose(); }
  });
});

test('run to run the switched-on world is deterministic', async () => {
  await withChaos(true, async () => {
    const a = await rig(), b = await rig();
    try {
      run(a, 120); run(b, 120);
      assert.deepEqual(ownerView(a), ownerView(b));
    } finally { a.owner.dispose(); b.owner.dispose(); }
  });
});

test('ensure is per world and a no-op without an owner world', () => {
  assert.equal(ensurePhysicsChaosControlBody(null), null);
  assert.equal(ensurePhysicsChaosControlBody({}), null);
  assert.equal(physicsChaosControlBody(null), null);
});
