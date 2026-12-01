import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAS, SKILL_BANDS, allPersonaSpecs, resolvePersona } from '../src/testing/bots/personas.js';

test('six player styles and three human skill bands resolve', () => {
  assert.deepEqual(Object.keys(PERSONAS).sort(), ['bruiser', 'conjurer', 'ghost', 'gunner', 'juggernaut', 'rigger']);
  assert.equal(SKILL_BANDS.novice.reactionMs, 450);
  assert.equal(SKILL_BANDS.ordinary.reactionMs, 300);
  assert.equal(SKILL_BANDS.expert.reactionMs, 180);
  assert.equal(SKILL_BANDS.novice.aimErrorDeg, 12);
  assert.equal(SKILL_BANDS.ordinary.aimErrorDeg, 6);
  assert.equal(SKILL_BANDS.expert.aimErrorDeg, 2);
  assert.equal(allPersonaSpecs().length, 6);
  const spec = resolvePersona('rigger:ordinary');
  assert.equal(spec.personaId, 'rigger');
  assert.equal(spec.skillId, 'ordinary');
  assert.equal(spec.reactionTicks, 18);
});

test('unknown persona specs fall back to the ordinary gunner shape', () => {
  const spec = resolvePersona('missing:also-missing');
  assert.equal(spec.id, 'gunner:ordinary');
});
