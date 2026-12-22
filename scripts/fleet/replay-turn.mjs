#!/usr/bin/env node
// One replay-moving change lands at a time, so a moved replay can be named and re-recorded.
// A job claimed with `fnd-next.mjs --claim --turns` is built beside the others. To land it: take the turn,
// re-run its replay checks on the current HEAD plus its own files, commit, release.
//
//   node scripts/fleet/replay-turn.mjs take <row> [--wait-min=9]
//   node scripts/fleet/replay-turn.mjs release <row>
//   node scripts/fleet/replay-turn.mjs who
//
// take exits 3 if another row still holds the turn when the wait runs out: call it again.
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TURN_FILE = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), '.devshots', 'fleet', 'replay-turn.json');
export const CLAIMS_FILE = join(dirname(TURN_FILE), 'fnd-assigned.json');
/** A job claimed the old way holds "replays" from start to finish: nobody lands past it. */
function claimedReplays(claimsFile, row) {
  try { return JSON.parse(readFileSync(claimsFile, 'utf8')).find((c) => c.id !== row && c.resources?.includes('replays'))?.id ?? null; }
  catch { return null; }
}
/** A turn is for one landing. One held this long was left behind by a job that died. */
export const STALE_MS = 45 * 60_000;

export function holderOf(file = TURN_FILE) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

export function takeTurn(row, { file = TURN_FILE, claimsFile = CLAIMS_FILE, now = Date.now() } = {}) {
  const old = claimedReplays(claimsFile, row);
  if (old) return { ok: false, holder: old };
  mkdirSync(dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, JSON.stringify({ row, at: now }), { flag: 'wx' });
      return { ok: true, row };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const held = holderOf(file);
      if (held?.row === row) return { ok: true, row };
      if (held && now - held.at < STALE_MS) return { ok: false, holder: held.row };
      try { unlinkSync(file); } catch { /* another taker removed it first */ }
    }
  }
  return { ok: false, holder: holderOf(file)?.row ?? 'unknown' };
}

export function releaseTurn(row, { file = TURN_FILE } = {}) {
  if (holderOf(file)?.row !== row) return false;
  unlinkSync(file);
  return true;
}

async function main([command, row, ...rest]) {
  if (command === 'who') { const held = holderOf(); console.log(held ? `${held.row} since ${new Date(held.at).toISOString()}` : 'free'); return 0; }
  if (!row || !['take', 'release'].includes(command)) { console.error('usage: replay-turn.mjs take <row> [--wait-min=N] | release <row> | who'); return 2; }
  if (command === 'release') { console.log(releaseTurn(row) ? `released ${row}` : `${row} does not hold the turn`); return 0; }
  const waitMin = Number(rest.map((a) => /^--wait-min=(.*)$/.exec(a)?.[1]).find((v) => v != null) ?? 9);
  const until = Date.now() + waitMin * 60_000;
  for (;;) {
    const turn = takeTurn(row);
    if (turn.ok) { console.log(`turn taken by ${row}`); return 0; }
    if (Date.now() >= until) { console.log(`held by ${turn.holder}; call take again`); return 3; }
    await new Promise((done) => setTimeout(done, 15_000));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = await main(process.argv.slice(2));
