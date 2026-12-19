// X47 — restore a working surveyed site with the right machinery.
// Through the real producers (Ceres shipbreak manifest materialization, the
// residency retire/shelve producer, payload capture, and the pure survey
// selector): leave -> return -> restore must reproduce the exact materialized
// IDs and order; retire/claim at a loaded site must hit only this site's own
// instances; each pass collects owners once instead of rescanning per part.
import test from 'node:test';
import assert from 'node:assert/strict';

import { CERES_SHIPBREAK_MANIFEST as manifest } from '../src/data/ceresShipbreak.js';
import { createWorldSiteRecord, planWorldSiteMaterialization } from '../src/systems/worldSiteKernel.js';
import {
  syncWorldSiteMaterialization, removeWorldSiteMaterialization,
  reconcileWorldSiteResidency, captureWorldSitePayloadState,
  liveWorldSiteEntities, siteApproachRadius,
} from '../src/systems/worldSiteRuntime.js';
import { insertFarActor } from '../src/world/farActorTable.js';
import { SURVEY_LIMITS, selectSurveyTarget, validateSurveyTarget } from '../src/systems/siteSurvey.js';
import { DRILL_CONST, tileIndex } from '../src/systems/drill.js';

const { COLS, ROWS } = DRILL_CONST;

class CountingMap extends Map {
  constructor() { super(); this.valuesCalls = 0; }
  values() { this.valuesCalls += 1; return super.values(); }
}

function makeHarness({ counting = false, coveredIndex = false } = {}) {
  const entities = counting ? new CountingMap() : new Map();
  const state = {
    entities, entityList: [], simTime: 0, tick: 0, mode: 'flight', playerId: 1,
    world: { currentSectorId: manifest.sectorId },
    sites: { worldById: {}, worldOrder: [] },
  };
  const bucket = [];
  if (coveredIndex) {
    state.entityIndex = {
      __spacefaceEntityIndexV1: true, ready: true, version: 1,
      byWorldRecordId: new Map(), _indexedIds: new Set(),
      byWorldSiteId: new Map([[manifest.id, bucket]]),
    };
  }
  let nextId = 1000;
  const register = (ent) => {
    if (!coveredIndex) return;
    state.entityIndex._indexedIds.add(ent.id);
    if (ent.data?.worldRecordId) state.entityIndex.byWorldRecordId.set(ent.data.worldRecordId, ent);
    if (ent.data?.worldSiteId === manifest.id) bucket.push(ent);
  };
  const helpers = {
    spawnEntity(spec) {
      const ent = { alive: true, flags: {}, ...spec, id: nextId++ };
      entities.set(ent.id, ent);
      state.entityList.push(ent);
      register(ent);
      return ent;
    },
    removeEntity(id) { const ent = entities.get(id); if (ent) ent.alive = false; },
  };
  const player = {
    id: 1, type: 'ship', alive: true, flags: {}, data: {},
    pos: { x: manifest.placement.pos.x, z: manifest.placement.pos.z }, vel: { x: 0, z: 0 },
  };
  entities.set(1, player);
  state.entityList.push(player);
  if (coveredIndex) state.entityIndex._indexedIds.add(1);
  return { state, helpers, player, entities };
}

function releasedRecord() {
  const record = createWorldSiteRecord(manifest);
  for (const p of manifest.payloads) {
    record.payloads[p.id].status = 'released';
    record.payloads[p.id].motion = { pos: { x: 700, z: -900 }, vel: { x: 2, z: 1 }, rot: 1.1, angVel: 0.2 };
    record.components[p.structural.supportComponentId].status = 'released';
  }
  return record;
}

function sync(h, record) {
  return syncWorldSiteMaterialization({ state: h.state, helpers: h.helpers, manifest, record });
}

function recordIds(entities) {
  return entities.map((entity) => entity.data.worldRecordId);
}

test('leave via remove + restore: exact materialized IDs and order on the second pass', () => {
  const h = makeHarness();
  const record = releasedRecord();
  const manifestJson = JSON.stringify(manifest);
  const plan = planWorldSiteMaterialization(manifest, record);

  const first = sync(h, record);
  const firstIds = recordIds(first.entities);
  assert.deepEqual([...firstIds].sort(), plan.entities.map((entry) => entry.worldRecordId).sort());
  const firstByRecord = new Map(first.entities.map((e) => [e.data.worldRecordId, e.id]));
  const planOrderIds = plan.entities.map((entry) => firstByRecord.get(entry.worldRecordId));
  assert.deepEqual(planOrderIds, [...planOrderIds].sort((a, b) => a - b),
    'fresh pass spawns in plan order, so runtime ids ascend along the plan');

  removeWorldSiteMaterialization({ state: h.state, helpers: h.helpers, siteId: manifest.id });
  assert.equal(liveWorldSiteEntities(h.state, manifest.id).length, 0, 'leave retires every live body');

  const second = sync(h, record);
  assert.deepEqual(recordIds(second.entities), firstIds,
    'second pass reproduces the exact IDs in the exact order (sort winners preserved)');
  assert.equal(JSON.stringify(manifest), manifestJson, 'manifest preserved exactly');
});

test('residency leave shelves static machinery; return restores exact IDs and order', () => {
  const h = makeHarness();
  const record = releasedRecord();
  h.state.sites.worldById[manifest.id] = record;
  const plan = planWorldSiteMaterialization(manifest, record);

  const first = sync(h, record);
  const firstIds = recordIds(first.entities);
  const firstByRecord = new Map(first.entities.map((e) => [e.data.worldRecordId, e.id]));
  const rootRecordId = `${manifest.worldObjectId}/root`;

  const approach = siteApproachRadius(manifest);
  h.player.pos = { x: manifest.placement.pos.x + approach + 100000, z: manifest.placement.pos.z };
  const retired = reconcileWorldSiteResidency(h.state, h.helpers);
  assert.ok(retired > 0, 'leave retires the distant machinery');
  const staticIds = [...plan.components, ...plan.collisionProxies].map((e) => e.worldRecordId);
  const structuralIds = plan.payloads.filter((e) => e.structural).map((e) => e.worldRecordId);
  const liveAfterLeave = new Set(recordIds(liveWorldSiteEntities(h.state, manifest.id)));
  for (const id of [...staticIds, ...structuralIds]) {
    assert.equal(liveAfterLeave.has(id), false, `${id} is not live while the pilot is away`);
  }
  const shelved = (h.state.world.farActors?.rows || [])
    .filter((row) => row.data?.worldSiteId === manifest.id);
  assert.equal(shelved.length, staticIds.length,
    'static anatomy shelves far rows; structural sections leave no row (reauthored on return)');

  h.player.pos = { x: manifest.placement.pos.x, z: manifest.placement.pos.z };
  reconcileWorldSiteResidency(h.state, h.helpers);
  const restored = liveWorldSiteEntities(h.state, manifest.id);
  assert.deepEqual(recordIds(restored), firstIds,
    'return restores the exact materialized IDs in the exact order');
  assert.equal(restored.find((e) => e.data.worldRecordId === rootRecordId).id,
    firstByRecord.get(rootRecordId), 'the never-retired root keeps its instance across leave/return');
  const shelvedAfterReturn = (h.state.world.farActors?.rows || [])
    .filter((row) => row.data?.worldSiteId === manifest.id);
  assert.equal(shelvedAfterReturn.length, 0, 'return discards the shelved static rows');
});

function shelvedComponent(h, record, twinStale) {
  const plan = planWorldSiteMaterialization(manifest, record);
  const componentId = plan.components[0].worldRecordId;
  const orig = liveWorldSiteEntities(h.state, manifest.id)
    .find((e) => e.data.worldRecordId === componentId);
  assert.ok(orig, 'component materialized before shelving');
  insertFarActor(h.state, orig, 0, h.helpers);
  h.helpers.removeEntity(orig.id);
  const twin = h.helpers.spawnEntity({
    type: 'wreck', pos: { ...orig.pos }, vel: { x: 0, z: 0 }, rot: orig.rot || 0,
    radius: orig.radius, mass: orig.mass, hull: orig.hull, hullMax: orig.hullMax,
    collides: orig.collides, physicsBody: orig.physicsBody,
    data: { ...orig.data },
  });
  if (twinStale) { twin.data.siteStage = 'stale-stage'; twin.data.name = 'stale-name'; }
  const other = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: orig.pos.x + 50, z: orig.pos.z },
    data: { worldSiteId: 'other_site', worldRecordId: componentId, persistenceOwner: 'asteroidSites' },
  });
  return { componentId, orig, twin, other, label: plan.components[0].label };
}

test('loaded site: sync claims the live winner, retires only this site duplicates', () => {
  const h = makeHarness();
  const record = releasedRecord();
  sync(h, record);
  const { componentId, orig, twin, other, label } = shelvedComponent(h, record, true);
  const ghost = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: manifest.placement.pos.x, z: manifest.placement.pos.z },
    data: { worldSiteId: manifest.id, worldRecordId: `${manifest.worldObjectId}/component/ghost` },
  });

  sync(h, record);

  assert.equal(twin.alive, true, 'live twin is the claimed instance inside approach');
  assert.equal(twin.data.siteStage, record.stageId, 'keeper update stamps the live winner');
  assert.equal(twin.data.name, label, 'keeper update rewrites the stale live twin');
  const rows = h.state.world.farActors?.rows || [];
  assert.equal(rows.some((row) => row.id === orig.id), false,
    'the shelved row shadowing the live winner is discarded');
  assert.equal(ghost.alive, false, 'absent-owner live machinery is retired');
  assert.equal(other.alive, true, 'another site instance is never retired by this sync');
  const live = liveWorldSiteEntities(h.state, manifest.id)
    .filter((e) => e.data.worldRecordId === componentId);
  assert.equal(live.length, 1, 'exactly one live instance per part after the pass');
});

test('outside site: shelved row wins, live twins retire, absent rows preserved', () => {
  const h = makeHarness();
  const record = releasedRecord();
  sync(h, record);
  const { componentId, orig, twin, other } = shelvedComponent(h, record, true);
  const ghostLive = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: manifest.placement.pos.x, z: manifest.placement.pos.z },
    data: { worldSiteId: manifest.id, worldRecordId: `${manifest.worldObjectId}/component/ghost` },
  });
  insertFarActor(h.state, ghostLive, 0, h.helpers);
  h.helpers.removeEntity(ghostLive.id);

  const approach = siteApproachRadius(manifest);
  h.player.pos = { x: manifest.placement.pos.x + approach + 5000, z: manifest.placement.pos.z };
  sync(h, record);

  assert.equal(twin.alive, false, 'outside approach the live twin retires to the shelved row');
  const rows = h.state.world.farActors?.rows || [];
  assert.equal(rows.some((row) => row.id === orig.id), true, 'the rightful shelved row survives');
  assert.equal(rows.some((row) => row.id === ghostLive.id), true,
    'absent-owner far rows are preserved while outside');
  assert.equal(other.alive, true, 'another site instance is never retired by this sync');
  const live = liveWorldSiteEntities(h.state, manifest.id)
    .filter((e) => e.data.worldRecordId === componentId);
  assert.equal(live.length, 0, 'no live twin stands beside the shelved row');
});

test('steady sync scans the site owner once per collected pass (search-count pin)', () => {
  const h = makeHarness({ counting: true });
  const record = createWorldSiteRecord(manifest);
  sync(h, record);
  const structural = planWorldSiteMaterialization(manifest, record).entities
    .filter((e) => e.structural).length;
  h.entities.valuesCalls = 0;
  const again = sync(h, record);
  assert.equal(again.spawned, 0, 'steady pass spawns nothing');
  // Trace: existing groups 1 + root admission 1 + structural keeper admissions
  // (structural count) + return admission 1 + live return list 1. A second
  // presence collection would add one more owner scan.
  assert.equal(h.entities.valuesCalls, 4 + structural);
});

test('restore sync reads absent structural admission from collected groups (search-count pin)', () => {
  const h = makeHarness({ counting: true, coveredIndex: true });
  const record = createWorldSiteRecord(manifest);
  sync(h, record);
  removeWorldSiteMaterialization({ state: h.state, helpers: h.helpers, siteId: manifest.id });
  h.entities.valuesCalls = 0;
  const restored = sync(h, record);
  assert.ok(restored.entities.length > 0, 'restore materializes the site');
  // Only the root admission lookup scans; absent structural parts resolve from
  // this pass groups under the covered index instead of rescanning per part.
  assert.equal(h.entities.valuesCalls, 1);
});

test('payload capture collects carriers once, not per payload (search-count pin)', () => {
  const h = makeHarness({ counting: true });
  const record = releasedRecord();
  sync(h, record);
  h.entities.valuesCalls = 0;
  captureWorldSitePayloadState({ state: h.state, manifest, record, tick: 10, force: true });
  assert.ok(h.entities.valuesCalls <= 3,
    `expected at most 3 owner scans, got ${h.entities.valuesCalls}`);
});

test('materialization plan collects proxies once per pass (search-count pin)', () => {
  const record = createWorldSiteRecord(manifest);
  let findGets = 0;
  const countingProxies = new Proxy(manifest.proxies, {
    get(target, prop, receiver) {
      if (prop === 'find') findGets += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  const wrapped = { ...manifest, proxies: countingProxies };
  const plan = planWorldSiteMaterialization(wrapped, record);
  assert.equal(findGets, 0, 'plan never rescans manifest.proxies per part');
  assert.deepEqual(
    plan.entities.map((e) => e.worldRecordId),
    planWorldSiteMaterialization(manifest, record).entities.map((e) => e.worldRecordId),
    'collected identifiers reproduce the canonical plan exactly');
});

// ------------------------------------------------------------------ survey

const DIRT = () => ({ type: 'dirt', hp: 4, maxHp: 4, ore: null, hazard: false, tierReq: 1, hardness: 0.7 });
const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });
const VEIN = (ore) => ({ type: 'vein', hp: 5, maxHp: 5, ore, yieldU: 2, hazard: false, tierReq: 1, hardness: 1 });

function dirtField() {
  const field = [];
  for (let c = 0; c < COLS; c++) {
    field[c] = [];
    for (let r = 0; r < ROWS; r++) field[c][r] = DIRT();
  }
  return field;
}

test('survey round-trip: selector winner validates in the canonical band', () => {
  const field = dirtField();
  const target = selectSurveyTarget(field, COLS, ROWS, SURVEY_LIMITS);
  assert.equal(target.material, 'matrix', 'featureless field falls back to the matrix sea');
  assert.ok(target.cells.every((idx) => Math.floor(idx / COLS) >= SURVEY_LIMITS.minRow),
    'recorded formation stays inside the selector band');
  assert.equal(validateSurveyTarget({ material: target.material, cells: target.cells }, field, COLS, ROWS),
    true, 'the selector winner validates against the same field (no stale reroll loop)');

  const drilled = dirtField();
  const victim = target.cells[target.cells.length - 1];
  drilled[victim % COLS][Math.floor(victim / COLS)] = EMPTY();
  assert.equal(validateSurveyTarget({ material: target.material, cells: target.cells }, drilled, COLS, ROWS),
    false, 'drilling the formation still reads stale');

  const veinField = dirtField();
  for (const [c, r] of [[10, 20], [11, 20], [10, 21]]) veinField[c][r] = VEIN('cmdty_ore_iron');
  const vein = selectSurveyTarget(veinField, COLS, ROWS, SURVEY_LIMITS);
  assert.equal(vein.material, 'vein:cmdty_ore_iron', 'canonical sort winner preserved');
  assert.equal(vein.cells[0], tileIndex(10, 20));
  assert.equal(validateSurveyTarget({ material: vein.material, cells: vein.cells }, veinField, COLS, ROWS), true);
  assert.equal(validateSurveyTarget({ material: vein.material, cells: vein.cells.slice(0, 2) }, veinField, COLS, ROWS),
    false, 'a subset is not the canonical component');
});
