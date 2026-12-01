// SWARM-LATE-ROUNDS-1 — the golden for rounds 1-9.
//
// Tonight's show plays rounds 1-5 and every byte of rounds 1-9 is the lead's. Before any late
// round changed, this records the composed roster, the timings and the words for rounds 1-9 at
// each arena's authored ladder seed, and holds them byte-identical afterwards.
//
// The record is the whole resolved plan (packages, schedule, swarm block, arena phase, rewards,
// draft expectation) plus the round's authored words. It is JSON with sorted keys, so a changed
// key order is not a change; a changed body, tick, gate, weight or line is.
//
// Re-record only when a change is MEANT to alter rounds 1-9:
//   SF_RECORD_SWARM_COURSE_GOLDEN=1 node --test test/swarm-course-golden.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const GOLDEN_PATH = join(HERE, 'fixtures', 'swarm-course-golden-r1-9.json');
const RECORD = process.env.SF_RECORD_SWARM_COURSE_GOLDEN === '1';

/** JSON with every object key sorted — the exact bytes are the promise. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function recordFor(arenaId, seed, wave) {
  const plan = planWave({ seed, arenaId, wave, ruleset: 'swarm' });
  assert.ok(plan && plan.ok !== false, `${arenaId} round ${wave} plans clean: ${JSON.stringify(plan && plan.issues)}`);
  const course = swarmCourseFor(wave, arenaId);
  const body = {
    arenaId,
    seed,
    wave,
    name: course.name,
    twist: course.twist,
    question: course.question,
    twistId: course.twistId,
    plan,
  };
  const text = canonical(body);
  return { hash: createHash('sha256').update(text, 'utf8').digest('hex'), text };
}

const RECORDS = new Map();
for (const [arenaId, seed] of Object.entries(SWARM_ARCADE_SEEDS)) {
  for (let wave = 1; wave <= 9; wave++) {
    RECORDS.set(`${arenaId}:${wave}`, recordFor(arenaId, seed, wave));
  }
}

test('rounds 1-9 are byte-identical at every arena seed — roster, timings and words', () => {
  if (RECORD) {
    const out = {
      schema: 'spaceface.swarmCourseGolden.v1',
      note: 'Rounds 1-9 at each arena ladder seed. sha256 of the canonical JSON record. '
        + 'Re-record only for a change meant to alter rounds 1-9.',
      records: Object.fromEntries([...RECORDS.entries()].map(([key, rec]) => [key, rec.hash])),
    };
    mkdirSync(dirname(GOLDEN_PATH), { recursive: true });
    writeFileSync(GOLDEN_PATH, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    return;
  }
  assert.ok(existsSync(GOLDEN_PATH), `golden exists at ${GOLDEN_PATH}`);
  const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8'));
  assert.equal(golden.schema, 'spaceface.swarmCourseGolden.v1');
  assert.equal(Object.keys(golden.records).length, RECORDS.size, 'the golden covers every arena and round');
  for (const [key, rec] of RECORDS) {
    assert.equal(golden.records[key], rec.hash,
      `${key} moved — rounds 1-9 must not change by one byte:\n${rec.text}`);
  }
});
