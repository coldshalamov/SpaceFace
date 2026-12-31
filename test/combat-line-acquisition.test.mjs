import assert from 'node:assert/strict';
import test from 'node:test';
import { createCombatLineAcquisitionView, createCombatLineAcquisitionWriter } from '../src/runtime/combatLineFrames.js';
import { createBus } from '../src/core/eventBus.js';
import { bindLightGrab } from '../src/core/battle/lightGrab.js';
import { buildAcquisitionSnapshot, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';

const candidate = (targetId, occupantGeneration, targetLabel) => ({
  targetId, occupantGeneration, targetType: 'asteroid', targetLabel,
  context: 'precision-pick', hostileContext: false, intentLabel: 'PICK',
  confidence: 0.82, score: 0.9, rating: 'clear', status: 'ready', reason: null,
  reasons: { context: 'pick', range: 0.9 },
});

const published = () => ({
  schemaVersion: 1, id: 'massline-acquisition:17', publishedTick: 81, publishedAt: 1.35, validUntil: 1.63,
  selected: candidate(45, 806, 'Éclat — Anchor'),
  alternatives: [candidate(47, 810, 'Silicate')],
  intent: { turn: 0.25, moveX: 0, moveZ: -0.7, source: 'cursor', hostileContext: false },
  reason: null,
});

function fixture() {
  const state = {
    playerId: 2, tick: 81, simTime: 1.35,
    entities: new Map([[2, { id: 2, occupantGeneration: 500 }], [45, { id: 45, occupantGeneration: 806 }]]),
    masslineAcquisition: published(),
  };
  const fill = createCombatLineAcquisitionWriter();
  let custom = null;
  const table = createCombatTable({ acquisition: (world, columns) => (custom ?? fill)(world, columns) });
  const publish = (override) => {
    custom = override ?? null;
    return table.publish(state, { admissionGeneration: 9, simTime: state.simTime, monotonicMs: 1 }).combat;
  };
  return { state, publish };
}

test('same-slot preview preserves the exact authentic receipt and expires in simulation time', () => {
  const { state, publish } = fixture();
  const view = createCombatLineAcquisitionView();
  const first = publish();
  const mark = view.apply(first, 9);
  assert.deepEqual(mark, {
    ...state.masslineAcquisition, sourceId: 2, sourceGeneration: 500, worldEpoch: 1, admissionGeneration: 9,
  });

  state.tick++;
  state.simTime += 1 / 60;
  const second = publish();
  assert.equal(second.acquisitionRevision, first.acquisitionRevision);
  assert.equal(view.apply(second, 9), mark);

  state.masslineAcquisition = { ...state.masslineAcquisition,
    selected: { ...state.masslineAcquisition.selected, status: 'blocked', reason: 'blocked' }, reason: 'blocked' };
  state.tick++;
  const blocked = view.apply(publish(), 9);
  assert.equal(blocked.selected.status, 'blocked');
  assert.equal(blocked.publishedTick, 81);
  assert.equal(blocked.selected.occupantGeneration, 806);
  assert.equal(view.apply(second, 9), blocked, 'a delayed ready mark cannot replace a newer blocked mark');
  state.tick += 30;
  state.simTime = 2;
  const expired = publish();
  assert.equal(expired.rowCount, 2);
  assert.equal(view.apply(expired, 9), null);
  assert.equal(view.apply(second, 10), null, 'prior admission cannot rearm acquisition');
});

test('a Swarm row crosses the worker as a selected life or an alternative, including generation zero', () => {
  const { state, publish } = fixture();
  const view = createCombatLineAcquisitionView();
  let ship = { id: 'light:0:0', type: 'ship', alive: true, occupantGeneration: 0 };
  bindLightGrab(state, { record: id => id === ship?.id ? ship : null });
  const wasp = { ...candidate(ship.id, 0, 'Wasp'), targetType: 'ship', pointerPick: true };
  const rock = published().selected;
  state.masslineAcquisition = { ...published(), selected: wasp, alternatives: [rock] };
  assert.deepEqual(view.apply(publish(), 9)?.selected, wasp);
  ship = { ...ship, id: 'light:0:1', occupantGeneration: 1 };
  assert.equal(view.apply(publish(), 9), null, 'a new occupant retires the old mark');
  const live = { ...wasp, targetId: ship.id, occupantGeneration: 1 };
  state.masslineAcquisition = { ...published(), alternatives: [live] };
  assert.deepEqual(view.apply(publish(), 9)?.selected, rock, 'a nearby Wasp does not hide a rock');
  state.masslineAcquisition = { ...published(), selected: live };
  assert.deepEqual(view.apply(publish(), 9)?.selected, live);
  ship = null;
  assert.equal(view.apply(publish(), 9), null, 'no telepathic marks on a retired row');
  for (const bad of [
    { targetId: 'light:0:2' }, { targetId: 'light:-1:1' }, { targetId: 'light:0:1:2' },
    { targetId: 'light:0:16777216', occupantGeneration: 16777216 },
    { targetId: 45, occupantGeneration: 0 },
  ]) {
    state.masslineAcquisition = { ...published(), alternatives: [{ ...live, ...bad }] };
    assert.equal(view.apply(publish(), 9), null, JSON.stringify(bad));
  }
});

test('unusable preview receipts clear independently of successful actor publication', () => {
  const { state, publish } = fixture();
  const view = createCombatLineAcquisitionView();
  const first = publish();
  assert.ok(view.apply(first, 9));

  state.tick++;
  state.entities.set(45, { id: 45, occupantGeneration: 809 });
  assert.equal(view.apply(publish(), 9), null, 'no old mark over a recycled target');
  state.entities.set(45, { id: 45, occupantGeneration: 806 });
  state.entities.set(2, { id: 2, occupantGeneration: 501 });
  assert.equal(view.apply(publish(), 9), null, 'same receipt cannot move to a new player life');

  state.masslineAcquisition = { ...published(), selected: null, alternatives: [], intent: null, reason: 'no-target' };
  const noMark = view.apply(publish(), 9);
  assert.equal(noMark.selected, null);
  assert.equal(noMark.reason, 'no-target');

  state.masslineAcquisition = { ...published(), selected: { ...published().selected, targetLabel: '𐍈'.repeat(5000) } };
  assert.equal(view.apply(publish(), 9), null);
  state.masslineAcquisition = { ...published(), get selected() { throw new Error('bad preview'); } };
  const withoutPreview = publish();
  assert.equal(withoutPreview.rowCount, 2);
  assert.equal(withoutPreview.sequence, 6);
  assert.equal(view.apply(withoutPreview, 9), null);
  const malformed = publish((world, { acquisition }) => {
    acquisition[0] = 255;
    return { acquisitionRevision: 900, acquisitionLength: 1, acquisitionSourceGeneration: 501 };
  });
  assert.equal(malformed.rowCount, 2);
  assert.equal(view.apply(malformed, 9), null);
});

// GP09 — buildAcquisitionSnapshot merges the ordinary candidate list with asteroid-field
// hits and the named supplements (selected payload, focus, object lock, route) in one
// pass. These cases drive that live producer (and the refresh/attach consumers built on
// it) over real entity lists and a real asteroid field, so selected identity, denial,
// ordered alternatives and attachment are pinned against the production gather.

const ACQ_DEF = { id: 'tether_standard', maxLength: 390 };
const ACQ_INTENT = { turn: 0, moveX: 0, moveZ: 1, dir: { x: 1, z: 0 }, reversed: false };

function acqPlayer() {
  return {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 200, data: { combat: {}, weapons: [] },
  };
}

function acqRock(id, x, z, options = {}) {
  return {
    id, type: 'asteroid', alive: true, team: 0,
    pos: { x, z }, vel: { x: 0, z: 0 },
    radius: options.radius ?? 10, mass: options.mass ?? 500,
    data: options.data || {},
  };
}

function acqHarness({ ordinary = [], field = [], obstructedIds = null, playerState = {} } = {}) {
  const player = acqPlayer();
  const state = {
    mode: 'flight', tick: 120, simTime: 2, playerId: player.id,
    player: {
      targetId: null, targetKind: undefined,
      tether: { active: false, targetId: null },
      flybyFocus: { active: false, targetId: null },
      ...playerState,
    },
    entities: new Map([[player.id, player]]),
    entityList: [player],
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    input: {
      turnIntent: 0, moveX: 0, moveZ: 1,
      aimWorld: { x: 390, z: 0 }, aimAngle: 0,
      pointerScreen: { active: false, x: 0, y: 0 },
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0, massline: null },
    },
    world: {},
    nextEntityId: 10000, freeIds: [],
  };
  // Field rocks claim their ids before any ordinary entity registers the same id, so a
  // field row and an ordinary entity can carry one id as two different objects.
  const fieldRocks = field.map((spec) => insertAsteroidFieldRock(state, spec));
  for (const entity of ordinary) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
  }
  const kernel = {
    attachments: {
      listForEntity: () => [], get: () => null,
      create: () => ({ ok: true, attachment: null }), cut: () => ({ ok: true }),
    },
    catalog: { attachments: new Map([[ACQ_DEF.id, ACQ_DEF]]) },
  };
  const system = Object.assign({}, tetherGameplay);
  system.init({
    state, bus: createBus(),
    helpers: {
      isMasslineObstructed: obstructedIds
        ? ({ target }) => obstructedIds.has(target && target.id) : () => false,
    },
    registry: { get: (name) => (name === 'actions' || name === 'combat' ? { kernel } : null) },
  });
  return { state, system, player, fieldRocks };
}

test('GP09 dense field overlapping the ordinary list keeps the first object per strict id and appends field-only rocks once', () => {
  const firstTen = acqRock(10, 120, 40);
  const rockEleven = acqRock(11, 180, -30);
  const rockTwelve = acqRock(12, 90, 120);
  const lockRock = acqRock(13, 150, 90);
  const { state, system, player, fieldRocks } = acqHarness({
    ordinary: [firstTen, rockEleven, rockTwelve, lockRock],
    playerState: { targetId: 13, targetKind: 'object' },
    field: [
      { id: 10, pos: { x: 300, z: 200 } },
      { id: 11, pos: { x: 320, z: -100 } },
      { id: 20, pos: { x: 200, z: 60 } },
      { id: 21, pos: { x: 240, z: -80 } },
      { id: 13, pos: { x: 260, z: 140 } },
    ],
  });
  const snapshot = buildAcquisitionSnapshot(system, player, ACQ_DEF, state, ACQ_INTENT);
  assert.equal(snapshot.byId.get(10), firstTen, 'same id, different object: the ordinary first object stands');
  assert.equal(snapshot.byId.get(11), rockEleven);
  assert.equal(snapshot.byId.get(13), lockRock, 'the object lock supplement does not duplicate or replace the ordinary body');
  assert.equal(snapshot.byId.get(20), fieldRocks[2], 'a field-only rock joins the gather as its own object');
  assert.equal(snapshot.byId.get(21), fieldRocks[3]);
  const rankedIds = snapshot.ranked.map((record) => record.id);
  assert.equal(new Set(rankedIds).size, rankedIds.length, 'no id is ranked twice');
  for (const id of [10, 13, 20]) assert.ok(rankedIds.includes(id), `ranked set carries ${id}`);

  const receipt = system._refreshAcquisitionPreview(player, ACQ_DEF, state, 2, true);
  assert.equal(receipt.selected.targetId, 13, 'the Shift-Tab object lock leases the press');
  assert.deepEqual(receipt.alternatives.map((entry) => entry.targetId),
    rankedIds.filter((id) => id !== 13).slice(0, 3),
    'alternatives are the ranked records after the selected one, in order, capped at three');
  const acquired = system._acquireTarget(player, ACQ_DEF, state);
  assert.equal(acquired.entity, lockRock, 'attachment takes the locked object itself');
});

test('GP09 selected lock plus pointer: the painted body wins the press while the object lock stays selected', () => {
  const lockRock = acqRock(30, 90, 0);
  const painted = acqRock(31, 140, 90);
  const near = acqRock(32, 200, -40);
  const { state, system, player } = acqHarness({
    ordinary: [lockRock, painted, near],
    playerState: { targetId: 30, targetKind: 'object' },
    field: [{ id: 31, pos: { x: 300, z: 300 } }],
  });
  const capturedAim = { active: true, x: 140, z: 90 };
  const snapshot = buildAcquisitionSnapshot(system, player, ACQ_DEF, state, ACQ_INTENT, null, capturedAim);
  assert.equal(snapshot.pointerPick, true);
  assert.equal(snapshot.ranked[0].id, 31);
  assert.equal(snapshot.byId.get(31), painted, 'the pointer gather keeps the first object for the painted id');

  const receipt = system._refreshAcquisitionPreview(player, ACQ_DEF, state, 2, true, false, null, capturedAim);
  assert.equal(receipt.selected.targetId, 31);
  assert.equal(receipt.selected.pointerPick, true);
  assert.deepEqual(receipt.alternatives, []);
  assert.equal(state.player.targetId, 30, 'publishing the pointer pick does not move the object lock');
  const consumed = system._consumeAcquisitionReceipt(player, ACQ_DEF, state, 2, null, receipt);
  assert.equal(consumed.entity, painted, 'the press attaches to the painted body, not the lock');
});

test('GP09 denied-only gather ranks the denied bodies and retains the blocked receipt', () => {
  const { state, system, player } = acqHarness({
    ordinary: [acqRock(40, 120, 30), acqRock(41, 170, -50)],
    field: [{ id: 42, pos: { x: 220, z: 80 } }],
    obstructedIds: new Set([40, 41, 42]),
  });
  const snapshot = buildAcquisitionSnapshot(system, player, ACQ_DEF, state, ACQ_INTENT);
  const rankedIds = snapshot.ranked.map((record) => record.id);
  assert.ok(rankedIds.length >= 1, 'denied bodies still rank so the receipt can explain the refusal');
  assert.ok(snapshot.ranked.every((record) => record.score <= 0));
  assert.ok(rankedIds.every((id) => [40, 41, 42].includes(id)));

  const receipt = system._refreshAcquisitionPreview(player, ACQ_DEF, state, 2, true);
  assert.equal(receipt.selected.reason, 'blocked');
  assert.equal(receipt.selected.status, 'blocked');
  assert.ok(rankedIds.includes(receipt.selected.targetId));
  assert.deepEqual(receipt.alternatives.map((entry) => entry.targetId),
    rankedIds.filter((id) => id !== receipt.selected.targetId).slice(0, 3));
  assert.equal(system._acquireTarget(player, ACQ_DEF, state), null, 'a denied-only press attaches to nothing');
  assert.equal(system._lastLatchDenial.reason, 'blocked');
  assert.equal(system._lastLatchDenial.targetId, receipt.selected.targetId,
    'the latch denial names the same body the receipt explained');
});

test('GP09 next pass after id recycling: the heir occupant wins and no gathered id survives its gather', () => {
  const ordinary = acqRock(60, 140, 10);
  const { state, system, player, fieldRocks } = acqHarness({
    ordinary: [ordinary],
    field: [{ id: 61, pos: { x: 200, z: 50 } }],
  });
  const first = buildAcquisitionSnapshot(system, player, ACQ_DEF, state, ACQ_INTENT);
  assert.equal(first.byId.get(61), fieldRocks[0], 'pass one takes the field rock for id 61');

  // The field body dies and id 61 is recycled to a new ordinary occupant.
  fieldRocks[0].alive = false;
  const heir = acqRock(61, 230, -60);
  state.entities.set(61, heir);
  state.entityList.push(heir);

  const second = buildAcquisitionSnapshot(system, player, ACQ_DEF, state, ACQ_INTENT);
  assert.equal(second.byId.get(61), heir, 'pass two takes the recycled occupant, not the dead field object');
  assert.equal(second.ranked.filter((record) => record.id === 61).length, 1);
  assert.equal(system._candidateIdSet.size, 0, 'the gather id set is released, so nothing blocks the next pass');
});

test('GP09 NaN ids keep the old non-equal behavior: every NaN supplement appends, the first ranks once', () => {
  const ordinary = acqRock(72, 150, 20);
  const { state, system, player, fieldRocks } = acqHarness({
    ordinary: [ordinary],
    field: [
      { id: 70, pos: { x: 190, z: 40 } },
      { id: 71, pos: { x: 210, z: -30 } },
    ],
  });
  fieldRocks[0].id = NaN;
  fieldRocks[1].id = NaN;
  const snapshot = buildAcquisitionSnapshot(system, player, ACQ_DEF, state, ACQ_INTENT);
  const gatheredNaNs = system._targetScratch.filter((entity) => entity && entity.id !== entity.id);
  assert.equal(gatheredNaNs.length, 2, 'NaN never equals, so both NaN supplements enter the gather like the old scan');
  assert.ok(gatheredNaNs.includes(fieldRocks[0]) && gatheredNaNs.includes(fieldRocks[1]));
  assert.ok(snapshot.byId.get(NaN) === fieldRocks[0] || snapshot.byId.get(NaN) === fieldRocks[1],
    'the ranking map keeps the first NaN object it meets');
  assert.equal(snapshot.ranked.filter((record) => record.id !== record.id).length, 1);
  assert.equal(snapshot.byId.get(72), ordinary);
});
