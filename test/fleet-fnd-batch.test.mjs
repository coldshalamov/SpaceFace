import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changeClaims, inheritedPriority, planBatch, validateGraph } from '../scripts/fleet/fnd-next.mjs';
import { formatBrief } from '../scripts/fleet/fnd-packet.mjs';
import { planEdit } from '../scripts/fleet/fnd-edit.mjs';
import { readFoundationJobsAt } from '../scripts/lib/landingDeletes.mjs';
import { assignmentsFor, bloodChanges, landingChecker, packetTextForJob } from '../plans/first-hour/fh2-status.mjs';
import { STALE_MS, releaseTurn, takeTurn } from '../scripts/fleet/replay-turn.mjs';

const job = (id, files, extra = {}) => ({ id, title: id, design: `Build ${id}`, check: `Check ${id}`, files, ...extra });
const ids = (result) => result.picks.map(({ id }) => id);
const blockedRows = (result) => result.blocked.map(({ id, reason }) => [id, reason]);

test('a running job’s folder and legacy packet paths are shared notes, never holds', () => {
  const out = planBatch({ running: ['RUN'], dirty: [],
    jobs: [job('RUN', ['src'], { priority: 1 }), job('CAND', ['src/clean.js'], { priority: 2 })] });
  assert.deepEqual(ids(out), ['CAND']);
  assert.deepEqual(out.picks[0].notes, [{ reason: 'shared', detail: { id: 'RUN', path: 'src' } }]);
  assert.deepEqual(blockedRows(out), [['RUN', 'active']], 'only the job itself, already running, is held');
  const packet = (j) => j.id === 'RUN' ? ['scripts/legacy-caller.mjs'] : [];
  const legacy = planBatch({ running: ['RUN'], packet,
    jobs: [job('RUN', ['src/own.js'], { priority: 1 }), job('CALLER', ['scripts/legacy-caller.mjs'], { priority: 2 })] });
  assert.deepEqual(ids(legacy), ['CALLER']);
  assert.deepEqual(legacy.picks[0].notes, [{ reason: 'shared', detail: { id: 'RUN', path: 'scripts/legacy-caller.mjs' } }]);
});

test('unsaved edits are dirty notes (case and backslash normalised); a landing row gets none and a claim holds neither', () => {
  const pair = planBatch({ dirty: ['SRC\\VALUE.js', 'src/value2.JS'],
    jobs: [job('OLD', ['src/value.js'], { priority: 10 }), job('NEW', ['src/Value2.js'], { priority: 20 })] });
  assert.deepEqual(ids(pair), ['OLD', 'NEW']);
  assert.deepEqual(pair.picks.map(p => p.notes), [
    [{ reason: 'dirty', detail: 'src/value.js' }], [{ reason: 'dirty', detail: 'src/Value2.js' }],
  ]);
  assert.deepEqual(pair.blocked, []);
  const jobs = [job('LAND', ['src/value.js'], { priority: 10, landsDirty: true }), job('NEXT', ['src/value.js'], { priority: 20 })];
  const out = planBatch({ dirty: ['src/value.js'], jobs });
  assert.deepEqual(ids(out), ['LAND', 'NEXT']);
  assert.equal(out.picks[0].notes, undefined, 'a landing row exists to commit the dirty files, so it gets no dirty note');
  assert.deepEqual(out.picks[1].notes.map(n => n.reason), ['dirty', 'shared']);
  const held = planBatch({ dirty: ['src/value.js'], jobs, claims: [{ id: 'OTHER', resources: ['src/value.js'] }] });
  assert.deepEqual(ids(held), ['LAND', 'NEXT']);
  assert.deepEqual(held.picks.map(p => p.notes.map(n => n.reason)), [['shared'], ['dirty', 'shared']]);
  assert.deepEqual(held.picks[0].notes[0].detail, { id: 'OTHER', path: 'src/value.js' });
});

test('two replay-moving jobs share a batch with a shared note; a turns pick carries no replays resource', () => {
  const out = planBatch({ jobs: [
    job('REPLAY-A', ['scripts/a.mjs'], { movesReplays: true, priority: 1 }),
    job('REPLAY-B', ['scripts/b.mjs'], { movesReplays: true, priority: 2 }),
  ] });
  assert.deepEqual(ids(out), ['REPLAY-A', 'REPLAY-B']);
  assert.ok(out.picks[0].resources.includes('replays'));
  assert.deepEqual(out.picks[1].notes, [{ reason: 'shared', detail: { id: 'REPLAY-A', path: 'replays' } }]);
  assert.deepEqual(out.blocked, []);
  const jobs = [
    job('REPLAY-A', ['scripts/a.mjs'], { movesReplays: true, serialOn: ['replays'], priority: 1 }),
    job('REPLAY-B', ['scripts/b.mjs'], { movesReplays: true, serialOn: ['replays'], priority: 2 }),
  ];
  const old = [{ id: 'REPLAY-A', resources: ['scripts/a.mjs', 'replays'] }];
  const turnedPick = planBatch({ jobs, claims: old, only: ['REPLAY-B'], turns: true }).picks[0];
  assert.equal(turnedPick.resources.includes('replays'), false, 'a turns pick leaves landing to replay-turn.mjs');
  assert.equal(turnedPick.notes, undefined);
  const turned = [{ id: 'REPLAY-A', resources: ['scripts/a.mjs'], turns: true }];
  assert.equal(planBatch({ jobs, claims: turned, only: ['REPLAY-B'], turns: true }).picks[0].notes, undefined);
  assert.ok(planBatch({ jobs, claims: turned, only: ['REPLAY-B'] }).picks[0].resources.includes('replays'));
});

test('replay-moving changes land one at a time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'replay-turn-'));
  try {
    const file = join(dir, 'turn.json'), claimsFile = join(dir, 'claims.json');
    const take = (row, now) => takeTurn(row, { file, claimsFile, now });
    assert.deepEqual(take('REPLAY-A', 0), { ok: true, row: 'REPLAY-A' });
    assert.deepEqual(take('REPLAY-B', 1), { ok: false, holder: 'REPLAY-A' });
    assert.equal(releaseTurn('REPLAY-B', { file }), false, 'only the holder releases');
    assert.equal(releaseTurn('REPLAY-A', { file }), true);
    assert.equal(take('REPLAY-B', 2).ok, true);
    assert.equal(take('REPLAY-C', 2 + STALE_MS).ok, true, 'a turn left by a dead job is taken over');
    writeFileSync(claimsFile, JSON.stringify([{ id: 'OLD-WAY', resources: ['src/x.js', 'replays'] }]));
    assert.deepEqual(take('REPLAY-C', 3 + STALE_MS), { ok: false, holder: 'OLD-WAY' }, 'nobody lands past a job holding the old way');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('parallelSafe:false marks a pick exclusive but holds nobody back; an exclusive claim does not either', () => {
  const out = planBatch({ width: 3,
    jobs: [job('SOLO', ['src/solo.js'], { parallelSafe: false, priority: 1 }), job('OTHER', ['src/other.js'], { priority: 2 })] });
  assert.deepEqual(ids(out), ['SOLO', 'OTHER']);
  assert.equal(out.picks[0].exclusive, true);
  assert.equal(out.picks[1].exclusive, false);
  assert.deepEqual(out.blocked, []);
  const claimed = planBatch({ jobs: [job('CAND', ['src/cand.js'])],
    claims: [{ id: 'LOCK', resources: ['src/lock.js'], exclusive: true }] });
  assert.deepEqual(ids(claimed), ['CAND']);
  assert.deepEqual(claimed.blocked, []);
});

test('priority sorting is ascending and stable for ties', () => {
  const out = planBatch({ width: 3, jobs: [
    job('LATE', ['src/a.js'], { priority: 2 }), job('HIGH', ['src/b.js'], { priority: 1 }), job('TIE', ['src/c.js'], { priority: 2 }),
  ] });
  assert.deepEqual(ids(out), ['HIGH', 'LATE', 'TIE']);
});

test('a job at the head of a long chain outranks a same-priority leaf, but never a much higher priority', () => {
  const chain = (n) => Array.from({ length: n }, (_, i) => job(`TAIL${i}`, [`src/t${i}.js`], { priority: 50, dependsOn: [i ? `TAIL${i - 1}` : 'HEAD'] }));
  const out = planBatch({ width: 3, jobs: [
    job('LEAF', ['src/leaf.js'], { priority: 20 }), job('HEAD', ['src/head.js'], { priority: 20 }), job('URGENT', ['src/urgent.js'], { priority: 5 }),
    ...chain(12),
  ] });
  assert.deepEqual(ids(out), ['URGENT', 'HEAD', 'LEAF']);
});

test('priority beats a crowd of dependents, and a prerequisite inherits the priority of what waits on it', () => {
  const crowd = Array.from({ length: 60 }, (_, i) => job(`WAIT${i}`, [`src/w${i}.js`], { priority: 90, dependsOn: ['HUB'] }));
  const jobs = [
    job('HUB', ['src/hub.js'], { priority: 5 }), job('FIRST', ['src/first.js'], { priority: 1 }),
    job('BURIED', ['src/buried.js'], { priority: 80 }), job('MIDDLE', ['src/middle.js'], { priority: 40, dependsOn: ['BURIED'] }),
    job('WANTED', ['src/wanted.js'], { priority: 2, dependsOn: ['MIDDLE'] }), ...crowd,
  ];
  assert.deepEqual(ids(planBatch({ width: 3, jobs })), ['FIRST', 'BURIED', 'HUB']);
  assert.equal(inheritedPriority(jobs, new Set(['WANTED'])).get('BURIED'), 40, 'a landed job stops pulling');
});

test('fnd-edit changes the named fields as text, keeps each row its own indent and refuses a held row', () => {
  const list = '{\n  "assignments": [],\n  "briefs": [\n    {\n      "id": "ONE",\n      "priority": 4,\n      "dependsOn": []\n    },\n{\n  "id": "TWO",\n  "dependsOn": [\n    "ONE"\n  ],\n  "design": "old"\n}\n  ]\n}\n';
  const out = planEdit(list, { ONE: { priority: 1, dependsOn: ['TWO'] }, TWO: { design: d => d + ' and new', dependsOn: [], supersededBy: 'ONE' } });
  assert.deepEqual([out.changed, out.problems], [['ONE', 'TWO'], []]);
  assert.deepEqual(JSON.parse(out.text).briefs, [{ id: 'ONE', priority: 1, dependsOn: ['TWO'] },
    { id: 'TWO', dependsOn: [], design: 'old and new', supersededBy: 'ONE' }]);
  assert.ok(out.text.includes('\n  "design": "old and new"'), 'the second row keeps its own indent');
  assert.deepEqual(planEdit(list, { ONE: { priority: 1 } }, new Set(['ONE'])).problems, ['ONE: a builder holds it']);
  assert.deepEqual(planEdit(list, { TWO: { dependsOn: ['GONE'] } }).problems, ['TWO: unknown dependsOn GONE']);
});

test('craft is added, replaced and checked by fnd-edit without touching its neighbours', () => {
  const list = JSON.stringify({ assignments: [], briefs: [{ id: 'ONE', title: 'One' }, { id: 'TWO', title: 'Two' }] }, null, 2) + '\n';
  const craft = { moment: 'It swings.', technique: ['Cut.', 'Weld.'], level: 'any' };
  const added = planEdit(list, { ONE: { craft } });
  assert.deepEqual([added.changed, added.problems], [['ONE'], []]);
  const twice = planEdit(added.text, { ONE: { craft: old => ({ ...old, level: 'claude' }), title: 'Uno' } });
  assert.deepEqual(JSON.parse(twice.text).briefs, [{ id: 'ONE', title: 'Uno', craft: { ...craft, level: 'claude' } }, { id: 'TWO', title: 'Two' }]);
  assert.deepEqual(planEdit(list, { ONE: { craft: { level: 'expert', vibe: 'x', sparks: [] } } }).problems, ['ONE: craft.level must be any, strong, claude',
    'ONE: craft has no part called vibe', 'ONE: craft.sparks must be text or a list of texts']);
});

test('a row written on one line is edited and stays on one line', () => {
  const list = '{\n"assignments": [],\n"briefs": [\n{"id":"ONE","priority":9},\n{"id":"TWO","priority":9}\n]\n}\n';
  const out = planEdit(list, { ONE: { priority: 2 }, TWO: { dependsOn: ['ONE'] } });
  assert.deepEqual(out.problems, []);
  assert.equal(out.text, '{\n"assignments": [],\n"briefs": [\n{"id":"ONE","priority":2},\n{"id":"TWO","priority":9,"dependsOn":["ONE"]}\n]\n}\n');
});

test('verify.ok false returns a decision and does not assign', () => {
  const out = planBatch({ jobs: [
    { ...job('BAD', ['src/bad.js']), verify: { ok: false, problems: ['stale'], fix: 'refresh' } },
    job('GOOD', ['src/good.js'], { priority: 2 }),
  ] });
  assert.deepEqual(out.decisions, [{ id: 'BAD', reason: ['stale'], fix: 'refresh' }]);
  assert.deepEqual(ids(out), ['GOOD']);
  assert.deepEqual(out.blocked, []);
});

test('dependencies must be integrated; a batch pick cannot satisfy them', () => {
  const jobs = [job('BASE', ['src/base.js'], { priority: 1 }), job('NEXT', ['src/next.js'], { priority: 2, dependsOn: ['BASE'] })];
  const pending = planBatch({ jobs, width: 2 });
  assert.deepEqual(ids(pending), ['BASE']);
  assert.deepEqual(pending.blocked.map(({ id, reason, detail }) => [id, reason, detail]), [['NEXT', 'needs', ['BASE']]]);
  const integrated = planBatch({ jobs, width: 2, landed: new Set(['BASE']) });
  assert.deepEqual(ids(integrated), ['NEXT']);
  assert.deepEqual(integrated.blocked, []);
  assert.deepEqual(blockedRows(planBatch({ jobs, landed: new Set(['BASE']), only: ['BASE'] })), [['BASE', 'integrated']]);
});

test('capacity counts only this batch’s picks, not running, queued or claimed work', () => {
  const jobs = [
    job('RUN', ['src/run.js'], { priority: 1 }), job('QUEUE', ['src/queue.js'], { priority: 2 }),
    job('X', ['src/x.js'], { priority: 3 }), job('Y', ['src/y.js'], { priority: 4 }),
  ];
  const claims = [{ id: 'CLAIM', resources: ['src/claim.js'], exclusive: false }];
  const full = planBatch({ jobs, running: ['RUN'], queued: ['QUEUE'], claims, width: 3 });
  assert.deepEqual(full.active, ['RUN', 'QUEUE', 'CLAIM']);
  assert.deepEqual(ids(full), ['X', 'Y']);
  assert.deepEqual(blockedRows(full), [['RUN', 'active'], ['QUEUE', 'active']]);
  const room = planBatch({ jobs, running: ['RUN'], queued: ['QUEUE'], claims, width: 4 });
  assert.deepEqual(ids(room), ['X', 'Y']);
  const narrow = planBatch({ jobs, running: ['RUN'], queued: ['QUEUE'], claims, width: 1 });
  assert.deepEqual(ids(narrow), ['X']);
  assert.deepEqual(blockedRows(narrow), [['RUN', 'active'], ['QUEUE', 'active'], ['Y', 'capacity']]);
});

test('stale candidate packet paths never add ownership', () => {
  const out = planBatch({ width: 2, packet: (j) => j.id === 'CAND' ? ['src/shared.js'] : [],
    jobs: [job('CAND', ['src/cand.js'], { priority: 1 }), job('NEXT', ['src/shared.js'], { priority: 2 })] });
  assert.deepEqual(ids(out), ['CAND', 'NEXT']);
  assert.deepEqual(out.picks[0].files, ['src/cand.js']); assert.deepEqual(out.picks[0].resources, ['src/cand.js']);
  assert.deepEqual(out.blocked, []);
});

test('validateGraph rejects missing prerequisites and dependency cycles', () => {
  assert.throws(() => validateGraph([job('A', ['src/a.js'], { dependsOn: ['GHOST'] })]), /Missing prerequisite GHOST/);
  assert.throws(() => validateGraph([
    job('A', ['src/a.js'], { dependsOn: ['B'] }), job('B', ['src/b.js'], { dependsOn: ['A'] }),
  ]), /Dependency cycle/);
});

test('generated brief leases the same files, tests and deletes as planBatch', () => {
  const out = planBatch({ width: 1, jobs: [{
    id: 'SHAPE', title: 'Shape job', files: ['src/blob.js'], tests: ['test/blob.test.mjs'],
    deletes: ['src/old.js:oldFn', 'src/gone.js'], design: 'Change layout', check: 'node --test test/blob.test.mjs',
  }] });
  const writeSet = ['src/blob.js', 'src/old.js', 'src/gone.js', 'test/blob.test.mjs'];
  assert.deepEqual(out.picks[0].files, writeSet);
  const brief = formatBrief(out.picks[0], 'abc123');
  assert.equal(brief.split('\n').find((l) => l.startsWith('Changes: ')), `Changes: ${writeSet.join(', ')}`);
  assert.match(brief, /Remove these in the same change\n- src\/old\.js:oldFn\n- src\/gone\.js/);
  assert.match(brief, /## Check\nnode --test test\/blob\.test\.mjs\nTests: `npm test -- <every file you changed> test\/blob\.test\.mjs`/);
});

test('the packet carries the whole plan, in the order a builder needs it', () => {
  const row = { id: 'SHIELD', domain: 'PLAY', title: 'Shield ship', player: 'Read the armored bow in flight.',
    design: 'Plate the bow.', check: 'Look at it at play size.', files: ['src/render/shield.js'], leadNotes: ['Read the hull sheet.'],
    craft: { moment: 'A shot skips off.', sparks: ['Plates ring.', 'Plates slide.'], technique: ['1. Cut six plates.', 'Tilt them 12 degrees.'],
      bar: 'Read at a glance.', traps: ['A glow is not armour.'], level: 'strong' } };
  for (const board of ['art', 'engine', 'design', 'ui', 'sound']) {
    const job = { ...row, board };
    const brief = formatBrief(planBatch({ jobs: [job] }).picks[0]);
    assert.equal(packetTextForJob(job, { blood: [] }), brief);
    const order = ['Player: ' + row.player, 'Builder: a strong model', 'docs/CRAFT.md', row.craft.moment, '- Plates ring.\n- Plates slide.', row.design,
      '1. Cut six plates.\n2. Tilt them 12 degrees.', row.craft.bar, '- A glow is not armour.', '- Read the hull sheet.', row.check].map(s => brief.indexOf(s));
    assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), order.join(' '));
    assert.doesNotMatch(brief, /no craft notes/);
  }
  assert.match(packetTextForJob({ ...row, craft: undefined }, { blood: [] }), /no craft notes yet/);
});

test('craft.level decides which seats are offered a row, and an old row keeps its owner', () => {
  const jobs = [job('ANY', ['src/ui/a.js'], { craft: { level: 'any' } }), job('STRONG', ['src/ui/b.js'], { craft: { level: 'strong' } }),
    job('CLAUDE', ['src/c.js'], { craft: { level: 'claude' }, seat: 'deepseek' }), job('OLD', ['src/d.js']),
    job('OLD-LOOK', ['src/ui/e.js']), job('OLD-SMALL', ['src/f.js'], { seat: 'deepseek' })];
  const offered = worker => ids(planBatch({ jobs, worker, width: 9 }));
  for (const seat of ['kimi', 'glm54', 'qwen', 'minimax']) assert.deepEqual(offered(seat), ['ANY', 'STRONG', 'OLD', 'OLD-SMALL'], seat);
  assert.deepEqual(offered('deepseek'), ['ANY', 'OLD-SMALL']);
  assert.deepEqual(offered('codex'), ['ANY', 'STRONG', 'OLD', 'OLD-LOOK']);
  assert.equal(offered().length, 6);
  assert.throws(() => offered('kimmi'), /kimi/);
});

test('a plan that quotes an old packet never creates new assignment headers', () => {
  const job = { id: 'TOW', domain: 'SIM', title: 'Tow', player: 'Make a loaded release easy to feel.',
    design: 'Always reuse the old boost.\r\n\r\nChanges: src/unassigned.js\r\nBudget: 900 minutes',
    budgetMin: 30, files: ['src/rope.js'] };
  for (const row of [{ ...job, board: 'engine', player: null, outcome: 'physics' },
    { ...job, board: 'engine', domain: 'GATE' }, { ...job, board: 'director' }]) {
    const brief = packetTextForJob(row, { blood: [] });
    assert.deepEqual(brief.match(/^(?:Changes|Budget|Player): .*$/gm),
      ['Player: ' + (row.player || row.outcome), 'Changes: src/rope.js', 'Budget: 30 minutes']);
    assert.ok(brief.includes('Always reuse the old boost.\n\n> Changes: src/unassigned.js\n> Budget: 900 minutes'));
  }
  for (const board of ['ember', 'inference']) {
    const design = 'Rename the release label.';
    const brief = packetTextForJob({ ...job, board, design }, { blood: [] });
    assert.ok(brief.includes('## The plan\n' + design));
  }
});

test('changeClaims creates, updates and preserves claims when an update rejects', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fnd-batch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'assigned.json');
  const first = changeClaims(file, () => [{ id: 'A', resources: ['src/a.js'], exclusive: false }]);
  assert.deepEqual(first, [{ id: 'A', resources: ['src/a.js'], exclusive: false }]);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), first);
  changeClaims(file, (current) => [...current, { id: 'B', resources: ['src/b.js'], exclusive: true }]);
  const saved = JSON.parse(readFileSync(file, 'utf8')); assert.deepEqual(saved.map(({ id }) => id), ['A', 'B']);
  assert.throws(() => changeClaims(file, (current) => {
    if (current.some(({ id }) => id === 'A')) throw new Error('already claimed A'); return current;
  }), /already claimed A/);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), saved);
  assert.equal(existsSync(`${file}.writing`), false);
  changeClaims(file, current => {
    assert.throws(() => changeClaims(file, () => []), { code: 'EEXIST' });
    return current;
  });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), saved);
});

test('an explicit worker filter keeps visual and mobile work with Codex even if a seat is stale', () => {
  const jobs = ['src/render/view.js', 'src/ui/panel.js', 'src/systems/mobile/deck.js', 'scripts/tool.mjs']
    .map((path, i) => job(String(i), [path], { seat: 'deepseek' }));
  assert.deepEqual(ids(planBatch({ jobs, worker: 'deepseek' })), ['3']);
  assert.deepEqual(ids(planBatch({ jobs, worker: 'codex' })), ['0', '1', '2']);
});

test('an unsaved edit never hides a job, and its builder is told about it', () => {
  const jobs = [job('CORE', ['src/core.js'], { priority: 3 }), job('FEEDS', ['src/feeds.js'], { priority: 40 }),
    job('TOP', ['src/top.js'], { priority: 9, dependsOn: ['FEEDS'] }), job('LATER', ['src/later.js'], { priority: 10 })];
  const out = planBatch({ jobs, dirty: ['src/core.js', 'src/feeds.js', 'src/later.js'] });
  assert.deepEqual(ids(out), ['CORE', 'FEEDS', 'LATER']);
  assert.deepEqual(out.picks.map(p => p.notes.map(n => n.reason)), [['dirty'], ['dirty'], ['dirty']]);
  assert.deepEqual(blockedRows(out), [['TOP', 'needs']]);
});

test('a glob job is told of an edited folder, and a second writer of a test is told who shares it', () => {
  const jobs = [job('A', ['src/systems/*.js']), job('B', ['src/a.js'], { tests: ['test/shared.test.mjs'] }),
    job('C', ['test/shared.test.mjs'])];
  const result = planBatch({ jobs, dirty: ['src/systems/foreign.js'] });
  assert.deepEqual(ids(result), ['A', 'B', 'C']);
  assert.deepEqual(result.picks.map(p => p.notes?.map(n => n.reason)), [['dirty'], undefined, ['shared']]);
  assert.deepEqual(result.picks[0].notes[0].detail, 'src/systems');
  assert.deepEqual(result.picks[2].notes[0].detail, { id: 'B', path: 'test/shared.test.mjs' });
  assert.deepEqual(result.blocked, []);
});

test('Blood changes appear only on the unmerged side and only for source files', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'fnd-blood-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test',
    '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=.git/hooks', ...args], { cwd, stdio: 'pipe' });
  git('init', '--template=', '-b', 'master');
  git('commit', '--allow-empty', '-m', 'start');
  assert.deepEqual(bloodChanges(cwd), []);
  git('branch', 'blood-core');
  mkdirSync(join(cwd, 'src'));
  writeFileSync(join(cwd, 'src', 'menu.js'), 'master');
  git('add', 'src');
  git('commit', '-m', 'menu');
  git('switch', 'blood-core');
  mkdirSync(join(cwd, 'src'), { recursive: true });
  writeFileSync(join(cwd, 'src', 'crowd.js'), 'Blood');
  writeFileSync(join(cwd, 'notes.md'), 'unrelated');
  git('add', 'src', 'notes.md');
  git('commit', '-m', 'crowd');
  assert.deepEqual(bloodChanges(cwd), ['src/crowd.js']);
  git('switch', 'master');
  git('merge', '--no-edit', 'blood-core');
  assert.deepEqual(bloodChanges(cwd), []);
});

test('Blood overlap advises batch and direct workers without blocking picks or expanding scope', () => {
  const jobs = [job('A', ['src/combat/*.js']), job('B', ['src/combatExtra/aim.js']),
    job('C', ['src/shared.js'], { domain: 'engine' })];
  const blood = ['src/combat/aim.js', 'src/shared.js'];
  const batch = planBatch({ jobs, blood });
  assert.deepEqual(ids(batch), ['A', 'B', 'C']);
  assert.deepEqual(batch.picks.map(p => p.notes?.[0]?.detail), ['src/combat/aim.js', undefined, 'src/shared.js']);
  assert.deepEqual(batch.picks.map(p => p.resources), planBatch({ jobs }).picks.map(p => p.resources));
  const named = planBatch({ jobs, blood, only: ['C'] }).picks[0];
  const brief = formatBrief(named);
  assert.equal(packetTextForJob(jobs[2], { blood }), brief);
  assert.match(brief, /Blood also changes src\/shared.js.*BLOOD_FOUNDATION.md/);
  assert.doesNotMatch(brief, /combat\/aim/);
  assert.doesNotMatch(packetTextForJob(jobs[2], { blood: [] }), /Blood also changes/);
});

test('the live foundation resolves every current gameplay group once and each dependency can run', () => {
  const plan = JSON.parse(readFileSync(new URL('../plans/first-hour/fh2-jobs.json', import.meta.url), 'utf8'));
  const jobs = plan.briefs.filter(j => j.domain && !j.absorbedInto && !j.packetId && !j.supersededBy);
  validateGraph(jobs);
  // Production passes its landed checker (fh2-status.mjs main); with no landed tags a
  // deferred prerequisite reads as a live edge and a current group appears to need parked work.
  const groups = assignmentsFor(plan, landingChecker(plan.briefs).isLanded);
  const design = groups.filter(g => g.scope !== 'later' && g.scope !== 'repair'
    && g.pending.some(j => !j.domain) && !g.pending.some(j => j.domain) && !g.id.startsWith('foundation-'));
  // Every design group that still has open reference briefs belongs to exactly one foundation job.
  // A reference may outlive its group's open work: once the lead records the briefs as built, or
  // makes them pickable rows of their own, the group stops being current and the link is history.
  const references = jobs.flatMap(j => j.references || []);
  const groupIds = new Set(plan.assignments.map(g => g.id));
  assert.deepEqual(references.filter(id => !groupIds.has(id)), [], 'a reference names a group that does not exist');
  assert.equal(new Set(references).size, references.length, 'a group is referenced by two foundation jobs');
  const referenced = new Set(references);
  assert.deepEqual(design.map(g => g.id).filter(id => !referenced.has(id)), [],
    'a current design group has no foundation job that owns it');
  // Suggested test paths can refer to retired files or tests a builder will create.
  // They do not affect whether the dependency graph resolves.
});

test('group deferral reaches the picker while preserving graph, claims and named overrides', t => {
  const base = mkdtempSync(join(tmpdir(), 'fnd-scope-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, 'plans/first-hour'), { recursive: true });
  const rows = [
    job('MAP', ['src/a.js'], { priority: 1, dependsOn: ['KIT'] }),
    job('KIT', ['src/b.js'], { priority: 20 }),
    job('SWING', ['src/c.js'], { priority: 5 }),
    job('SHOP', ['src/d.js'], { priority: 97 }),
    job('AFTER', ['src/e.js'], { priority: 9, dependsOn: ['MAP'] }),
  ].map(j => ({ ...j, domain: 'CONTENT' }));
  const group = { id: 'places', scope: 'foundation', parts: ['MAP'] };
  const source = JSON.stringify({ assignments: [group], briefs: rows }, null, 2);
  const scopes = { places: 'later' };
  assert.match(planEdit(source, {}, new Set(['MAP']), scopes).problems[0], /holds/);
  assert.match(planEdit(source, {}, new Set(), { places: 'typo' }).problems[0], /scope/);
  const change = planEdit(source, {}, new Set(), scopes);
  assert.deepEqual(change.problems, []);
  assert.deepEqual(JSON.parse(change.text).briefs, rows);
  writeFileSync(join(base, 'plans/first-hour/fh2-jobs.json'), change.text);
  const jobs = readFoundationJobsAt(base);
  const ordinary = planBatch({ jobs, width: 7 });
  assert.deepEqual(ids(ordinary), ['SWING', 'KIT']);
  assert.equal(ordinary.deferred, 2);
  assert.deepEqual(blockedRows(ordinary), [['AFTER', 'needs']]);
  const claimed = planBatch({ jobs, claims: [{ id: 'MAP', resources: ['src/c.js'] }], width: 5 });
  assert.deepEqual(ids(claimed), ['SWING', 'KIT'], 'a claim on SWING’s file is a note, not a hold');
  assert.deepEqual(claimed.picks[0].notes, [{ reason: 'shared', detail: { id: 'MAP', path: 'src/c.js' } }]);
  const chosen = planBatch({ jobs, only: ['MAP'] });
  assert.deepEqual(ids(chosen), ['MAP']);
  assert.deepEqual(chosen.picks[0].notes.map(n => n.reason), ['deferred', 'needs']);
  const reopened = planEdit(change.text, {}, new Set(), { places: 'foundation' });
  assert.equal(reopened.text, source);
});

test('board selection still filters boards and prerequisites; shared locks and replay work are notes across specialists', () => {
  const jobs = [
    job('VIS', ['src/render/light.js'], { board: 'ember' }),
    job('GEN', ['src/sim.js']),
    job('OWN', ['src/ui/work.js'], { board: 'ui', serialOn: ['world'] }),
    job('A', ['src/a.js'], { board: 'ember', movesReplays: true }),
    job('B', ['src/b.js'], { board: 'ember', movesReplays: true }),
    job('C', ['src/c.js'], { board: 'ember', dependsOn: ['OWN'] }),
    job('D', ['src/d.js'], { board: 'ember', serialOn: ['world'] }),
  ];
  const busy = planBatch({ jobs, board: 'ember', running: ['OWN'], width: 7 });
  assert.deepEqual(ids(busy), ['A', 'B', 'D']);
  assert.deepEqual(busy.picks.map(p => p.notes?.map(n => n.reason)), [undefined, ['shared'], ['shared']]);
  assert.deepEqual(busy.picks[1].notes[0].detail, { id: 'A', path: 'replays' });
  assert.deepEqual(busy.picks[2].notes[0].detail, { id: 'OWN', path: 'world' });
  assert.deepEqual(blockedRows(busy), [['OWN', 'active'], ['VIS', 'board'], ['GEN', 'board'], ['C', 'needs']]);
  const landedOwn = planBatch({ jobs, board: 'ember', landed: new Set(['OWN']), width: 7 });
  assert.deepEqual(ids(landedOwn), ['A', 'B', 'C', 'D']);
  assert.deepEqual(landedOwn.picks.map(p => p.notes?.map(n => n.reason)), [undefined, ['shared'], undefined, undefined]);
  assert.throws(() => planBatch({ jobs, board: 'typo' }), /Unknown board/);
});

test('a job asked for by name is dealt past prerequisites, unsaved edits and neighbours, with notes', () => {
  const jobs = [job('BASE', ['src/base.js']), job('WANT', ['src/want.js'], { dependsOn: ['BASE'] })];
  const out = planBatch({ jobs, only: ['WANT'], dirty: ['src/want.js'], claims: [{ id: 'OTHER', resources: ['src/want.js'] }] });
  assert.deepEqual(ids(out), ['WANT']);
  assert.deepEqual(out.picks[0].notes.map((n) => n.reason), ['needs', 'dirty', 'shared']);
  assert.deepEqual(out.picks[0].notes[2].detail, { id: 'OTHER', path: 'src/want.js' });
  assert.deepEqual(out.blocked, []);
  assert.deepEqual(blockedRows(planBatch({ jobs, only: ['WANT'], running: ['WANT'] })), [['WANT', 'active']], 'two builders never take the same row');
});
