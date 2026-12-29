// Run from the main repository. Status and verify read only committed Git objects.
// prepare creates a private review branch. It cannot approve, check out, land or push it.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 << 20 }).trimEnd();
const lines = value => value ? value.split('\n') : [];
const resolve = ref => git('rev-parse', '--verify', ref + '^{commit}');
const tree = sha => git('rev-parse', sha + '^{tree}');
const count = (from, to) => git('rev-list', '--count', from + '..' + to);
const contains = (tip, sha) => git('merge-base', tip, sha) === sha;
const diff = (base, tip) => lines(git('diff', '--name-only', '--no-renames', base, tip));
const pin = id => {
  assert.match(id || '', /^[a-f0-9]{40}$/, 'Supply a full commit ID from status');
  assert.equal(resolve(id), id);
  return id;
};
const example = list => list.slice(0, 10).join(', ') + (list.length > 10 ? ' …' : '');

function run([cmd = 'status', ...args]) {
  const master = resolve('refs/heads/master');
  const blood = resolve('refs/heads/blood-core');
  if (cmd === 'status' && contains(master, blood)) {
    return console.log('Local master', master, 'contains blood-core', blood, 'Check the publication queue separately.');
  }
  const rehearsal = resolve('refs/heads/review/blood-check-8c512c6e90-21a057511a');
  if (cmd === 'status') {
    assert(args.length <= 1, 'status [JOINED_SHA]');
    const joined = args.length ? pin(args[0]) : rehearsal;
    console.log('master', master, '\nblood ', blood, '\njoined', joined);
    const base = git('merge-base', master, joined);
    const moved = diff(base, master);
    const adopted = new Set(diff(base, joined));
    const both = moved.filter(p => adopted.has(p));
    console.log('Missing from joined: master', count(joined, master), 'commits, Blood', count(joined, blood),
      'commits. Overlap since', base.slice(0, 10), '(' + both.length + '):', example(both));
    const unique = lines(git('log', '--no-merges', '--format=%h', joined, '--not', master, blood));
    console.log('Joined-only non-merge commits (' + unique.length + '):', example(unique));
    console.log('Workflow paths vs shared base:', example([...adopted].filter(p => p.startsWith('.github/workflows/'))) || 'none');
    return;
  }
  let joined, candidate;
  if (cmd === 'prepare' && args.length === 3) {
    assert.equal(pin(args[0]), master, 'master moved');
    assert.equal(pin(args[1]), blood, 'blood-core moved');
    joined = pin(args[2]);
  } else if (cmd === 'verify' && args.length === 1) {
    candidate = pin(args[0]);
    assert.equal(git('show', '-s', '--format=%P', candidate), master + ' ' + blood, 'Parents changed or out of order');
    joined = pin(git('show', '-s', '--format=%(trailers:key=Rehearsal,valueonly)', candidate));
    assert.equal(tree(candidate), tree(joined), 'Candidate tree differs from rehearsal');
  } else throw Error('Use status [JOINED_SHA], prepare MASTER_SHA BLOOD_SHA JOINED_SHA or verify CANDIDATE_SHA');

  assert(!contains(master, blood), 'Already incorporated');
  for (const [label, sha] of Object.entries({ master, blood, rehearsal })) {
    assert(contains(joined, sha), 'Joined tree missing ' + label + ' ' + sha);
  }
  assert(git('diff', '--name-only', master, joined), 'No changes to land');
  // Only the two production histories are parents. Preserve every reviewed resolution byte for byte.
  if (!candidate) {
    const message = 'Integrate Blood with the checked SpaceFace world\n\nRehearsal: ' + joined;
    candidate = git('commit-tree', tree(joined), '-p', master, '-p', blood, '-m', message);
    git('branch', 'review/blood-adopt-' + candidate.slice(0, 12), candidate);
    console.log('Local review candidate', candidate);
  }
  console.log('Tree', tree(joined), 'from', joined);
  console.log('Workflow changes since master:', example(diff(master, candidate).filter(p => p.startsWith('.github/workflows/'))) || 'none');
  console.log('Identity only. Independent review, tests, dirty-path check and publication remain separate.');
}

try { run(process.argv.slice(2)); }
catch (e) { console.error(e.stderr?.trim() || e.message); process.exitCode = 1; }
