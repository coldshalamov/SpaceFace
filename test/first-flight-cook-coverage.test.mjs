import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import {
  isEntityAuthoredUpgradeRelevant,
  isEntityRenderRelevant,
} from '../src/render/renderer.js';
import { stageLoadSession } from '../src/core/loadSession.js';

import { hulkExemplarSpecsForShips, wreckPackagedFile, wreckVisualExemplarSpecs } from '../src/render/visualFactory.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { swarmRunEnemyIds } from '../src/render/contentManifest.js';

// PQ-210.02 — the first-flight residency hold parks ordinary mesh streaming for the
// first ~20 sim-seconds of flight, then releases the deferred tail inside presented
// frames. The live-sector cook must therefore cover the same presentation set the
// post-hold reconcile builds, or the burst survives as in-flight mesh builds, program
// links, and buffer uploads.

function makeLoadingState(extra = {}) {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } };
  return {
    mode: 'loading',
    playerId: 1,
    simTime: 0,
    entities: new Map([[1, player]]),
    camera: { zoom: 144 },
    render: {},
    world: { currentSectorId: 'sector_helios_prime' },
    ...extra,
  };
}

test('loading authored-upgrade relevance honours the widened first-flight set', () => {
  const wreck = { id: 42, type: 'wreck', alive: true, pos: { x: 60, z: 0 }, data: {} };
  const runwayWreck = { id: 43, type: 'wreck', alive: true, pos: { x: 800, z: 0 }, data: {} };
  const closed = makeLoadingState();
  assert.equal(isEntityAuthoredUpgradeRelevant(wreck, closed), true);
  assert.equal(isEntityAuthoredUpgradeRelevant(runwayWreck, closed), true,
    'a contact body inside the authored approach runway upgrades during loading, not at flight');
  // Published into liveSectorFirstFlightIds by the widened cook: must request its
  // authored body while the upgrade queue is resumed behind the shell.
  const widened = makeLoadingState({
    render: stageLoadSession({ 'roster.liveSectorFirstFlightIds': new Set([42]) }),
  });
  assert.equal(isEntityAuthoredUpgradeRelevant(wreck, widened), true);
  // A far entity the widening did not publish still must not upgrade during loading.
  const far = { id: 77, type: 'wreck', alive: true, pos: { x: 9000, z: 9000 }, data: {} };
  // Not on the opening table and no widened set published: stays deferred.
  assert.equal(isEntityAuthoredUpgradeRelevant(far, widened), false);
});

test('shell-gated relevance admits published widened ids and nothing else', () => {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } };
  const drone = { id: 5, type: 'drone', alive: true, pos: { x: 30, z: 0 }, data: {} };
  const outsider = { id: 6, type: 'wreck', alive: true, pos: { x: 7000, z: 0 }, data: {} };
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 4,
    entities: new Map([[1, player], [5, drone], [6, outsider]]),
    camera: { zoom: 144 },
    render: stageLoadSession({ 'holds.sectorShellAdmission': true, 'roster.liveSectorFirstFlightIds': new Set([1, 5]) }),
  };
  assert.equal(isEntityRenderRelevant(drone, state), true);
  assert.equal(isEntityRenderRelevant(outsider, state), false);
});

test('the first Swarm room covers the live kill, hulk and fracture admissions', () => {
  const place = JSON.parse(readFileSync(new URL('../assets/cooked/places/helios_core.json', import.meta.url)));
  const ships = swarmRunEnemyIds().map(id => makeEnemySpawnSpec(id, 1, { x: 0, z: 0 }));
  const hulks = hulkExemplarSpecsForShips(ships);
  assert.ok(hulks.some(spec => spec.data.fracturePiece), 'the warm includes torn hulls');
  for (const wreck of [...wreckVisualExemplarSpecs(), ...hulks]) {
    const file = wreckPackagedFile(wreck);
    if (!file) continue; // Static character geometry has no GLB.
    const key = lookupAsset(file)?.key;
    assert.ok(place.packages[key]?.parts.length, file + ' missing from first flight');
  }
});
