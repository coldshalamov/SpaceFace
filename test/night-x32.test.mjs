// X32 restored combat ownership: one ordered resident lookup per restore scope.
// Oracles hand-derived from base lines in src/combat/persistence.js (worldJob resolve
// 185-217, anchor eligibility 329-341, Ceres endpoint resolve 533-570) and
// src/save/catalogStationRestore.js (retained-resident filter, base 132-136).
// Producers are the live serialize/restore/resume lanes, not hand-set fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { ensureCombatState } from '../src/combat/runtime.js';
import {
  serializeCombatState, restoreCombatState, restoreCombatStateSteps,
  resumeCeresWorkfleetAttachments, resolveWorldJobCombatRef,
  restoreCinderTowAttachment, hasPendingCeresWorkfleetAttachments,
} from '../src/combat/persistence.js';
import { CERES_WORKFLEET_CONTRACT as C } from '../src/data/ceresWorkfleet.js';
import { CINDER_TAG } from '../src/missions/cinderRoute.js';
import { spawnRestoredCatalogStation } from '../src/save/catalogStationRestore.js';

const clone = x => JSON.parse(JSON.stringify(x));

// --- Anchor fixture: base shape from test/ceres-anchor-winching-save.test.mjs:8-27 ---
function anchorFixture(offset = 0) {
  const state = createGameState(47); state.world.currentSectorId = C.sectorId;
  const anchor = {id: 11 + offset, occupantGeneration: 3, type: 'payload', alive: true, hull: 100, mass: 6000,
    flags: { persistent: true }, physicsBody: { dynamic: false }, pos: {x: 1, z: 2}, vel: {x: 0, z: 0},
    data: {ceresWinchAnchor: 0, ceresWinchIdentity: 'ceres:second_measure:winch:0', combatProfileId: 'combat_profile_lantern_hardware', sectorId: C.sectorId}};
  const plate = {id: 12 + offset, occupantGeneration: 4, type: 'wreck', alive: true, hull: 100, mass: C.existing.section.mass,
    pos: {x: 20, z: 30}, vel: {x: 4, z: 5}, angVel: .3, flags: {}, physicsBody: {dynamic: true},
    data: {worldRecordId: C.identities.payload, worldSiteId: C.siteId, worldSitePayloadId: C.existing.section.payloadId,
      worldSiteStructural: true, combatProfileId: 'combat_profile_tether_anchor', persistenceOwner: 'asteroidSites'}};
  state.entities = new Map([[anchor.id, anchor], [plate.id, plate]]); state.entityList = [anchor, plate];
  state.npcJobs = {ceresWorkfleet: {phase: 'player-retained'}, ceresAnchorSwing: {schemaVersion: 1, lineId: 'att_000001', anchorIndex: 0}};
  state.sites = {worldById: {[C.siteId]: {manifestId: C.siteId, sectorId: C.sectorId,
    payloads: {[C.existing.section.payloadId]: {status: 'released', remainingHull: 100, destroyed: false}}}}};
  ensureCombatState(state);
  const row = {id: 'att_000001', state: 'active', defId: 'attachment_transport_clamp', controlMode: 'ceres_anchor_winch',
    ownerId: anchor.id, targetId: plate.id, ownerGeneration: 3, targetGeneration: 4, sourceSocketId: 'socket_lantern_clamp',
    targetSocketId: 'socket_tether_anchor', sourceAnchorLocal: {x: 0, z: 0}, targetAnchorLocal: {x: 0, z: 0}, restLength: 18.25};
  state.combat.attachments.byId[row.id] = row;
  return {state, anchor, plate, row};
}
const savedAnchor = () => serializeCombatState(anchorFixture().state);
const anchorResolver = h => ref => ref.kind === 'persistent' ? h.anchor.id : null;

test('overlapping anchor clamp and player Line to the same plate both restore exact', () => {
  // Base: anchor eligibility persistence.js:329-341 + packet overlap shape
  // (ceres-anchor-winching-save.test.mjs:86-97). One plate, two legitimate owners.
  const h = anchorFixture();
  const player = {id: 50, type: 'ship', alive: true, hull: 100, occupantGeneration: 7,
    flags: {}, data: {}, pos: {x: 30, z: 40}};
  h.state.entities.set(player.id, player); h.state.entityList.push(player); h.state.playerId = player.id;
  h.state.combat.attachments.byId.att_000002 = {...h.row, id: 'att_000002', ownerId: player.id,
    ownerGeneration: 7, defId: 'tether_standard', controlMode: undefined, sourceSocketId: 'socket_tether_spool'};
  const payload = serializeCombatState(h.state);
  assert.deepEqual(Object.keys(payload.attachments.byId).sort(), ['att_000001', 'att_000002']);
  const summary = restoreCombatState(h.state, payload, ref => ref.kind === 'player' ? player.id : h.anchor.id);
  assert.equal(summary.restoredAttachments, 2);
  const clamp = h.state.combat.attachments.byId.att_000001, line = h.state.combat.attachments.byId.att_000002;
  assert.equal(clamp.ownerId, h.anchor.id); assert.equal(clamp.targetId, h.plate.id);
  assert.equal(clamp.ownerGeneration, 3); assert.equal(clamp.targetGeneration, 4);
  assert.equal(line.ownerId, player.id); assert.equal(line.targetId, h.plate.id);
  assert.equal(line.ownerGeneration, 7); assert.equal(line.targetGeneration, 4);
});

test('duplicate winch identity resident refuses anchor custody on restore', () => {
  // Base: ceresWinchIdentityCount === 1 (persistence.js:340). A second live body with
  // the same identity must refuse, exactly as the pre-scope scan refused.
  const payload = savedAnchor(), h = anchorFixture(100);
  const twin = {...clone(h.anchor), id: 99};
  h.state.entities.set(99, twin); h.state.entityList.push(twin);
  assert.equal(restoreCombatState(h.state, payload, anchorResolver(h)).restoredAttachments, 0);
  assert.equal(h.state.combat.attachments.byId.att_000001, undefined);
});

test('sector departure mid-restore: plate removed between sections is never stale-read', () => {
  const payload = savedAnchor(), h = anchorFixture(100);
  const it = restoreCombatStateSteps(h.state, payload, anchorResolver(h));
  let r; do { r = it.next(); } while (!r.done && r.value !== 'combat-attachments-restored');
  h.state.entities.delete(h.plate.id);
  h.state.entityList.splice(h.state.entityList.indexOf(h.plate), 1);
  while (!(r = it.next()).done) { /* drain */ }
  assert.equal(r.value.restoredAttachments, 0);
  assert.equal(hasPendingCeresWorkfleetAttachments(h.state), true);
  h.state.entities.set(h.plate.id, h.plate); h.state.entityList.push(h.plate);
  assert.equal(resumeCeresWorkfleetAttachments(h.state).restoredAttachments, 1);
  const row = h.state.combat.attachments.byId.att_000001;
  assert.equal(row.ownerId, h.anchor.id); assert.equal(row.targetId, h.plate.id); assert.equal(row.targetGeneration, 4);
});

test('sector departure mid-restore: replaced plate object binds its own generation', () => {
  const payload = savedAnchor(), h = anchorFixture(100);
  const it = restoreCombatStateSteps(h.state, payload, anchorResolver(h));
  let r; do { r = it.next(); } while (!r.done && r.value !== 'combat-attachments-restored');
  const fresh = {...h.plate, occupantGeneration: 9};
  h.state.entities.set(fresh.id, fresh);
  h.state.entityList[h.state.entityList.indexOf(h.plate)] = fresh;
  while (!(r = it.next()).done) { /* drain */ }
  assert.equal(r.value.restoredAttachments, 1);
  const row = h.state.combat.attachments.byId.att_000001;
  assert.equal(row.targetId, fresh.id); assert.equal(row.targetGeneration, 9);
});

test('unrelated owner removal before resume leaves the anchor custody exact', () => {
  const payload = savedAnchor(), h = anchorFixture(100);
  const unrelated = {id: 77, type: 'ship', alive: true, hull: 10, occupantGeneration: 1, flags: {}, data: {}, pos: {x: 0, z: 0}};
  h.state.entities.set(unrelated.id, unrelated); h.state.entityList.push(unrelated);
  h.state.entities.delete(h.plate.id);
  restoreCombatState(h.state, payload, anchorResolver(h), {deferCeresAttachments: true});
  assert.equal(resumeCeresWorkfleetAttachments(h.state).pending, 1);
  h.state.entities.delete(unrelated.id);
  h.state.entityList.splice(h.state.entityList.indexOf(unrelated), 1);
  h.state.entities.set(h.plate.id, h.plate);
  assert.equal(resumeCeresWorkfleetAttachments(h.state).restoredAttachments, 1);
  const row = h.state.combat.attachments.byId.att_000001;
  assert.equal(row.ownerId, h.anchor.id); assert.equal(row.targetId, h.plate.id); assert.equal(row.restLength, 18.25);
  assert.deepEqual({x: h.plate.pos.x, z: h.plate.pos.z}, {x: 20, z: 30});
  assert.equal(h.state.entities.has(unrelated.id), false);
});

// --- World-job combatants: predicates persistence.js:185-217, resolver saveSystem.js:4273-4282 ---
function worldJobFixture({duplicateAlive = null} = {}) {
  const state = createGameState(47);
  state.entityIndex = undefined;
  const sectorId = 'sector_x', ships = [];
  const byId = {};
  for (let i = 0; i < 5; i++) {
    const recordId = `rec:${i}`, jobId = `job:${recordId}`;
    byId[recordId] = {recordId, alive: true, hull: 10, outcome: null, sectorId,
      shipDefId: 'ship_kestrel', jobId, type: 'ship'};
    const ship = {id: 100 + i, type: 'ship', alive: true, hull: 10, occupantGeneration: i + 1,
      data: {worldRecordId: recordId, jobId, defId: 'ship_kestrel', sectorId}};
    ships.push(ship);
  }
  if (duplicateAlive != null) {
    const recordId = 'rec:0';
    const twin = {...ships[0], id: 999, alive: duplicateAlive, occupantGeneration: 6,
      data: {...ships[0].data}};
    ships.push(twin);
  }
  state.world.currentSectorId = sectorId;
  state.world.records = {byId, order: Object.keys(byId)};
  state.npcJobs = {byId: Object.fromEntries(ships.filter(s => s.id < 900).map(s => [s.data.jobId,
    {worldRecordId: s.data.worldRecordId, sectorId, job: {id: s.data.jobId, corrupt: false}}]))};
  return {state, ships};
}
const worldJobRef = i => ({kind: 'worldJob', recordId: `rec:${i}`, jobId: `job:rec:${i}`,
  sectorId: 'sector_x', shipDefId: 'ship_kestrel'});

test('worldJob combatants restore through the live resolver with frozen resident walks', () => {
  // Base: uncovered index falls to liveWorldRecordEntities per resolve (persistence.js:208):
  // 5 resolves = 5 full passes. With one materialized lookup per section the Map is
  // walked once for the index plus once by the orchard walk (persistence.js:156).
  const {state, ships} = worldJobFixture();
  class CountingMap extends Map {
    constructor(rows) { super(rows); this.passes = 0; }
    values() { this.passes++; return super.values(); }
  }
  state.entities = new CountingMap(ships.map(s => [s.id, s]));
  state.entityList = ships;
  const resolve = ref => ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
  const payload = {entities: ships.slice(0, 5).map((_, i) => ({entityRef: worldJobRef(i)})), attachments: {byId: {}}, actions: {}};
  const summary = restoreCombatState(state, payload, resolve);
  assert.equal(summary.restoredEntities, 5);
  for (let i = 0; i < 5; i++) assert.equal(state.combat.entities[String(100 + i)]?.entityId, 100 + i);
  assert.ok(state.entities.passes <= 2, `resident passes frozen at index+orchard, got ${state.entities.passes}`);
});

test('duplicate live worldJob body refuses the durable ref; a dead twin does not', () => {
  // Base: matches.length !== 1 returns null (persistence.js:210); dead bodies are
  // excluded by the alive filter before counting.
  const resolve = state => ref => ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
  const dup = worldJobFixture({duplicateAlive: true});
  dup.state.entities = new Map(dup.ships.map(s => [s.id, s])); dup.state.entityList = dup.ships;
  assert.equal(resolve(dup.state)(worldJobRef(0)), null);
  const dead = worldJobFixture({duplicateAlive: false});
  dead.state.entities = new Map(dead.ships.map(s => [s.id, s])); dead.state.entityList = dead.ships;
  assert.equal(resolve(dead.state)(worldJobRef(0)), 100);
});

test('mid-scope fingerprint rebuild stays owned by the scope and dies at scope end', () => {
  // Base: restoreLookupValid fingerprint + liveWorldRecordEntities (persistence.js).
  // Spawning between the first and second resolve in the combatants section forces a
  // fingerprint rebuild with no yield invalidation between them; the rebuilt lookup must
  // still be released by the scope finally (in-place rebuild preserves the releaser
  // token). Out of scope the release is proven by walk count, not by result: a
  // same-size in-place replacement (hull 0) resolves null on every path, because the
  // Map-identity recheck (persistence.js:314) returns null for a stale served body
  // too, so the result cannot tell a leaked hit from a fresh ephemeral build. The
  // CountingMap can: shipped code holds no registered hit out of scope, so each
  // resolve materializes a fresh lookup (one entities.values() pass per resolve,
  // persistence.js:75); a hit leaked past the finally would serve registered after
  // at most one rematerialize (0 passes if still materialized and valid at exit,
  // 1 if the section-boundary invalidations left it cleared).
  const {state, ships} = worldJobFixture();
  class CountingMap extends Map {
    constructor(rows) { super(rows); this.passes = 0; }
    values() { this.passes++; return super.values(); }
  }
  state.entities = new CountingMap(ships.map(s => [s.id, s])); state.entityList = ships;
  let spawned = false;
  const resolve = ref => {
    const id = ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
    if (!spawned) {
      spawned = true;
      const filler = {id: 555, type: 'ship', alive: true, hull: 10, occupantGeneration: 1, data: {}};
      state.entities.set(filler.id, filler); state.entityList.push(filler);
    }
    return id;
  };
  const payload = {entities: ships.slice(0, 5).map((_, i) => ({entityRef: worldJobRef(i)})), attachments: {byId: {}}, actions: {}};
  assert.equal(restoreCombatState(state, payload, resolve).restoredEntities, 5);
  assert.equal(spawned, true);
  const fresh = {...ships[0], hull: 0, occupantGeneration: 99, data: {...ships[0].data}};
  state.entities.set(fresh.id, fresh);
  state.entityList[state.entityList.indexOf(ships[0])] = fresh;
  const passesBefore = state.entities.passes;
  assert.equal(resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs), null,
    'out-of-scope resolve sees the hull-0 replacement');
  assert.equal(resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs), null,
    'second out-of-scope resolve also sees the replacement');
  // Walk proof (see header): ephemeral materialize = 1 pass per resolve = 2;
  // a leaked registered hit serves both resolves after at most 1 pass.
  assert.ok(state.entities.passes - passesBefore >= 2,
    `no registered hit survived scope end (ephemeral rebuild per resolve), got ${state.entities.passes - passesBefore} passes for 2 resolves`);
});

test('mismatch rebuild keeps the registered identity and dies at scope end', () => {
  // Base: restoreLookupFor mismatch branch (persistence.js:99-103) rebuilds the
  // REGISTERED lookup object in place, because that object is the scope owner's
  // releaser token: the enterRestoreLookup finally deletes by identity, so
  // registering a replacement there would leak it past scope end. Force the
  // branch inside a registered scope with a same-size in-place hull replacement
  // (hull-0 stand-in for ships[0] in the Map and its list slot, after rec:0 has
  // already resolved) plus a same-content entityList swap: the element swap
  // alone keeps the fingerprint valid (restoreLookupValid compares the Map/list
  // references and sizes, never hull), while the list swap busts the
  // list-reference check, so the next resolve takes the mismatch rebuild.
  // Scope-end release is then proven by walk count, as in the nested pin:
  // shipped code holds no registered hit out of scope, so each resolve
  // materializes ephemerally (one entities.values() pass per resolve,
  // persistence.js:75), where a replacement leaked past the finally would
  // serve registered after at most one rematerialize. The null results cannot
  // prove this — the Map-identity recheck (persistence.js:314) returns null
  // for a stale served body too.
  const {state, ships} = worldJobFixture();
  class CountingMap extends Map {
    constructor(rows) { super(rows); this.passes = 0; }
    values() { this.passes++; return super.values(); }
  }
  state.entities = new CountingMap(ships.map(s => [s.id, s])); state.entityList = ships;
  let swapped = false;
  const resolve = ref => {
    const id = ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
    if (!swapped) {
      swapped = true;
      const standIn = {...ships[0], hull: 0, occupantGeneration: 99, data: {...ships[0].data}};
      state.entities.set(standIn.id, standIn);
      state.entityList[state.entityList.indexOf(ships[0])] = standIn;
      state.entityList = [...state.entityList];
    }
    return id;
  };
  const payload = {entities: ships.slice(0, 5).map((_, i) => ({entityRef: worldJobRef(i)})), attachments: {byId: {}}, actions: {}};
  assert.equal(restoreCombatState(state, payload, resolve).restoredEntities, 5);
  assert.equal(swapped, true);
  const fresh = {...ships[1], hull: 0, occupantGeneration: 100, data: {...ships[1].data}};
  state.entities.set(fresh.id, fresh);
  state.entityList[state.entityList.indexOf(ships[1])] = fresh;
  const passesBefore = state.entities.passes;
  assert.equal(resolveWorldJobCombatRef(state, worldJobRef(1), state.npcJobs), null,
    'out-of-scope resolve sees the hull-0 replacement');
  assert.equal(resolveWorldJobCombatRef(state, worldJobRef(1), state.npcJobs), null,
    'second out-of-scope resolve also sees the replacement');
  // Walk proof (see header): ephemeral materialize = 1 pass per resolve = 2;
  // a leaked registered replacement serves both resolves after at most 1 pass.
  assert.ok(state.entities.passes - passesBefore >= 2,
    `mismatch rebuild preserved the releaser identity (no leaked replacement), got ${state.entities.passes - passesBefore} passes for 2 resolves`);
});

test('nested invalid enter rebuilds the outer lookup in place and outer exit still releases it', () => {
  // Base: enterRestoreLookup + restoreLookupValid fingerprint (persistence.js). The
  // first resolve materializes the outer scope's lookup; spawning a filler then
  // invalidates its fingerprint, and a nested serialize (same combat, live producer)
  // enters nested. The nested enter must rebuild the SAME registered object: if it
  // registered a replacement instead, the nested exit would unregister that
  // replacement, orphan the outer releaser's captured object, and every remaining
  // outer resolve would rebuild an ephemeral lookup (one Map walk per resolve).
  // Identity is observed through the walk count, as in the frozen-walk pin above.
  // Shipped passes: initial materialize + nested in-place rebuild + nested
  // attachment-ref walk + orchard walk = 4. The replaced-object code takes 8:
  // initial materialize 1 + nested-enter rebuild 1 + nested attachment-ref
  // walk 1 + 4 ephemeral resolves (the nested exit unregisters the replacement,
  // orphaning the outer releaser, so every remaining outer resolve rebuilds)
  // + orchard 1. The <= 4 threshold discriminates either way; keep it.
  const {state, ships} = worldJobFixture();
  class CountingMap extends Map {
    constructor(rows) { super(rows); this.passes = 0; }
    values() { this.passes++; return super.values(); }
  }
  state.entities = new CountingMap(ships.map(s => [s.id, s])); state.entityList = ships;
  let nested = false;
  const resolve = ref => {
    const id = ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
    if (!nested) {
      nested = true;
      const filler = {id: 555, type: 'ship', alive: true, hull: 10, occupantGeneration: 1, data: {}};
      state.entities.set(filler.id, filler); state.entityList.push(filler);
      serializeCombatState(state);
    }
    return id;
  };
  const payload = {entities: ships.slice(0, 5).map((_, i) => ({entityRef: worldJobRef(i)})), attachments: {byId: {}}, actions: {}};
  assert.equal(restoreCombatState(state, payload, resolve).restoredEntities, 5);
  assert.equal(nested, true);
  assert.ok(state.entities.passes <= 4,
    `outer lookup identity survived the nested enter (no per-resolve ephemeral rebuilds), got ${state.entities.passes} passes`);
  // Outer-scope exit released the lookup, proven by walk count as above: the
  // null result alone cannot prove it (the Map-identity recheck at
  // persistence.js:314 returns null for a stale served body too). Shipped code
  // holds no registered hit out of scope, so each resolve materializes fresh
  // (one entities.values() pass per resolve, persistence.js:75); a lookup
  // leaked past the outer finally would serve registered after at most one
  // rematerialize (0 passes if still materialized and valid at exit, 1 if the
  // section-boundary invalidations left it cleared).
  const fresh = {...ships[0], hull: 0, occupantGeneration: 99, data: {...ships[0].data}};
  state.entities.set(fresh.id, fresh);
  state.entityList[state.entityList.indexOf(ships[0])] = fresh;
  const passesBefore = state.entities.passes;
  assert.equal(resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs), null,
    'post-exit resolve sees the hull-0 replacement');
  assert.equal(resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs), null,
    'second post-exit resolve also sees the replacement');
  assert.ok(state.entities.passes - passesBefore >= 2,
    `no registered hit survived outer exit (ephemeral rebuild per resolve), got ${state.entities.passes - passesBefore} passes for 2 resolves`);
});

// --- Ceres workers: isCeresSavedAttachment persistence.js:451-465, endpoint resolve 533-570 ---
function workerFixture({duplicateWorker = false} = {}) {
  const state = createGameState(47);
  state.entityIndex = undefined;
  state.world.currentSectorId = C.sectorId;
  const record = (recordId, type, role) => ({recordId, alive: true, outcome: null,
    persistenceOwner: 'worldRecords', sectorId: C.sectorId, type, pos: {x: 0, z: 0},
    vel: {x: 0, z: 0}, rot: 0, angVel: 0, hull: 10, hullMax: 10,
    itinerary: {kind: 'ceres_workfleet', ceresWorkfleet: {role, slide: 0}}});
  state.world.records = {byId: {
    [C.identities.cutterHead]: record(C.identities.cutterHead, 'wreck', 'cutterHead'),
    [C.identities.worker]: record(C.identities.worker, 'ship', 'breaker'),
  }, order: []};
  state.npcJobs = {ceresWorkfleet: {phase: 'tow_attach'}};
  const cutter = {id: 201, type: 'wreck', alive: true, hull: 10, occupantGeneration: 2,
    data: {ceresWorkfleetRole: 'cutterHead', worldRecordId: C.identities.cutterHead, placeId: C.assets.cutterHead.id}};
  const breaker = {id: 202, type: 'ship', alive: true, hull: 10, occupantGeneration: 3,
    data: {ceresWorkfleetRole: 'breaker', worldRecordId: C.identities.worker}};
  const rows = [cutter, breaker];
  if (duplicateWorker) rows.push({...breaker, id: 203, occupantGeneration: 4, data: {...breaker.data}});
  state.entities = new Map(rows.map(e => [e.id, e])); state.entityList = rows;
  const payload = {entities: [], actions: {}, attachments: {byId: {att_000007: {
    id: 'att_000007', state: 'active', defId: 'attachment_transport_clamp', controlMode: 'ceres_workfleet',
    ownerRef: {kind: 'worldRecord', recordId: C.identities.cutterHead},
    targetRef: {kind: 'worldRecord', recordId: C.identities.worker},
    controllerRef: null, sourceSocketId: 'SOCKET_Mount', targetSocketId: 'SOCKET_Cutter_Dock',
    sourceAnchorLocal: {x: 0, z: 0}, targetAnchorLocal: {x: 0, z: 0}, restLength: 3.5}}}};
  return {state, cutter, breaker, payload};
}

test('Ceres worker mount restores exact owner and worker endpoints', () => {
  const h = workerFixture();
  const summary = restoreCombatState(h.state, h.payload, () => null);
  assert.equal(summary.restoredAttachments, 1);
  const row = h.state.combat.attachments.byId.att_000007;
  assert.equal(row.ownerId, 201); assert.equal(row.targetId, 202);
  assert.equal(row.ownerGeneration, 2); assert.equal(row.targetGeneration, 3);
  assert.equal(row.restLength, 3.5);
});

test('duplicate live worker body refuses the mount instead of welding either life', () => {
  const h = workerFixture({duplicateWorker: true});
  const summary = restoreCombatState(h.state, h.payload, () => null);
  assert.equal(summary.restoredAttachments, 0);
  assert.equal(h.state.combat.attachments.byId.att_000007, undefined);
});

// --- Cinder tow identity: restoreCinderTowAttachment persistence.js:68-94 ---
function towFixture() {
  const state = createGameState(47);
  const sectorId = 'sector_tow';
  state.world.currentSectorId = sectorId;
  const player = {id: 301, type: 'ship', alive: true, hull: 10, occupantGeneration: 2, data: {}};
  const target = {id: 302, type: 'ship', alive: true, hull: 10, occupantGeneration: 5,
    data: {missionId: 'm_cinder', missionTargetSlot: 1}};
  state.entities = new Map([[301, player], [302, target]]); state.entityList = [player, target];
  state.playerId = 301;
  state.player.tether = {active: true, attachmentId: 'att_000003', targetId: 302};
  state.missions = {active: [{id: 'm_cinder', status: 'active', storyTag: CINDER_TAG,
    destSectorId: sectorId, targetEntityIds: [302],
    params: {cinderRouteVersion: 1, cinderTargetOwnerId: 'm_cinder'}}]};
  ensureCombatState(state);
  const payload = {attachments: {byId: {att_000003: {
    id: 'att_000003', state: 'active', defId: 'tether_standard', ownerRef: {kind: 'player'},
    controllerRef: null, targetRef: {kind: 'cinderAftermath', markerId: 'mk_tow',
      missionId: 'm_cinder', sectorId, saveId: 302},
    sourceSocketId: 'socket_tether_spool', targetSocketId: 'socket_hull',
    sourceAnchorLocal: {x: 0, z: 0}, targetAnchorLocal: {x: 0, z: 0}, restLength: 12}}}};
  const aftermath = {_resolveBoundWreck: m => m === 'mk_tow' ? target : null,
    _boundWreckMarkers: new Map([[target, 'mk_tow']])};
  return {state, player, target, payload, aftermath};
}

test('Cinder tow restores only the exact bound wreck identity', () => {
  const h = towFixture(), remap = new Map();
  assert.equal(restoreCinderTowAttachment(h.state, h.payload, h.aftermath, remap), h.target);
  const row = h.state.combat.attachments.byId.att_000003;
  assert.equal(row.ownerId, 301); assert.equal(row.targetId, 302);
  assert.equal(row.ownerGeneration, 2); assert.equal(row.targetGeneration, 5);
  assert.equal(remap.get('302'), 302);
  const wrong = towFixture();
  wrong.aftermath._boundWreckMarkers = new Map([[wrong.target, 'other_marker']]);
  assert.equal(restoreCinderTowAttachment(wrong.state, wrong.payload, wrong.aftermath, new Map()), null);
  assert.equal(wrong.state.combat.attachments.byId.att_000003, undefined);
  const departed = towFixture();
  departed.payload.attachments.byId.att_000003.targetRef.sectorId = 'sector_elsewhere';
  assert.equal(restoreCinderTowAttachment(departed.state, departed.payload, departed.aftermath, new Map()), null);
});

// --- Catalog stations: retained-resident adoption, base filter catalogStationRestore.js:132-136 ---
const STATION = 'station_ceres', SSECTOR = 'sector_ceres_belt';
function catalogResident(id = 603) {
  return {id, type: 'station', alive: true, occupantGeneration: 3, flags: {persistent: true},
    homeSectorId: SSECTOR,
    data: {stationId: STATION, sectorId: SSECTOR, homeSectorId: SSECTOR}};
}
const noSpawn = {spawnEntity() { throw new Error('retention branch must not spawn'); }};

test('retained catalog station returns the same resident with one direct scan per request', () => {
  const resident = catalogResident();
  const fillers = Array.from({length: 7}, (_, i) => ({id: 900 + i, type: 'ship', alive: true, data: {}}));
  const backing = [resident, ...fillers];
  let indexReads = 0;
  const list = new Proxy(backing, {get(t, p, r) {
    if (typeof p === 'string' && /^\d+$/.test(p)) indexReads++;
    return Reflect.get(t, p, r);
  }});
  const state = {entities: new Map(backing.map(e => [e.id, e])), entityList: list};
  for (let i = 0; i < 3; i++)
    assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), resident);
  assert.equal(indexReads, backing.length * 3, `one direct scan per request, got ${indexReads} reads`);
});

test('duplicate retained catalog residents refuse a third body', () => {
  const first = catalogResident(603), second = catalogResident(604);
  const state = {entities: new Map([[603, first], [604, second]]), entityList: [first, second]};
  assert.throws(() => spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}),
    /ambiguous_live_catalog_station/);
  assert.equal(state.entities.get(603), first); assert.equal(state.entities.get(604), second);
});

test('catalog retention tracks departure, unrelated removal and in-place replacement', () => {
  const resident = catalogResident();
  const filler = {id: 910, type: 'ship', alive: true, data: {}};
  const state = {entities: new Map([[603, resident], [910, filler]]), entityList: [resident, filler]};
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), resident);
  state.entities.delete(910); state.entityList.splice(1, 1);
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), resident,
    'unrelated removal keeps the retained station exact');
  state.entities.clear(); state.entityList.length = 0;
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), null,
    'sector departure cannot resurrect a stale resident');
  const fresh = catalogResident(603); fresh.occupantGeneration = 4;
  state.entities.set(603, fresh); state.entityList.push(fresh);
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), fresh);
  const replaced = catalogResident(603); replaced.occupantGeneration = 5;
  state.entities.set(603, replaced); state.entityList[0] = replaced;
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), replaced,
    'in-place replacement is rechecked live, never served stale');
});

test('unserved row replaced in place with a second catalog resident refuses a third body', () => {
  // Base predicate (buildResidentStations): both bodies are persistent stamped station
  // residents for STATION in list order, so adoption must throw ambiguous. The cached
  // index served only [first] for STATION; replacing the unserved filler at the same
  // size must bust the snapshot (ref mismatch at that slot), not serve [first] alone.
  const first = catalogResident(603);
  const filler = {id: 910, type: 'ship', alive: true, occupantGeneration: 1, flags: {}, data: {}};
  const state = {entities: new Map([[603, first], [910, filler]]), entityList: [first, filler]};
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), first);
  const second = catalogResident(604);
  state.entities.delete(910); state.entities.set(604, second);
  state.entityList[1] = second;
  assert.throws(() => spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}),
    /ambiguous_live_catalog_station:station_ceres/);
});

test('unserved station flipped persistent in place is found, not duplicated', () => {
  // Base predicate requires flags.persistent === true. Same object, same sizes: only the
  // candidate stamp (persistent) changes, which must bust the snapshot. Returning null
  // here is what mints a duplicate catalog body upstream.
  const resident = catalogResident(604); resident.flags = {persistent: false};
  const state = {entities: new Map([[604, resident]]), entityList: [resident]};
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), null);
  resident.flags.persistent = true;
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), resident);
});

test('unserved station restamped with a generation in place is found', () => {
  // Base predicate requires occupantGenerationOf(entity) != null. Same object, same
  // sizes: only the candidate stamp (generation) changes, which must bust the snapshot.
  const resident = catalogResident(605); resident.occupantGeneration = null;
  const state = {entities: new Map([[605, resident]]), entityList: [resident]};
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), null);
  resident.occupantGeneration = 7;
  assert.equal(spawnRestoredCatalogStation(state, noSpawn, STATION, SSECTOR, {x: 0, z: 0}), resident);
});

// --- Finally-release pins (serialize :224, resume :602) and in-scope fingerprint
// pins (restoreLookupValid :51-57). CountingMap.passes counts entities.values()
// walks: materialize walks Map values once (:75), residentCounts walks the list
// (:85, no Map pass when a list is present).
function countingMapOf(entries) {
  class CountingMap extends Map {
    constructor(rows) { super(rows); this.passes = 0; }
    values() { this.passes++; return super.values(); }
  }
  return new CountingMap(entries);
}
const WREF = {kind: 'worldJob', recordId: 'rec:W', jobId: 'job:rec:W',
  sectorId: 'sector_x', shipDefId: 'ship_kestrel'};
// One worldJob ship with a live record/job, added to an anchor fixture so a
// post-exit resolveWorldJobCombatRef is the clean out-of-scope probe (one
// ephemeral materialize pass per resolve, :75). entityIndex stays undefined so
// resolve takes liveWorldRecordEntities (:310), never the indexed lane.
function addWorldJobShip(state, id = 130) {
  const ship = {id, type: 'ship', alive: true, hull: 10, occupantGeneration: 5,
    data: {worldRecordId: 'rec:W', jobId: 'job:rec:W', defId: 'ship_kestrel', sectorId: 'sector_x'}};
  state.entities.set(id, ship); state.entityList.push(ship);
  state.entityIndex = undefined;
  state.world.records = {byId: {...(state.world.records?.byId || {}),
    'rec:W': {recordId: 'rec:W', alive: true, hull: 10, outcome: null,
      sectorId: 'sector_x', shipDefId: 'ship_kestrel', jobId: 'job:rec:W', type: 'ship'}}, order: ['rec:W']};
  state.npcJobs = {...state.npcJobs, byId: {...(state.npcJobs?.byId || {}),
    'job:rec:W': {worldRecordId: 'rec:W', sectorId: 'sector_x', entityId: id,
      job: {id: 'job:rec:W', corrupt: false}}}};
  return ship;
}

test('standalone serialize exit releases the lookup with no following restore', () => {
  // Mutant killed: deleting serializeCombatState's finally release
  // (persistence.js:224). Standalone serialize materializes the hit via anchor
  // eligibility winch count (:432, reached from serializeAttachments'
  // currentCeresAnchorConstraint check) and exits with it still
  // materialized and fingerprint-valid (serialize never invalidates).
  // Shipped: no registered hit out of scope, so each post-exit resolve
  // materializes ephemerally = 1 values pass (:75) per resolve, delta 2.
  // Leaked hit: still valid (same Map/list refs and sizes after the same-size
  // replacement), so both resolves serve it with 0 passes, delta 0.
  const h = anchorFixture();
  h.state.entities = countingMapOf(h.state.entities);
  const w = addWorldJobShip(h.state);
  const payload = serializeCombatState(h.state); // standalone: no restore follows
  assert.ok(payload.attachments.byId.att_000001, 'serialize judged the anchor clamp via the materialized lookup');
  const fresh = {...w, hull: 0, occupantGeneration: 99, data: {...w.data}};
  h.state.entities.set(fresh.id, fresh);
  h.state.entityList[h.state.entityList.indexOf(w)] = fresh;
  const passesBefore = h.state.entities.passes;
  assert.equal(resolveWorldJobCombatRef(h.state, WREF, h.state.npcJobs), null);
  assert.equal(resolveWorldJobCombatRef(h.state, WREF, h.state.npcJobs), null);
  assert.ok(h.state.entities.passes - passesBefore >= 2,
    `serialize finally released the hit (ephemeral materialize per resolve), got ${h.state.entities.passes - passesBefore} passes for 2 resolves`);
});

test('standalone resume exit releases the lookup', () => {
  // Mutant killed: deleting resumeCeresWorkfleetAttachments' finally release
  // (persistence.js:602). The deferred anchor clamp resumes standalone:
  // resolveCeresAnchorConstraint reads the winch count (:432) and the worldSite
  // target through the lookup, materializing it, and resume never
  // invalidates, so exit holds a materialized, fingerprint-valid hit.
  // Shipped delta 2 (ephemeral materialize per post-exit resolve, :75);
  // leaked-by-deleted-finally delta 0 (valid hit serves both resolves).
  const payload = savedAnchor(), h = anchorFixture(100);
  h.state.entities = countingMapOf(h.state.entities);
  const w = addWorldJobShip(h.state);
  restoreCombatState(h.state, payload, anchorResolver(h), {deferCeresAttachments: true});
  assert.equal(resumeCeresWorkfleetAttachments(h.state).restoredAttachments, 1);
  const fresh = {...w, hull: 0, occupantGeneration: 99, data: {...w.data}};
  h.state.entities.set(fresh.id, fresh);
  h.state.entityList[h.state.entityList.indexOf(w)] = fresh;
  const passesBefore = h.state.entities.passes;
  assert.equal(resolveWorldJobCombatRef(h.state, WREF, h.state.npcJobs), null);
  assert.equal(resolveWorldJobCombatRef(h.state, WREF, h.state.npcJobs), null);
  assert.ok(h.state.entities.passes - passesBefore >= 2,
    `resume finally released the hit (ephemeral materialize per resolve), got ${h.state.entities.passes - passesBefore} passes for 2 resolves`);
});

test('in-scope entities-size clause: Map-only spawn rebuilds before serving the mutated row', () => {
  // Mutant killed: dropping the entitiesSize comparison (:54) or the whole
  // fingerprint from restoreLookupValid (:51-57). First resolve materializes
  // (:135-136); a duplicate rec:0 twin spawns into the Map only (entities size
  // 5->6, list/payloads untouched) still inside the combatants section (no
  // yield/invalidate until :261). Pass count snapshots right after the spawn:
  // the size bust rebuilds on the first post-spawn resolve — the rec:1 outer
  // resolve below, or failing that the rec:0 re-resolve — in place (:99-103,
  // +1 values pass :75), sees two live matches and returns null (:312).
  // Stale serves [ships[0]] -> id 100, delta 0.
  const {state, ships} = worldJobFixture();
  state.entities = countingMapOf(ships.map(s => [s.id, s])); state.entityList = ships;
  let calls = 0, reId = 'unset', reDelta = -1, afterSpawnPasses = 0;
  const resolve = ref => {
    const id = ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
    calls++;
    if (calls === 1) {
      const twin = {...ships[0], id: 999, occupantGeneration: 6, data: {...ships[0].data}};
      state.entities.set(999, twin);
      afterSpawnPasses = state.entities.passes;
    }
    if (calls === 2) {
      reId = resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs);
      reDelta = state.entities.passes - afterSpawnPasses;
    }
    return id;
  };
  const payload = {entities: ships.slice(0, 5).map((_, i) => ({entityRef: worldJobRef(i)})), attachments: {byId: {}}, actions: {}};
  assert.equal(restoreCombatState(state, payload, resolve).restoredEntities, 5);
  assert.equal(reId, null, 'in-scope re-resolve sees the spawned duplicate, not the stale single match');
  assert.ok(reDelta >= 1, `entities-size bust rebuilt in scope (+1 materialize pass), got ${reDelta}`);
});

// Player incoming clamp (ownerRef player -> worldSite plate): restoreAttachments
// gates pending creation on playerOwnerEligible (:822), which reads
// residentCounts (:499, built from the list at :85) through restoreLookupFor.
// Pre-resolving the worldJob ship inside the resolver callback materializes the
// outer lookup before the list mutation, still in the attachments section.
function playerIncomingFixture() {
  const h = anchorFixture(100);
  h.state.entities = countingMapOf(h.state.entities);
  const player = {id: 50, type: 'ship', alive: true, hull: 100, occupantGeneration: 7,
    flags: {}, data: {}, pos: {x: 30, z: 40}};
  h.state.entities.set(player.id, player); h.state.entityList.push(player);
  h.state.playerId = player.id;
  const w = addWorldJobShip(h.state);
  const payload = {entities: [], actions: {}, attachments: {byId: {att_000009: {
    id: 'att_000009', state: 'active', defId: 'tether_standard', ownerRef: {kind: 'player'},
    targetRef: {kind: 'worldSite', siteId: C.siteId, payloadId: C.existing.section.payloadId,
      worldObjectId: C.identities.payload},
    controllerRef: null, sourceSocketId: 'socket_tether_spool', targetSocketId: 'socket_tether_anchor',
    sourceAnchorLocal: {x: 0, z: 0}, targetAnchorLocal: {x: 0, z: 0}, restLength: 12}}}};
  return {h, player, w, payload};
}
test('in-scope list-size clause: list-only duplicate rebuilds before the eligibility read', () => {
  // Mutant killed: dropping the entityListSize comparison (:55). After the
  // pre-resolve materializes residentCounts (player count 1, :85), a duplicate
  // player-id row pushes into the list only (same ref, length +1; Map size
  // unchanged). playerOwnerEligible (:499) then: shipped busts on list size,
  // rebuilds (+1 values pass :75), counts the player twice and refuses, so no
  // pending is created (:822). Stale (list-size dropped; entities size and
  // payloads-null still valid) reads count 1, creates pending, delta 0.
  const {h, player, w, payload} = playerIncomingFixture();
  let stage = null;
  const resolver = ref => {
    if (ref.kind === 'worldJob') return resolveWorldJobCombatRef(h.state, ref, h.state.npcJobs);
    if (!stage) {
      const preId = resolveWorldJobCombatRef(h.state, WREF, h.state.npcJobs);
      stage = {preId, passes: h.state.entities.passes};
      h.state.entityList.push({...player});
    }
    return ref.kind === 'player' ? player.id : null;
  };
  const it = restoreCombatStateSteps(h.state, payload, resolver);
  let r; do { r = it.next(); } while (!r.done && r.value !== 'combat-attachments-restored');
  assert.equal(stage.preId, w.id, 'pre-resolve materialized the lookup in scope');
  assert.equal(hasPendingCeresWorkfleetAttachments(h.state), false,
    'fresh residentCounts (player x2) refuses the incoming clamp in scope');
  assert.ok(h.state.entities.passes - stage.passes >= 1,
    `list-size bust rebuilt in scope (+1 materialize pass), got ${h.state.entities.passes - stage.passes}`);
  while (!(r = it.next()).done) { /* drain */ }
});

test('in-scope list-ref clause: same-length list swap rebuilds before the eligibility read', () => {
  // Mutant killed: dropping the entityList reference comparison (:55).
  // Same shape as the list-size pin, but the array is swapped for a new ref
  // at the same length with the plate slot replaced by a duplicate player-id
  // row. Shipped busts on the list reference, rebuilds (+1 pass), counts the
  // player twice and creates no pending; stale (list-ref dropped; both sizes
  // still match) reads count 1, creates pending, delta 0.
  const {h, player, w, payload} = playerIncomingFixture();
  let stage = null;
  const resolver = ref => {
    if (ref.kind === 'worldJob') return resolveWorldJobCombatRef(h.state, ref, h.state.npcJobs);
    if (!stage) {
      const preId = resolveWorldJobCombatRef(h.state, WREF, h.state.npcJobs);
      stage = {preId, passes: h.state.entities.passes};
      const list = [...h.state.entityList];
      list[list.indexOf(h.plate)] = {...player};
      h.state.entityList = list;
    }
    return ref.kind === 'player' ? player.id : null;
  };
  const it = restoreCombatStateSteps(h.state, payload, resolver);
  let r; do { r = it.next(); } while (!r.done && r.value !== 'combat-attachments-restored');
  assert.equal(stage.preId, w.id, 'pre-resolve materialized the lookup in scope');
  assert.equal(hasPendingCeresWorkfleetAttachments(h.state), false,
    'fresh residentCounts (player x2) refuses the incoming clamp in scope');
  assert.ok(h.state.entities.passes - stage.passes >= 1,
    `list-ref bust rebuilt in scope (+1 materialize pass), got ${h.state.entities.passes - stage.passes}`);
  while (!(r = it.next()).done) { /* drain */ }
});

test('in-scope entities-ref clause: same-size Map swap rebuilds before serving the mutated row', () => {
  // Mutant killed: dropping only the entities-ref conjunct
  // (lookup.entities === (entities||null)) at persistence.js:54, keeping the
  // entitiesSize comparison. The first resolve materializes
  // rec:0 -> [ships[0]] (:75), still inside the combatants section (no
  // yield/invalidate until :261). state.entities is then swapped for a new
  // CountingMap at identical size 5 (list ref/length untouched, payloads
  // still null): ships[4] leaves and a live duplicate rec:0 twin takes its
  // slot, every other row the same object. Shipped busts on the ref at the
  // :98 gate, rebuilds in place (:99-103, +1 values pass on the NEW map
  // :75), and the fresh index serves two live rec:0 rows -> null (:312).
  // Ref-drop mutant: every remaining conjunct still matches (size 5, same
  // list, payloads null), so it serves the stale single row; :314 passes
  // because the new Map still holds the same ships[0] object under 100, so
  // it returns 100 with delta 0. A hull-0 replacement row cannot carry the
  // result discrimination: :314 masks the stale serve to null too.
  const {state, ships} = worldJobFixture();
  state.entities = countingMapOf(ships.map(s => [s.id, s])); state.entityList = ships;
  let calls = 0, reId = 'unset', reDelta = -1, afterSwapPasses = 0;
  const resolve = ref => {
    const id = ref.kind === 'worldJob' ? resolveWorldJobCombatRef(state, ref, state.npcJobs) : null;
    calls++;
    if (calls === 1) {
      const twin = {...ships[0], id: 999, occupantGeneration: 6, data: {...ships[0].data}};
      const swapped = countingMapOf(ships.slice(0, 4).map(s => [s.id, s]).concat([[999, twin]]));
      state.entities = swapped;
      afterSwapPasses = swapped.passes;
    }
    if (calls === 2) {
      reId = resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs);
      reDelta = state.entities.passes - afterSwapPasses;
    }
    return id;
  };
  const payload = {entities: ships.slice(0, 5).map((_, i) => ({entityRef: worldJobRef(i)})), attachments: {byId: {}}, actions: {}};
  const summary = restoreCombatState(state, payload, resolve);
  assert.equal(reId, null, 'in-scope re-resolve sees the swapped-in duplicate, not the stale single match');
  assert.ok(reDelta >= 1, `entities-ref bust rebuilt in scope (+1 materialize pass on the new Map), got ${reDelta}`);
  assert.equal(summary.restoredEntities, 4, 'rec:4 body left with the swapped-out Map, so its outer resolve drops');
});

test('in-scope payloads clauses: lane size bust and lane ref bust rebuild winchCounts', () => {
  // Mutant killed: dropping the payloads clause (:56-57) from
  // restoreLookupValid. Payloads only feed winchCounts (:69-73 fresh lane;
  // :79-82 Map fallback), read by ceresWinchIdentityCount (:365-367) in anchor
  // eligibility (:432 === 1). The worldJob Map-identity recheck (:314) masks
  // stale service to null, so the pin reads winch freshness through a nested
  // serialize (live producer) judging a planted anchor clamp (:717 check):
  // fresh count 2 refuses the clamp, stale count 1 includes it.
  // Phase A (size conjunct): same lane array pushed to length 2 with a
  // duplicate winch identity. Shipped busts on payloadsSize, nested enter
  // rebuilds in place; nested delta = rebuild 1 (:75) + first-gather sequence
  // restamp 1 (buildAttachmentRefs queryTypes 'map') = 2. Size-drop or
  // clause-drop mutant: clamp present, delta 1 (restamp only).
  // Phase B (ref conjunct): lane swapped to a new same-length (2) array. The
  // size-only-drop mutant already died in phase A; a ref-only-drop mutant
  // (valid in phase B: stored size 2 === stored lane length 2) serves the
  // phase-A winchCounts with delta 0, while shipped rebuilds (+1 pass; the
  // gather restamp already happened in phase A).
  const h = anchorFixture(100);
  h.state.entities = countingMapOf(h.state.entities);
  const w = addWorldJobShip(h.state);
  h.state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: true, version: 1,
    _sourceList: h.state.entityList, _sourceLength: h.state.entityList.length,
    byType: new Map([['ship', new Set([w])], ['wreck', new Set([h.plate])],
      ['payload', new Set([h.anchor])]]),
    byTag: new Map(), _indexedIds: new Set([h.anchor.id, h.plate.id, w.id]),
    payloads: [h.anchor],
  };
  let firstId = 'unset', nestedA = null, deltaA = -1, nestedB = null, deltaB = -1;
  const resolver = ref => {
    const result = ref.kind === 'worldJob' ? resolveWorldJobCombatRef(h.state, ref, h.state.npcJobs) : null;
    if (firstId === 'unset') {
      firstId = result; // outer lookup materialized fresh: payloads stored, winch 1
      h.state.combat.attachments.byId.att_000001 = {...h.row};
      h.state.entityIndex.payloads.push({...h.anchor, id: 999});
      let before = h.state.entities.passes;
      nestedA = serializeCombatState(h.state);
      deltaA = h.state.entities.passes - before;
      h.state.entityIndex.payloads = [{...h.anchor, id: 998}, {...h.anchor, id: 997}];
      before = h.state.entities.passes;
      nestedB = serializeCombatState(h.state);
      deltaB = h.state.entities.passes - before;
    }
    return result;
  };
  const summary = restoreCombatState(h.state,
    {entities: [{entityRef: WREF}], attachments: {byId: {}}, actions: {}}, resolver);
  assert.equal(firstId, w.id, 'first resolve materialized the fresh lookup');
  assert.equal(summary.restoredEntities, 1);
  assert.equal(nestedA.attachments.byId.att_000001, undefined,
    'phase A: fresh winch count 2 refuses the anchor clamp in the nested serialize');
  assert.ok(deltaA >= 2, `phase A payloads-size bust rebuilt in scope (rebuild + restamp), got ${deltaA}`);
  assert.equal(nestedB.attachments.byId.att_000001, undefined,
    'phase B: fresh winch count 2 still refuses the anchor clamp');
  assert.ok(deltaB >= 1, `phase B payloads-ref bust rebuilt in scope (+1 pass), got ${deltaB}`);
});

test('standalone world-record lookup needs one Map walk and never retains an index', () => {
  const {state, ships} = worldJobFixture();
  state.entities = countingMapOf(ships.map(s => [s.id, s]));
  state.entityList = undefined;
  for (let i = 0; i < 2; i++) {
    const before = state.entities.passes;
    assert.equal(resolveWorldJobCombatRef(state, worldJobRef(0), state.npcJobs), 100);
    assert.equal(state.entities.passes - before, 1);
  }
});
