import assert from 'node:assert/strict';
import test from 'node:test';
import { createHotpathTrace, installHotpathReference, runHotpathPair } from './helpers/hotpathReference.mjs';

// Exact original module from master 7e6ff3e57efc596f02a633e0ce0fc6079825c501.
// Keeping the source fixture makes this comparison independent of git history in CI.
const reference = [{ path: 'src/combat/stuntEvidence.js',
  fixture: 'test/fixtures/pro-hotpath/stuntEvidence.master.js.gz',
  sha256: '2ea115b1d962bc0747a313ef20da19545a2d9e0ad09392270d0235096ff91cf3' }];

if (process.env.SF_HOTPATH_TRACE) {
  if (process.env.SF_HOTPATH_ARM === 'reference') installHotpathReference(reference);
  const evidence = await import('../src/combat/stuntEvidence.js');
  const body = (id, x) => ({ id, type: 'ship', team: id === 0 ? 0 : 1, alive: true,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, mass: 10, radius: 8,
    hull: 100, hullMax: 100, combatSpeed: 95, data: {}, physicsBody: { mass: 10, dynamic: true } });
  const bodies = [body(0, -100), body(1, 0), body(2, 40), body('3', 75), body(4, 120)];
  const state = { playerId: 0, tick: 0, simTime: 0, mode: 'flight',
    entities: new Map(bodies.map(value => [value.id, value])), entityList: bodies };
  let journal = evidence.bindStuntEvidence(state);
  const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
  const ticks = Number(process.env.SF_HOTPATH_TICKS || 3600);
  const events = [];
  const retainedEvents = [];
  const retainedContacts = [];
  let contactCapExercised = false, identityReplacementExercised = false, fieldPathsExercised = false, rollbackExercised = false;
  const fieldA = { id: 'field-a', x: -100, z: 0, radius: 10 };
  const fieldB = { id: 'field-b', x: -100, z: 0, radius: 10 };
  const stopFirst = evidence.registerStuntImpulseObserver(state, payload => {
    events.push({ listener: 1, payload: structuredClone(payload) });
    retainedEvents.push({ payload, tick: payload.tick, before: structuredClone(payload.before) });
    if (retainedEvents.length > 12) retainedEvents.shift();
    payload.observerOnly = true;
  });
  const stopSecond = evidence.registerStuntImpulseObserver(state, payload => {
    assert.equal(Object.hasOwn(payload, 'observerOnly'), false, 'listeners need independent payload records');
    events.push({ listener: 2, payload: structuredClone(payload) });
  });
  const keyIds = [0, -0, 1, 10, 2, -12, 2n, '1', '10', '2', 'a|b', 'a', '__proto__', '\ud800',
    null, undefined, NaN, Infinity, -Infinity, true, false];

  function recordContact(a, b, tick, offset = 0) {
    const contact = { beforeA: { x: 100 + offset, z: 0 }, beforeB: { x: offset, z: 0 },
      afterA: { x: 80 + offset, z: 0 }, afterB: { x: 40 + offset, z: 0 },
      normal: { x: 1, z: 0 }, pos: { x: b.pos.x, z: b.pos.z }, preSolveClosingSpeed: 100 };
    evidence.observeContact(a, b, contact, state);
    const record = journal.contacts.get(evidence.contactKey(tick, a.id, b.id));
    if (record && tick % 120 === 0) {
      retainedContacts.push({ record, snapshot: structuredClone(record) });
      if (retainedContacts.length > 6) retainedContacts.shift();
    }
  }

  try {
    for (let tick = 1; tick <= ticks; tick++) {
      state.tick = tick; state.simTime = tick / 60; events.length = 0;
      const source = state.entities.get(1), target = state.entities.get(2);
      source.pos.x = (tick % 31) / 8;
      target.pos.x = 40 + (tick % 17) / 16;
      if (tick % 48 === 1) {
        evidence.observeAppliedImpulse(source, { x: 0, z: 0 }, { x: 100, z: 0 },
          { actorId: 0, weaponId: 'hotpath_fixture' }, tick, 'weapon_hit', state);
      }
      if (tick % 29 === 0) {
        evidence.observeAppliedImpulse(target, { x: 40, z: 0 }, { x: 42, z: 0 },
          { actorId: 9 }, tick, 'impulse', state);
      }
      if (tick % 8 === 0) {
        recordContact(source, target, tick, tick % 3);
        if (tick % 40 === 0) recordContact(source, target, tick, tick % 3);
      }
      if (tick % 240 === 10) {
        evidence.observeConstraint({ id: `rope:${tick}`, ownerId: 0, defId: 'hotpath_rope',
          owner: { entity: bodies[0] }, target: { entity: source }, springState: { lastTension: 10 } },
        { x: 0, z: 0 }, { x: 80, z: 0 }, tick, state);
      }
      if (tick % 240 === 12) evidence.observeRelease(`rope:${tick - 2}`, tick, 'released', state);

      // Field observations have delivered-null, delivered-root and withheld paths.
      const fieldBody = bodies[4];
      const applyField = (entity, field) => evidence.observeAppliedImpulse(entity,
        { x: 100, z: 0 }, { x: 101, z: 2 }, { actorId: 9, field }, tick, 'field', state);
      const openFieldRoot = entity => evidence.observeAppliedImpulse(entity,
        { x: 0, z: 0 }, { x: 100, z: 0 }, { actorId: 0 }, tick, 'weapon_hit', state);
      if (tick === 2) assert.equal(applyField(fieldBody, fieldA), null);
      if (tick === 3) {
        const root = openFieldRoot(fieldBody);
        assert.equal(applyField(fieldBody, fieldA), root);
        assert.equal(root.fieldActive.entryTick, tick);
      }
      if (tick === 4) {
        const root = applyField(fieldBody, fieldA);
        assert.equal(root.fieldActive.entryTick, 3);
        assert.equal(root.fieldActive.lastTick, tick);
      }
      if (tick === 5) {
        const root = journal.roots.get(journal.bodies.get(evidence.bodyLife(fieldBody, state).id).rootId);
        assert.equal(applyField(fieldBody, fieldB), null);
        assert.equal(root.truncated, true);
      }
      if (tick === 6) assert.equal(applyField(fieldBody, fieldA), null);
      if (tick === 7) {
        const root = openFieldRoot(fieldBody);
        assert.equal(applyField(fieldBody, undefined), null);
        assert.equal(root.truncated, true);
        assert.equal(Object.hasOwn(root, 'fieldActive'), false);
      }
      if (tick === 8) {
        openFieldRoot(fieldBody);
        journal.bodies.get(evidence.bodyLife(fieldBody, state).id).edges = 4;
        assert.equal(applyField(fieldBody, fieldA), null);
      }
      if (tick === 10) openFieldRoot(bodies[3]);
      if (tick === 11 || tick === 12) assert.ok(applyField(bodies[3], fieldA));
      if (tick === 15) {
        const root = journal.roots.get(journal.bodies.get(evidence.bodyLife(bodies[3], state).id).rootId);
        assert.equal(root.nodes.some(value => value.kind === 'field_exit'), true);
        fieldPathsExercised = true;
      }

      // Exercise every pruning map at strict boundaries, including a key unequal to record.id.
      if (tick % 127 === 0) {
        journal.pendingRootTicks ??= new Map();
        journal.pendingRootTicks.set('at-horizon', tick - 480);
        journal.pendingRootTicks.set('past-horizon', tick - 481);
        journal.pendingRootTicks.set('future', tick + 1);
        journal.roots.set('key-not-record-id', { id: 'different-record-id', tick: tick - 481 });
        journal.bodies.set('orphan-life', { rootId: 'absent-root', lastTick: tick });
        journal.contacts.set('contact-boundary', { tick: tick - 180 });
        journal.constraints.set('detached-stale', { attached: false, lastTick: tick - 481 });
        journal.constraints.set('attached-stale', { attached: true, lastTick: tick - 481 });
        journal.bridles.set('bridle-boundary', { startTick: tick - 480 });
        journal.bridles.set('bridle-future', { startTick: tick + 1 });
      }
      if (tick === 512) {
        for (let i = 0; i < 270; i++) {
          const extra = body(1000 + i, 200 + i);
          state.entities.set(extra.id, extra);
          recordContact(source, extra, tick);
          state.entities.delete(extra.id);
        }
        assert.equal(journal.contacts.size, 256);
        contactCapExercised = true;
      }
      if (tick % 601 === 0) {
        evidence.noteBodyDeath(target, state);
        const replacement = body(target.id, target.pos.x);
        state.entities.set(target.id, replacement);
        state.entityList[state.entityList.indexOf(target)] = replacement;
        const oldLife = evidence.bodyLife(target, state).id;
        const newLife = evidence.bodyLife(replacement, state).id;
        assert.notEqual(oldLife, newLife);
        identityReplacementExercised = true;
      }
      if (tick % 901 === 0) {
        state.tick = tick - 60; state.simTime = state.tick / 60;
        evidence.pruneEvidence(state, state.tick, 1);
        rollbackExercised = true;
      }
      evidence.pruneEvidence(state, state.tick, tick % 11 === 0 ? 1 : 30);
      evidence.closeFieldIntervals(state, state.tick);
      const save = tick % 120 === 0 ? evidence.serializeStuntEvidence(state) : null;
      for (const retained of retainedEvents) {
        assert.equal(retained.payload.tick, retained.tick, 'later observations cannot rewrite a retained payload');
        assert.deepEqual(retained.payload.before, retained.before);
      }
      for (const retained of retainedContacts) {
        assert.deepEqual(retained.record, retained.snapshot, 'later contacts cannot reuse retained journal records');
      }
      const { livesByEntity, ...ownedJournal } = journal;
      const keys = keyIds.map((id, index) => evidence.contactKey(tick, id, keyIds[(index + tick) % keyIds.length]));
      trace.write({ tick, simTime: state.simTime, ownedJournal, events, save, keys,
        entities: state.entities, contactCapExercised, identityReplacementExercised, fieldPathsExercised, rollbackExercised });
      if (tick === 1800) journal = evidence.resetStuntEvidence(state);
    }
    assert.equal(contactCapExercised, true);
    assert.equal(identityReplacementExercised, true);
    assert.equal(fieldPathsExercised, true);
    assert.equal(rollbackExercised, true);
  } finally { stopFirst(); stopSecond(); evidence.unbindStuntEvidence(state); trace.close(); }
} else {
  test('stunt evidence preserves 3600 ticks of owned journal state, keys, saves and ordered observer payloads', () => {
    runHotpathPair({ child: 'test/pro-hotpath-stunt.test.mjs', rows: reference,
      ticks: 3600, label: 'stunt evidence allocation reuse' });
  });
}
