import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBus } from '../src/core/eventBus.js';
import { combat } from '../src/systems/combat.js';
import { SWARM_BROOD_FAMILIES, swarmBroodIssues } from '../src/data/swarmBrood.js';
import {
  SWARM_BROOD_LATE_FAMILIES,
  swarmBroodLateFamily,
  swarmBroodLateIssues,
} from '../src/data/swarmBroodLate.js';

// W-BLOOM-LOW late remains — the late table's deathLeaves audit made physical. Every one of
// the eleven late rows either authors a grabbable body, authors an effect the kill already
// delivers, or authors an honest nothing. The audit's verdicts, pinned:
//   REMAINS:    burrower ('a cracked shell'), remora ('a spent charge')
//   EFFECT:     splitter/clutchstone (three mites), brood_mother/poxsac (the unspent tide
//               strands — that IS what her death leaves), gloomcap/mirebulb (a burst that
//               shoves), keelback (a shatter)
//   NOTHING:    ashwisp ('grey ash'), undertow ('a slack eddy' — motion, not a body)
// The engine machinery is the generic kind-blind path the base six already ride; what the
// late rows needed was the spec, the silhouette, and the proof.
const DT = 1 / 60;
const WAVE = 55; // fields every late family through the undertow; no strain marks yet

// The late table's authored disposition — a body, a delivered effect, or an honest nothing.
// Adding an eleventh row forces a classification here, not silence.
const DISPOSITION = Object.freeze({
  burrower: 'remain', splitter: 'effect', brood_mother: 'effect', remora: 'remain',
  gloomcap: 'effect', ashwisp: 'nothing', keelback: 'effect', undertow: 'nothing',
  mirebulb: 'effect', clutchstone: 'effect', poxsac: 'effect',
});

// C01-03: the strain debuts sit on real deep-course rows again — the late table's
// authoring check is expected clean.
const STRAIN_ISSUES = Object.freeze([]);

test('the audit table is complete: every late family resolves to remain, effect, or honest nothing', () => {
  assert.deepEqual(swarmBroodLateIssues(), STRAIN_ISSUES);
  const ids = SWARM_BROOD_LATE_FAMILIES.map((f) => f.id).sort();
  assert.deepEqual(ids, Object.keys(DISPOSITION).sort(), 'the late table grew — classify the new row');
  for (const fam of SWARM_BROOD_LATE_FAMILIES) {
    const want = DISPOSITION[fam.id];
    // The flags that deliver the authored effect leaves: splits pays mites, births strands
    // the tide, burstRadius shoves, shardRadius shatters.
    const carriesEffect = !!(fam.splits || fam.births || fam.burstRadius > 0 || fam.shardRadius > 0);
    if (want === 'remain') {
      assert.ok(fam.remains && typeof fam.remains.kind === 'string',
        `${fam.id} (${fam.deathLeaves}) promises a body — remains spec missing`);
    } else {
      assert.equal(fam.remains, undefined,
        `${fam.id} leaves "${fam.deathLeaves}" — not a grabbable body, no remains spec`);
      if (want === 'effect') {
        assert.ok(carriesEffect, `${fam.id} leaf "${fam.deathLeaves}" names an effect it does not carry`);
      }
    }
  }
});

test('the late validator flags a malformed remains spec and passes the honest one', () => {
  assert.deepEqual(swarmBroodLateIssues(), STRAIN_ISSUES);
  const fam = swarmBroodLateFamily('burrower');
  const honest = fam.remains;
  try {
    fam.remains = { mass: 5 };
    const issues = swarmBroodLateIssues();
    assert.ok(issues.some((row) => /burrower remains has no kind/.test(row.message)),
      'a remains spec with no kind slipped the validator');
    fam.remains = { kind: 'cracked_shell', mass: -1, radius: 3 };
    assert.ok(swarmBroodLateIssues().some((row) => /physical size/.test(row.message)),
      'a remains spec with no size slipped the validator');
  } finally {
    fam.remains = honest;
  }
  assert.deepEqual(swarmBroodLateIssues(), STRAIN_ISSUES, 'restoring the authored spec leaves only the strain flags');
});
