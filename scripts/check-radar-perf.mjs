import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { ensureEntityIndex } from '../src/core/entityIndex.js';
import { createFlightMinimap, resolveMinimapObjective } from '../src/ui/chart/chartMinimap.js';
import { semanticColor } from '../src/ui/accessibility.js';
import { installDom } from '../test/helpers/hud-fake-dom.mjs';
import { performance } from 'node:perf_hooks';
import {
  buildStepSpatialQuery, flushStepSpatialCounters, hasStepSpatialQuery,
  queryStepCandidates, stepSpatialCellSize, STEP_MASK,
} from '../src/core/spatialQuery.js';

// The page uses the retained contact index. The simulation's grid is checked separately below.
function checkFlightScope() {
  const state = createGameState(1);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.playerId = 1;
  const player = makeEntity({ id: 1, type: 'ship', team: 1 });
  const pirate = makeEntity({ id: 2, type: 'ship', team: 3, pos: { x: 0, z: 180 },
    data: { ai: { forcePlayerTarget: true } } });
  const rock = makeEntity({ id: 3, type: 'asteroid', pos: { x: 125, z: 50 }, radius: 16 });
  for (const e of [player, pirate, rock]) {
    state.entities.set(e.id, e);
    state.entityList.push(e);
  }
  const index = ensureEntityIndex(state);
  assert.ok(index.radarContacts.includes(pirate) && index.radarAsteroids.includes(rock),
    'the core index must publish live contacts and rocks');
  const visits = { radarContacts: 0, radarAsteroids: 0 };
  for (const key of Object.keys(visits)) {
    index[key] = new Proxy(index[key], { get(rows, prop) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) visits[key]++;
      return rows[prop];
    } });
  }
  state.nav.waypoint = { label: 'Test Beacon', pos: { x: 450, z: 40 } };
  const fix = resolveMinimapObjective(state);
  assert.equal(fix.waypointPos.x, 450);
  assert.equal(fix.waypointPos.z, 40);
  const dom = installDom();
  const originalInterval = globalThis.setInterval;
  let map;
  try {
    dom.doc.layout = 'flight';
    window.devicePixelRatio = 2;
    Object.freeze(state.settings.video);
    state.settings.accessibility.colorblindMode = 'protanopia';
    const ink = new Set();
    let strokes = 0;
    const make = dom.doc.createElement.bind(dom.doc);
    dom.doc.createElement = (tag) => {
      const el = make(tag);
      if (tag === 'canvas') {
        const ctx = el.getContext('2d');
        ctx.stroke = () => { ink.add(ctx.strokeStyle); strokes++; };
        ctx.fill = () => ink.add(ctx.fillStyle);
        el.getContext = () => ctx;
      }
      return el;
    };
    globalThis.requestAnimationFrame = globalThis.setInterval = () => assert.fail('the HUD schedules scope draws');
    map = createFlightMinimap({ state, bus: createBus() });
    const canvas = map.el.querySelector('.sf-flight-chart');
    const dial = map.el.querySelector('.sf-radar');
    map.draw(true);
    assert.ok(canvas.width > map.getStats().width, 'the scope uses a high-DPI backing store');
    assert.match(canvas.getAttribute('aria-label'), /Objective TEST BEACON/);
    assert.ok(ink.has(semanticColor('hostile', 'protanopia')), 'the hostile mark uses the active accessibility palette');
    assert.equal(map.el.querySelectorAll('.sf-radar-objective-key').length, 1);
    assert.ok(visits.radarContacts > 0 && visits.radarAsteroids > 0, 'a draw must read both retained buckets');
    const first = { ...visits };
    state.simTime += .1;
    map.draw(true);
    assert.equal(visits.radarContacts, first.radarContacts, 'reuse the contact census within 200 ms');
    assert.ok(visits.radarAsteroids > first.radarAsteroids, 'live rocks still update on a cached census');
    state.simTime += .11;
    state.nav.waypoint = null;
    map.draw(true);
    assert.ok(visits.radarContacts > first.radarContacts, 'refresh the census after 200 ms');
    assert.doesNotMatch(canvas.getAttribute('aria-label'), /TEST BEACON/);
    // With every other mark frozen, only a lead belonging to this selection adds a cross.
    state.player.targetId = pirate.id;
    const lead = state.player.aimLead = { valid: true, targetId: pirate.id, dx: 70, dz: 20 };
    map.draw(true);
    strokes = 0;
    map.draw(true);
    const withLead = strokes;
    lead.targetId = rock.id;
    strokes = 0;
    map.draw(true);
    assert.ok(strokes < withLead, 'a stale intercept must lose its lead cross');
    assert.equal(dial.getAttribute('aria-pressed'), 'false');
    dial.click();
    assert.equal(dial.getAttribute('aria-pressed'), 'true', 'the scope changes range in place');
    return { draws: map.getStats().drawCalls, ...visits };
  } finally {
    map?.destroy();
    globalThis.setInterval = originalInterval;
    dom.restore();
  }
}

const flightScope = checkFlightScope();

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
  flightScope,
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
