// Headless runs start no game and no browser: behaviour-lock replays, the sim check, and node --test
// (bare or through the own-tree runner). They do not take the one-game lock. They share a small number
// of slots instead.
// Lead 2026-12-07: a dozen builders' replay checks queued single file behind game boots and behind each
// other. One builder waited 3.6 h to check one change. A replay needs CPU, not an empty machine.
//
// A slot is a file claimed with an exclusive create. The holder rewrites it every 30 s. A slot whose
// holder is dead, or whose heartbeat is older than 3 min, is free. Heartbeat staleness covers Windows
// pid reuse, where a dead holder's pid can belong to a new, unrelated process.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Owner 12-10: "there's almost never any reason for agents to queue". Memory admission (game-lock-win.cs) is the real
// guard and lets five or six in at 2 GB each on this machine. A run past that waits either way; waiting here costs
// no PowerShell. Fourteen of them held 1.1 GB on 23 Dec and kept the game from starting.
export const HEADLESS_SLOTS = 7;
const HEARTBEAT_MS = 30_000;
const STALE_MS = 3 * 60_000;

const script = (value) => String(value || '').replaceAll('\\', '/').replace(/^\.\//, '');
const isNode = (value) => /(^|[\\/])node(\.exe)?$/i.test(String(value || ''));
const isNpm = (value) => /^npm(\.cmd)?$/i.test(String(value || ''));

// The 47-A pilot launches sf-sim serially, including its Continue leg.
// Keep both processes under one capped simulation job.
export function isSimulationCommand(cmd) {
  return isNode(cmd[0]) && /(?:^|\/)scripts\/(?:bench-sim-fight|sf-sim|check-47a-tactics|engine\/behaviour-lock)\.mjs$/.test(script(cmd[1]));
}

// The packaged quick check launches the same serial Node simulation. Match the
// installed script too, so a hook, wrapper or extra npm option cannot opt a game in.
export function isQuickSimPackage(cmd, scripts) {
  const name = 'check:sim:quick';
  if (!isNpm(cmd[0]) || cmd[1] !== 'run' || cmd.at(-1) !== name) return false;
  if (cmd.length !== 3 && !(cmd.length === 4 && ['-s', '--silent'].includes(cmd[2]))) return false;
  return !scripts?.['pre' + name] && !scripts?.['post' + name]
    && scripts?.[name] === 'node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2 --reload-at 600';
}

// Hash comparisons and architecture reads can share a capped Node slot.
// Keep writers, exports and unrecognized options on their usual path.
export function isSourceCheck([node, file, ...args]) {
  if (!isNode(node)) return false;
  switch (script(file)) {
    case 'scripts/fresh.mjs': return args.every(arg => arg === '--check' || arg === '--head');
    case 'scripts/engine/check-arch.mjs': return args.every(arg => arg === '--index' || arg === '--verbose');
    default: return false;
  }
}

// A catalogue write still needs exclusive access to the generated manifest.
// It does not launch a game. Give this exact Node job the simulation budget
// so Windows doesn't reserve a full battle's 5.5 GiB before it can start.
export function catalogueCommitLimitMiB(cmd) {
  const npm = isNpm(cmd[0]) && cmd.length === 5 && cmd[1] === 'run'
    && cmd[2] === 'generate' && cmd[3] === '--';
  const node = isNode(cmd[0]) && cmd.length === 4 && script(cmd[1]) === 'scripts/fresh.mjs'
    && cmd[2] === '--write';
  return (node || npm) && cmd.at(-1) === '--only=localization' ? 3072 : 0;
}

export function isPlainNodeSource(source) {
  return !/playwright|puppeteer|chromium|electron|blender|child_process|browser|headless/i.test(source);
}

// Keep eval under the exclusive lock. A source inspection through own-tree
// should not reserve the working set of a rendered battle for ten minutes.
export function sourceProbeLimitMiB(cmd) {
  if (!isNode(cmd[0]) || cmd.length !== 4 || cmd[1] !== '--input-type=module'
    || !['-e', '--eval'].includes(cmd[2])) return 0;
  const source = cmd[3];
  return /\bimport\(\s*['"]\.\/src\//.test(source) && isPlainNodeSource(source) ? 2048 : 0;
}

export function isHeadlessCommand(cmd) {
  const a = Array.isArray(cmd) ? cmd.map(String) : [];
  if (!a.length) return false;
  if (isNode(a[0])) {
    const entry = script(a[1]);
    if (entry === 'scripts/test-kit/own-tree.mjs') {
      const split = a.indexOf('--', 2);
      return split > 0 && isHeadlessCommand(a.slice(split + 1));
    }
    if (isSimulationCommand(a) || isSourceCheck(a)) return true;
    // ui-bench shoots one screen over a still in headless Chromium: no game boot, so it takes a slot (12-10: it was
    // queueing behind full boots and stalling the whole fleet).
    if (entry === 'scripts/ui-bench.mjs') return true;
    // node [flags] --test [files]: the test runner. A flag after a script path belongs to that script.
    for (let i = 1; i < a.length; i++) {
      if (a[i] === '--test') return true;
      if (!a[i].startsWith('-')) return false;
      if (/^(--import|--require|-r|--loader|--experimental-loader|--conditions|-C|--input-type)$/.test(a[i])) i++;
    }
    return false;
  }
  if (isNpm(a[0])) {
    const run = a.indexOf('run');
    const name = run >= 0 ? a.slice(run + 1).find((x) => !x.startsWith('-')) : null;
    return name === 'check:sim' || name === 'check:sim:quick';
  }
  return false;
}

function readSlot(path) {
  try { return { holder: JSON.parse(readFileSync(path, 'utf8')), mtime: statSync(path).mtimeMs }; } catch (error) {
    if (error?.code === 'ENOENT') return undefined;
    try { return { holder: null, mtime: statSync(path).mtimeMs }; } catch { return undefined; }
  }
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; }
}

function isStale(slot, now) {
  if (!slot) return false;
  if (now - slot.mtime > STALE_MS) return true;
  // A half-written claim has no holder yet; only age can free it.
  return !!slot.holder && !alive(slot.holder.pid);
}

function claim(path, label) {
  try {
    writeFileSync(path, JSON.stringify({ pid: process.pid, at: Date.now(), label }), { flag: 'wx' });
    return true;
  } catch { return false; }
}

export function headlessSlotHolders(dir, slots = HEADLESS_SLOTS) {
  const out = [];
  for (let k = 0; k < slots; k++) {
    const slot = readSlot(join(dir, `slot-${k}.json`));
    if (slot?.holder && !isStale(slot, Date.now())) out.push(`pid ${slot.holder.pid}: ${slot.holder.label}`);
  }
  return out;
}

// Publish each request under its own number, even within the same pid.
// Exclusive create decides simultaneous arrivals, independently of polling speed.
function tickets(dir) {
  return readdirSync(dir).filter(name => /^wait-\d+\.json$/.test(name))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
}

function enqueue(dir, label) {
  const id = randomUUID();
  let name, path;
  for (;;) {
    const last = tickets(dir).at(-1);
    const next = last ? BigInt(last.slice(5, -5)) + 1n : BigInt(Date.now());
    name = `wait-${next}.json`;
    path = join(dir, name);
    try {
      writeFileSync(path, JSON.stringify({ pid: process.pid, label, id }), { flag: 'wx' });
      break;
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const owns = () => readSlot(path)?.holder?.id === id;
  const beat = setInterval(() => {
    if (!owns()) return;
    const now = new Date();
    try { utimesSync(path, now, now); } catch { /* rejoin on next poll if reaped */ }
  }, HEARTBEAT_MS);
  beat.unref?.();
  return {
    name, owns,
    leave() {
      clearInterval(beat);
      if (owns()) { try { unlinkSync(path); } catch { /* recoverable by age */ } }
    },
  };
}

function occupied(path) {
  const before = readSlot(path);
  if (!before) return false;
  if (isStale(before, Date.now())) {
    const again = readSlot(path);
    if (!again) return false;
    if (again.mtime === before.mtime && isStale(again, Date.now())) {
      try { unlinkSync(path); return false; } catch { /* raced */ }
    }
  }
  return true;
}

// Resolves to { path, release } once a slot is held, or null after waitMaxMs.
export async function takeHeadlessSlot(dir, label, {
  slots = HEADLESS_SLOTS, waitMaxMs = 240 * 60_000, note = (m) => console.error(m), pollMs = 2_000,
} = {}) {
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  let lastNote = 0;
  let ticket = enqueue(dir, label);
  try {
    for (;;) {
      const queue = tickets(dir);
      if (!ticket.owns()) {
        ticket.leave();
        ticket = enqueue(dir, label);
        continue;
      }
      let ahead = 0;
      for (const name of queue) {
        if (name === ticket.name) break;
        if (occupied(join(dir, name))) ahead++;
      }
      // Reserve one vacancy per older waiter, never a whole polling turn.
      for (let k = 0; k < slots && ahead < slots; k++) {
        const path = join(dir, `slot-${k}.json`);
        if (occupied(path)) continue;
        if (ahead > 0) { ahead--; continue; }
        if (claim(path, label)) return hold(path, label);
      }
      if (Date.now() - t0 > waitMaxMs) return null;
      if (Date.now() - lastNote > 60_000) {
        lastNote = Date.now();
        note(`[game-lock] the ${slots} headless slots are busy (${headlessSlotHolders(dir, slots).join('; ')}); waiting...`);
      }
      await new Promise((r) => setTimeout(r, pollMs + Math.floor(Math.random() * 500)));
    }
  } finally { ticket.leave(); }
}

function hold(path, label) {
  const at = Date.now();
  const beat = setInterval(() => {
    try { writeFileSync(path, JSON.stringify({ pid: process.pid, at, beat: Date.now(), label })); } catch { /* next beat */ }
  }, HEARTBEAT_MS);
  beat.unref?.();
  let released = false;
  return {
    path,
    release() {
      if (released) return;
      released = true;
      clearInterval(beat);
      const slot = readSlot(path);
      if (slot?.holder?.pid === process.pid) { try { unlinkSync(path); } catch { /* already gone */ } }
    },
  };
}
