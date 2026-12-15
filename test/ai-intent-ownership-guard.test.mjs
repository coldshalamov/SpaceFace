import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAIIntentOwnership, hasLegacyFireIntentMutation } from '../scripts/lib/aiIntentOwnership.mjs';
import { writeRouteIntent } from '../src/ai/core/motor.js';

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
  const entity = { data: { intent: previous } };
  const intent = writeRouteIntent(entity, 0, 1, true, false, null, 0.5);
  assert.equal(intent, entity.data.intent);
  assert.deepEqual(intent, { ...previous, moveX: 0, moveZ: 1, boost: true, fire: false, fireGroup: null, aimAngle: 0.5 });
  writeRouteIntent(entity, 0, 0, false, true, 2, 0, true);
  assert.equal(intent.fire, false);
  assert.equal(intent.fireGroup, null);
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
