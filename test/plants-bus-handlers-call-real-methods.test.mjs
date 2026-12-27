// A bus handler that calls a method the class does not define throws inside the sim worker, and the
// worker then closes the simulation ("FLIGHT INTERRUPTED"). shadowCoachPlant's run:ended handler
// called this._reset() (it only has _resetRun) and ended every Swarm run at the end of round 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { outriderPlant } from '../src/systems/plants/outriderPlant.js';
import { rescueDividendPlant } from '../src/systems/plants/rescueDividend.js';

// Most callbacks call a method declared next to the registration. Import only
// modules with indirect definitions so a factory result must really be callable.
const factorySystems = {
  'src/systems/plants/outriderPlant.js': outriderPlant,
  'src/systems/plants/rescueDividend.js': rescueDividendPlant,
};
const DIRS = ['src/systems/plants', 'src/systems'];
const INCLUDE = (dir, f) => dir.endsWith('plants') || /^(swarm|survival)/.test(f);
const HANDLER = /on\(\s*'[^']+'\s*,\s*\([^)]*\)\s*=>\s*this\.(_[A-Za-z0-9]+)\(/g;
const METHOD = /^\s*(?:async\s+)?(_[A-Za-z0-9]+)\s*\([^)]*\)\s*\{/gm;

test('plant and survival bus handlers call real system methods', () => {
  const missing = [];
  for (const dir of DIRS) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js') && INCLUDE(dir, n))) {
      const src = readFileSync(join(dir, f), 'utf8');
      const names = new Set([...src.matchAll(HANDLER)].map((m) => m[1]));
      for (const [, name] of src.matchAll(METHOD)) names.delete(name);
      if (!names.size) continue;
      const system = factorySystems[`${dir}/${f}`];
      for (const name of names) {
        if (typeof system?.[name] !== 'function') missing.push(`${dir}/${f}: this.${name}()`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
