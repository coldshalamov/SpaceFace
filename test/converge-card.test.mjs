import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARD_LINES, MACHINE_CHECKS, VISION_MOMENTS, coverage, lineVerdict } from '../scripts/converge/card.js';
import {
  evaluateSession, findThrownImpact, firstJobOf, nextAffordanceOf, smoothnessOf, visionStatusOf,
  SESSION_SCHEMA,
} from '../scripts/converge/checks.js';
import { renderReport } from '../scripts/converge/report.js';

const DOC = readFileSync(new URL('../design/game/18_SOUND_LOOK_AND_DONE.md', import.meta.url), 'utf8');

function leg(mode, extra = {}) {
  return {
    mode,
    simSeconds: 120,
    endReason: 'test',
    roundsCleared: mode === 'swarm' ? [1] : [],
    throws: [],
    impacts: [],
    kills: [],
    deaths: [],
    dockings: [],
    samples: [],
    smooth: { steps: 7200, flightSteps: 7000, maxMs: 20, p50Ms: 4, p95Ms: 9, p99Ms: 14, over50: 0, over100: 0, simJumps: 0 },
    ...extra,
  };
}

function session(legs) {
  return { schema: SESSION_SCHEMA, generatedAt: '2026-12-01T00:00:00.000Z', seed: 73311, persona: 'rigger:ordinary', totalSimSeconds: 240, legs };
}

test('the card is the owner\'s five lines, word for word', () => {
  assert.equal(CARD_LINES.length, 5);
  for (const row of CARD_LINES) assert.ok(DOC.includes(row.line), `source card lost: ${row.line}`);
  assert.deepEqual(CARD_LINES.map((row) => row.primary), ['M', 'M', 'V', 'M', 'O']);
});

test('every machine line has a check and every check belongs to one', () => {
  const cov = coverage();
  assert.equal(cov.complete, true);
  assert.equal(cov.machineCovered, cov.machineLines);
  for (const check of Object.values(MACHINE_CHECKS)) {
    const line = CARD_LINES.find((row) => row.id === check.lineId);
    assert.ok(line, `check ${check.id} points at no line`);
    assert.equal(line.primary, 'M');
    assert.equal(line.machine, check.id);
  }
});

test('every vision moment has frames and a rubric a reader can answer', () => {
  assert.ok(VISION_MOMENTS.length >= 3);
  for (const moment of VISION_MOMENTS) {
    assert.ok(moment.frames >= 6, `${moment.id} needs a filmstrip`);
    assert.ok(moment.rubric.length >= 4, `${moment.id} needs a real rubric`);
    assert.ok(CARD_LINES.some((row) => row.vision === moment.id), `${moment.id} has no card line`);
  }
});

test('an owner question never turns a machine pass into a pass', () => {
  assert.equal(lineVerdict({ machine: 'PASS', vision: 'PASS', hasOwner: true }), 'OWNER');
  assert.equal(lineVerdict({ machine: 'PASS', vision: 'UNCAPTURED', hasOwner: true }), 'OWNER');
  assert.equal(lineVerdict({ machine: 'FAIL', vision: 'PASS', hasOwner: true }), 'FAIL');
  assert.equal(lineVerdict({ machine: null, vision: 'UNCAPTURED', hasOwner: true }), 'OWNER');
  assert.equal(lineVerdict({ machine: null, vision: null, hasOwner: true }), 'OWNER');
});

test('a thrown body that strikes another body is found inside five seconds', () => {
  const hit = findThrownImpact({
    throws: [{ t: 10, entityId: 7 }],
    impacts: [
      { t: 8, aId: 7, bId: 3, impulse: 9 },
      { t: 16.5, aId: 7, bId: 3, impulse: 9 },
      { t: 12.2, aId: 7, bId: 4, impulse: 12, playerCaused: true },
    ],
  });
  assert.equal(hit.ok, true);
  assert.equal(hit.thrownId, 7);
  assert.equal(hit.otherId, 4);
  assert.match(hit.details, /12\.2|2\.20 s/);

  const miss = findThrownImpact({ throws: [{ t: 10, entityId: 7 }], impacts: [{ t: 11, aId: 8, bId: 9, impulse: 2 }] });
  assert.equal(miss.ok, false);
  assert.match(miss.details, /none of the thrown bodies/);

  const none = findThrownImpact({ throws: [], impacts: [] });
  assert.equal(none.ok, false);
  assert.match(none.details, /no throw/);

  const whip = findThrownImpact({
    throws: [],
    impacts: [{ t: 20, aId: 5, bId: 6, whip: true, rating: 'solid', playerCaused: true }],
  });
  assert.equal(whip.ok, true);
  assert.equal(whip.whip, true);
  assert.match(whip.details, /the Line swung body 5 into body 6/);

  const glance = findThrownImpact({
    throws: [],
    impacts: [{ t: 20, aId: 5, bId: 6, whip: true, rating: 'glance', playerCaused: true }],
  });
  assert.equal(glance.ok, false);
});

test('smoothness fails a freeze, a stutter and a clock jump', () => {
  const ok = smoothnessOf(leg('swarm'));
  assert.equal(ok.ok, true);
  assert.match(ok.details, /no clock jump/);

  const frozen = smoothnessOf(leg('swarm', { smooth: { steps: 7200, flightSteps: 7000, maxMs: 400, p99Ms: 60, over50: 0, over100: 0, simJumps: 0 } }));
  assert.equal(frozen.ok, false);
  assert.match(frozen.details, /400 ms/);

  const stutter = smoothnessOf(leg('swarm', { simSeconds: 60, smooth: { steps: 3600, flightSteps: 3500, maxMs: 90, p99Ms: 60, over50: 900, over100: 5, simJumps: 0 } }));
  assert.equal(stutter.ok, false);
  assert.match(stutter.details, /25\.7%/);

  const jumped = smoothnessOf(leg('swarm', { smooth: { steps: 7200, flightSteps: 7000, maxMs: 20, p99Ms: 12, over50: 0, over100: 0, simJumps: 2 } }));
  assert.equal(jumped.ok, false);
  assert.match(jumped.details, /2 sim-time jump/);

  const unmeasured = smoothnessOf(leg('swarm', { smooth: null }));
  assert.equal(unmeasured.ok, false);
  assert.match(unmeasured.details, /no flight steps/);
});

test('the next action must be present at every in-play sample', () => {
  const good = nextAffordanceOf([
    leg('swarm', { samples: [{ t: 1, inPlay: true, next: true, mode: 'swarm' }, { t: 2, inPlay: true, next: true, mode: 'swarm' }] }),
  ]);
  assert.equal(good.ok, true);
  assert.equal(good.samples, 2);

  const bad = nextAffordanceOf([
    leg('swarm', { samples: [{ t: 1, inPlay: true, next: true, mode: 'swarm' }, { t: 2, inPlay: true, next: false, mode: 'swarm' }] }),
  ]);
  assert.equal(bad.ok, false);
  assert.equal(bad.missing, 1);
  assert.match(bad.details, /1 of 2/);

  const none = nextAffordanceOf([leg('swarm')]);
  assert.equal(none.ok, false);
  assert.match(none.details, /no in-play sample/);
});

test('the first job is only a pass when the first berth offers and accepts one', () => {
  const accepted = firstJobOf([leg('adventure', { firstJob: { offered: true, accepted: true, stationId: 'station_helios', offerId: 'warm_cargo_station_helios', source: 'warmCargoContract', title: 'Ice Volatiles', payCr: 1000 } })]);
  assert.equal(accepted.ok, true);
  assert.match(accepted.details, /1000 cr/);

  const offered = firstJobOf([leg('adventure', { firstJob: { offered: true, accepted: false, reason: 'the offer did not become an active mission' } })]);
  assert.equal(offered.ok, false);
  assert.match(offered.details, /did not become/);

  const none = firstJobOf([leg('adventure', { firstJob: { offered: false, reason: 'the first berth posted no job offer' } })]);
  assert.equal(none.ok, false);
  assert.match(none.details, /posted no job offer/);

  assert.equal(firstJobOf([leg('swarm')]).ok, false);
});

test('vision passes only when every rubric answer is yes', () => {
  const moment = VISION_MOMENTS[0];
  const uncaptured = visionStatusOf({}, moment.id);
  assert.equal(uncaptured.status, 'UNCAPTURED');

  const partial = visionStatusOf({ [moment.id]: { frames: ['a.jpg'], answers: { 0: true } } }, moment.id);
  assert.equal(partial.status, 'UNCLEARED');
  assert.ok(partial.unanswered.length >= 1);

  const answers = Object.fromEntries(moment.rubric.map((_, index) => [index, true]));
  const passed = visionStatusOf({ [moment.id]: { frames: ['a.jpg', 'b.jpg'], answers } }, moment.id);
  assert.equal(passed.status, 'PASS');

  const uncertain = visionStatusOf({ [moment.id]: { frames: ['a.jpg'], answers, uncertain: true, note: 'the frame was mid-blink' } }, moment.id);
  assert.equal(uncertain.status, 'UNCLEARED');
});

test('an evaluation marks a failed machine line FAIL and never ticks the owner', () => {
  const evaluation = evaluateSession(session([
    leg('swarm', {
      throws: [{ t: 10, entityId: 7 }],
      impacts: [{ t: 12, aId: 7, bId: 4, impulse: 12 }],
      samples: [{ t: 1, inPlay: true, next: true, mode: 'swarm' }],
    }),
    leg('adventure', {
      firstJob: { offered: true, accepted: true, stationId: 'station_helios', offerId: 'job_1', title: 'Ice Volatiles', payCr: 1000 },
      samples: [{ t: 1, inPlay: true, next: false, mode: 'adventure' }],
    }),
  ]));
  const threw = evaluation.rows.find((row) => row.id === 'threw');
  assert.equal(threw.machine, 'PASS');
  assert.equal(threw.verdict, 'OWNER');
  const next = evaluation.rows.find((row) => row.id === 'next');
  assert.equal(next.machine, 'FAIL');
  assert.equal(next.verdict, 'FAIL');
  const again = evaluation.rows.find((row) => row.id === 'again');
  assert.equal(again.machine, 'NONE');
  assert.equal(again.verdict, 'OWNER');
  assert.equal(evaluation.owner.length, 5);
  assert.ok(evaluation.owner.every((row) => row.tick === null));
});

test('the daily report names every line, its evidence and the owner, and never ticks it', () => {
  const evaluation = evaluateSession(session([
    leg('swarm', {
      throws: [{ t: 10, entityId: 7 }],
      impacts: [{ t: 12, aId: 7, bId: 4, impulse: 12 }],
      samples: [{ t: 1, inPlay: true, next: true, mode: 'swarm' }],
    }),
    leg('adventure', {
      firstJob: { offered: true, accepted: true, stationId: 'station_helios', offerId: 'job_1', title: 'Ice Volatiles', payCr: 1000 },
      samples: [{ t: 1, inPlay: true, next: true, mode: 'adventure' }],
    }),
  ]));
  const markdown = renderReport(evaluation);
  for (const row of CARD_LINES) assert.ok(markdown.includes(row.line), `report lost line ${row.number}`);
  assert.match(markdown, /Every \(M\) line has a check: \*\*3\/3\*\*/);
  assert.match(markdown, /## Frames to capture/);
  assert.match(markdown, /## For the owner/);
  assert.match(markdown, /- \[ \] yes/);
  assert.match(markdown, /OWNER/);
  assert.doesNotMatch(markdown, /- \[x\]/i);
  const banned = ['de', 'mo'].join('');
  assert.equal(markdown.toLowerCase().includes(banned), false);
});

test('a machine pass with no frames is still OWNER, never PASS', () => {
  const evaluation = evaluateSession(session([
    leg('swarm', { throws: [{ t: 10, entityId: 7 }], impacts: [{ t: 12, aId: 7, bId: 4, impulse: 12 }], samples: [{ t: 1, inPlay: true, next: true }] }),
    leg('adventure', { firstJob: { offered: true, accepted: true, offerId: 'job_1' }, samples: [{ t: 1, inPlay: true, next: true }] }),
  ]));
  assert.equal(evaluation.rows.find((row) => row.id === 'threw').verdict, 'OWNER');
  assert.equal(evaluation.summary.pass, 0);
  assert.equal(evaluation.summary.owner, 5);
});

test('a frame that answers the rubric with a no fails the line', () => {
  const moment = VISION_MOMENTS[0];
  const answers = Object.fromEntries(moment.rubric.map((_, index) => [index, index !== 2]));
  const evaluation = evaluateSession(session([
    leg('swarm', { throws: [{ t: 10, entityId: 7 }], impacts: [{ t: 12, aId: 7, bId: 4, impulse: 12 }], samples: [{ t: 1, inPlay: true, next: true }] }),
    leg('adventure', { firstJob: { offered: true, accepted: true, offerId: 'job_1' }, samples: [{ t: 1, inPlay: true, next: true }] }),
  ]), { captures: { [moment.id]: { frames: ['frame.jpg'], answers } } });
  const row = evaluation.rows.find((entry) => entry.id === 'threw');
  assert.equal(row.vision, 'UNCLEARED');
  assert.equal(row.verdict, 'FAIL');
});
