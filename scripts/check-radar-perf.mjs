import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  buildStepSpatialQuery, flushStepSpatialCounters, hasStepSpatialQuery,
  queryStepCandidates, stepSpatialCellSize, STEP_MASK,
} from '../src/core/spatialQuery.js';

// The flight minimap (src/ui/chart/chartMinimap.js) is the HUD's one scope on every device.
const radarSource = readFileSync('src/ui/chart/chartMinimap.js', 'utf8');
const coreSource = readFileSync('src/core/coreSystem.js', 'utf8');

const requiredRadarFeatures = [
  ['DPI-scaled canvas', 'devicePixelRatio'],
  ['tactical/survey range toggle', 'setSurvey(!survey)'],
  ['single active-objective key', 'sf-radar-objective-key'],
  ['station and gate marks', "type === 'station'"],
  ['asteroid marks', 'rocks,'],
  ['colorblind stance colours', 'semanticColor(stance, colorblindMode)'],
  ['lead marker', 'simLeadAim'],
  ['objective waypoint marker', 'state.nav'],
  ['objective waypoint label', 'waypointLabel'],
  ['objective rim notch', 'drawObjectiveRimNotch'],
  ['off-range hostile rim pins', 'offRangeHostiles'],
  ['course hits on the scope', 'findCourse'],
  ['spatial asteroid pass', 'nearbyAsteroidCandidates'],
  ['live asteroid admission', 'isLiveAsteroidCandidate'],
  ['indexed contact buckets', 'indexedContacts'],
  ['radar contact index consumption', 'index.radarContacts'],
  ['census reuse inside 200 ms of game time', 'CENSUS_REUSE_S'],
];

for (const [label, snippet] of requiredRadarFeatures) {
  assert.ok(radarSource.includes(snippet), `minimap quality/perf feature missing: ${label}`);
}

const forbiddenQualityShortcuts = [
  // settings.video.motionReduce is an accessibility read, not a render-scale edit.
  ['render-scale edits', /settings\.video\.(?!motionReduce\b)|renderScale|pixelRatioCap/],
  ['bloom disable', /bloom\s*=\s*false|bloom:\s*false/],
  ['particle-quality downgrade', /particleQuality\s*=\s*['"]low|particleQuality:\s*['"]low/],
  ['radar-rate throttle below HUD contract', /radarTick\s*=|setInterval|requestAnimationFrame/],
];

for (const [label, pattern] of forbiddenQualityShortcuts) {
  assert.ok(!pattern.test(radarSource), `quality-reduction shortcut detected in chartMinimap.js: ${label}`);
}

assert.match(
  radarSource,
  /function\s+contactsFor[\s\S]*index\.radarContacts/,
  'minimap contacts should come from the core entity index when available',
);
assert.match(
  radarSource,
  /function\s+asteroidsFor[\s\S]*index\.radarAsteroids/,
  'minimap asteroid contacts should come from the core entity index when available',
);
assert.match(coreSource, /radarContacts:\s*\[\]/, 'core entity index should expose radarContacts');
assert.match(coreSource, /radarAsteroids:\s*\[\]/, 'core entity index should expose radarAsteroids');

const FIELD_SIDE = 60;
const SPACING = 520;
const QUERY_RANGE = 1400;
const QUERY_PAD = 32;
const entities = [];
const asteroids = [];
let id = 1;

for (let ix = 0; ix < FIELD_SIDE; ix++) {
  for (let iz = 0; iz < FIELD_SIDE; iz++) {
    const e = entity(id++, 'asteroid', (ix - FIELD_SIDE / 2) * SPACING, (iz - FIELD_SIDE / 2) * SPACING, 18 + ((ix + iz) % 5));
    entities.push(e);
    asteroids.push(e);
  }
}

for (let i = 0; i < 80; i++) {
  const angle = i * 0.71;
  const dist = 900 + i * 170;
  entities.push(entity(id++, i % 3 === 0 ? 'station' : 'ship', Math.cos(angle) * dist, Math.sin(angle) * dist, i % 3 === 0 ? 70 : 12));
}

const state = { tick: 1, simTime: 0, entities: new Map(entities.map((e) => [e.id, e])), entityList: entities };
const grid = buildStepSpatialQuery(state);
assert.ok(hasStepSpatialQuery(state), 'synthetic field should publish the step grid');
const RADAR_MASK = STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT;

const center = { x: 0, z: 0 };
const expectedAsteroidIds = fullScanAsteroidIds(center.x, center.z, QUERY_RANGE);
const candidateScratch = [];
queryStepCandidates(state, center, QUERY_RANGE + QUERY_PAD, candidateScratch, RADAR_MASK);

const spatialAsteroidIds = candidateScratch
  .filter((e) => e.type === 'asteroid' && within(e, center.x, center.z, QUERY_RANGE))
  .map((e) => e.id)
  .sort((a, b) => a - b);
assert.deepEqual(spatialAsteroidIds, expectedAsteroidIds, 'spatial radar asteroid query must match precise full scan');
assert.ok(candidateScratch.length < entities.length * 0.2, `spatial query should inspect a bounded subset (${candidateScratch.length}/${entities.length})`);

const diagnosticsCheck = [];
queryStepCandidates(state, center, QUERY_RANGE + QUERY_PAD, diagnosticsCheck, RADAR_MASK);
let flushed = null;
flushStepSpatialCounters(state, { recordSpatialQuery(counts) { flushed = { ...counts }; } });
assert.equal(flushed.queries, 2, 'both radar queries should count on the published step grid');
flushStepSpatialCounters(state, { recordSpatialQuery(counts) { flushed = { ...counts }; } });
assert.equal(flushed.queries, 0, 'a drained flush reports zero pending queries');

const sparseBranch = checkSparseLargeRadiusBranch();
const denseAdaptivePath = {
  path: 'step-grid',
  candidates: candidateScratch.length,
  asteroidCount: asteroids.length,
  visitRatio: Number((candidateScratch.length / Math.max(1, asteroids.length)).toFixed(3)),
};
assert.ok(candidateScratch.length < asteroids.length, 'dense radar field answers from a bounded grid subset');

const fullScanMs = measure(() => {
  fullScanAsteroidIds(center.x, center.z, QUERY_RANGE);
}, 160);
const spatialScanMs = measure(() => {
  candidateScratch.length = 0;
  queryStepCandidates(state, center, QUERY_RANGE + QUERY_PAD, candidateScratch, RADAR_MASK);
  let count = 0;
  for (let i = 0; i < candidateScratch.length; i++) {
    const e = candidateScratch[i];
    if (e.type === 'asteroid' && within(e, center.x, center.z, QUERY_RANGE)) count++;
  }
  assert.equal(count, expectedAsteroidIds.length);
}, 160);

const summary = {
  pass: true,
  entities: entities.length,
  asteroids: asteroids.length,
  gridRows: grid.rows.length,
  inRangeAsteroids: expectedAsteroidIds.length,
  spatialCandidates: candidateScratch.length,
  candidateReductionPct: Number((100 - (candidateScratch.length / entities.length) * 100).toFixed(2)),
  sparseLargeRadius: sparseBranch,
  denseAdaptivePath,
  fullScanMs: Number(fullScanMs.toFixed(3)),
  spatialScanMs: Number(spatialScanMs.toFixed(3)),
  qualityFeatureChecks: requiredRadarFeatures.length,
  qualityShortcutChecks: forbiddenQualityShortcuts.length,
};

console.log(JSON.stringify(summary, null, 2));

function entity(id, type, x, z, radius) {
  return {
    id,
    type,
    alive: true,
    collides: true,
    pos: { x, z },
    radius,
  };
}

function fullScanAsteroidIds(x, z, range) {
  return asteroids
    .filter((e) => within(e, x, z, range))
    .map((e) => e.id)
    .sort((a, b) => a - b);
}

function within(e, x, z, range) {
  const dx = e.pos.x - x;
  const dz = e.pos.z - z;
  return dx * dx + dz * dz <= range * range;
}

function measure(fn, iterations) {
  for (let i = 0; i < 10; i++) fn();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  return performance.now() - start;
}

function checkSparseLargeRadiusBranch() {
  const sparseEntities = [];
  const sparseAsteroids = [];
  let sparseId = 100000;
  for (let ix = 0; ix < 24; ix++) {
    for (let iz = 0; iz < 16; iz++) {
      const e = entity(sparseId++, 'asteroid', (ix - 12) * 1200, (iz - 8) * 1200, 16);
      sparseEntities.push(e);
      sparseAsteroids.push(e);
    }
  }
  const sparseState = { tick: 1, simTime: 0, entities: new Map(sparseEntities.map((e) => [e.id, e])), entityList: sparseEntities };
  const sparseGrid = buildStepSpatialQuery(sparseState);
  const range = 6200;
  const cell = stepSpatialCellSize(sparseState);
  const x0 = Math.floor((-range) / cell);
  const x1 = Math.floor((range) / cell);
  const z0 = Math.floor((-range) / cell);
  const z1 = Math.floor((range) / cell);
  const rectangularVisits = (x1 - x0 + 1) * (z1 - z0 + 1);
  assert.ok(rectangularVisits > sparseGrid.rows.length * 3, 'sparse large-radius query should exercise the sparse scan branch');

  const out = [];
  queryStepCandidates(sparseState, { x: 0, z: 0 }, range + QUERY_PAD, out, STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT);
  const expectedIds = sparseAsteroids
    .filter((e) => within(e, 0, 0, range))
    .map((e) => e.id)
    .sort((a, b) => a - b);
  const actualIds = out
    .filter((e) => within(e, 0, 0, range))
    .map((e) => e.id)
    .sort((a, b) => a - b);
  assert.deepEqual(actualIds, expectedIds, 'active-cell scan branch must match precise full scan');
  return {
    entities: sparseEntities.length,
    gridRows: sparseGrid.rows.length,
    rectangularVisits,
    candidates: out.length,
    inRangeAsteroids: expectedIds.length,
  };
}
