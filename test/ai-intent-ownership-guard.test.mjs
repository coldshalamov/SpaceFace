import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAIIntentOwnership, hasLegacyFireIntentMutation } from '../scripts/lib/aiIntentOwnership.mjs';
import { submitRouteIntent } from '../src/systems/aiPorts.js';

test('firing ownership guard permits reads and all equality comparisons', () => {
  for (const source of ['data.intent.fire === true', 'intent.fire == false', 'intent.fire !== true', 'intent.fire != null', 'data.intent.fireGroup === 1', 'result.fire.authorized = data.intent.fire === true']) {
    assert.equal(hasLegacyFireIntentMutation(source), false, source);
  }
});
test('firing ownership guard rejects direct and compound mutations, including disarm', () => {
  for (const field of ['fire', 'fireGroup']) {
    for (const op of ['=', '+=', '-=', '*=', '/=', '%=', '**=', '&&=', '||=', '??=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '++', '--']) {
      const source = `data.intent . ${field} ${op}${['++', '--'].includes(op) ? '' : ' false'}`;
      assert.equal(hasLegacyFireIntentMutation(source), true, source);
    }
    for (const source of [`++data.intent.${field}`, `--intent.${field}`]) assert.equal(hasLegacyFireIntentMutation(source), true, source);
  }
});

test('route handoffs disarm without granting fire or changing the last combat verdict', () => {
  const previous = Object.freeze({ fire: true, fireGroup: 2, fireBlockReason: 'squad_token', fireBlockerId: 9 });
  const entity = { id: 7, alive: true, type: 'ship', occupantGeneration: 1, data: { intent: previous } };
  const state = { entities: new Map([[entity.id, entity]]) };
  const intent = submitRouteIntent(state, null, entity, 0, 1, true, 0.5, undefined, 'traffic');
  assert.equal(intent, entity.data.intent);
  assert.deepEqual(intent, { ...previous, moveX: 0, moveZ: 1, boost: true, fire: false, fireGroup: null, aimAngle: 0.5 });
  submitRouteIntent(state, null, entity, 0, 0, false, 0, true, 'traffic');
  assert.equal(intent.fire, false);
  assert.equal(intent.fireGroup, null);
  assert.equal(intent.fireBlockReason, 'squad_token');
  assert.equal(intent.fireBlockerId, 9);
});

test('working routes yield to another controller and rebind to the new life after reload', () => {
  const entity = { id: 11, type: 'ship', alive: true, occupantGeneration: 4, data: {
    jobId: 'job:test',
    intent: { moveX: 0.25, moveZ: 0.5, boost: false, aimAngle: 0.1, brake: false, fire: true, fireGroup: 2 },
  } };
  const state = { entities: new Map([[11, entity]]), playerId: 99, player: {}, combat: {} };
  let claim = null;
  const helpers = { npcJobs: { controlClaim: () => claim } };

  // A foreign controller's job claim owns the helm: working routes yield and leave steering untouched.
  claim = { claimId: 'lawSecurity:incident:job:test', holder: 'lawSecurity' };
  const heldIntent = entity.data.intent;
  const heldBefore = { ...heldIntent };
  assert.equal(submitRouteIntent(state, helpers, entity, 0, 1, true, 0.4, false, 'traffic'), null);
  assert.equal(submitRouteIntent(state, helpers, entity, 0, 1, true, 0.4, false, 'job'), null);
  assert.equal(entity.data.intent, heldIntent);
  assert.deepEqual(entity.data.intent, heldBefore);

  // The rescue lease keeps its own route; a traffic route cannot overwrite it.
  claim = { claimId: 'crew-response:5', holder: 'crewResponse' };
  const rescueIntent = submitRouteIntent(state, helpers, entity, 0, 0.5, false, 0.4, false, 'job');
  assert.ok(rescueIntent);
  assert.equal(rescueIntent.moveZ, 0.5);
  assert.equal(rescueIntent.fire, false);
  assert.equal(submitRouteIntent(state, helpers, entity, 0, 1, false, 0.4, false, 'traffic'), null);
  assert.equal(entity.data.intent, rescueIntent);

  // The Ceres service lease lets traffic fly the leased hull and keeps the job route out.
  claim = { claimId: 'traffic:ceresTenderService:1:1', holder: 'traffic:ceresTenderService' };
  const serviceIntent = submitRouteIntent(state, helpers, entity, 0, 1, false, 0.4, false, 'traffic');
  assert.ok(serviceIntent);
  assert.equal(serviceIntent.moveZ, 1);
  assert.equal(submitRouteIntent(state, helpers, entity, 0, 0, false, 0, true, 'job'), null);
  assert.equal(entity.data.intent, serviceIntent);

  // Continue: the same numeric id returns as a new life; the old hull reference cannot write it,
  // and the job route rebinds to the rematerialised hull without any saved control slot.
  claim = null;
  const replacement = { id: 11, type: 'ship', alive: true, occupantGeneration: 5, data: { jobId: 'job:test' } };
  state.entities.set(11, replacement);
  assert.equal(submitRouteIntent(state, helpers, entity, 0, 1, false, 0.4, false, 'job'), null);
  const resumed = submitRouteIntent(state, helpers, replacement, 0, 1, false, 0.6, false, 'job');
  assert.ok(resumed);
  assert.equal(resumed.moveZ, 1);
  assert.equal(resumed.aimAngle, 0.6);
  assert.equal(replacement.data.intent, resumed);
});

const mind = 'src/ai/enemyMind/runtime.js';
const fractions = 'obs.hull = unitValue(e.hull / e.hullMax); msg.hull = obs.hull;';

test('SG-06 catches shorthand, copied and bracketed fire writes in AI code', () => {
  for (const source of [
    'Object.assign(intent, { fire, fireGroup })',
    'Object.assign(data.intent, { aimAngle }, { fireGroup: null })',
    'data.intent["fire"] = false',
  ]) {
    assert.throws(() => assertAIIntentOwnership([[mind, fractions], ['src/ai/core/motor.js', source]]),
      /legacy intent fire/, source);
  }
});

test('only the two live enemy mind fraction writes and brain array capacity are exempt', () => {
  const brain = 'src/ai/core/brain.js';
  assert.doesNotThrow(() => assertAIIntentOwnership([[mind, fractions], [brain, 'this.cap = cap']]));
  for (const extra of ['entity.hull--', 'entity.obs.hull = 1', 'msg.shield = 1', 'obs.hull += 1',
    'Object.assign(obs, { hull: 1 })', 'Object.assign(entity, { hull })', 'this.cap = 3']) {
    assert.throws(() => assertAIIntentOwnership([[mind, fractions + extra]]), /combat resources/, extra);
  }
  assert.throws(() => assertAIIntentOwnership([[mind, fractions], [brain, 'obs.hull = 1']]), /combat resources/);
  assert.throws(() => assertAIIntentOwnership([[mind, 'obs.hull = 1; // msg.hull = 1']]), /Stale.*msg\.hull/);
  assert.throws(() => assertAIIntentOwnership([[mind, 'msg.hull = obs.hull']]), /Stale.*obs\.hull/);
});
