// The work list is appended to as text so that no existing row is rewritten. These tests run the
// same function the command line uses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planInsert } from '../scripts/fleet/fnd-add.mjs';
import { planBatch } from '../scripts/fleet/fnd-next.mjs';
import { formatBrief } from '../scripts/fleet/fnd-packet.mjs';

const LIST = `{
  "assignments": [
    {"id":"old-group","scope":"foundation","direction":"Old.","parts":["OLD-1"]}
  ],
  "briefs": [
  {
    "id": "OLD-1",
    "title": "An old row at the older indent",
    "domain": "OLD"
  }
  ]
}
`;
const tracked = ['src/ui/hud.js', 'src/data/barks.js', 'test/hud.test.mjs'];
const row = (id, extra = {}) => ({ id, board: 'design', priority: 20, files: ['src/data/barks.js'], tests: ['test/hud.test.mjs'],
  title: 'A title', player: 'What the player gets', design: 'The call', check: 'The check', ...extra });

test('inference takes explicit bounded work and keeps legacy Ember previews compatible', () => {
  const out = planInsert(LIST, { tracked, rows: [row('CONTENT-NAME', { board: 'inference' })],
    groups: [{ id: 'names', direction: 'A spelling fix', parts: ['CONTENT-NAME'] }] });
  assert.deepEqual(out.problems, []);
  const one = out.added[0];
  const jobs = [one, ...[
    { board: 'ember' }, { movesReplays: true }, { landsDirty: true }, { files: ['src/ui/hud.js'] },
    { files: ['src/systems/world.js'] }, { deletes: ['src/data/barks.js'] }, { parallelSafe: false }
  ].map((extra, i) => ({ ...one, id: 'OTHER-' + i, files: ['src/data/' + i + '.js'], tests: [], ...extra }))];
  const result = planBatch({ jobs, board: 'inference', width: 10 });
  assert.deepEqual(result.picks.map(j => j.id), ['CONTENT-NAME']);
  assert.match(formatBrief(result.picks[0], 'abc'), /INFERENCE/);
  assert.deepEqual(planBatch({ jobs, board: 'ember', width: 10 }).picks.map(j => j.id), ['CONTENT-NAME', 'OTHER-0']);
  const ordinary = planBatch({ jobs, width: 10 });
  assert.ok(ordinary.picks.some(p => p.id === 'OTHER-6' && p.exclusive),
    'parallelSafe:false keeps a job off the inference board but only marks its ordinary pick exclusive');
});

test('a spec row is appended, grouped and filled in, and every old row is untouched', () => {
  const out = planInsert(LIST, { tracked, note: 'Seeded by the director.',
    rows: [row('CONTENT-NEW'), row('OLD-1')],
    groups: [{ id: 'new-group', direction: 'New.', parts: ['CONTENT-NEW'] }] });
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.added.map(b => b.id), ['CONTENT-NEW'], 'a row whose id already exists is skipped');
  const now = JSON.parse(out.text);
  assert.equal(now.briefs.length, 2);
  assert.equal(JSON.stringify(now.briefs[0]), JSON.stringify(JSON.parse(LIST).briefs[0]));
  const added = now.briefs[1];
  assert.equal(added.domain, 'CONTENT');
  assert.equal(added.outcome, 'What the player gets');
  assert.deepEqual(added.tagAliases, ['FND:CONTENT-NEW']);
  assert.deepEqual(added.leadNotes, ['Seeded by the director.']);
  assert.deepEqual(now.assignments.map(a => a.id), ['new-group', 'old-group']);
  assert.ok(out.text.startsWith(LIST.slice(0, LIST.indexOf('"assignments": [\n') + 17)), 'text before the insert is byte-identical');
});

test('a landing row keeps its mark from the spec to the picker, and a field the list cannot hold is refused', () => {
  const groups = [{ id: 'new-group', direction: 'New.', parts: ['STRUCT-LAND-ONE'] }];
  const out = planInsert(LIST, { tracked, groups, rows: [row('STRUCT-LAND-ONE', { landsDirty: true })] });
  assert.deepEqual(out.problems, []);
  const jobs = JSON.parse(out.text).briefs.filter(b => b.id === 'STRUCT-LAND-ONE');
  const landed = planBatch({ jobs, dirty: ['src/data/barks.js'] });
  assert.deepEqual(landed.picks.map(p => p.id), ['STRUCT-LAND-ONE']);
  assert.equal(landed.picks[0].notes, undefined, 'a landing row is dealt beside unsaved edits with no dirty note');
  const ordinaryRow = { ...jobs[0], id: 'STRUCT-ORDINARY-ONE', landsDirty: false };
  const ordinary = planBatch({ jobs: [ordinaryRow], dirty: ['src/data/barks.js'] });
  assert.deepEqual(ordinary.picks.map(p => p.id), ['STRUCT-ORDINARY-ONE']);
  assert.deepEqual(ordinary.picks[0].notes, [{ reason: 'dirty', detail: 'src/data/barks.js' }]);
  const odd = planInsert(LIST, { tracked, groups, rows: [row('STRUCT-LAND-ONE', { landDirty: true })] });
  assert.deepEqual(odd.problems, ['STRUCT-LAND-ONE: the field landDirty would be dropped']);
});

test('craft travels from the spec to the row, a gap is a warning and a wrong part stops the write', () => {
  const groups = [{ id: 'g', direction: 'G.', parts: ['FX-A'] }], craft = { moment: 'It rings.', level: 'strong' };
  const out = planInsert(LIST, { tracked, groups, rows: [row('FX-A', { craft })] });
  assert.deepEqual([out.problems, out.added[0].craft], [[], craft]);
  assert.ok(out.warnings.includes('FX-A: craft lacks sparks, technique, bar, traps'));
  assert.deepEqual(planInsert(LIST, { tracked, groups, rows: [row('FX-A', { craft: 'nice' })] }).problems, ['FX-A: craft must be an object']);
});

test('a bad spec is reported and names what to fix', () => {
  const out = planInsert(LIST, { tracked, rows: [
    row('CONTENT-A', { files: ['src/ui/missing.js'], dependsOn: ['NOPE'] }),
    row('CONTENT-B', { board: 'wizard', design: ' ' }),
    row('CONTENT-C', { files: ['hud.js', '+src/ui/newThing.js', 'src/data/'] }),
  ], groups: [{ id: 'g', direction: 'G.', parts: ['CONTENT-A', 'CONTENT-C', 'GHOST'] }] });
  const said = out.problems.join('\n');
  assert.match(said, /CONTENT-A: missing file src\/ui\/missing\.js/);
  assert.match(said, /CONTENT-A: unknown dependsOn NOPE/);
  assert.match(said, /CONTENT-B: unknown board wizard/);
  assert.match(said, /CONTENT-B: design is empty/);
  assert.match(said, /CONTENT-B: is in no group/);
  assert.match(said, /group g: unknown part GHOST/);
  assert.deepEqual(out.added.find(b => b.id === 'CONTENT-C').files, ['src/ui/hud.js', 'src/ui/newThing.js', 'src/data'],
    'a bare name resolves to its one tracked file, a + path is a new file and a folder may be owned whole');
});

test('a director job is dealt only when the director board or the job is asked for by name', () => {
  const j = (id, files, extra) => ({ id, title: id, design: 'Build ' + id, check: 'Check ' + id, files, ...extra });
  const jobs = [
    j('DIRECT-SHEETS', ['docs/worldbuilding/sheets/new.md'], { board: 'director', priority: 1 }),
    j('PLAY-THING', ['src/a.js'], { board: 'engine', priority: 2 }),
  ];
  const ordinary = planBatch({ jobs, width: 5 });
  assert.deepEqual(ordinary.picks.map(p => p.id), ['PLAY-THING']);
  assert.deepEqual(ordinary.blocked.find(b => b.id === 'DIRECT-SHEETS'), { id: 'DIRECT-SHEETS', reason: 'director', detail: undefined });
  assert.deepEqual(planBatch({ jobs, width: 5, board: 'engine' }).picks.map(p => p.id), ['PLAY-THING']);
  const asked = planBatch({ jobs, width: 5, board: 'director' });
  assert.deepEqual(asked.picks.map(p => p.id), ['DIRECT-SHEETS']);
  assert.deepEqual(planBatch({ jobs, width: 5, only: ['DIRECT-SHEETS'] }).picks.map(p => p.id), ['DIRECT-SHEETS']);
  assert.match(formatBrief(asked.picks[0], 'abc123'), /Director only/);
});
