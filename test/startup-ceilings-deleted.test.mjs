import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// One rule (R27 / I18): a launch ends when its work ends. These names were wall-clock ceilings and
// fail-open timers; the load stall watch is the only exit for a hung load. Names are split so this
// pin does not match its own search.
const gone = [
  ['startup', 'Pacing'], ['opening', 'GateBudgetMs'], ['flightStock', 'ReserveBudgetMs'],
  ['OPENING_PICTURE_HOLD_', 'FAILSAFE_MS'], ['create', 'VeilSettle'], ['FIRST_DRAW_REVEAL_', 'CAP_MS'],
  ['GATE_', 'SAFETY_MS'], ['create', 'ProgressDeadline'],
].map((p) => p.join(''));

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, out); else if (/\.(js|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('the startup ceiling modules are deleted and no source names a retired ceiling', () => {
  assert.equal(existsSync(new URL('../src/render/startupPacing.js', import.meta.url)), false);
  assert.equal(existsSync(new URL('../src/render/veilSettle.js', import.meta.url)), false);
  const root = fileURLToPath(new URL('../', import.meta.url));
  for (const file of walk(`${root}src`)) {
    const text = readFileSync(file, 'utf8');
    for (const name of gone) assert.equal(text.includes(name), false, `${file} still names ${name}`);
  }
});
