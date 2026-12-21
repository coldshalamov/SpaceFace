// Local lane order for one parent. No model, network, git writes, tests or game launches.
// Run from the repository root. Receipts live in the parent run directory.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const read = p => fs.readFileSync(p, 'utf8');
const deck = JSON.parse(read('plans/first-hour/foundation/EMBER-NIGHT.json'));
const jobs = new Map(deck.packets.map(j => [j.id, j]));
const [cmd = 'orders', key, ...args] = process.argv.slice(2);
const out = obj => console.log(typeof obj === 'string' ? obj : JSON.stringify(obj));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 8 << 20 }).trimEnd();
const fail = message => { throw Error(message); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const resolveJob = id => jobs.get(id) || fail('Unknown packet ' + id);
const hashes = files => Object.fromEntries(files.map(p => [p, fs.existsSync(p) ? sha(fs.readFileSync(p)) : null]));
const fingerprint = files => sha(JSON.stringify(hashes(files)));

if (cmd === 'orders') {
  out(deck.orders.join('\n\n'));
} else if (cmd === 'show') {
  for (const id of [key, ...args]) {
    const p = resolveJob(id);
    out({ ...p, recipes: p.attacks?.map(([kind]) => [kind, ...deck.recipes[kind]]) });
  }
} else if (cmd === 'validate') {
  const seen = new Set(), owners = new Set();
  for (const p of deck.packets) {
    if (seen.has(p.id) || !p.tests.length || !p.files.length) fail(p.id);
    for (const d of p.after || []) if (!seen.has(d)) fail('Dependency order ' + p.id);
    for (const f of [...p.files, ...p.tests]) if (!fs.existsSync(f)) fail(f);
    for (const f of p.files) {
      if (owners.has(f)) fail('Writer overlap ' + f);
      owners.add(f);
    }
    for (const [kind] of p.attacks || []) if (!deck.recipes[kind]) fail(kind);
    seen.add(p.id);
  }
  out({ packets: seen.size, sources: owners.size, ...deck.counts });
} else {
  if (!key || !/^[a-z0-9_-]+$/i.test(key)) fail('Use COMMAND RUN_ID [packet ...]');
  const root = '.devshots/ember-night/' + key;
  const log = root + '/events.jsonl';
  const start = root + '/start.json';
  const dirty = () => git('status','--porcelain=v1','-uall').split('\n').filter(Boolean).map(s => s.slice(3));
  if (cmd === 'init') {
    const head = git('rev-parse','HEAD');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(start, JSON.stringify({ head, dirty: dirty(), started: new Date().toISOString() }), { flag: 'wx' });
    out({ root, head, planned: deck.base });
    process.exit(0);
  }
  const { head } = JSON.parse(read(start));
  const events = fs.existsSync(log) ? read(log).trim().split('\n').filter(Boolean).map(s => JSON.parse(s)) : [];
  const state = new Map(events.map(e => [e.id, e]));
  const status = id => state.get(id)?.status || 'READY';
  const [id, who, ...words] = args;
  const record = (status, fields) => {
    const row = { id, status, time: new Date().toISOString(), ...fields };
    fs.appendFileSync(log, JSON.stringify(row) + '\n');
    out(row);
  };
  const pending = () => [...state.values()].filter(e => ['BUILD','FIX','REVIEW'].includes(e.status));
  const clear = p => (p.after || []).every(d => ['ACCEPT','NO_CHANGE'].includes(status(d)));
  if (cmd === 'next' || cmd === 'summary') {
    const blocked = new Set(dirty());
    const running = pending();
    const remaining = deck.packets.filter(p => !state.has(p.id));
    const ready = remaining.filter(p => clear(p) && p.files.every(f => !blocked.has(f)));
    const counts = {};
    for (const e of state.values()) counts[e.status] = (counts[e.status] || 0) + 1;
    const drift = cmd === 'summary' ? [...state.values()].filter(e => e.status === 'ACCEPT' &&
      fingerprint(e.files) !== e.rev).map(e => e.id) : undefined;
    out({ head, counts, running: running.map(e => [e.id,e.status,e.streak || 0]),
      remaining: remaining.length, eligibleEmber: ready.filter(p => !p.specialist).length,
      next: ready.filter(p => !p.specialist).slice(0,20).map(p => p.id),
      specialist: ready.filter(p => p.specialist).map(p => p.id),
      unavailable: remaining.filter(p => !ready.includes(p)).map(p => p.id), drift });
    process.exit(0);
  }
  const p = resolveJob(id);
  const prev = state.get(id);
  const snapshot = (label, files) => {
    for (const f of files) if (fs.existsSync(f)) {
      const target = path.join(root, id, label, f);
      fs.mkdirSync(path.dirname(target), {recursive:true});
      if (!fs.existsSync(target)) fs.copyFileSync(f, target, fs.constants.COPYFILE_EXCL);
    }
  };
  if (cmd === 'begin') {
    if (prev || !clear(p)) fail('Already dispatched or unmet predecessor');
    const newTest = 'test/night-' + id.toLowerCase() + '.test.mjs';
    const files = [...p.files, newTest];
    const changes = git('status','--porcelain','--',...files);
    if (changes || fs.existsSync(newTest) || git('diff','--name-only',head,'HEAD','--',...files)) fail('Foreign change: ' + id);
    snapshot('before', files);
    record('BUILD', {files, before: hashes(files)});
  } else if (cmd === 'freeze') {
    if (!['BUILD','FIX'].includes(prev?.status) || !who || !words.length) fail('freeze RUN ID builder-id check-log');
    const rev = fingerprint(prev.files);
    if (rev === sha(JSON.stringify(prev.before))) fail('Empty change');
    snapshot(rev, prev.files);
    record('REVIEW', {files:prev.files,before:prev.before,rev,builder:who,check:words.join(' '),streak:0});
  } else if (cmd === 'clean' || cmd === 'change') {
    if (prev?.status !== 'REVIEW' || !who || !words.length) fail('clean|change RUN ID fresh-reviewer-id concrete-finding');
    if (events.some(e => e.reviewer === who || e.builder === who)) fail('Reviewer is not fresh');
    if (fingerprint(prev.files) !== prev.rev) fail('Changed during review. Use reopen and verify ownership.');
    const streak = cmd === 'clean' ? prev.streak + 1 : 0;
    const {files,before,rev,builder,check} = prev;
    record(streak === 3 ? 'ACCEPT' : streak ? 'REVIEW' : 'FIX',
      {files,before,rev,builder,check,streak,reviewer:who,finding:words.join(' ')});
  } else if (cmd === 'reopen' && prev?.files && who) {
    record('FIX',{files:prev.files,before:prev.before,reason:args.slice(1).join(' ')});
  } else if (['defer','skip'].includes(cmd) && who) {
    if (cmd === 'defer' && prev?.status === 'ACCEPT') fail('Reopen before deferring an accepted packet');
    if (cmd === 'skip' && (!prev || prev.status !== 'BUILD' || fingerprint(prev.files) !== sha(JSON.stringify(prev.before)))) fail('skip requires untouched before bytes');
    record(cmd === 'skip' ? 'NO_CHANGE' : 'DIRECTOR', {files:prev?.files,before:prev?.before,reason:args.slice(1).join(' ')});
  } else fail('Unknown command or missing reason');
}
