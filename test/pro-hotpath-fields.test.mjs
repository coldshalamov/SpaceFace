import assert from 'node:assert/strict';
import test from 'node:test';
import { createHotpathTrace, installHotpathReference, runHotpathPair } from './helpers/hotpathReference.mjs';

const reference = [{ path: 'src/systems/fields.js',
  fixture: 'test/fixtures/pro-hotpath/fields.master.js.gz',
  sha256: '531d29870d11e81ad102a1e33048224319b671080ea9fe8f2b7c92d48f264545' }];

function orderedRows(index) {
  if (index == null) return index;
  const out = [];
  for (const key of index.keys()) out.push([key, index.get(key)]);
  return out;
}

function membershipView(owner) {
  return { affected: orderedRows(owner._affected), members: orderedRows(owner._tickMemberCache) };
}

function retainRows(index, held, tick) {
  if (!index) return;
  let count = 0;
  for (const key of index.keys()) {
    held.push({ tick, key, value: index.get(key) });
    if (++count === 2) break;
  }
  while (held.length > 4) held.shift();
}

function retainedView(index, held) {
  const current = orderedRows(index) || [];
  return held.map(row => {
    const aliases = [];
    for (let i = 0; i < current.length; i++) if (current[i][1] === row.value) aliases.push(i);
    return { ...row, present: !!index?.has(row.key), sameValue: index?.get(row.key) === row.value, aliases };
  });
}

if (process.env.SF_HOTPATH_TRACE) {
  if (process.env.SF_HOTPATH_ARM === 'reference') installHotpathReference(reference);
  const { fields } = await import('../src/systems/fields.js');
  const { createSimulation } = await import('../src/core/sim.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const { FIELD_FLAGS } = await import('../src/data/fields.js');
  const { consumePhysicsCommand, consumeAnchoredPhysicsImpulse } = await import('../src/core/physicsAuthority.js');
  FIELD_FLAGS.enabled = true;
  const bus = createBus(), events = [], callbackViews = [];
  let owner = null, inertCallbacks = 0, clearCallbacks = 0;
  const originalEmit = bus.emit;
  bus.emit = function (name, value) {
    events.push({ name, value: structuredClone(value) });
    const capture = owner && (name === 'fields:cleared'
      || (name === 'presentation:vfxCue' && value?.id === 'inertFieldPass'));
    const before = capture ? structuredClone(membershipView(owner)) : null;
    const result = originalEmit.call(this, name, value);
    if (capture) {
      if (name === 'fields:cleared') clearCallbacks++; else inertCallbacks++;
      callbackViews.push({ name, before, after: structuredClone(membershipView(owner)) });
    }
    return result;
  };
  const sim = createSimulation({ seed: 4242, bus, systems: [fields] });
  const state = sim.state;
  owner = sim.registry.get('fields');
  state.mode = 'flight'; state.input.actions = {}; state.world.currentSectorId = null;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 12, collides: true, hull: 200, hullMax: 200, flags: {}, isPlayer: true,
    physicsBody: { schemaVersion: 1, dynamic: true, radius: 12, mass: 28, inertiaY: 88, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' } });
  state.playerId = player.id;
  const bodies = [player];
  function spawnBody(index, id) {
    return sim.spawn({ id, type: index % 3 === 0 ? 'ship' : 'wreck', team: 1,
      pos: { x: (index % 6 - 3) * 30, z: (Math.floor(index / 6) - 2) * 30 },
      vel: { x: index % 5, z: -(index % 4) }, radius: 4 + index % 8, collides: index % 4 !== 0,
      hull: 100, hullMax: 100, flags: {}, mass: 2 + index * 3,
      physicsBody: { schemaVersion: 1, dynamic: true, radius: 4 + index % 8,
        mass: 2 + index * 3, inertiaY: 40, material: index % 3 === 0 ? 'ship' : 'debris', revision: 0 },
      data: { majorDebris: true, combatProfileId: 'combat_profile_standard_ship',
        materialCategory: index === 8 ? 'mineral' : null } });
  }
  for (let index = 1; index <= 24; index++) bodies.push(spawnBody(index));
  const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
  const ticks = Number(process.env.SF_HOTPATH_TICKS || 3600);
  let forceTicks = 0, emptyTicks = 0, multipleTicks = 0, singleTicks = 0;
  let zeroDtPasses = 0, replacements = 0, initializations = 0, emptyWithStaleRows = 0;
  let planeId = null;
  const heldMemberships = [], heldProfiles = [], retired = [];
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      events.length = 0;
      callbackViews.length = 0;
      retainRows(owner._affected, heldMemberships, tick);
      retainRows(owner._tickMemberCache, heldProfiles, tick);
      const phase = (tick - 1) % 600;
      if (phase === 0) {
        bus.emit('sector:exit', { sectorId: null });
        planeId = null;
        if (tick > 1) { owner.init(sim.registry.ctx); initializations++; }
      }
      if (phase === 2 || phase === 140 || phase === 300) {
        const kind = phase === 2 ? 'well' : phase === 140 ? 'repulsor' : 'cone';
        owner.plantField(state, { id: `field:${tick}`, kind, emitter: false,
          center: phase === 300 ? { x: 5000, z: 0 } : { x: phase === 2 ? -80 : 70, z: 20 },
          dir: { x: -1, z: 0 }, radius: 280, durationS: phase === 2 ? 7 : 3,
          ownerId: tick % 2 === 0 ? player.id : 999, tag: 'npc' });
      }
      if (phase === 240) {
        const old = bodies[7];
        sim.helpers.removeEntity(old.id, { immediate: true });
        bodies[7] = spawnBody(7, old.id);
        assert.equal(bodies[7].id, old.id);
        assert.notStrictEqual(bodies[7], old);
        assert.notEqual(bodies[7].occupantGeneration, old.occupantGeneration);
        retired.push(old);
        if (retired.length > 2) retired.shift();
        replacements++;
      }
      if (phase === 360) {
        planeId = `plane:${tick}`;
        owner.registerEnvironmental({ id: planeId, kind: 'plane',
          center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 280,
          damping: 4, strength: 200, ownerId: 999, createdAt: state.simTime });
      }
      if (phase === 540) { owner.unregisterExternal(planeId); planeId = null; }
      for (let index = 0; index < bodies.length; index++) {
        const entity = bodies[index];
        entity.pos.x = (index % 6 - 3) * 40 + ((tick + index) % 89) - 44;
        entity.pos.z = (Math.floor(index / 6) - 2) * 40;
        if (phase >= 300 && phase < 380 && index % 3 === 0) entity.pos.x += 5000;
        entity.vel.x = (tick + index) % 13 - 6;
        entity.vel.z = index % 7 - 3;
        entity.flags.docked = index === 2 && phase > 100 && phase < 150;
        entity.alive = !(index === 3 && phase > 180 && phase < 210);
      }
      sim.step();
      let zeroDt = null;
      if (phase === 90) {
        assert.ok(owner._kernel.list().length > 0);
        const before = structuredClone(membershipView(owner));
        const result = owner._applyForces(0, state, state.fields);
        zeroDt = { before, result, after: structuredClone(membershipView(owner)) };
        zeroDtPasses++;
      }
      const commands = bodies.map(entity => ({ id: entity.id,
        command: structuredClone(consumePhysicsCommand(entity)),
        anchored: structuredClone(consumeAnchoredPhysicsImpulse(entity)) }));
      if (commands.some(row => row.command?.impulses?.length)) forceTicks++;
      const liveFields = owner._kernel.list();
      if (!liveFields.length) emptyTicks++;
      if (!liveFields.length && owner._affected.size > 0) emptyWithStaleRows++;
      if (liveFields.length === 1) singleTicks++;
      if (liveFields.length > 1) multipleTicks++;
      const saved = tick % 120 === 0 ? structuredClone(owner.serialize()) : null;
      trace.write({ tick, simTick: state.tick, fields: state.fields, runtime: state.fieldsRuntime,
        liveFields, affected: orderedRows(owner._affected), affectedIds: owner._affectedIds,
        members: orderedRows(owner._tickMemberCache), massStates: owner._massStateFields,
        strengths: owner._massStateStrengths, evidence: liveFields.map(field => owner._evidenceRows.get(field)),
        feedback: bodies.map(entity => owner._acceptedFieldAccel.get(entity)), commands, events, saved,
        entities: bodies, forceTicks, emptyTicks, singleTicks, multipleTicks,
        heldMemberships: retainedView(owner._affected, heldMemberships),
        heldProfiles: retainedView(owner._tickMemberCache, heldProfiles),
        retired: retired.map(entity => ({ entity, affected: owner._affected.has(entity),
          member: !!owner._tickMemberCache?.has(entity) })),
        callbackViews, zeroDt, inertCallbacks, clearCallbacks,
        zeroDtPasses, replacements, initializations, emptyWithStaleRows });
    }
    assert.ok(forceTicks > 1000, 'the real field force pass must queue accepted impulses');
    assert.ok(emptyTicks > 0 && singleTicks > 0 && multipleTicks > 0);
    assert.ok(emptyWithStaleRows > 0, 'empty passes preserve their previous private rows');
    assert.ok(zeroDtPasses >= 6 && replacements >= 6 && initializations >= 5);
    assert.ok(inertCallbacks >= 6 && clearCallbacks >= 6, 'callbacks observe membership during collection and clearing');
  } finally { owner.destroy?.(); trace.close(); }
} else {
  test('fields preserve 3600 ticks of membership, retained references, callbacks, impulses, saves and events', () => {
    runHotpathPair({ child: 'test/pro-hotpath-fields.test.mjs', rows: reference,
      ticks: 3600, label: 'field membership allocation reuse' });
  });
}
