#!/usr/bin/env node
// Contract check: the published step grid must keep stable ordering, dedupe, and
// perf counters. Prevents regressions to per-query allocation or stale cover.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildStepSpatialQuery, flushStepSpatialCounters, queryStepCandidates, STEP_MASK,
} from '../src/core/spatialQuery.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SOURCE_PATH = join(ROOT, 'src', 'core', 'spatialQuery.js');
const source = readFileSync(SOURCE_PATH, 'utf8');

function extractMethodBody(name) {
  const pattern = new RegExp(`\\b${name}\\s*\\([^)]*\\)\\s*\\{`);
  const start = source.search(pattern);
  assert.ok(start >= 0, `${name}() should exist in spatialQuery.js`);
  const brace = source.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(brace, i + 1);
    }
  }
  assert.fail(`${name}() body should close`);
}

assert.match(source, /export function buildStepSpatialQuery\b/, 'buildStepSpatialQuery should be exported');
assert.match(source, /export function syncStepSpatialQuery\b/, 'syncStepSpatialQuery should be exported');
assert.match(source, /export function queryStepCandidates\b/, 'queryStepCandidates should be exported');
assert.match(source, /export const STEP_MASK\b/, 'STEP_MASK should be exported');
assert.match(source, /STEP_QUERIES/, 'per-state published grids should be keyed by state');
assert.doesNotMatch(source, new RegExp(`from\\s+['"][^'"]*${'spatial'}Hash\\.js['"]`),
  'the step grid must not build on the retired hash');

const queryBody = extractMethodBody('queryStepCandidates');
assert.doesNotMatch(queryBody, /new\s+(Set|Map)\s*\(/, 'queryStepCandidates() must not allocate a Set/Map per query');

function makeEntity(id, x, z, radius = 8) {
  return { id, type: 'asteroid', alive: true, collides: true, radius, pos: { x, y: 0, z } };
}

const staticRock = makeEntity('static-rock', 0, 0, 48);
const shipA = makeEntity('ship-a', 96, 96, 12);
const shipB = makeEntity('ship-b', 100, 100, 12);
const everyone = [staticRock, shipA, shipB];
const state = { tick: 1, simTime: 0, entities: new Map(everyone.map((e) => [e.id, e])),
  entityList: [...everyone],
  entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1,
    spatialStatics: [staticRock], spatialStaticVersion: 1,
    spatialDynamics: [shipA, shipB], spatialDynamicsVersion: 1 } };
buildStepSpatialQuery(state);

const MASK = STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT;
const out = [];
assert.equal(queryStepCandidates(state, { x: 0, z: 0 }, 64, out, STEP_MASK.ENTITIES), out,
  'radius query should collect into the provided out array');
assert.equal(out.filter((e) => e.id === 'static-rock').length, 1,
  'a multi-cell static entity answers exactly once');

out.length = 0;
queryStepCandidates(state, { x: 96, z: 96 }, 20, out, MASK);
assert.deepEqual(out.map((e) => e.id).sort(), ['ship-a', 'ship-b'],
  'radius query should collect dynamic entities into the provided out array');

let flushed = null;
const perfSink = {
  recordSpatialQuery(counts) { flushed = { ...counts }; },
};
flushStepSpatialCounters(state, perfSink);
assert.equal(flushed.queries, 2, 'flush should forward the pending query count once');
flushStepSpatialCounters(state, perfSink);
assert.equal(flushed.queries, 0, 'flush after drain should report zero pending queries');

function oracleIds(x, z, r) {
  return everyone
    .filter((e) => e.alive && Math.abs(e.pos.x - x) <= r + e.radius && Math.abs(e.pos.z - z) <= r + e.radius)
    .map((e) => e.id)
    .sort();
}

function assertMatchesOracle(requests, message) {
  for (const request of requests) {
    const result = [];
    queryStepCandidates(state, { x: request.x, z: request.z }, request.r, result, MASK);
    assert.deepEqual(result.map((entity) => entity.id).sort(), oracleIds(request.x, request.z, request.r),
      `${message}: grid candidates must match the full-scan oracle`);
  }
}

assertMatchesOracle([
  { x: 0, z: 0, r: 1400 },
  { x: 96, z: 96, r: 1400 },
  { x: -128, z: 64, r: 1400 },
], 'active-bucket scan');

assertMatchesOracle([
  { x: 0, z: 0, r: 8 },
  { x: 96, z: 96, r: 16 },
  { x: 128, z: 128, r: 4 },
], 'rectangular scan');

console.log('Step spatial query contract OK');
