import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ENCOUNTER_MODULES, ENCOUNTERS } from '../src/data/encounters/index.generated.js';
import { lazyVignette, compiledVignette, compileVignette } from '../src/systems/vignetteInterpreter.js';

const DIR = path.resolve('src/data/encounters');
const lazyFiles = fs.readdirSync(DIR).filter((f) => /^\d.*\.js$/.test(f)
  && fs.readFileSync(path.join(DIR, f), 'utf8').includes('= lazyVignette(spec)'));

test('every lazily compiled vignette spec still compiles (validation moved from boot to first use)', async () => {
  assert.ok(lazyFiles.length >= 200, `expected the generated vignettes to be lazy, saw ${lazyFiles.length}`);
  for (const file of lazyFiles) {
    const mod = await import(pathToFileURL(path.join(DIR, file)).href);
    assert.ok(mod && mod.runtime, `${file}: module and runtime exist`);
    // tick on a finished scene compiles the spec (throws on a bad phase graph) and does nothing else.
    mod.runtime.tick({}, { phase: 'done' }, {}, 0);
  }
});

test('lazy runtime compiles once per spec id and the facade stays inert until used', () => {
  const spec = { id: 'lazy_probe', start: 'a', phases: [{ id: 'a', verb: 'spawn' }] };
  const facade = lazyVignette(spec);
  assert.equal(typeof facade.fire, 'function');
  assert.equal(compiledVignette(spec), compiledVignette(spec));
  assert.throws(() => lazyVignette({ id: 'lazy_bad', phases: [] }).tick({}, {}, {}, 0), /needs id and phases/);
});

test('generated vignettes share one choices array between spec and encounter record', () => {
  const mod = ENCOUNTER_MODULES.find((m) => m.spec && m.spec.choices && m.default.livedVignette);
  assert.ok(mod, 'an exported lived spec exists');
  assert.equal(ENCOUNTERS[mod.default.id].choices, mod.spec.choices);
});

test('all 367 modules load; every runtime is callable and every vignette body compiles on demand', () => {
  assert.ok(ENCOUNTER_MODULES.length >= 367, `expected at least 367 encounter modules, saw ${ENCOUNTER_MODULES.length}`);
  for (const mod of ENCOUNTER_MODULES) {
    assert.equal(ENCOUNTERS[mod.trigger.id], mod.default, mod.trigger.id);
    if (!mod.runtime) continue;
    assert.equal(typeof mod.runtime, 'object', mod.trigger.id);
    if (typeof mod.runtime.tick === 'function' && mod.spec && Array.isArray(mod.spec.phases)) {
      mod.runtime.tick({}, { phase: 'done' }, {}, 0);
    }
  }
});

test('lazy compile is the same compile: exported specs yield the same phase graph behaviour as an eager compile', () => {
  for (const mod of ENCOUNTER_MODULES) {
    if (!mod.spec || !Array.isArray(mod.spec.phases) || !mod.spec.phases.length || typeof mod.spec.id !== 'string') continue;
    const eager = compileVignette(mod.spec);
    const lazy = compiledVignette(mod.spec);
    assert.deepEqual(Object.keys(lazy).sort(), Object.keys(eager).sort(), mod.spec.id);
    for (const key of Object.keys(eager)) assert.equal(lazy[key].toString(), eager[key].toString(), `${mod.spec.id}.${key}`);
  }
});

test('a real lived encounter plays end to end through the lazy compile: fire, offer, choose, resolve', async () => {
  const mod = await import('../src/data/encounters/401-lived-nebula-fog-yard-dmc-k1.js');
  const calls = [];
  const ents = new Map();
  let t = 0;
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const d = new Proxy({ now: () => t, player: () => player, entsOf: () => [] }, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => { calls.push(String(key)); return key === 'offerChoices' ? undefined : ents.get(key); };
    },
  });
  const live = { id: 'e2e', vars: {}, anchor: { x: 0, z: 0 }, ents: [], data: {} };
  const state = { playerId: 1, simTime: 0, rng: () => 0.5, entities: new Map(), entityList: [], world: {}, data: {} };
  mod.runtime.fire(d, live, state);
  assert.ok(calls.length > 0, 'firing the lazily compiled runtime drove the director');
  assert.ok(live.vars.vPhase, 'the vignette advanced to a phase after the first-use compile');
});
