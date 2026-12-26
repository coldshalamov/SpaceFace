// A bus handler that calls a method the class does not define throws inside the sim worker, and the
// worker then closes the simulation ("FLIGHT INTERRUPTED"). shadowCoachPlant's run:ended handler
// called this._reset() (it only has _resetRun) and ended every Swarm run at the end of round 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Most callbacks call a method declared next to the registration. Import only
// modules with indirect definitions so a factory result must really be callable.
const DIRS = ['src/systems/plants', 'src/systems'];
const INCLUDE = (dir, f) => dir.endsWith('plants') || /^(swarm|survival)/.test(f);
const HANDLER = /on\(\s*'[^']+'\s*,\s*\([^)]*\)\s*=>\s*this\.(_[A-Za-z0-9]+)\(/g;
const METHOD = /^\s*(?:async\s+)?(_[A-Za-z0-9]+)\s*\([^)]*\)\s*\{/gm;

test('plant and survival bus handlers call real system methods', async () => {
  const missing = [];
  for (const dir of DIRS) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js') && INCLUDE(dir, n))) {
      const src = readFileSync(join(dir, f), 'utf8');
      const names = new Set([...src.matchAll(HANDLER)].map((m) => m[1]));
      for (const [, name] of src.matchAll(METHOD)) names.delete(name);
      if (!names.size) continue;
      const systems = Object.values(await import(`../${dir}/${f}`));
      for (const name of names) {
        if (!systems.some(system => typeof system?.[name] === 'function')) missing.push(`${dir}/${f}: this.${name}()`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
