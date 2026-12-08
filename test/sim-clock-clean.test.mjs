// The sim keeps its clock clean: no new Math.random / Date.now / new Date in the
// simulation folders. Existing reads are listed in scripts/engine/ratchets.json
// under simWallClockAllow, each with a reason. The list only shrinks: an entry
// whose file no longer reads the clock fails as stale.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['src/core', 'src/systems', 'src/sim', 'src/ai', 'src/combat'];
const READ = /Math\.random\s*\(|Date\.now\s*\(|new\s+Date\s*\(/;
const allow = JSON.parse(fs.readFileSync(path.join(root, 'scripts/engine/ratchets.json'), 'utf8')).simWallClockAllow || {};

function stripComments(src) {
  // Blank out block and line comments, keeping newlines so line numbers hold.
  let out = '';
  let i = 0;
  let q = '';
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (q) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === q || (q !== '`' && c === '\n')) q = '';
      i++;
    } else if (c === '/' && n === '*') {
      const e = src.indexOf('*/', i + 2);
      const end = e < 0 ? src.length : e + 2;
      out += src.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
    } else if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else {
      if (c === '"' || c === "'" || c === '`') q = c;
      out += c;
      i++;
    }
  }
  return out;
}

function walk(dir, acc) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel, acc);
    else if (/\.(m?js|cjs)$/.test(e.name) && !/\.test\.m?js$/.test(e.name)) acc.push(rel);
  }
  return acc;
}

const hits = new Map();
for (const f of DIRS.flatMap((d) => walk(d, []))) {
  const lines = stripComments(fs.readFileSync(path.join(root, f), 'utf8')).split('\n');
  const at = [];
  lines.forEach((l, i) => { if (READ.test(l)) at.push(i + 1); });
  if (at.length) hits.set(f, at);
}

test('no new wall-clock or Math.random read in the simulation folders', () => {
  const bad = [...hits].filter(([f]) => !allow[f]).map(([f, at]) => `${f}:${at.join(',')}`);
  assert.deepEqual(bad, [], 'New Math.random / Date.now / new Date read. Use state.rng, hashUnit(state.seed, state.tick, id, site) or state.simTime; if it is truly telemetry, input or a save timestamp, add the file to simWallClockAllow with a reason.');
});

test('every simWallClockAllow entry has a reason and still reads the clock', () => {
  for (const [f, reason] of Object.entries(allow)) {
    assert.ok(typeof reason === 'string' && reason.length > 8, `${f} needs a reason`);
    assert.ok(hits.has(f), `${f} no longer reads the clock: delete it from simWallClockAllow`);
  }
});
