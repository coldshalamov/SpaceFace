import assert from 'node:assert/strict';
import test from 'node:test';

// Every retained (settled) stamp is re-run through the full classifier and compared.
process.env.SF_CLASSIFY_VERIFY = '1';
const { ensureActivityClassified, getActivityOwnerEntities } = await import('../src/world/activityRuntime.js');

// Live route: ensureActivityClassified is what tacticalAI calls each tick. The owner sweep's
// single per-record check must wake a settled body on each clock deadline and on a durable
// record wake that moved, and must keep a quiet settled body settled.
test('owner settle sweep wakes on every deadline source and retains quiet bodies', () => {
  let anchor, far, state;
  const wakeOn = (mutate, undo, why) => {
    const player = ship(99, 0, { isPlayer: true });
    far = ship(5, 2400, { ai: { nextEventAtT: -1, activity: { nextEventAtT: -1 } } });
    anchor = rock(1, 400, 'rec-1');
    state = makeState([player, far, anchor]);

    ensureActivityClassified(state);
    step(state);
    const quiet = ensureActivityClassified(state).classifyVisits;
    step(state);
    assert.equal(ensureActivityClassified(state).classifyVisits, quiet, 'a quiet tick re-evaluates nothing new');
    mutate();
    step(state);
    assert.ok(ensureActivityClassified(state).classifyVisits > quiet, why);
    // The first real owner consumes the admitted deadline before the next tick.
    getActivityOwnerEntities(state);
    undo();
    step(state);
    ensureActivityClassified(state);
    step(state);
    assert.equal(ensureActivityClassified(state).classifyVisits, quiet, `${why}: settles again`);
  };

  wakeOn(() => { anchor.data.nextEventAtT = state.simTime; }, () => { delete anchor.data.nextEventAtT; },
    'a due live data wake re-evaluates');
  wakeOn(() => { far.ai.nextEventAtT = state.simTime; }, () => { far.ai.nextEventAtT = -1; },
    'a due AI wake re-evaluates');
  wakeOn(() => { far.ai.activity.nextEventAtT = state.simTime; }, () => { far.ai.activity.nextEventAtT = -1; },
    'a due AI activity wake re-evaluates');
  wakeOn(() => { state.world.records.byId['rec-1'].nextEventAtT = state.simTime + 500; }, () => {},
    'a moved (not yet due) durable record wake re-evaluates');
  wakeOn(() => { state.world.records.byId['rec-1'].nextEventAtT = state.simTime; },
    () => { state.world.records.byId['rec-1'].nextEventAtT = state.simTime + 900; },
    'a due durable record wake re-evaluates');
});

function step(state) {
  state.tick++;
  state.simTime += 1 / 60;
}

function makeState(entityList) {
  return {
    tick: 10,
    simTime: 10,
    playerId: 99,
    mode: 'flight',
    camera: { zoom: 144 },
    settings: { video: { fov: 50 } },
    entities: new Map(entityList.map((entity) => [entity.id, entity])),
    entityList,
    world: { currentSectorId: 'review', records: { byId: { 'rec-1': { nextEventAtT: -1 } } } },
    player: {},
    combat: {},
  };
}

function ship(id, x, { isPlayer = false, ai = null } = {}) {
  return {
    id, type: 'ship', alive: true, collides: true, isPlayer, team: isPlayer ? 0 : 2,
    radius: 8, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    ...(ai ? { ai } : {}),
    data: {}, flags: {},
  };
}

function rock(id, x, worldRecordId) {
  return {
    id, type: 'asteroid', alive: true, collides: true, radius: 10,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    physicsBody: { dynamic: false, material: 'rock', radius: 10 },
    data: { oreHP: 40, oreHPMax: 80, fieldId: 'review-field', activityObjectSlotId: String(id), worldRecordId },
    flags: {},
  };
}
