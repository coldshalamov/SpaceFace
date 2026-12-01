import assert from 'node:assert/strict';
import test from 'node:test';
import { createHotpathTrace, installHotpathReference, runHotpathPair } from './helpers/hotpathReference.mjs';

const reference = [{ path: 'src/systems/fields.js',
  fixture: 'test/fixtures/pro-hotpath/fields.master.js.gz',
  sha256: '531d29870d11e81ad102a1e33048224319b671080ea9fe8f2b7c92d48f264545' }];

if (process.env.SF_HOTPATH_TRACE) {
  if (process.env.SF_HOTPATH_ARM === 'reference') installHotpathReference(reference);
  const { fields } = await import('../src/systems/fields.js');
  const { createSimulation } = await import('../src/core/sim.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const { FIELD_FLAGS } = await import('../src/data/fields.js');
  const { consumePhysicsCommand, consumeAnchoredPhysicsImpulse } = await import('../src/core/physicsAuthority.js');
  FIELD_FLAGS.enabled = true;
  const bus = createBus(), events = [];
  const originalEmit = bus.emit;
  bus.emit = function (name, value) {
    events.push({ name, value: structuredClone(value) });
    return originalEmit.call(this, name, value);
  };
  const sim = createSimulation({ seed: 4242, bus, systems: [fields] });
  const state = sim.state, owner = sim.registry.get('fields');
  state.mode = 'flight'; state.input.actions = {}; state.world.currentSectorId = null;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 12, collides: true, hull: 200, hullMax: 200, flags: {}, isPlayer: true,
    physicsBody: { schemaVersion: 1, dynamic: true, radius: 12, mass: 28, inertiaY: 88, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' } });
  state.playerId = player.id;
  const bodies = [player];
  for (let index = 1; index <= 24; index++) {
    bodies.push(sim.spawn({ type: index % 3 === 0 ? 'ship' : 'wreck', team: 1,
      pos: { x: (index % 6 - 3) * 30, z: (Math.floor(index / 6) - 2) * 30 },
      vel: { x: index % 5, z: -(index % 4) }, radius: 4 + index % 8, collides: index % 4 !== 0,
      hull: 100, hullMax: 100, flags: {}, mass: 2 + index * 3,
      physicsBody: { schemaVersion: 1, dynamic: true, radius: 4 + index % 8,
        mass: 2 + index * 3, inertiaY: 40, material: index % 3 === 0 ? 'ship' : 'debris', revision: 0 },
      data: { majorDebris: true, combatProfileId: 'combat_profile_standard_ship' } }));
  }
  const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
  const ticks = Number(process.env.SF_HOTPATH_TICKS || 3600);
  let forceTicks = 0, emptyTicks = 0, multipleTicks = 0, singleTicks = 0;
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      events.length = 0;
      const phase = (tick - 1) % 600;
      if (phase === 0) bus.emit('sector:exit', { sectorId: null });
      if (phase === 2 || phase === 140 || phase === 300) {
        const kind = phase === 2 ? 'well' : phase === 140 ? 'repulsor' : 'cone';
        owner.plantField(state, { id: `field:${tick}`, kind, emitter: false,
          center: phase === 300 ? { x: 5000, z: 0 } : { x: phase === 2 ? -80 : 70, z: 20 },
          dir: { x: -1, z: 0 }, radius: 280, durationS: phase === 2 ? 7 : 3,
          ownerId: tick % 2 === 0 ? player.id : 999, tag: 'npc' });
      }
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
      const commands = bodies.map(entity => ({ id: entity.id,
        command: structuredClone(consumePhysicsCommand(entity)),
        anchored: structuredClone(consumeAnchoredPhysicsImpulse(entity)) }));
      if (commands.some(row => row.command?.impulses?.length)) forceTicks++;
      const liveFields = owner._kernel.list();
      if (!liveFields.length) emptyTicks++;
      if (liveFields.length === 1) singleTicks++;
      if (liveFields.length > 1) multipleTicks++;
      const saved = tick % 120 === 0 ? structuredClone(owner.serialize()) : null;
      trace.write({ tick, simTick: state.tick, fields: state.fields, runtime: state.fieldsRuntime,
        liveFields, affected: owner._affected, affectedIds: owner._affectedIds,
        members: owner._tickMemberCache, massStates: owner._massStateFields,
        strengths: owner._massStateStrengths, evidence: liveFields.map(field => owner._evidenceRows.get(field)),
        feedback: bodies.map(entity => owner._acceptedFieldAccel.get(entity)), commands, events, saved,
        entities: bodies, forceTicks, emptyTicks, singleTicks, multipleTicks });
    }
    assert.ok(forceTicks > 1000, 'the real field force pass must queue accepted impulses');
    assert.ok(emptyTicks > 0 && singleTicks > 0 && multipleTicks > 0);
  } finally { owner.destroy?.(); trace.close(); }
} else {
  test('fields preserve 3600 ticks of membership, accepted impulses, owned state, saves and events', () => {
    runHotpathPair({ child: 'test/pro-hotpath-fields.test.mjs', rows: reference,
      ticks: 3600, label: 'field membership allocation reuse' });
  });
}
