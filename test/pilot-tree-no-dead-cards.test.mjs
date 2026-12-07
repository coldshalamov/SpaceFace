// Every Pilot Tree card must do what its text says. The Shockwave card (conjurer_shove_wave) was
// dead for a long time because every caller of pilotPowerCooldownScale forgot to name its power.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { pilotPowerCooldownScale } from '../src/systems/powerVerbs.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';

const stateWith = (nodes) => ({ run: { pilot: { points: {}, nodes, banked: 0, offer: null } } });

test('conjurer_shove_wave speeds up Shove alone, by a quarter', () => {
  const plain = stateWith([]);
  const wave = stateWith(['conjurer_shove_wave']);
  assert.equal(pilotPowerCooldownScale(plain, 'shove'), 1);
  assert.equal(pilotPowerCooldownScale(wave, 'shove'), 0.75);
  for (const p of ['pull', 'pin', 'bomb', 'charge']) {
    assert.equal(pilotPowerCooldownScale(wave, p), 1, `${p} must not read the Shove card`);
  }
  const both = stateWith(['conjurer_quick_cast', 'conjurer_shove_wave']);
  assert.equal(pilotPowerCooldownScale(both, 'shove'), 0.75 * 0.75);
  assert.equal(pilotPowerCooldownScale(both, 'pull'), 0.75);
});

test('every live Pilot Tree card is read by a system outside the tree, its live list and the UI', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
  const skip = (p) => /[\/]ui[\/]/.test(p) || /pilotTree\.js$|pilotLive\.js$/.test(p);
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js') && !skip(p)) files.push(p);
    }
  })(root);
  const text = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const dead = [...PILOT_LIVE_NODE_IDS].filter((id) => !text.includes(id));
  assert.deepEqual(dead, [], `live Pilot Tree cards nothing reads: ${dead.join(', ')}`);
});
