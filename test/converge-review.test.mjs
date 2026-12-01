// CX-080 — the frame review refuses a verdict that is not backed by a frame, and a failed
// criterion raises its blocker. Those two rules are the difference between a review and an opinion.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildSheet, criteriaFor, frameFilesFor, loadReviewData, validateJudgments } from '../scripts/converge/review.mjs';

const data = loadReviewData();

function framesDirWith(files = []) {
  const dir = mkdtempSync(join(tmpdir(), 'converge-review-'));
  mkdirSync(dir, { recursive: true });
  for (const name of files) writeFileSync(join(dir, name), 'not a real png, only a name');
  return dir;
}

function sheetFor(momentId, frame = `${momentId}.desktop.png`) {
  const moment = data.moments.moments.find((m) => m.id === momentId);
  return {
    moments: [{
      id: momentId,
      criteria: criteriaFor(moment, data.rubric).map((c) => ({
        id: c.id,
        verdict: 'pass',
        sentence: 'The frame shows the thing this criterion asks about plainly.',
        frame,
        receipt: c.evidence === 'frame-or-receipt' ? 'screen still, no run facts' : '',
      })),
    }],
  };
}

test('frame files are matched by moment id and never by a prefix of another moment', () => {
  const dir = framesDirWith(['title.desktop.png', 'title.phone.png', 'run-over.png', 'run-over-tree.png', 'pause.png']);
  assert.deepEqual(frameFilesFor('title', dir).map((p) => p.split(/[\\/]/).pop()), ['title.desktop.png', 'title.phone.png']);
  assert.deepEqual(frameFilesFor('run-over', dir).map((p) => p.split(/[\\/]/).pop()), ['run-over.png']);
  assert.deepEqual(frameFilesFor('run-over-tree', dir).map((p) => p.split(/[\\/]/).pop()), ['run-over-tree.png']);
});

test('a moment with no frame is missing, and the sheet says so', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const { sheet } = buildSheet(data, dir);
  assert.equal(sheet.summary.moments, 24);
  assert.equal(sheet.summary.captured, 1);
  assert.equal(sheet.summary.missing, 23);
  assert.equal(sheet.moments.find((m) => m.id === 'title').missing, false);
  assert.equal(sheet.moments.find((m) => m.id === 'pause').missing, true);
});

test('every moment is asked its own criteria plus every blocker', () => {
  const title = data.moments.moments.find((m) => m.id === 'title');
  const rows = criteriaFor(title, data.rubric);
  const ids = rows.map((c) => c.id);
  assert.ok(ids.includes('L11_type_legible'), 'the title names legibility');
  assert.ok(ids.includes('L3_no_standin'), 'a blocker is always checked');
  assert.ok(ids.includes('L4_no_rings'), 'the no-rings ruling is always checked');
  assert.ok(!ids.includes('L8_telegraph_before'), 'a play-only criterion is not asked of a menu');
});

test('a verdict without its frame is an error, not a pass', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  judgments.moments[0].criteria[0].frame = '';
  const result = validateJudgments(data, judgments, dir);
  assert.ok(result.errors.some((e) => e.includes('needs the frame')), 'the empty frame is rejected');
});

test('a frame that is not in the review set is an error', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  judgments.moments[0].criteria[0].frame = 'somewhere-else.png';
  const result = validateJudgments(data, judgments, dir);
  assert.ok(result.errors.some((e) => e.includes('not in the review set')));
});

test('a complete, framed review of one captured moment passes it and leaves the rest missing', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const result = validateJudgments(data, sheetFor('title'), dir);
  const title = result.moments.find((m) => m.id === 'title');
  assert.equal(title.pass, true);
  assert.equal(result.summary.captured, 1);
  assert.equal(result.summary.missing, 23);
  assert.equal(result.summary.passed, 1);
  assert.equal(result.errors.length, 0);
});

test('one failed criterion raises its blocker and fails the moment', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  const row = judgments.moments[0].criteria.find((c) => c.id === 'L3_no_standin');
  row.verdict = 'fail';
  row.sentence = 'A soft blue disc is standing in for the station behind the title.';
  const result = validateJudgments(data, judgments, dir);
  const title = result.moments.find((m) => m.id === 'title');
  assert.equal(title.pass, false);
  const blocker = title.blockers.find((b) => b.id === 'visual_stand_in');
  assert.equal(blocker.raised, true);
  assert.ok(result.blockers.some((b) => b.id === 'visual_stand_in'));
});

test('a raised blocker that needs a frame is rejected without one', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  const row = judgments.moments[0].criteria.find((c) => c.id === 'L3_no_standin');
  row.verdict = 'fail';
  row.frame = '';
  const result = validateJudgments(data, judgments, dir);
  assert.ok(result.errors.some((e) => e.includes('needs a frame')));
});

test('a receipt line can answer a frame-or-receipt criterion, but an empty one cannot', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  const save = judgments.moments[0].criteria.find((c) => c.id === 'L17_save_holds');
  save.frame = '';
  save.receipt = 'The run had no save boundary; the title screen cannot lose a saved position.';
  assert.equal(validateJudgments(data, judgments, dir).errors.length, 0);
  save.receipt = '';
  assert.ok(validateJudgments(data, judgments, dir).errors.some((e) => e.includes('frame or a receipt')));
});

test('an unjudged criterion is an error, not a silent pass', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  judgments.moments[0].criteria.pop();
  const result = validateJudgments(data, judgments, dir);
  assert.ok(result.summary.unjudgedCriteria >= 1);
  assert.ok(result.errors.some((e) => e.includes('was not judged')));
});

test('evidence must be a sentence, not a word', () => {
  const dir = framesDirWith(['title.desktop.png']);
  const judgments = sheetFor('title');
  judgments.moments[0].criteria[0].sentence = 'good';
  const result = validateJudgments(data, judgments, dir);
  assert.ok(result.errors.some((e) => e.includes('one sentence of evidence')));
});
