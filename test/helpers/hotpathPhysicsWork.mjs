// Test-only deterministic operation counts through the ordinary Swarm20 benchmark.
// This instrumentation is never loaded by CPU or allocation measurement passes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOTPATH_ROOT, installHotpathReference } from './hotpathReference.mjs';

const referenceCommit = 'b0c6513cd027832813975ad14e2837ccce1be6de';
const rows = JSON.parse(readFileSync(resolve(HOTPATH_ROOT, 'test/fixtures/pro-hotpath/physics-geometry-reference.json')));
const terms = [73856093, 19349663, 83492791, -1640531527, -1028477387, -2128831035, 16777619];
const helper = fileURLToPath(import.meta.url);

if (process.env.SF_HOTPATH_PHYSICS_WORK_CHILD === '1') {
  if (process.env.SF_HOTPATH_ARM === 'reference') installHotpathReference(rows);
  const counters = {
    enabled: false, calls: 0, records: 0, measuredTicks: 0,
    imul: new Float64Array(terms.length), sourceHashes: {},
  };
  const indices = new Map(terms.map((term, index) => [term, index]));
  globalThis.__sfHotpathPhysicsWork = counters;
  globalThis.__sfHotpathPhysicsImul = (a, b) => {
    if (counters.enabled) {
      const index = indices.get(b);
      assert.ok(index !== undefined, `Unexpected checksum multiplier ${b}`);
      counters.imul[index]++;
    }
    return Math.imul(a, b);
  };
  registerHooks({ load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.startsWith('file:') || loaded.format !== 'module') return loaded;
    const path = fileURLToPath(url);
    const paths = ['src/core/physics.js', 'src/core/spatialGridStorage.js', 'scripts/bench-sim-fight.mjs'];
    const relative = paths.find(relative => path === resolve(HOTPATH_ROOT, relative));
    if (!relative) return loaded;
    let source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source).toString('utf8');
    counters.sourceHashes[relative] = createHash('sha256').update(source).digest('hex');
    if (relative === 'src/core/physics.js') {
      const start = source.indexOf('function dynamicMembershipMix(hash, dynamics) {');
      const end = source.indexOf('\nconst _spatialGateVerdictScratch', start);
      assert.ok(start >= 0 && end > start);
      let segment = source.slice(start, end).replaceAll('Math.imul(', 'globalThis.__sfHotpathPhysicsImul(');
      segment = segment.replace('function dynamicMembershipMix(hash, dynamics) {',
        'function dynamicMembershipMix(hash, dynamics) { if (globalThis.__sfHotpathPhysicsWork.enabled) globalThis.__sfHotpathPhysicsWork.calls++;');
      const visit = 'const e = dynamics[i];';
      assert.equal(segment.split(visit).length, 2);
      segment = segment.replace(visit, `${visit} if (globalThis.__sfHotpathPhysicsWork.enabled) globalThis.__sfHotpathPhysicsWork.records++;`);
      source = source.slice(0, start) + segment + source.slice(end);
    } else if (relative === 'src/core/spatialGridStorage.js') {
      source = source.replaceAll('Math.imul(', 'globalThis.__sfHotpathPhysicsImul(');
    } else {
      const start = 'if (i === WARM) { if (workCounter)';
      const stop = 'if (TAPE) out.referenceTape = lane.host.referenceInputTape.readProgress();';
      assert.equal(source.split(start).length, 2);
      assert.equal(source.split(stop).length, 2);
      source = source.replace(start, 'if (i === WARM) { globalThis.__sfHotpathPhysicsWork.enabled = true; if (workCounter)')
        .replace(stop, `globalThis.__sfHotpathPhysicsWork.enabled = false; globalThis.__sfHotpathPhysicsWork.measuredTicks = STEPS; ${stop}`);
    }
    return { ...loaded, source };
  } });
  process.on('exit', () => {
    writeFileSync(process.env.SF_HOTPATH_PHYSICS_WORK_OUTPUT, JSON.stringify({
      arm: process.env.SF_HOTPATH_ARM, referenceCommit, measuredTicks: counters.measuredTicks,
      calls: counters.calls, records: counters.records,
      imulByMultiplier: Object.fromEntries(terms.map((term, index) => [term, counters.imul[index]])),
      geometryImul: counters.imul.slice(0, 5).reduce((sum, count) => sum + count, 0),
      idImul: counters.imul[5], orderedFoldImul: counters.imul[6], sourceHashes: counters.sourceHashes,
    }, null, 2) + '\n');
  });
} else {
  const output = resolve(process.argv[2] || '/tmp/spaceface-hotpath/h5-physics-work');
  mkdirSync(output, { recursive: true });
  const outcomeKeys = ['hash', 'ticks', 'impactDiag', 'activityDiag', 'aiDiag', 'domainPaths', 'fieldAffected',
    'fieldCount', 'entsMean', 'entsMax', 'shipsMean', 'shipsMax', 'deaths', 'spawned', 'census', 'run',
    'simTime', 'physics', 'dockingProxyCache'];
  const result = { referenceCommit,
    scope: 'normal Swarm20 route, seed 73311, 3600 measured ticks, no warmup; operation counts only', arms: {} };
  for (const arm of ['reference', 'candidate']) {
    const workPath = resolve(output, `${arm}-work.json`);
    const outcomePath = resolve(output, `${arm}-outcome.json`);
    const child = spawnSync(process.execPath, ['--import', helper, 'scripts/bench-sim-fight.mjs',
      '--scene=swarm20', '--steps=3600', '--warm=0', '--hash', `--out=${outcomePath}`], {
      cwd: HOTPATH_ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, SF_HOTPATH_PHYSICS_WORK_CHILD: '1', SF_HOTPATH_ARM: arm,
        SF_HOTPATH_PHYSICS_WORK_OUTPUT: workPath },
    });
    writeFileSync(resolve(output, `${arm}.log`), child.stdout + '\n' + child.stderr);
    assert.ifError(child.error);
    assert.equal(child.status, 0, `${arm}: ${child.stderr.slice(-4000)}`);
    const outcome = JSON.parse(readFileSync(outcomePath))[0];
    result.arms[arm] = { work: JSON.parse(readFileSync(workPath)),
      outcome: Object.fromEntries(outcomeKeys.map(key => [key, outcome[key] ?? null])) };
    assert.equal(result.arms[arm].work.measuredTicks, 3600);
    assert.equal(outcome.hash, '76464842');
  }
  const before = result.arms.reference;
  const after = result.arms.candidate;
  assert.deepStrictEqual(after.outcome, before.outcome, 'normal-route outcome counters and fingerprint');
  for (const key of ['calls', 'records', 'idImul', 'orderedFoldImul']) assert.equal(after.work[key], before.work[key], key);
  assert.ok(after.work.geometryImul < before.work.geometryImul, 'normal route must remove geometry work');
  result.geometryImulReduction = 1 - after.work.geometryImul / before.work.geometryImul;
  const reportPath = resolve(output, 'report.json');
  writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ reportPath, geometryImulBefore: before.work.geometryImul,
    geometryImulAfter: after.work.geometryImul, reduction: result.geometryImulReduction,
    calls: after.work.calls, records: after.work.records, fingerprint: after.outcome.hash }));
}
