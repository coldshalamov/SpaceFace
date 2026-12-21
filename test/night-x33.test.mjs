import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSg02DynamicBodyOwner, normalizePhysicsSavePayload } from '../src/core/sg02DynamicBodyOwner.js';

// X33: physics save reconciliation through the live bodySave producers.
// Oracles are hand-derived from src/core/physics/bodySave.js at base 6bcb89e:
// export rows read entity pos/vel/rot/angVel verbatim (exportBodyRecords),
// restore applies the planar row before the same-pose gate (restoreBodyRecords),
// validation refuses a duplicated bodyOrder wholesale (normalize returns
// null, so the scalar rebuild stands), a duplicate remap claim likewise
// refuses the whole optional transfer, and the source-life gate refuses
// an older generation when no remap was supplied.

const DT = 1 / 60;
const clone = value => JSON.parse(JSON.stringify(value));

function actor(id, x = 0, mass = 24) {
  return { id, type: 'ship', alive: true, isPlayer: id === 1, radius: 3, mass,
    pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    data: { defId: 'ship_kestrel' }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 3, mass, inertiaY: mass * 2,
      dynamic: true, shape: 'ball', ccd: false, revision: 0 } };
}

async function ownerFor(entities, options = {}) {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, ...options });
  owner.syncFromEntities(entities);
  return owner;
}

const reload = (owner, entities, cache, remap) => owner.rebuildWorldFromEntities(entities, {
  bodyRecords: cache, bodyRecordsTick: 0,
  entityIdRemap: remap || new Map(entities.map(e => [String(e.id), e.id])) });

const poseOf = e => [e.pos.x, e.pos.z, e.vel.x, e.vel.z, e.rot, e.angVel];
const bodyPoseOf = rec => [rec.body.translation().x, rec.body.translation().z,
  rec.body.linvel().x, rec.body.linvel().z];

// A source world whose export rows carry distinct, exactly representable
// planar state per body, written through the live export producer.
async function exportedPayload() {
  const entities = [actor(1, 0, 24), actor(2, 50, 240), actor(3, 120, 10)];
  entities[0].vel.x = 3; entities[0].vel.z = -2; entities[0].rot = 0.5; entities[0].angVel = -0.25;
  entities[1].vel.x = -7; entities[1].vel.z = 1.5; entities[1].rot = -1; entities[1].angVel = 0.5;
  entities[2].vel.x = 0; entities[2].vel.z = 9; entities[2].rot = 2; entities[2].angVel = 0;
  const source = await ownerFor(entities);
  try {
    return { entities, payload: clone(source.exportBodyRecords()) };
  } finally { source.dispose(); }
}

// Regenerated entities at authored poses, 1000 units away from the saved pose.
const authored = () => [actor(1, 1000, 24), actor(2, 1050, 240), actor(3, 1120, 10)];

test('reordered records rebuild identical pose, velocity and ownership', async () => {
  const { entities: saved, payload } = await exportedPayload();
  const inOrder = await ownerFor([]);
  const reorderedOwner = await ownerFor([actor(99, -500, 24)]);
  const priorBody = reorderedOwner.records.get(99).body;
  try {
    const reordered = clone(payload);
    reordered.bodyOrder = [...payload.bodyOrder].reverse();
    reordered.bodies = Object.fromEntries([...Object.entries(payload.bodies)].reverse());

    const first = authored();
    reload(inOrder, first, clone(payload));
    const second = authored();
    reload(reorderedOwner, second, reordered);

    for (const [roster, owner] of [[first, inOrder], [second, reorderedOwner]]) {
      assert.equal(owner.records.size, 3);
      for (let i = 0; i < 3; i++) {
        const entity = roster[i], rec = owner.records.get(entity.id);
        assert.equal(rec.entity, entity, 'the record owns the regenerated entity object');
        assert.equal(rec.body.isValid(), true);
        assert.deepEqual(poseOf(entity), poseOf(saved[i]), 'saved planar state wins over authored pose');
        assert.deepEqual(bodyPoseOf(rec), [saved[i].pos.x, saved[i].pos.z, saved[i].vel.x, saved[i].vel.z]);
        // Rapier stores mass as f32, so the round-trip is not exact (240 reads
        // back ~239.99998). 1e-3 is ~65x that error yet far below the smallest
        // gap between the distinct masses (10 vs 24), so a swapped spec fails.
        assert.ok(Math.abs(rec.body.mass() - saved[i].mass) < 1e-3,
          `ownership carries the saved body spec mass: got ${rec.body.mass()}, expected ~${saved[i].mass}`);
      }
    }
    assert.deepEqual(second.map(poseOf), first.map(poseOf), 'record order cannot change the rebuilt state');
    // Rapier build throws "null pointer passed to rust" on a freed body
    // handle instead of returning false from isValid().
    let invalid;
    try { invalid = priorBody.isValid() === false; } catch { invalid = true; }
    assert.ok(invalid, 'the superseded destination world handle was freed at commit');
  } finally { inOrder.dispose(); reorderedOwner.dispose(); }
});

test('duplicate bodyOrder records are refused wholesale and duplicate remap claims are refused', async () => {
  const { entities: saved, payload } = await exportedPayload();
  const target = await ownerFor([]);
  try {
    // Actual base behavior: validation refuses duplicates wholesale, so the
    // first-winner rows.has skip in normalize (bodySave.js:422) is unreachable
    // for a schema-5 payload. physicsSaveValidation.js:61 fails 'count' when
    // new Set(order).size !== order.length (or body keys !== order length);
    // bodySave.js:414 then makes normalizePhysicsSavePayload return null, and
    // retainBodyRecords (bodySave.js:487-490) drops the transfer, so
    // restoreBodyRecords no-ops (bodySave.js:179) and the scalar rebuild keeps
    // the authored poses. Pin that end-to-end through the live reload route.
    const duplicated = clone(payload);
    duplicated.bodyOrder = ['2', '1', '2', '1', '3'];
    assert.equal(normalizePhysicsSavePayload(duplicated), null,
      'a duplicated bodyOrder fails validation and normalizes to null');
    const dupRoster = authored();
    reload(target, dupRoster, duplicated);
    assert.equal(target.records.size, 3);
    for (const entity of dupRoster) {
      assert.equal(entity.pos.x, entity.id === 1 ? 1000 : entity.id === 2 ? 1050 : 1120,
        'the refused transfer leaves the authored pose in place');
      assert.equal(entity.vel.x, 0);
      assert.notDeepEqual(poseOf(entity), poseOf(saved[entity.id - 1]),
        'no saved pose was partially applied');
      const rec = target.records.get(entity.id);
      assert.equal(rec.entity, entity);
      assert.equal(rec.body.isValid(), true);
      assert.equal(rec.body.translation().x, entity.pos.x, 'scalar rebuild leaves the authored pose in place');
    }

    // Two saved ids remapped onto one target refuse the whole optional
    // transfer; the scalar rebuild keeps the authored poses untouched.
    const roster = authored();
    reload(target, roster, clone(payload), new Map([['1', 2], ['2', 2], ['3', 3]]));
    assert.equal(target.records.size, 3);
    for (const entity of roster) {
      assert.equal(entity.pos.x, entity.id === 1 ? 1000 : entity.id === 2 ? 1050 : 1120);
      assert.equal(entity.vel.x, 0);
      const rec = target.records.get(entity.id);
      assert.equal(rec.entity, entity);
      assert.equal(rec.body.isValid(), true);
      assert.equal(rec.body.translation().x, entity.pos.x, 'scalar rebuild leaves the authored pose in place');
    }
  } finally { target.dispose(); }
});

test('a superseded older generation is rejected after a newer one, with no stale destination', async () => {
  const saved = [actor(1, 0, 24), actor(2, 50, 240)];
  saved[0].vel.x = 4; saved[1].vel.z = -3;
  saved.forEach(e => { e.occupantGeneration = 1; });
  const source = await ownerFor(saved);
  let payload;
  try { payload = clone(source.exportBodyRecords()); } finally { source.dispose(); }
  // Export stamps sourceLife from occupantGenerationOf (bodySave export).
  assert.equal(payload.bodies['1'].sourceLife, 1);

  const target = await ownerFor([]);
  const control = await ownerFor([]);
  try {
    // Exact-life control without a remap: the saved pose is applied.
    const exactLife = [actor(1, 2000, 24), actor(2, 2050, 240)];
    exactLife.forEach(e => { e.occupantGeneration = 1; });
    target.rebuildWorldFromEntities(exactLife, { bodyRecords: clone(payload), bodyRecordsTick: 0 });
    assert.deepEqual(exactLife.map(poseOf), saved.map(poseOf));
    const newerWorld = target.world;

    // The same older payload after the newer occupant took the ids: the
    // source-life gate refuses every row before any planar write.
    const newerLife = [actor(1, 3000, 24), actor(2, 3050, 240)];
    newerLife.forEach(e => { e.occupantGeneration = 2; });
    target.rebuildWorldFromEntities(newerLife, { bodyRecords: clone(payload), bodyRecordsTick: 0 });
    assert.notEqual(target.world, newerWorld, 'the scalar commit retired the previous destination');
    for (const [i, entity] of newerLife.entries()) {
      assert.equal(entity.pos.x, i === 0 ? 3000 : 3050, 'no stale saved pose reaches the newer generation');
      assert.equal(entity.vel.x, 0);
      const rec = target.records.get(entity.id);
      assert.equal(rec.entity, entity);
      assert.equal(rec.body.isValid(), true);
      assert.equal(rec.body.translation().x, entity.pos.x);
    }
    target.step(DT);
    assert.equal(target.records.get(1).body.isValid(), true, 'the rejecting rebuild leaves a stepping world');

    // Control proves the payload itself was applicable at the exact life.
    const controlRoster = [actor(1, 4000, 24), actor(2, 4050, 240)];
    controlRoster.forEach(e => { e.occupantGeneration = 1; });
    control.rebuildWorldFromEntities(controlRoster, { bodyRecords: clone(payload), bodyRecordsTick: 0 });
    assert.deepEqual(controlRoster.map(poseOf), saved.map(poseOf));
  } finally { target.dispose(); control.dispose(); }
});

test('a corrupt row midway leaves the prior world usable, stepping and handle-exact', async () => {
  const saved = [actor(1, 0, 24), actor(2, 50, 240)];
  const source = await ownerFor(saved);
  let payload;
  try { payload = clone(source.exportBodyRecords()); } finally { source.dispose(); }

  const prior = [actor(1, -100, 24), actor(2, -50, 240)];
  const target = await ownerFor(prior);
  try {
    const priorWorld = target.world, priorRecords = target.records;
    const bodyCount = target.world.bodies.len(), colliderCount = target.world.colliders.len();
    assert.equal(bodyCount, 2);

    // The second row detonates on its first planar write, after row one was
    // applied to the staged candidate only.
    let storedX = prior[1].pos.x;
    Object.defineProperty(prior[1].pos, 'x', {
      enumerable: true, configurable: true,
      get() { return storedX; },
      set() { throw new Error('injected corrupt row'); },
    });

    assert.throws(() => reload(target, prior, payload), /injected corrupt row/);
    assert.equal(target.world, priorWorld, 'the prior destination world is retained');
    assert.equal(target.records, priorRecords, 'the prior record roster is retained');
    assert.equal(target.world.bodies.len(), bodyCount, 'no candidate body leaked into the prior world');
    assert.equal(target.world.colliders.len(), colliderCount, 'no candidate collider leaked');
    assert.equal(target.records.get(1).body.isValid(), true);
    assert.equal(target.records.get(2).body.isValid(), true);
    // The throwing setter fired before storing, so the pre-injection value stands.
    assert.equal(prior[1].pos.x, storedX, 'the failed reload never overwrote the second pose');

    // The injected throwing setter is fixture-only; remove it before stepping,
    // restoring pos.x as a plain writable data property, or step's sync from
    // kinematics would detonate on the same setter.
    Object.defineProperty(prior[1].pos, 'x', {
      value: storedX, writable: true, enumerable: true, configurable: true,
    });

    target.step(DT);
    assert.equal(target.world.bodies.len(), bodyCount);
    assert.equal(target.records.get(1).body.isValid(), true, 'prior world still steps after the failure');
    assert.equal(target.records.get(2).body.isValid(), true);
  } finally { target.dispose(); }
});

test('a publication failure rolls mirrors back and the prior world keeps stepping', async () => {
  const target = await ownerFor([actor(99, 200, 24)]);
  try {
    const prior = target.records.get(99);
    prior.body.setLinvel({ x: 30, y: 0, z: 0 }, true);
    const priorWorld = target.world, priorRecords = target.records;
    const bodyCount = target.world.bodies.len(), colliderCount = target.world.colliders.len();
    const startX = prior.entity.pos.x;

    const entities = [actor(1), actor(2)];
    entities.forEach(entity => { entity.prevPos = { ...entity.pos }; });
    Object.defineProperty(entities[1], 'physicsSleeping', { value: true, writable: false, configurable: false });

    assert.throws(() => target.rebuildWorldFromEntities(entities), /entity_mirror_not_writable/);
    assert.equal(target.world, priorWorld);
    assert.equal(target.records, priorRecords);
    assert.equal(target.world.bodies.len(), bodyCount);
    assert.equal(target.world.colliders.len(), colliderCount);
    assert.equal(prior.body.isValid(), true, 'no prior handle dangles after the rolled-back commit');

    target.step(DT);
    assert.ok(prior.entity.pos.x > startX, 'the prior world stepped its body after the failure');
    assert.equal(prior.body.isValid(), true);
  } finally { target.dispose(); }
});

test('restore matching performs no per-row linear scan of the entity list', async () => {
  const { entities: saved, payload } = await exportedPayload();
  const target = await ownerFor([]);
  try {
    const roster = authored();
    let includesCalls = 0;
    const proxied = new Proxy(roster, {
      get(targetList, property, receiver) {
        if (property === 'includes') includesCalls++;
        return Reflect.get(targetList, property, receiver);
      },
    });
    reload(target, proxied, clone(payload));
    assert.equal(includesCalls, 0, 'the row loop uses the one scope-local membership set');
    assert.deepEqual(roster.map(poseOf), saved.map(poseOf));
    assert.equal(target.records.size, 3);
  } finally { target.dispose(); }
});
