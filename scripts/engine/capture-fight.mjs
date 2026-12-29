#!/usr/bin/env node
// Run one recorded replay (the behaviour lock's) and save what one function was given and what it
// gave back, so an exact port can be tested on real data. Nothing in the game is edited: a Node load
// hook rewrites the module in memory.
//
//   node scripts/engine/capture-fight.mjs --tap=src/path.js#exportName [--replay=swarm-r2]
//   --tap=src/path.js#object.method   for a method of an exported object (a system)
//   --every=1 --max-samples=2000 --max-record-kb=512 --max-mb=64 --ticks=N --out=<file> --root=<worktree>
//
// Each record holds the arguments BEFORE the call and the arguments AFTER it with the result, because
// many of these functions answer by writing into their arguments. Read back with readCapture(file).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import { intArg, parseArgs } from '../lib/crowdRig.mjs';

const MAGIC = 'SFCAP1\n';

export function parseTap(text) {
  const m = /^([^#]+\.m?js)#([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?$/.exec(String(text || ''));
  if (!m) throw new Error('--tap wants src/path.js#exportName or #object.method');
  return { file: m[1].replace(/\\/g, '/'), name: m[2], method: m[3] || null };
}

/** The module's source with the tap in it. Throws unless there is exactly one thing to tap. */
export function rewrite(source, { name, method }) {
  const n = name.replace(/\$/g, '\\$');
  if (method) {
    const decl = new RegExp(`^(?:export\\s+)?(?:const|let|var)\\s+${n}\\s*=`, 'mg');
    if ((source.match(decl) || []).length !== 1) throw new Error(`capture: no single top-level '${name}'`);
    return `${source}\n;globalThis.__sfTapMethod(${name}, ${JSON.stringify(method)});\n`;
  }
  // The original is renamed and a hoisted function takes its name, so calls from inside the module
  // are recorded too and import cycles behave as before.
  const orig = `${name}__sfOrig`;
  const fn = new RegExp(`^(export\\s+)?((?:async\\s+)?function)\\s+${n}\\s*\\(`, 'mg');
  const arrow = new RegExp(`^(export\\s+)?(const|let)\\s+${n}\\s*=`, 'mg');
  const hits = [...source.matchAll(fn), ...source.matchAll(arrow)];
  if (hits.length !== 1) throw new Error(`capture: ${hits.length} declarations of '${name}' (want 1; re-exports and default exports are not tapped)`);
  const [all, exported = '', kind] = hits[0];
  const renamed = kind.endsWith('function') ? `${kind} ${orig}(` : `${kind} ${orig} =`;
  const at = hits[0].index;
  return `${source.slice(0, at)}${renamed}${source.slice(at + all.length)}\n${exported}function ${name}(...args) { return globalThis.__sfTap(this, ${orig}, args); }\n`;
}

// A bounded look, so a whole game state handed in as an argument is refused before it is copied.
function tooBig(value, limit) {
  const seen = new Set(), queue = [value];
  let bytes = 0;
  while (queue.length && bytes <= limit) {
    const v = queue.pop();
    if (typeof v === 'string') bytes += v.length;
    else if (v === null || typeof v !== 'object') bytes += 8;
    else if (!seen.has(v)) {
      seen.add(v);
      if (ArrayBuffer.isView(v)) bytes += v.byteLength;
      else if (v instanceof ArrayBuffer) bytes += v.byteLength;
      else if (v instanceof Map) for (const [k, x] of v) queue.push(k, x);
      else if (v instanceof Set) for (const x of v) queue.push(x);
      else for (const k of Object.keys(v)) { bytes += k.length; queue.push(v[k]); }
    }
  }
  return bytes > limit;
}

// Functions cannot cross a structured clone. They are named instead, and the record says so.
function strip(v, seen) {
  if (typeof v === 'function') return { __function: v.name || '' };
  if (typeof v === 'symbol') return { __symbol: String(v) };
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof Date || v instanceof RegExp) return v;
  if (v instanceof WeakMap || v instanceof WeakSet || v instanceof Promise) return { __uncloneable: v.constructor.name };
  const out = Array.isArray(v) ? new Array(v.length) : v instanceof Map ? new Map() : v instanceof Set ? new Set() : {};
  seen.set(v, out);
  if (v instanceof Map) for (const [k, x] of v) out.set(strip(k, seen), strip(x, seen));
  else if (v instanceof Set) for (const x of v) out.add(strip(x, seen));
  else for (const k of Object.keys(v)) out[k] = strip(v[k], seen);
  return out;
}

export function createRecorder({ every = 1, maxSamples = 2000, maxRecordBytes = 512 * 1024, maxBytes = 64 * 2 ** 20 } = {}) {
  const records = [];
  const stats = { calls: 0, recorded: 0, oversize: 0, lossy: 0, failed: 0, stoppedAtBytes: false, bytes: 0 };
  let oversizeInARow = 0, busy = false;
  const pack = (value, note) => {
    if (tooBig(value, maxRecordBytes)) return null;
    let buf;
    try { buf = serialize(value); } catch { note.lossy = true; buf = serialize(strip(value, new Map())); }
    return buf.length > maxRecordBytes ? null : buf;
  };
  function tap(self, fn, args) {
    const n = ++stats.calls;
    // By call number, never by chance, so the same replay gives the same records.
    if (busy || (n - 1) % every || records.length >= maxSamples || stats.stoppedAtBytes || oversizeInARow >= 50) {
      return fn.apply(self, args);
    }
    const note = { n, lossy: false };
    const safe = (value) => {
      busy = true;
      try { return pack(value, note); } catch { stats.failed++; return undefined; } finally { busy = false; }
    };
    const before = safe({ args });
    if (!before) {
      if (before === null) { stats.oversize++; oversizeInARow++; }
      return fn.apply(self, args);
    }
    const finish = (outcome) => {
      const after = safe({ args, ...outcome });
      if (after === null) { stats.oversize++; oversizeInARow++; return; }
      if (!after) return;
      if (stats.bytes + before.length + after.length > maxBytes) { stats.stoppedAtBytes = true; return; }
      oversizeInARow = 0;
      stats.bytes += before.length + after.length;
      stats.recorded++;
      if (note.lossy) stats.lossy++;
      records.push({ ...note, before, after });
    };
    let result;
    try { result = fn.apply(self, args); }
    catch (e) { finish({ threw: String(e?.message || e) }); throw e; }
    if (result && typeof result.then === 'function') {
      return result.then((value) => { finish({ result: value }); return value; },
        (e) => { finish({ threw: String(e?.message || e) }); throw e; });
    }
    finish({ result });
    return result;
  }
  function wrapMethod(object, method) {
    const fn = object[method];
    if (typeof fn !== 'function') throw new Error(`capture: '${method}' is not a method`);
    object[method] = function tapped(...args) { return tap(this, fn, args); };
  }
  return { tap, wrapMethod, records, stats };
}

export function writeCapture(file, meta, records) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat([Buffer.from(MAGIC), gzipSync(serialize({ meta, records }))]));
}
export function readCapture(file) {
  const bytes = readFileSync(file);
  if (bytes.subarray(0, MAGIC.length).toString() !== MAGIC) throw new Error('not a capture file');
  const { meta, records } = deserialize(gunzipSync(bytes.subarray(MAGIC.length)));
  return { meta, records: records.map((r) => ({ n: r.n, lossy: r.lossy,
    before: deserialize(r.before), after: deserialize(r.after) })) };
}

async function main() {
  const argv = parseArgs(process.argv.slice(2));
  const root = resolve(typeof argv.root === 'string' ? argv.root : join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  const tap = parseTap(argv.tap);
  const target = join(root, tap.file);
  if (!existsSync(target)) throw new Error(`no such file: ${target}`);
  const replay = typeof argv.replay === 'string' ? argv.replay : 'swarm-r2';
  const limits = {
    every: intArg(argv, 'every', 1, 1), maxSamples: intArg(argv, 'max-samples', 2000, 1),
    maxRecordBytes: intArg(argv, 'max-record-kb', 512, 1) * 1024, maxBytes: intArg(argv, 'max-mb', 64, 1) * 2 ** 20,
  };
  const lockDir = join(root, 'design', 'program', 'engine', 'replays');
  const spec = JSON.parse(readFileSync(join(lockDir, 'manifest.json'), 'utf8')).replays.find((r) => r.id === replay);
  if (!spec) throw new Error(`no replay '${replay}' in the manifest`);
  if (spec.kind === 'sf-sim-47a') throw new Error(`${replay} runs in a separate process; choose another replay`);
  const ticks = argv.ticks === undefined ? null : intArg(argv, 'ticks', 0, 1);
  const source = readFileSync(target, 'utf8');
  rewrite(source, tap); // fail now, not after the boot
  const out = resolve(typeof argv.out === 'string' ? argv.out
    : join(root, '.devshots', 'capture', `${replay}-${tap.name}${tap.method ? `.${tap.method}` : ''}.sfcap`));
  if (argv['dry-run']) { console.log(JSON.stringify({ root, tap, replay, ticks, limits, out })); return; }

  const recorder = createRecorder(limits);
  globalThis.__sfTap = recorder.tap;
  globalThis.__sfTapMethod = recorder.wrapMethod;
  const wanted = pathToFileURL(target).href.toLowerCase();
  let hooked = false;
  registerHooks({ load(url, context, next) {
    if (url.split('?')[0].toLowerCase() !== wanted) return next(url, context);
    hooked = true;
    return { format: 'module', source: rewrite(source, tap), shortCircuit: true };
  } });
  // Imported only now: behaviour-lock imports game modules as it loads.
  const { runChild } = await import(pathToFileURL(join(root, 'scripts/engine/behaviour-lock.mjs')).href);
  const short = ticks != null && ticks < spec.ticks;
  const result = await runChild(short ? { ...spec, ticks, reloadAt: undefined, reloadTicks: undefined,
    restartEquivalence: undefined } : spec, 'main', null);

  // Did the tap change the fight? Compare with the recording, when the whole replay ran.
  let matchesRecording = null;
  const expectedFile = join(lockDir, `${replay}.expected.json`);
  if (!short && existsSync(expectedFile)) {
    const expected = JSON.parse(readFileSync(expectedFile, 'utf8'));
    const want = (expected.checkpoints || expected.main?.checkpoints || []).map((c) => `${c.tick}:${c.state}`);
    const got = result.checkpoints.map((c) => `${c.tick}:${c.state}`);
    if (want.length) matchesRecording = want.join() === got.join();
  }
  const meta = { tap, replay, ticks: result.ticks, matchesRecording, hooked, limits, stats: recorder.stats };
  writeCapture(out, meta, recorder.records);
  console.log(JSON.stringify({ ...meta, out }));
  if (!recorder.stats.recorded) console.error(`capture: nothing recorded (${hooked ? 'module loaded' : 'module never loaded'}, ${recorder.stats.calls} calls)`);
  // A whole replay that could not be compared is not proof the tap left the fight alone.
  const unchanged = short || matchesRecording === true;
  if (!unchanged) console.error(`capture: ${matchesRecording === false ? 'the fight differs from' : 'could not compare with'} the recording`);
  process.exit(recorder.stats.recorded && unchanged ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
