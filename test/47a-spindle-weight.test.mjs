import assert from 'node:assert/strict';
import test from 'node:test';
import { couplingScale } from '../src/core/fields/fieldKernel.js';
import { fieldBodyProfile } from '../src/core/fields/fieldReadModel.js';
import { makeEntity } from '../src/core/entity.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { makeEvidenceSpindleSpec } from '../src/data/scenarios/47aLiveScene.js';

test('a scavenger plow moves the 47-A spindle no more than a ship of its weight', () => {
  const spindle = makeEntity(makeEvidenceSpindleSpec());
  const share = couplingScale(fieldBodyProfile(spindle, {}));
  assert(Math.abs(share - couplingScale({ type: 'ship', mass: spindle.physicsBody.mass })) < 1e-9);
  // A plow holds for three seconds. A tow can take back what it adds in about ten.
  assert(FIELD_DEFS.cone.strength * share * 3 < 40);
});
