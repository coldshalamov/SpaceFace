// Run through own-tree --base=<sha> with the edited modules and this bench
// in --own. Pass --before=<sha> to interleave both versions on the same CPU.
// The two passes include sparse selection and native wake discovery.
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { performance } from 'node:perf_hooks';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createEntityTransforms } from '../src/core/transformTable.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { markFieldRockAtRest } from '../src/systems/spawnClearance.js';

const dt = 1 / 60;
const summary = { detailedDiagnostics: false };
const samples = 3600;
const warmup = 1200;

function calmScene(foundry) {
  const transforms = createEntityTransforms();
  return Array.from({ length: 124 }, (_, id) => {
    const type = id < 4 ? 'ship' : foundry ? ['asteroid', 'wreck', 'payload', 'debris'][id % 4] : 'asteroid';
    const radius = id < 4 ? 14 : 6 + id % 5;
    const mass = id < 4 ? 24 : Math.round(0.25 * radius ** 3);
    const slot = transforms.allocSlot(id);
    const pos = transforms.vec('pos', slot), vel = transforms.vec('vel', slot);
    pos.set((id % 16 - 8) * 90, 0, (Math.floor(id / 16) - 4) * 90);
    vel.set(id < 4 ? 2 : 0, 0, 0);
    const body = {
      id, occupantGeneration: 1, type, isPlayer: id === 0, alive: true, radius, mass,
      pos, vel, rot: id / 40, angVel: 0, flags: {}, data: id < 4 ? { defId: 'ship_kestrel' } : {},
      physicsBody: { schemaVersion: 1, dynamic: true, radius, mass, ccd: true, revision: 0 },
    };
    return !foundry && id >= 4 ? markFieldRockAtRest(body) : body;
  });
}

// Load just the three changed modules under distinct URLs. Both owners
// share the exact same Rapier runtime and the rest of own-tree's snapshot.
async function beforeOwner(sha) {
  if (!/^[a-f0-9]{7,40}$/i.test(sha)) throw new Error('--before requires a commit hash');
  const names = ['sg02DynamicBodyOwner.js', 'physicsAuthority.js', 'physicsBodyTable.js'];
  const core = new URL('../src/core/', import.meta.url);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.endsWith('?before') && names.some(name => specifier === './' + name)) {
        return { url: new URL(specifier, core).href + '?before', shortCircuit: true };
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (!url.endsWith('?before')) return next(url, context);
      const name = names.find(name => url === new URL(name, core).href + '?before');
      if (!name) return next(url, context);
      const source = execFileSync('git', ['show', sha + ':src/core/' + name], { encoding: 'utf8' });
      return { format: 'module', shortCircuit: true, source };
    },
  });
  try { return (await import('../src/core/sg02DynamicBodyOwner.js?before')).createSg02DynamicBodyOwner; }
  finally { hook.deregister(); }
}

function measure(owner, foundry) {
  if (foundry) owner.setFloorLaw({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 2600, halfZ: 2000 });
  const bodies = calmScene(foundry);
  const times = { _bodyIn: new Float64Array(samples), _bodyOut: new Float64Array(samples) };
  let index, report;
  for (const pass of Object.keys(times)) {
    const run = owner[pass];
    owner[pass] = function (...args) {
      const start = performance.now();
      const result = run.apply(this, args);
      const elapsed = performance.now() - start;
      if (index >= 0) times[pass][index] = elapsed;
      return result;
    };
  }
  return {
    step(i) {
      index = i;
      owner.syncFromEntityLayers([], bodies, 1);
      report = owner.step(dt, index + warmup, summary);
    },
    print(label) {
      const combined = times._bodyIn.map((ms, i) => ms + times._bodyOut[i]).sort();
      const mean = values => values.reduce((sum, ms) => sum + ms, 0) / samples;
      console.log(foundry ? 'Swarm (Foundry)' : 'Adventure (ore field)', label, {
        ticks: samples, bodies: report.dynamicBodies, sleeping: report.dynamicSleeping,
        rows: owner._bodyTable.stepCount ?? report.dynamicBodies,
        inputMs: mean(times._bodyIn), outputMs: mean(times._bodyOut), combinedMs: mean(combined),
        p50Ms: combined[samples / 2], p95Ms: combined[Math.floor(samples * 0.95)], maxMs: combined.at(-1),
      });
    },
  };
}

const sha = process.argv.find(arg => arg.startsWith('--before='))?.slice(9);
const baseline = sha && await beforeOwner(sha);
for (const foundry of [true, false]) {
  const current = await createSg02DynamicBodyOwner();
  const original = baseline && await baseline();
  try {
    const after = measure(current, foundry);
    const before = original && measure(original, foundry);
    for (let i = -warmup; i < samples; i++) {
      if (i & 1) before?.step(i);
      after.step(i);
      if (!(i & 1)) before?.step(i);
    }
    before?.print(sha);
    after.print('current');
  } finally {
    original?.dispose();
    current.dispose();
  }
}
