/**
 * X07 — shield and socket searches: indexed reads must return the SAME winner as the broad scans
 * they replaced, on every hard case the lifecycle can actually produce.
 *
 * Independently derived expectations (from the policy table, classifyBody, and the base scan
 * semantics — not from the new code):
 *   - overlapping panels: the NEAREST crossing wins; an exact tie keeps the first-registered pair
 *   - hostility is re-read live per crossing, same tick, no cache (relationOfSource contract)
 *   - a pair whose pending debits consume its energy stops covering; the next pair takes the hit
 *   - a severed endpoint removes cover in the same query; a dead owner fails closed (UNKNOWN)
 *     until the owning system retires the pair, after which no ghost cover remains and a
 *     redeployed pair (new id) is the only cover
 *   - the sweep resolves the attack source once, however many pairs it walks past
 *   - the span pass sees a hostile the stale lanes have lost, and the same hostile through the
 *     fresh lanes (planPylonDeploy occupied-span denial either way)
 *   - sockets: first free socket in sorted order wins; a consumed socket is skipped, a broken
 *     line frees its socket again, self never counts against a rebind, and the roster is
 *     enumerated once per revision — not once per socket per selection
 *   - playerTetherLink's fallback scan and resolveWinchBrace keep first-match-by-insertion order
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { shieldPylons, planPylonDeploy } from '../src/systems/shieldPylons.js';
import { PYLON_MODULE_ID, SHIELD_PYLON_DEF as DEF, PYLON_STATES as S, PYLON_DENIALS as DENY } from '../src/data/shieldPylons.js';
import {
  setPylonHostilityOracle, interceptSegment, relationOfSource,
} from '../src/combat/pylonShieldQuery.js';
import { makePanel, panelBounds } from '../src/combat/pylonShieldGeometry.js';
import {
  createAttachmentService, playerTetherLink, resolveWinchBrace,
} from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState, ensureCombatant } from '../src/combat/runtime.js';

// ── shield query fixtures (hand-built mirror; expectations from the policy table) ─────────────

const OWNER_ID = 900;
const SRC_ID = 901;

class CountingMap extends Map {
  constructor(entries) { super(entries); this.getCounts = new Map(); }
  get(key) {
    this.getCounts.set(key, (this.getCounts.get(key) || 0) + 1);
    return super.get(key);
  }
  resetCounts() { this.getCounts.clear(); }
  count(key) { return this.getCounts.get(key) || 0; }
}

function body(id, team, extra = {}) {
  return {
    id, team, alive: true, occupantGeneration: 1, type: 'ship',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, data: {}, ...extra,
  };
}

let endpointSeq = 5000;
function pairFixture(entities, id, ownerId, ax, az, bx, bz, { energy = 100, pending = 0 } = {}) {
  const aId = endpointSeq++; const bId = endpointSeq++;
  entities.set(aId, body(aId, 0, { type: 'fieldEmitter' }));
  entities.set(bId, body(bId, 0, { type: 'fieldEmitter' }));
  const panel = makePanel(ax, az, bx, bz, DEF.halfThickness);
  return {
    id, ownerId, state: S.ACTIVE, energy, capacity: 620, pending,
    a: { id: aId, life: 1 }, b: { id: bId, life: 1 },
    panel, prevPanel: panel, bounds: panelBounds(panel, DEF.endpointRadius + 6),
    moving: false, span: panel.len, inbox: [],
  };
}

function queryState(pairs, entities) {
  const mirror = {
    schemaVersion: 1, seq: 99, pairs: [...pairs], collapsing: [], inbox: [],
    blocking: pairs.length, version: 1, cooldownUntil: 0, lastDenial: null, lastContact: null,
  };
  return {
    entities,
    tick: 7,
    playerId: OWNER_ID,
    player: { tether: { active: false, targetId: null } },
    shieldPylons: mirror,
  };
}

function bootQuery() {
  // Deterministic oracle with the same shape as the engine's: hostile iff the subject is the
  // raiding side (team 1) facing a team-0 owner. Team flips on the live entity must be re-read.
  setPylonHostilityOracle((_state, owner, subject) => owner.team === 0 && subject.team === 1);
  const entities = new CountingMap();
  entities.set(OWNER_ID, body(OWNER_ID, 0));
  entities.set(SRC_ID, body(SRC_ID, 1));
  return entities;
}

// A shot from x=40 to x=160 at z=0 crosses every vertical panel below.
const SHOT = [40, 0, 160, 0];
function sweep(state, opts = null) {
  const hit = interceptSegment(state, 'projectile', SRC_ID, ...SHOT, 0, opts);
  return hit ? hit.pairId : null; // copy now: HIT is shared scratch
}

test('overlapping shields: nearest crossing wins in any registration order; exact ties keep the first pair', () => {
  const entities = bootQuery();
  const far = pairFixture(entities, 'pyl_far', OWNER_ID, 120, -60, 120, 60);
  const near = pairFixture(entities, 'pyl_near', OWNER_ID, 80, -60, 80, 60);
  const mid = pairFixture(entities, 'pyl_mid', OWNER_ID, 100, -60, 100, 60);
  const state = queryState([far, near, mid], entities);
  assert.equal(sweep(state), 'pyl_near', 'nearest t wins — not first-registered (far), not last-found (mid)');

  const tieA = pairFixture(entities, 'pyl_tieA', OWNER_ID, 100, -60, 100, 60);
  const tieB = pairFixture(entities, 'pyl_tieB', OWNER_ID, 100, -60, 100, 60);
  const tieState = queryState([tieA, tieB], entities);
  assert.equal(sweep(tieState), 'pyl_tieA', 'identical crossing t keeps the first-registered pair');
});

test('hostility flip mid-cover is re-read live on the next crossing, same tick', () => {
  const entities = bootQuery();
  const wall = pairFixture(entities, 'pyl_wall', OWNER_ID, 100, -60, 100, 60);
  const state = queryState([wall], entities);
  const source = entities.get(SRC_ID);

  assert.equal(sweep(state), 'pyl_wall', 'team-1 source is hostile: blocked');
  source.team = 0;
  assert.equal(sweep(state), null, 'same entity turned ally: passes on the very next crossing');
  assert.equal(state.tick, 7, 'no tick boundary hid the flip');
  source.team = 1;
  assert.equal(sweep(state), 'pyl_wall', 'turned hostile again: blocked again');
  assert.equal(relationOfSource(state, wall, SRC_ID, 1, 1), 'hostile');
  source.team = 0;
  assert.equal(relationOfSource(state, wall, SRC_ID, 1, 1), 'ally');
});

test('consumed pair stops covering: pending debits against the pool hand the hit to the next wall', () => {
  const entities = bootQuery();
  const near = pairFixture(entities, 'pyl_near', OWNER_ID, 80, -60, 80, 60, { energy: 10, pending: 10 });
  const far = pairFixture(entities, 'pyl_far', OWNER_ID, 120, -60, 120, 60, { energy: 50, pending: 0 });
  const state = queryState([near, far], entities);
  assert.equal(sweep(state), 'pyl_far', 'near pair fully committed (10 pending of 10): far pair answers');
  far.pending = 50;
  assert.equal(sweep(state), null, 'both pairs consumed: nothing covers');
  near.pending = 0;
  assert.equal(sweep(state), 'pyl_near', 'near pair refunded (pending cleared): it covers again');
});

test('severed endpoint removes cover in the same query; dead owner fails closed until retire; redeploy leaves no ghost', () => {
  const entities = bootQuery();
  const wall = pairFixture(entities, 'pyl_wall', OWNER_ID, 100, -60, 100, 60);
  const state = queryState([wall], entities);

  const endpointA = entities.get(wall.a.id);
  endpointA.alive = false;
  assert.equal(sweep(state), null, 'endpoint severed: pairBlocking fails this same query, no tick wait');
  endpointA.alive = true;

  const owner = entities.get(OWNER_ID);
  owner.alive = false;
  assert.equal(relationOfSource(state, wall, SRC_ID), 'unknown', 'dead owner: relation cannot be proven friendly');
  assert.equal(sweep(state), 'pyl_wall', 'fail-closed: UNKNOWN blocks until the owning system retires the pair');
  owner.alive = true;

  // Retire + redeploy the same span under a new pair id (the system's atomic teardown does both
  // to the pairs array and the blocking count; the query must see exactly the new pair).
  state.shieldPylons.pairs.splice(0, state.shieldPylons.pairs.length);
  state.shieldPylons.blocking = 0;
  assert.equal(sweep(state), null, 'retired: no ghost cover from the previous deployment');
  const redeployed = pairFixture(entities, 'pyl_new', OWNER_ID, 100, -60, 100, 60);
  state.shieldPylons.pairs.push(redeployed);
  state.shieldPylons.blocking = 1;
  assert.equal(sweep(state), 'pyl_new', 'redeployed pair is the only cover — no double-count with the retired id');
});

test('one sweep resolves the attack source once, however many pairs it walks past', () => {
  const entities = bootQuery();
  const state = queryState([
    pairFixture(entities, 'pyl_far', OWNER_ID, 120, -60, 120, 60),
    pairFixture(entities, 'pyl_near', OWNER_ID, 80, -60, 80, 60),
    pairFixture(entities, 'pyl_mid', OWNER_ID, 100, -60, 100, 60),
  ], entities);
  entities.resetCounts();
  assert.equal(sweep(state), 'pyl_near');
  assert.equal(entities.count(SRC_ID), 1, 'source lookup is per-sweep, not per-pair (base: once per candidate pair)');
  assert.equal(entities.count(OWNER_ID), 3, 'owner is still read live per pair — relations stay per-pair');
});

test('shared source, per-pair owners: a dead hostile source with a friendly fallback passes its own side wall and stops at the far one', () => {
  const entities = bootQuery();
  // Near wall belongs to a team-1 owner; the far wall to the team-0 owner. The (dead) source resolves
  // to the team-only PSEUDO (pylonShieldQuery.js:118-128): stamped team 1 it is an ally to the near
  // wall and hostile to the far wall; stamped team 0 it is an ally to the far wall but NOT an ally to
  // the near wall — different teams resolve neutral (pylonShieldPolicy.js:94-96), and a PSEUDO neutral
  // fails closed to unknown (pylonShieldQuery.js:141), which a projectile cannot pass (:47).
  entities.set(902, body(902, 1));
  const near = pairFixture(entities, 'pyl_near', 902, 80, -60, 80, 60);
  const far = pairFixture(entities, 'pyl_far', OWNER_ID, 120, -60, 120, 60);
  const state = queryState([near, far], entities);
  entities.get(SRC_ID).alive = false;
  assert.equal(sweep(state, { fallbackTeam: 1 }), 'pyl_far', 'passes the ally wall, stopped by the hostile-relation wall');
  assert.equal(sweep(state, { fallbackTeam: 0 }), 'pyl_near', 'team-0 stamp: ally passes the far (team-0) wall, but the near (team-1) wall is no pass — resolveRelation gives neutral for different teams (pylonShieldPolicy.js:95-96), relationForSubject fails a PSEUDO neutral closed to unknown (pylonShieldQuery.js:141), and projectile+unknown blocks (pylonShieldPolicy.js:47); only owner/ally/neutral-from-a-live-subject pass, so the near wall is the first hit');
});

// ── span pass through the real system: fresh lanes and stale-index walk agree ──────────────────

const COOLDOWN_TICKS = Math.ceil(DEF.deployCooldownS * 60) + 3;

function bootSim() {
  const sim = createSimulation({ seed: 70707, bus: createBus(), systems: [shieldPylons] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  state.player.credits = 5000;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', fittings: [PYLON_MODULE_ID] },
  });
  state.playerId = player.id;
  return { sim, state, player };
}

function pressDeploy(sim, state, aim) {
  state.input.aimWorld = { x: aim.x, z: aim.z };
  state.input.actions.deployShieldPylon = true;
  sim.step();
}

function hostileShip(sim, x, z) {
  return sim.spawn({
    type: 'ship', team: 1, pos: { x, z }, radius: 10, collides: true, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 100, hullMax: 100, flightModel: { inertia: 40 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 10, mass: 14, inertiaY: 42, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship', encounter: true },
  });
}

test('span pass: a hostile in the span denies the second endpoint through fresh lanes AND through the stale-index walk', () => {
  const { sim, state } = bootSim();
  pressDeploy(sim, state, { x: 100, z: -60 }); // first endpoint down
  for (let i = 0; i < COOLDOWN_TICKS; i++) sim.step();

  const blocker = hostileShip(sim, 100, 0); // standing in the planned span x=100, z -60..60
  sim.step(); sim.step();
  state.input.aimWorld = { x: 100, z: 60 };
  let plan = planPylonDeploy(state);
  assert.equal(plan.op, 'denied');
  assert.equal(plan.reason, DENY.occupiedSpan, 'hostile hull in the span holds the link (indexed lanes agree with the walk)');

  // Index goes stale AND loses the blocker from its type lane (a foreign roster write core has
  // not reconciled): the lane alone no longer contains the hostile, the entity list still does.
  // The freshness guard must route to the walk; a lane-only reader would wrongly allow the link.
  const savedLength = state.entityIndex._sourceLength;
  state.entityIndex._sourceLength = -1;
  state.entityIndex.byType?.get('ship')?.delete(blocker);
  try {
    plan = planPylonDeploy(state);
    assert.equal(plan.op, 'denied');
    assert.equal(plan.reason, DENY.occupiedSpan, 'stale index falls back to the walk: the lane-invisible hostile still denies');
  } finally {
    state.entityIndex._sourceLength = savedLength;
  }

  blocker.alive = false;
  plan = planPylonDeploy(state);
  assert.equal(plan.op, 'second', 'with the span clear the same plan links the second endpoint');
});

// ── attachment sockets (hand harness, massline-controlled pattern) ─────────────────────────────

const SOCKET_DEF = {
  id: 'attachment_x07_test',
  version: 1,
  sourceSocketTags: ['tether'],
  targetSocketTags: ['tether'],
  ownership: { policy: 'initiator', transferable: false },
  break: { maxTension: 500, maxImpulse: 250, graceTicks: 1 },
  spring: { K: 120, zeta: 0.8, captureS: 0.25 },
  cues: { created: 'combat.attachment.created', broken: 'combat.attachment.broken' },
};
const LIMITED_DEF = { ...SOCKET_DEF, id: 'attachment_x07_limited', limits: { maxPerOwner: 1 } };

function attachEntity(id, type, x, z) {
  return {
    id, type, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius: type === 'ship' ? 8 : 12, mass: type === 'ship' ? 40 : 240, data: {},
  };
}

function attachHarness({ enumerationCounter = null, brokenRows = 0 } = {}) {
  const player = attachEntity(1, 'ship', 0, 0);
  const targetA = attachEntity(2, 'asteroid', 80, 0);
  const targetB = attachEntity(3, 'asteroid', 140, 30);
  const entities = new Map([[1, player], [2, targetA], [3, targetB]]);
  const state = {
    tick: 12, simTime: 0.2, playerId: 1, entities, entityList: [...entities.values()],
  };
  ensureCombatState(state);
  const catalog = createCombatCatalog({ attachments: [SOCKET_DEF, LIMITED_DEF] });

  // Seed each target with two single-capacity 'tether' sockets, inserted socket_b BEFORE
  // socket_a: sorted order (socket_a first) is the base winner order, insertion order is not.
  const seedSockets = (entity) => {
    const runtime = ensureCombatant(state, entity, catalog);
    runtime.sockets = {
      socket_b: { id: 'socket_b', tags: ['tether'], localPos: [0, 0], maxAttachments: 1 },
      socket_a: { id: 'socket_a', tags: ['tether'], localPos: [0, 0], maxAttachments: 1 },
    };
    return runtime;
  };
  const runtimeA = seedSockets(targetA);
  const runtimeB = seedSockets(targetB);

  // The player's own source sockets get generous caps so socket refusals in these tests always
  // come from the TARGET side under test, never from the default ship profile's hull socket.
  const playerRuntime = ensureCombatant(state, player, catalog);
  playerRuntime.sockets = {
    socket_src_a: { id: 'socket_src_a', tags: ['tether'], localPos: [0, 0], maxAttachments: 4 },
    socket_src_b: { id: 'socket_src_b', tags: ['tether'], localPos: [0, 0], maxAttachments: 4 },
  };

  if (brokenRows > 0 || enumerationCounter) {
    const rows = {};
    for (let i = 0; i < brokenRows; i++) {
      rows[`att_broken_${i}`] = { id: `att_broken_${i}`, ownerId: 1, targetId: 2, state: 'broken', brokenTick: i };
    }
    state.combat.attachments.byId = enumerationCounter
      ? new Proxy(rows, { ownKeys(t) { enumerationCounter.n++; return Reflect.ownKeys(t); } })
      : rows;
    state.combat.attachments.revision = 1;
  }

  const physics = {
    creates: [], cuts: [],
    createAttachment(spec) { this.creates.push({ ...spec }); return { id: `joint-${this.creates.length}` }; },
    cutAttachment() { return true; },
    getAttachmentTelemetry() { return { tension: 0, impulse: 0, yank: 0 }; },
    setAttachmentReel() { return true; },
  };
  const service = createAttachmentService({
    state, catalog, helpers: { combatPhysics: physics }, bus: { emit() {} },
  });
  return { state, catalog, player, targetA, targetB, runtimeA, runtimeB, physics, service };
}

test('sockets: first free socket in sorted order wins; consumed sockets are skipped, then refused', () => {
  const h = attachHarness();
  const first = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(first.ok, true);
  assert.equal(first.attachment.targetSocketId, 'socket_a', 'sorted-first free socket, not insertion-first (socket_b) and not last-match');

  const second = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(second.ok, true);
  assert.equal(second.attachment.targetSocketId, 'socket_b', 'socket_a consumed by a live line: next attacker takes socket_b');

  const third = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.deepEqual(third, { ok: false, reason: 'target_socket_unavailable' }, 'both sockets consumed: refused, no double-booking');
  assert.equal(h.service.targetSocketBlocker(SOCKET_DEF.id, 2), 'target_socket_unavailable');

  assert.equal(h.service.cut(first.attachment.id, 1, 'pilot_cut').ok, true);
  assert.equal(h.service.targetSocketBlocker(SOCKET_DEF.id, 2), null, 'cut line frees its socket for the aim tag');
  const again = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(again.ok, true);
  assert.equal(again.attachment.targetSocketId, 'socket_a', 'redeploy reuses the freed socket — the broken line consumes nothing');
});

test('sockets: a maxAttachments-2 socket serves two lines before the next socket answers', () => {
  const h = attachHarness();
  h.runtimeA.sockets.socket_a.maxAttachments = 2;
  const one = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  const two = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  const three = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(one.attachment.targetSocketId, 'socket_a');
  assert.equal(two.attachment.targetSocketId, 'socket_a', 'count 1 < cap 2: still the first socket');
  assert.equal(three.attachment.targetSocketId, 'socket_b', 'count 2 = cap: move on');
});

test('sockets: a rebind never counts the line against itself', () => {
  const h = attachHarness();
  delete h.runtimeA.sockets.socket_b; // only socket_a remains, and the line itself holds it
  const created = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(created.ok, true);
  const rebound = h.service.rebind(created.attachment.id, 1, {});
  assert.equal(rebound.ok, true, 'self-ignored selection keeps the sole socket');
  assert.equal(rebound.attachment.targetSocketId, 'socket_a');
});

test('owner limit: early-exit count reaches the same verdicts as the full filter, self excluded on rebind', () => {
  const h = attachHarness();
  const created = h.service.create({ defId: LIMITED_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(created.ok, true);
  const denied = h.service.create({ defId: LIMITED_DEF.id, ownerId: 1, targetId: 3 });
  assert.deepEqual(denied, { ok: false, reason: 'owner_attachment_limit' }, 'second live line over maxPerOwner=1 is refused before socket work');
  const rebound = h.service.rebind(created.attachment.id, 1, { targetId: 3 });
  assert.equal(rebound.ok, true, 'rebind excludes the moving line itself from the owner count');
  assert.equal(rebound.attachment.targetId, 3);
});

test('socket selection enumerates the roster once per revision, not once per socket per selection', () => {
  const counter = { n: 0 };
  const h = attachHarness({ enumerationCounter: counter, brokenRows: 40 });
  const first = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(first.ok, true);
  assert.equal(first.attachment.targetSocketId, 'socket_a');
  const second = h.service.create({ defId: SOCKET_DEF.id, ownerId: 1, targetId: 2 });
  assert.equal(second.ok, true);
  assert.equal(second.attachment.targetSocketId, 'socket_b', 'second create sees the first line’s consumption (revision bump re-reads)');
  assert.ok(counter.n <= 2, `roster enumerated ${counter.n} times across two creates (base: once per socket per selection, ≥8); cached read must stay ≤2`);
});

test('playerTetherLink fallback returns the first-inserted player line; the hint still wins first', () => {
  const line = (id) => ({
    id, ownerId: 1, targetId: 9, sourceSocketId: 'socket_x', state: 'active', defId: 'tether_standard',
  });
  const state = {
    playerId: 1,
    player: { tether: { active: false, attachmentId: null } },
    combat: {
      attachments: { byId: { att_first: line('att_first'), att_second: line('att_second') } },
      entities: { 1: { sockets: { socket_x: { id: 'socket_x', tags: ['tether_spool'] } } } },
    },
  };
  assert.equal(playerTetherLink(state, null).id, 'att_first', 'fallback scan order is byId insertion order — first match, never last');
  assert.equal(playerTetherLink(state, 'att_second').id, 'att_second', 'explicit attachedId hint is honoured before the scan');
});

test('resolveWinchBrace returns the first qualifying line in roster order', () => {
  const hull = { id: 7, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const anchor = (id, x, z) => ({
    id, type: 'asteroid', alive: true, pos: { x, z }, vel: { x: 0, z: 0 },
    physicsBody: { mass: 2000 },
  });
  const entities = new Map([[7, hull], [8, anchor(8, 100, 0)], [9, anchor(9, 0, 100)]]);
  const byId = {
    att_first: { id: 'att_first', state: 'active', defId: 'tether_standard', ownerId: 7, targetId: 8, restLength: 100 },
    att_second: { id: 'att_second', state: 'active', defId: 'tether_standard', ownerId: 7, targetId: 9, restLength: 100 },
  };
  const state = { entities, combat: { attachments: { byId } } };
  const brace = resolveWinchBrace(state, 7);
  assert.equal(brace.attachment.id, 'att_first', 'both lines qualify (massive anchor, taut): first in roster order wins');
  assert.equal(brace.anchor.id, 8);
});
