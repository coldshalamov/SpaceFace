// Heavy-work slots shared by every agent on this machine (owner 12-13: "don't overload and crash the computer").
// The owner's laptop crashes when many heavy processes start at once (NVMe/page-file bugchecks under I/O and memory
// bursts). Every test, sim check and bench run that goes through own-tree takes one slot first:
//   - at most SPACEFACE_HEAVY_SLOTS (default 1) heavy runs at once across all agents (Claude, Codex, Ember, DeepSeek);
//   - slot grants are staggered by at least SPACEFACE_SLOT_STAGGER_MS (default 4000) so starts never burst;
//   - a slot is granted only while Windows reports at least SPACEFACE_SLOT_MIN_FREE_GB (default 6) GB available.
// Slots are files under .devshots/fleet/slots/ created with an exclusive open; a slot whose owner process is gone is
// reclaimed, so a crash or kill never leaves the gate shut. Nested runs (a slot holder's own children) skip the gate.
import { openSync, closeSync, writeSync, readFileSync, unlinkSync, mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(REPO, '.devshots', 'fleet', 'slots');
const GiB = 1024 ** 3;

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function reclaimStale(max) {
  for (let i = 0; i < max + 8; i++) {
    const f = join(DIR, `slot-${i}.json`);
    let owner = null;
    try { owner = JSON.parse(readFileSync(f, 'utf8')); } catch (e) {
      if (e.code === 'ENOENT') continue;
      // Half-written slot: reclaim only if it is old.
      try { if (Date.now() - statSync(f).mtimeMs > 60_000) unlinkSync(f); } catch { /* raced */ }
      continue;
    }
    if (!alive(owner.pid)) { try { unlinkSync(f); } catch { /* raced */ } }
  }
}

function lastGrantMs() {
  try { return statSync(join(DIR, 'last-grant')).mtimeMs; } catch { return 0; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function acquireHeavySlot(label = 'heavy', { roomWaitMs = 30 * 60_000 } = {}) {
  if (process.env.SPACEFACE_HEAVY_SLOT) return { release() {}, nested: true };
  const max = Math.max(1, Number(process.env.SPACEFACE_HEAVY_SLOTS || 1));
  const stagger = Math.max(0, Number(process.env.SPACEFACE_SLOT_STAGGER_MS || 4000));
  const minFree = Math.max(0, Number(process.env.SPACEFACE_SLOT_MIN_FREE_GB || 6)) * GiB;
  const maxWaitMs = 30 * 60_000;
  mkdirSync(DIR, { recursive: true });
  const start = Date.now();
  let lastNote = 0, pressureSince = null;
  for (;;) {
    reclaimStale(max);
    const waited = Date.now() - start;
    const free = freemem();
    const staggerOk = Date.now() - lastGrantMs() >= stagger;
    if (free >= minFree && staggerOk) {
      for (let i = 0; i < max; i++) {
        const f = join(DIR, `slot-${i}.json`);
        let fd;
        try { fd = openSync(f, 'wx'); } catch { continue; }
        writeSync(fd, JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() }));
        closeSync(fd);
        try { const g = join(DIR, 'last-grant'); writeFileSync(g, label); const t = new Date(); utimesSync(g, t, t); } catch { /* best effort */ }
        if (waited > 5000) console.log(`host-slots: got slot ${i} after ${Math.round(waited / 1000)} s`);
        let released = false;
        const release = () => { if (released) return; released = true; try { unlinkSync(f); } catch { /* gone */ } };
        process.once('exit', release);
        return { release, slot: i };
      }
    }
    // A busy slot will eventually be released. Empty slots and sustained
    // pressure mean a different application owns the memory. Let the caller
    // defer without holding the game lock for half an hour.
    if (free < minFree && !readdirSync(DIR).some(name => name.startsWith('slot-'))) {
      pressureSince ??= Date.now();
      if (Date.now() - pressureSince >= roomWaitMs) {
        const available = Math.floor(free / 1048576);
        throw Object.assign(new Error(`[host-slots] Deferred with ${available} MiB free, need ${Math.ceil(minFree / 1048576)} MiB. No other heavy slot is held.`),
          { code: 'HOST_PRESSURE' });
      }
    } else pressureSince = null;
    if (waited > maxWaitMs) {
      throw new Error('host-slots: no safe slot after 30 min. Check free memory and holders in .devshots/fleet/slots.');
    }
    if (Date.now() - lastNote > 30_000) {
      lastNote = Date.now();
      const holders = readdirSync(DIR).filter((n) => n.startsWith('slot-')).map((n) => {
        try { const o = JSON.parse(readFileSync(join(DIR, n), 'utf8')); return `${o.label}#${o.pid}`; } catch { return n; }
      });
      console.log(`host-slots: waiting (free ${(free / GiB).toFixed(1)} GB, need ${(minFree / GiB).toFixed(1)}; holders: ${holders.join(', ') || 'none'})`);
    }
    await sleep(1500 + Math.floor((process.pid % 7) * 150));
  }
}

// Each heavy child gets a heap ceiling so one runaway test cannot eat the page file (12-06: one test reached 80 GB).
export function withHeapCap(nodeOptions = '', mb = Number(process.env.SPACEFACE_HEAP_CAP_MB || 4096)) {
  if (/--max-old-space-size/.test(nodeOptions)) return nodeOptions;
  return `${nodeOptions} --max-old-space-size=${mb}`.trim();
}
