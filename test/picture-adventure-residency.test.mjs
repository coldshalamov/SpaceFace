import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { glassHalfExtents, residencyEvictRadius, residencyPrefetchRadius } from '../src/render/tabletopPolicy.js';
import {
  createPictureAdventureResidency, pictureAdventureActorUsesSpatialResidency,
} from '../src/render/worker/pictureAdventureResidency.js';
import { createAdventurePlacePictureCollector } from '../src/runtime/adventurePlacePicture.js';
import { insertDressingRow } from '../src/world/dressingTable.js';

const player = { id: 1, occupantGeneration: 7, pos: { x: 10_000, z: 4_000 }, vel: { x: 0, z: 0 } };
const descriptor = {
  playerId: player.id, playerGeneration: player.occupantGeneration,
  sectorId: 'sector_helios_prime', enterSerial: 4, frameOrigin: { x: 500, z: 300 },
};
const frame = {
  focusX: 4_000, focusZ: 200, frameOriginX: 9_000, frameOriginZ: 3_800,
  zoom: 144, liveZoom: 144, composedZoom: 144, fov: 50, aspect: 16 / 9, tilt: 60,
};
const lookX = frame.focusX + frame.frameOriginX;
const place = (id, x, extra = {}) => ({
  id, isAdventurePlace: true, source: 'dressing', type: 'fx', alive: true, radius: 1,
  occupantGeneration: 1, pos: { x, z: player.pos.z }, data: {}, ...extra,
});
const roster = (...places) => ({ byId: new Map([[player.id, player]]), entities: [player, ...places] });

test('static Adventure selection preserves manifest-only scenery and ranks the native optional runway', () => {
  const select = createPictureAdventureResidency({});
  const evict = residencyEvictRadius(160, frame.zoom, frame.fov, frame.aspect, frame.tilt);
  const prefetch = residencyPrefetchRadius(160, frame.zoom, frame.fov, frame.aspect, frame.tilt);
  const hidden = place(2, lookX + evict + 100);
  const keep = place(3, lookX + (evict + prefetch) * 0.5);
  const far = place(4, lookX + prefetch - 100);
  const near = place(5, lookX + prefetch - 150);
  const equal = place(6, near.pos.x);
  const positionAfterRebase = place(7, lookX);
  const nonPlace = { ...positionAfterRebase, id: 8, isAdventurePlace: false };
  const rows = roster(hidden, keep, far, near, equal, positionAfterRebase, nonPlace);
  const residentRootFor = id => id === keep.id || id === hidden.id ? {} : null;
  const result = select(rows, descriptor, frame, 90, residentRootFor);
  assert.deepEqual([...result.required], [positionAfterRebase.id]);
  assert.deepEqual([...result.prefetch], [near.id, equal.id, far.id]);
  assert.deepEqual([...result.keep], [keep.id]);
  assert.equal(rows.entities[1], hidden, 'discarding an off-screen root preserves its manifest row');
  assert.equal(select(rows, descriptor, { ...frame, frameOriginZ: null }, 90, residentRootFor), null);
  assert.equal(select(rows, descriptor, { ...frame, enterSerial: 5 }, 90, residentRootFor), null);
});

test('static Adventure selection honors visual reach, contact, focus and held opening exceptions', () => {
  const select = createPictureAdventureResidency({});
  const glass = glassHalfExtents(frame.zoom, frame.fov, frame.aspect, frame.tilt);
  const big = place(2, lookX + glass.halfX + 72, { data: { placeRadius: 32 } });
  const contact = place(3, player.pos.x - 620, { collides: true, data: { visualRadius: 20 } });
  const outside = place(4, player.pos.x - 620.25, { collides: true, data: { visualRadius: 20 } });
  const ghost = place(5, contact.pos.x, { data: contact.data });
  const target = place(6, lookX + 20_000);
  const flagged = place(7, target.pos.x, { flags: { neverCull: true } });
  const protectedOpening = place(8, target.pos.x, { data: { rescue: true } });
  const openingStory = place(9, target.pos.x, { data: { ai: { liveColdStartSafe: true } } });
  const line = place(10, target.pos.x);
  const authoredEnvelope = place(11, lookX + glass.halfX + 100, { placeTargetRadius: 40 });
  const rows = roster(big, contact, outside, ghost, target, flagged, protectedOpening, openingStory, line, authoredEnvelope);
  const result = select(rows, descriptor, frame, 0, null, new Set([line.id]), { opening: true, targetId: target.id });
  assert.deepEqual([...result.required], [big.id, contact.id, target.id, flagged.id, protectedOpening.id,
    openingStory.id, line.id, authoredEnvelope.id]);
  const later = select(rows, descriptor, frame, 20);
  assert.deepEqual([...later.required], [big.id, contact.id, flagged.id, authoredEnvelope.id]);
});

test('a static place beyond the distance band enters the runway only on a closing approach', () => {
  const select = createPictureAdventureResidency({});
  const radius = residencyPrefetchRadius(240, frame.zoom, frame.fov, frame.aspect, frame.tilt);
  const imminent = place(2, lookX + radius + 100);
  const rows = roster(imminent);
  rows.byId.set(player.id, { ...player, vel: { x: 240, z: 0 } });
  assert.deepEqual([...select(rows, descriptor, frame, 42).prefetch], [imminent.id]);
  rows.byId.set(player.id, { ...player, vel: { x: -240, z: 0 } });
  assert.deepEqual([...select(rows, descriptor, frame, 42).prefetch], []);

  const panned = { ...frame, focusX: imminent.pos.x - frame.frameOriginX };
  assert.deepEqual([...select(rows, descriptor, panned, 42).required], [imminent.id]);
});

test('a near-contact solid rack outranks closer ghost dressing before thrust begins', () => {
  const select = createPictureAdventureResidency({});
  const start = { x: 1280, z: -760 };
  const camera = { ...frame, focusX: start.x, focusZ: start.z, frameOriginX: 0, frameOriginZ: 0 };
  const rack = place(202, 800, { pos: { x: 800, z: -350 }, collides: true, data: { visualRadius: 10 } });
  const fartherRack = place(203, start.x - 1_120, { pos: { x: start.x - 1_120, z: start.z },
    collides: true, data: { visualRadius: 10 } });
  const ghosts = Array.from({ length: 7 }, (_, i) => place(i + 2, start.x + 300 + i * 14,
    { pos: { x: start.x + 300 + i * 14, z: start.z }, collides: false }));
  const rows = roster(...ghosts, rack, fartherRack);
  rows.byId.set(player.id, { ...player, pos: start });
  const options = { playerMaxSpeed: 142.12 };
  const held = select(rows, descriptor, camera, 0, null, null, options);
  assert.equal(held.required.has(rack.id), false);
  assert.deepEqual([...held.prefetch], [rack.id, fartherRack.id, ...ghosts.map(row => row.id)]);

  const distance = Math.hypot(rack.pos.x - start.x, rack.pos.z - start.z);
  const x = start.x + (rack.pos.x - start.x) * 22.4 / distance;
  const z = start.z + (rack.pos.z - start.z) * 22.4 / distance;
  rows.byId.set(player.id, { ...player, pos: { x, z } });
  assert.equal(select(rows, descriptor, camera, 0.5, null, null, options).required.has(rack.id), true);
});

test('static Adventure place wire retains native visual and admission facts', () => {
  const state = createGameState(3);
  state.run = { kind: 'adventure' };
  Object.assign(state.world, { currentSectorId: descriptor.sectorId, enterSerial: 4 });
  const row = insertDressingRow(state, { pos: player.pos, homeSectorId: descriptor.sectorId, collides: true, data: {
    placeId: 'alien_growth_root_filament', rescue: true, onboardingTraining: true,
    ai: { liveColdStartSafe: true, unrelated: 'not part of the opening predicate' },
    _liveColdStartActivated: false, visualRadius: 12,
  } });
  row.flags = { forceRender: true, unrelated: true };
  const { places } = createAdventurePlacePictureCollector()(state);
  assert.equal(places.length, 1);
  const [packed] = places;
  assert.equal(packed.dressingResident, true);
  assert.equal(packed.collides, true);
  assert.equal(packed.homeSectorId, descriptor.sectorId);
  assert.deepEqual(packed.flags, { forceRender: true });
  assert.deepEqual(packed.data.ai, { liveColdStartSafe: true });
  assert.equal(packed.data.rescue, true);
  assert.equal(packed.data.onboardingTraining, true);
  assert.equal(packed.data._liveColdStartActivated, false);
  assert.equal(packed.data.visualRadius, 12);
});

test('opt-in live residency keeps visible, pinned and fast incoming bodies exact', () => {
  const select = createPictureAdventureResidency({}, true);
  const live = (id, x, extra = {}) => place(id, x, {
    isAdventurePlace: false, source: 'entity', type: 'asteroid', collides: true,
    vel: { x: 0, z: 0 }, ...extra,
  });
  const standby = live(2, lookX + 20_000);
  const buoy = live(3, lookX + 21_000, { type: 'fx', data: { persistenceOwner: 'spectrum' } });
  const visible = live(4, lookX, { homeSectorId: 'sector_tethys_junction' });
  const contact = live(5, player.pos.x - 599);
  const inbound = live(6, player.pos.x - 1_800, { vel: { x: 2_000, z: 0 } });
  const receding = live(7, inbound.pos.x, { vel: { x: -2_000, z: 0 } });
  const targeted = live(8, standby.pos.x);
  const tethered = live(9, standby.pos.x);
  const forced = live(10, standby.pos.x, { flags: { forceRender: true } });
  const neverCull = live(11, standby.pos.x, { flags: { neverCull: true } });
  const firstLight = live(12, standby.pos.x, { data: { rescue: true } });
  const field = live(13, standby.pos.x, { fieldResident: true });
  const far = live(14, standby.pos.x, { farResident: true });
  const rows = roster(standby, buoy, visible, contact, inbound, receding, targeted, tethered,
    forced, neverCull, firstLight, field, far);
  const result = select(rows, descriptor, frame, 0, null, new Set([tethered.id]),
    { opening: true, targetId: targeted.id });
  assert.deepEqual([...result.required], [visible.id, contact.id, inbound.id, targeted.id,
    tethered.id, forced.id, neverCull.id, firstLight.id]);
  for (const actor of [standby, buoy, field, far]) {
    assert.equal(result.prefetch.has(actor.id), false);
    assert.equal(result.keep.has(actor.id), false);
  }
  assert.equal(pictureAdventureActorUsesSpatialResidency(field, true), false);
  assert.equal(pictureAdventureActorUsesSpatialResidency(far, true), false);
  assert.equal(pictureAdventureActorUsesSpatialResidency(standby, false), false);
  assert.equal(pictureAdventureActorUsesSpatialResidency(buoy, false), false);
  assert.equal(select(rows, descriptor, { ...frame, focusX: buoy.pos.x - frame.frameOriginX }, 1)
    .required.has(buoy.id), true);
  assert.equal(select(rows, descriptor, frame, 1, null, null,
    { visibleLiveActor: actor => actor.id === buoy.id }).required.has(buoy.id), true,
  'a visible live body remains required when the real camera pans beyond the analytic glass');
});
