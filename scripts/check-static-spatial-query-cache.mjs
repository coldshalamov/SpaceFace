#!/usr/bin/env node
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import {
  buildStepSpatialQuery, flushStepSpatialCounters, queryStepCandidates,
  syncStepSpatialQuery, STEP_MASK,
} from '../src/core/spatialQuery.js';

const BATCHES = 120;
const SENSOR_RANGE = 1600;
const QUERY_MASK = STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT;

function entity(id, x, z, radius, type) {
  return { id, alive: true, collides: true, radius, type, pos: { x, y: 0, z } };
}

function fixture() {
  const statics = [];
  let id = 1;
  for (let x = -560; x <= 560; x += 80) {
    for (let z = -560; z <= 560; z += 80) statics.push(entity(id++, x, z, 24, 'asteroid'));
  }
  const dynamics = [];
  for (let i = 0; i < 12; i++) {
    dynamics.push(entity(id++, (i % 4) * 12, Math.floor(i / 4) * 12, 10, 'ship'));
  }
  return { statics, dynamics };
}

function stateFor(statics, dynamics) {
  const state = { tick: 1, simTime: 0, entities: new Map(), entityList: [...statics, ...dynamics],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1,
      spatialStatics: [...statics], spatialStaticVersion: 1,
      spatialDynamics: [...dynamics], spatialDynamicsVersion: 1 } };
  for (const e of state.entityList) state.entities.set(e.id, e);
  return state;
}

function flushCounts(state) {
  let counts = null;
  flushStepSpatialCounters(state, { recordSpatialQuery(c) { counts = { ...c }; } });
  return counts;
}

function sensorPass(state, dynamics) {
  return dynamics.map((ship) => {
    const out = [];
    queryStepCandidates(state, ship.pos, SENSOR_RANGE, out, QUERY_MASK);
    return out;
  });
}

function run() {
  const { statics, dynamics } = fixture();
  const state = stateFor(statics, dynamics);
  buildStepSpatialQuery(state);
  let firstResults = null;
  const started = performance.now();
  for (let batch = 0; batch < BATCHES; batch++) {
    const outs = sensorPass(state, dynamics);
    if (batch === 0) firstResults = outs.map((out) => out.map((item) => item.id));
  }
  const elapsedMs = performance.now() - started;
  return { state, statics, dynamics, firstResults, elapsedMs, counts: flushCounts(state) };
}

const first = run();
const second = run();

assert.deepEqual(second.firstResults, first.firstResults,
  'repeated published builds must preserve exact candidate ids and ordering for every sensor');
assert.equal(first.counts.builds, 1, 'one published build serves every formation batch');
assert.equal(first.counts.coverRebuilds, 1, 'resident cover is binned once and reused across batches');
assert.equal(first.counts.candidates, BATCHES * first.dynamics.length * (first.statics.length + first.dynamics.length),
  'every in-range body answers exactly once per sensor per batch');

// Caller-owned outputs: one sensor consumer cannot corrupt another's list.
{
  const outs = sensorPass(first.state, first.dynamics);
  assert.equal(new Set(outs).size, outs.length, 'each sensor query returns its own candidate array');
  const before = outs[1].length;
  outs[0].pop();
  assert.equal(outs[1].length, before, 'mutating one result leaves the others intact');
}

// A formation spread across different cells still answers exact per-sensor sets.
{
  const { statics, dynamics } = fixture();
  for (let i = 0; i < dynamics.length; i++) {
    dynamics[i].pos.x = (i % 4) * 140;
    dynamics[i].pos.z = Math.floor(i / 4) * 140;
  }
  const state = stateFor(statics, dynamics);
  buildStepSpatialQuery(state);
  const outs = sensorPass(state, dynamics);
  const everyone = [...statics, ...dynamics];
  for (let i = 0; i < dynamics.length; i++) {
    const ship = dynamics[i];
    const expected = everyone
      .filter((item) => Math.abs(item.pos.x - ship.pos.x) <= SENSOR_RANGE + item.radius
        && Math.abs(item.pos.z - ship.pos.z) <= SENSOR_RANGE + item.radius)
      .map((item) => item.id)
      .sort((a, b) => a - b);
    assert.deepEqual(outs[i].map((item) => item.id).sort((a, b) => a - b), expected,
      `spread sensor ${ship.id} candidate set must match the full-scan oracle`);
  }
}

// Dynamic membership is always live even when the cover roster is unchanged.
{
  const moving = first.dynamics[0];
  const oldX = moving.pos.x;
  moving.pos.x = 4000;
  syncStepSpatialQuery(first.state);
  const nearOrigin = [];
  queryStepCandidates(first.state, { x: 0, z: 0 }, 200, nearOrigin, QUERY_MASK);
  assert.equal(nearOrigin.includes(moving), false, 'dynamic entity leaving the footprint must not survive the refit');
  const nearNew = [];
  queryStepCandidates(first.state, { x: 4000, z: 0 }, 200, nearNew, QUERY_MASK);
  assert.equal(nearNew.includes(moving), true, 'the moved entity answers at its new pose');
  moving.pos.x = oldX;
  syncStepSpatialQuery(first.state);
}

// A static-version change invalidates cached cover and cannot leak stale entities.
{
  const stale = first.statics[0];
  const replacement = entity('replacement-static', 0, 0, 16, 'asteroid');
  for (const s of first.statics) s.alive = false;
  first.state.entities.set(replacement.id, replacement);
  first.state.entityList = [...first.dynamics, replacement];
  first.state.entityIndex.spatialStatics = [replacement];
  first.state.entityIndex.spatialStaticVersion++;
  first.state.tick++;
  buildStepSpatialQuery(first.state);
  const out = [];
  queryStepCandidates(first.state, { x: 0, z: 0 }, 100, out, QUERY_MASK);
  assert.equal(out.includes(stale), false, 'stale static collider must not remain reachable');
  assert.equal(out.includes(replacement), true, 'replacement static collider must be reachable');
}

console.log(JSON.stringify({
  ok: true,
  fixture: { staticEntities: first.statics.length, dynamicEntities: first.dynamics.length, batches: BATCHES },
  builds: first.counts.builds,
  coverRebuilds: first.counts.coverRebuilds,
  candidates: first.counts.candidates,
  candidatesPerBatch: first.counts.candidates / BATCHES,
  elapsedMs: Number(first.elapsedMs.toFixed(3)),
  outputParity: true,
  dynamicInvalidation: true,
  staticVersionInvalidation: true,
}, null, 2));
