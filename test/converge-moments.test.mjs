// CX-080 — the 24 moments and the rubric are the loop's fixed contract. If a moment's id drifts,
// two runs cannot be compared; if a screen id is wrong, capture silently misses it. This test holds
// both, and it checks that every wire the capture tool promises today really exists in the catalog.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { listShotIds } from '../scripts/lib/uiBenchCatalog.mjs';

const moments = JSON.parse(readFileSync(new URL('../scripts/converge/moments.json', import.meta.url), 'utf8'));
const rubric = JSON.parse(readFileSync(new URL('../scripts/converge/rubric.json', import.meta.url), 'utf8'));

const SCREEN_IDS = new Set(listShotIds());
const CRITERIA = new Set(rubric.criteria.map((c) => c.id));
const BLOCKERS = new Set(rubric.blockers.map((b) => b.id));

test('the moment list is exactly 24 fixed moments with unique ids', () => {
  assert.equal(moments.moments.length, 24);
  const ids = moments.moments.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, 'moment ids must be unique');
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/, `moment id "${id}" is a stable slug`);
});

test('every moment names a real kind, beat, capture tool and state', () => {
  for (const m of moments.moments) {
    assert.ok(['screen', 'play'].includes(m.kind), `${m.id}: kind`);
    assert.ok(typeof m.beat === 'string' && m.beat.length > 20, `${m.id}: a beat a person could recognise`);
    assert.ok(['ui-bench', 'player-truth'].includes(m.capture.tool), `${m.id}: capture tool`);
    assert.ok(['wired', 'driver'].includes(m.capture.state), `${m.id}: capture state`);
    for (const id of m.criteria) assert.ok(CRITERIA.has(id), `${m.id}: unknown criterion ${id}`);
  }
});

test('every wired screen moment points at a screen the ui-bench really mounts', () => {
  const wired = moments.moments.filter((m) => m.kind === 'screen' && m.capture.state === 'wired');
  assert.ok(wired.length >= 10, 'the loop can photograph the screens today');
  for (const m of wired) {
    assert.ok(SCREEN_IDS.has(m.capture.shot), `${m.id}: ui-bench has no screen "${m.capture.shot}"`);
  }
});

test('every play moment names its mode and the beat a driver must reach', () => {
  for (const m of moments.moments.filter((row) => row.kind === 'play')) {
    assert.ok(['swarm', 'adventure'].includes(m.capture.mode), `${m.id}: mode`);
    assert.ok(typeof m.capture.at === 'string' && m.capture.at.length > 0, `${m.id}: beat name`);
  }
});

test('the named moments from the plan all exist', () => {
  const ids = new Set(moments.moments.map((m) => m.id));
  for (const id of ['title', 'swarm-round-1-start', 'swarm-throw', 'swarm-pull', 'swarm-boss-arrival', 'run-over', 'dock-hub', 'ambush-first-haul']) {
    assert.ok(ids.has(id), `the plan names ${id}`);
  }
});

test('the rubric covers every criterion a moment names, and every criterion is well formed', () => {
  for (const c of rubric.criteria) {
    assert.ok(typeof c.id === 'string' && c.id.length > 3, 'criterion id');
    assert.ok(typeof c.question === 'string' && c.question.endsWith('?'), `${c.id}: a question`);
    assert.ok(typeof c.source === 'string' && c.source.length > 0, `${c.id}: a source`);
    assert.ok(['all', 'play', 'screen'].includes(c.appliesTo), `${c.id}: appliesTo`);
    assert.ok(['frame', 'strip', 'frame-or-receipt'].includes(c.evidence), `${c.id}: evidence kind`);
    if (c.blocker) assert.ok(BLOCKERS.has(c.blocker), `${c.id}: unknown blocker ${c.blocker}`);
  }
  assert.equal(new Set(rubric.criteria.map((c) => c.id)).size, rubric.criteria.length, 'criterion ids are unique');
});

test('the seven blockers are all present and each maps back to a criterion', () => {
  const required = ['visual_stand_in', 'unreachable_route', 'wrong_control_label', 'value_lost_or_duplicated',
    'unreadable_decisive_threat', 'broken_save', 'performance_regression'];
  assert.deepEqual([...BLOCKERS].sort(), required.slice().sort());
  for (const b of rubric.blockers) {
    const c = rubric.criteria.find((row) => row.id === b.criterion);
    assert.ok(c, `${b.id}: criterion exists`);
    assert.equal(c.blocker, b.id, `${b.id}: criterion points back`);
    assert.ok(['frame', 'frame-or-receipt'].includes(b.evidence), `${b.id}: evidence kind`);
    assert.ok(b.means.length > 20, `${b.id}: plain meaning`);
  }
});
