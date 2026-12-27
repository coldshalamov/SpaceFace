// Packet T04 — latch eligibility, readable denial reasons, duplicate attach, save/load, determinism.
// Pure node harness (no Rapier). Exercises tetherGameplay + real attachment authority with a
// stub combatPhysics port. Does not edit forbidden physics owners.

import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  createAttachmentService,
  effectiveTetherPolicy,
  rebasePersistedTetherPolicy,
} from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState, noteAttachmentRosterChanged } from '../src/combat/runtime.js';
import { serializeCombatState, restoreCombatState } from '../src/combat/persistence.js';
import { rankMasslineIntent } from '../src/combat/masslineTargetScoring.js';
import { isAttachable, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { denialPillPaintText, resolveMasslineBracketRead } from '../src/ui/line/model.js';
import { cadenceAxis } from '../src/systems/masslineControlLaw.js';

const DT = 1 / 60;
const TETHER_DEF = { maxLength: 390, minLength: 18, reelRate: 69 };

function stepTether(h) {
  buildStepSpatialQuery(h.state);
  return h.system.update(DT, h.state);
}

function player(overrides = {}) {
  return {
    id: 1,
    type: 'ship',
    team: 0,
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    mass: 16,
    maxSpeed: 218,
    flags: {},
    ...overrides,
  };
}

function hostileShip(id, overrides = {}) {
  const base = {
    id,
    type: 'ship',
    team: 1,
    alive: true,
    pos: { x: 200, z: 0 },
    vel: { x: 0, z: 60 },
    radius: 12,
    mass: 500,
    data: {
      ai: { archetype: 'pirate' },
      combat: { targetId: null, lockTarget: null },
    },
  };
  return mergeEntity(base, overrides);
}

function allyShip(id, overrides = {}) {
  return mergeEntity({
    id,
    type: 'ship',
    team: 0,
    alive: true,
    pos: { x: 180, z: 20 },
    vel: { x: 0, z: 40 },
    radius: 12,
    mass: 500,
    data: { ai: { passive: true }, combat: {} },
  }, overrides);
}

function wingmanShip(id, overrides = {}) {
  return mergeEntity({
    id,
    type: 'ship',
    team: 0,
    alive: true,
    pos: { x: 160, z: -10 },
    vel: { x: 0, z: 0 },
    radius: 10,
    mass: 80,
    data: { isWingman: true, ai: { passive: true }, combat: {} },
  }, overrides);
}

function station(id, overrides = {}) {
  return mergeEntity({
    id,
    type: 'station',
    team: 0,
    alive: true,
    pos: { x: 150, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 40,
    mass: 5000,
    data: {},
  }, overrides);
}

function asteroid(id, overrides = {}) {
  return mergeEntity({
    id,
    type: 'asteroid',
    team: null,
    alive: true,
    pos: { x: 220, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 14,
    mass: 640,
    collides: true,
    data: {},
  }, overrides);
}

function mergeEntity(base, overrides) {
  return {
    ...base,
    ...overrides,
    pos: { ...base.pos, ...(overrides.pos || {}) },
    vel: { ...base.vel, ...(overrides.vel || {}) },
    data: {
      ...(base.data || {}),
      ...(overrides.data || {}),
      ai: { ...(base.data?.ai || {}), ...(overrides.data?.ai || {}) },
      combat: { ...(base.data?.combat || {}), ...(overrides.data?.combat || {}) },
    },
  };
}

function stubCombatPhysics() {
  const joints = new Map();
  return {
    createAttachment(input) {
      const handle = {
        id: input.attachmentId,
        attachmentId: input.attachmentId,
        ownerId: input.ownerId,
        targetId: input.targetId,
      };
      joints.set(input.attachmentId, handle);
      return handle;
    },
    cutAttachment(input) {
      joints.delete(input.attachmentId);
      return true;
    },
    setAttachmentReel() { return true; },
    getAttachmentTelemetry() { return null; },
    _joints: joints,
  };
}

function buildHarness(contacts, options = {}) {
  const p = options.player || player();
  const entityList = [p, ...contacts];
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const state = {
    mode: 'flight',
    simTime: options.simTime ?? 1,
    tick: options.tick ?? 60,
    playerId: p.id,
    player: {
      heat: 0,
      targetId: options.targetId ?? null,
      tether: { active: false, targetId: null, strain: 0, load: 0, attachmentId: null, restLength: 0, phase: 'slack' },
      ...(options.playerState || {}),
    },
    entities,
    entityList,
    input: {
      aimWorld: options.aimWorld || { x: 200, z: 0 },
      aimAngle: options.aimAngle ?? 0,
      tetherMode: options.tetherMode || null,
      actions: {
        tetherFire: false,
        tetherCut: false,
        reelDelta: 0,
        ...(options.actions || {}),
      },
    },
    combat: null,
  };
  ensureCombatState(state);

  const bus = createBus();
  const events = {
    latched: [],
    denied: [],
    cut: [],
    cutDenied: [],
    released: [],
    broke: [],
    reel: [],
    lineControlDenied: [],
    toasts: [],
  };
  bus.on('tether:latched', (payload) => events.latched.push(clone(payload)));
  bus.on('tether:latchDenied', (payload) => events.denied.push(clone(payload)));
  bus.on('tether:cut', (payload) => events.cut.push(clone(payload)));
  bus.on('tether:cutDenied', (payload) => events.cutDenied.push(clone(payload)));
  bus.on('tether:released', (payload) => events.released.push(clone(payload)));
  bus.on('tether:broke', (payload) => events.broke.push(clone(payload)));
  bus.on('tether:reel', (payload) => events.reel.push(clone(payload)));
  bus.on('tether:lineControlDenied', (payload) => events.lineControlDenied.push(clone(payload)));
  bus.on('toast', (payload) => events.toasts.push(clone(payload)));

  const catalog = createCombatCatalog();
  const helpers = { combatPhysics: stubCombatPhysics() };
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const registry = {
    get(name) {
      if (name === 'actions') return { kernel };
      if (name === 'input') return options.inputSystem;
      if (name === 'combat') return { kernel };
      return null;
    },
  };

  const system = Object.assign({}, tetherGameplay);
  system.init({ state, bus, helpers, registry });

  return { state, p, bus, events, system, attachments, kernel, helpers, catalog };
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function fireLatch(h, actions = {}) {
  h.state.input.actions = {
    tetherFire: true,
    tetherCut: false,
    reelDelta: 0,
    ...actions,
  };
  stepTether(h);
  h.state.input.actions.tetherFire = false;
  h.state.input.actions.tetherCut = false;
}

function tapCut(h) {
  // F-toggle while attached: input sets tetherCut on the same edge; cut needs a non-held reel
  // and a later tick so the tap window can release.
  h.state.input.actions = { tetherFire: false, tetherCut: true, massline: { cut: true }, reelDelta: 0 };
  stepTether(h);
  h.state.tick += 1;
  h.state.simTime += DT;
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  stepTether(h);
}

// ── §1 eligibility matrix ──────────────────────────────────────────────────────────────────────

test('T04 §1: scoring stays explainable while direct Massline attachment accepts physical objects', () => {
  // Pure scorer matrix (mirrors what tetherGameplay ownershipOf feeds).
  const p = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const h = { id: 'h', pos: { x: 200, z: 0 }, vel: { x: 0, z: 60 }, mass: 500, radius: 12 };
  const a = { id: 'a', pos: { x: 200, z: 0 }, vel: { x: 0, z: 60 }, mass: 500, radius: 12 };
  const own = { id: 'own', pos: { x: 200, z: 0 }, vel: { x: 0, z: 60 }, mass: 500, radius: 12 };
  const st = { id: 'st', pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, mass: 5000, radius: 40 };

  const ranked = rankMasslineIntent(p, [a, h, own, st], {
    maxRange: 390,
    aim: { active: true, point: { x: 200, z: 0 } },
    ownershipOf: (t) => {
      if (t.id === 'own') return 'own';
      if (t.id === 'st') return 'station';
      if (t.id === 'h') return 'hostile';
      if (t.id === 'a') return 'ally';
      return 'neutral';
    },
    isHostile: (t) => t.id === 'h',
  });
  assert.equal(ranked[0].id, 'h', 'hostile outranks comparable ally/neutral');
  const allyRec = ranked.find((r) => r.id === 'a');
  assert.ok(allyRec.score > 0, 'ally remains eligible');
  assert.ok(allyRec.score < ranked[0].score, 'ally is damped below hostile');
  assert.equal(ranked.find((r) => r.id === 'own').rating, 'protected');
  assert.equal(ranked.find((r) => r.id === 'st').rating, 'protected');

  // Runtime attachment is physical, not ownership/category policy.
  {
    const stn = station(10, { pos: { x: 150, z: 0 } });
    const harness = buildHarness([stn], { aimWorld: { x: 150, z: 0 } });
    fireLatch(harness);
    assert.equal(harness.events.latched[0]?.targetId, stn.id, 'station must latch');
    assert.equal(harness.events.denied.length, 0);
  }

  // The player can deliberately move even an owned/wingman physical body.
  {
    const wing = wingmanShip(11, { pos: { x: 140, z: 0 } });
    const harness = buildHarness([wing], { aimWorld: { x: 140, z: 0 } });
    fireLatch(harness);
    assert.equal(harness.events.latched[0]?.targetId, wing.id);
    assert.equal(harness.events.denied.length, 0);
  }

  // Runtime: ally alone is eligible and latches.
  {
    const ally = allyShip(12, { pos: { x: 170, z: 0 }, vel: { x: 0, z: 50 } });
    const harness = buildHarness([ally], { aimWorld: { x: 170, z: 0 } });
    fireLatch(harness);
    assert.equal(harness.events.denied.length, 0, `ally should not deny: ${JSON.stringify(harness.events.denied)}`);
    assert.equal(harness.events.latched.length, 1);
    assert.equal(harness.events.latched[0].targetId, ally.id);
  }

  // Peers at IDENTICAL geometry are separated by score, and the result is deterministic.
  //
  // This block used to assert the ally (lower entity id) won, "by stable id, not combat category".
  // That was only ever true because the live latch never consulted the scorer — it was
  // nearest-body-by-distance and fell back to id order on an exact tie. The scored acquisition path
  // is now wired through (_refreshAcquisitionPreview -> _consumeAcquisitionReceipt), and it ranks a
  // hostile above a comparable ally by design: that is the same ruling this very test pins on the
  // pure scorer 40 lines above (`hostile outranks comparable ally/neutral`). Two identical peers
  // differing only in hostility must therefore resolve by hostility, not by which one was spawned
  // first. Determinism — the property the old wording was actually protecting — is asserted
  // directly instead of being inferred from id ordering.
  {
    const runOnce = () => {
      const foe = hostileShip(1002, { pos: { x: 200, z: 0 }, vel: { x: 0, z: 60 } });
      const friend = allyShip(1001, { pos: { x: 200, z: 0 }, vel: { x: 0, z: 60 } });
      const harness = buildHarness([friend, foe], { aimWorld: { x: 200, z: 0 } });
      fireLatch(harness);
      return harness.events.latched;
    };
    const first = runOnce();
    assert.equal(first.length, 1);
    assert.equal(first[0].targetId, 1002,
      'peers identical in position, velocity, mass and radius resolve by score, and the hostile wins');
    assert.deepEqual(runOnce(), first, 'the tie-break is deterministic across identical runs');
  }

  // The reach ring: the Line may START this far past its real length —
  // maxLength × (1 + INPUT_WINDOWS.rangeMarginFrac) = 390 × 1.12 = 436.8 — plus the body radius,
  // for ranking, preview and press alike. With a 20-radius body: center-at-390 latches;
  // surface-inside-ring at center 410 latches (its surface sits at 390); the body is out beyond
  // 436.8 + 20 = 456.8.
  {
    const rockAt = asteroid(15, { pos: { x: 390, z: 0 }, radius: 20, mass: 640 });
    const h = buildHarness([rockAt], { aimWorld: { x: 390, z: 0 } });
    fireLatch(h);
    assert.equal(h.events.latched.length, 1, 'center exactly at maxLength latches');
    assert.equal(h.events.latched[0].targetId, rockAt.id);
  }
  {
    const rockSurf = asteroid(16, { pos: { x: 410, z: 0 }, radius: 20, mass: 640 });
    const h = buildHarness([rockSurf], { aimWorld: { x: 410, z: 0 } });
    fireLatch(h);
    assert.equal(h.events.denied.length, 0, `surface-within must latch: ${JSON.stringify(h.events.denied)}`);
    assert.equal(h.events.latched.length, 1, 'surface exactly at maxLength remains latchable');
    assert.equal(h.events.latched[0].targetId, rockSurf.id);
  }
  {
    // An exclusive Focus lease cannot claim a body outside the reach ring.
    const foeBeyond = hostileShip(17, { pos: { x: 460, z: 0 }, radius: 20, mass: 500 });
    const h = buildHarness([foeBeyond], {
      aimWorld: { x: 460, z: 0 },
      targetId: foeBeyond.id,
      playerState: {
        flybyFocus: { active: true, targetId: foeBeyond.id, until: 99, latchScale: 1 },
      },
    });
    fireLatch(h);
    assert.equal(h.events.latched.length, 0);
    assert.equal(h.events.denied[0]?.reason, 'no-target');
    assert.equal(h.events.denied[0]?.targetId, undefined);
  }

  // Nearest-mode remains the same physical fallback and does not add policy gates.
  {
    const stn = station(18, { pos: { x: 150, z: 0 } });
    const h = buildHarness([stn], { aimWorld: { x: 150, z: 0 }, tetherMode: 'nearest' });
    fireLatch(h);
    assert.equal(h.events.latched[0]?.targetId, stn.id);
    assert.equal(h.events.denied.length, 0);
  }
  {
    const wing = wingmanShip(19, { pos: { x: 140, z: 0 } });
    const h = buildHarness([wing], { aimWorld: { x: 140, z: 0 }, tetherMode: 'nearest' });
    fireLatch(h);
    assert.equal(h.events.latched[0]?.targetId, wing.id);
    assert.equal(h.events.denied.length, 0);
  }
  {
    const ally = allyShip(22, { pos: { x: 160, z: 0 }, vel: { x: 0, z: 50 } });
    const h = buildHarness([ally], { aimWorld: { x: 160, z: 0 }, tetherMode: 'nearest' });
    fireLatch(h);
    assert.equal(h.events.denied.length, 0, `ally-nearest should latch: ${JSON.stringify(h.events.denied)}`);
    assert.equal(h.events.latched.length, 1);
    assert.equal(h.events.latched[0].targetId, ally.id);
  }

  // A deliberate scanner selection of a released World Site payload outranks stale navigation
  // state, so the public Tab + Space delivery path does not need an internal entity-id fixture.
  {
    const payload = {
      id: 23,
      type: 'payload',
      alive: true,
      pos: { x: 145, z: 30 },
      vel: { x: 0, z: 0 },
      radius: 6,
      mass: 180,
      collides: false,
      data: {
        role: 'world_site_payload',
        worldSiteTargetable: true,
        worldRecordId: 'world_site_test/payload/coil',
      },
    };
    const nearerRock = asteroid(24, { pos: { x: 70, z: 0 } });
    const staleRoute = asteroid(25, { pos: { x: 90, z: 0 } });
    const h = buildHarness([nearerRock, staleRoute, payload], {
      targetId: payload.id,
      aimWorld: { x: nearerRock.pos.x, z: nearerRock.pos.z },
    });
    h.state.nav = { waypoint: { targetEntityId: staleRoute.id } };
    fireLatch(h);
    assert.equal(h.events.denied.length, 0);
    assert.equal(h.events.latched[0]?.targetId, payload.id);
  }
});

test('a tier-zero opening Massline can still latch a physical boulder-class anchor', () => {
  for (const tetherMode of [null, 'nearest']) {
    const rock = asteroid(19, { pos: { x: 120, z: 0 }, radius: 14, mass: 640 });
    const h = buildHarness([rock], {
      aimWorld: { x: rock.pos.x, z: rock.pos.z },
      tetherMode,
    });
    h.state.rockCore = { tier: 0 };

    fireLatch(h);

    assert.equal(h.events.denied.length, 0, `tier-zero ${tetherMode || 'scored'} latch was denied`);
    assert.equal(h.events.latched.length, 1, `tier-zero ${tetherMode || 'scored'} latch must attach`);
    assert.equal(h.events.latched[0]?.targetId, rock.id);
  }
});

test('transient projectiles and effects are not Massline targets unless explicitly opted in', () => {
  const base = {
    alive: true,
    pos: { x: 40, z: 0 },
  };
  assert.equal(isAttachable({ ...base, id: 31, type: 'projectile' }, 1), false);
  assert.equal(isAttachable({ ...base, id: 32, type: 'fx' }, 1), false);
  // The renderer is part of eligibility: a projectile the visual factory does not draw (the bare
  // fixture resolves to the default energy-card recipe) is never ropable, even with the explicit
  // authoring flag. A drawn round (the missile mesh) may opt in.
  const drawnRound = {
    ...base,
    id: 33,
    type: 'projectile',
    data: { weaponId: 'missile', masslineTetherable: true },
  };
  assert.equal(isAttachable(drawnRound, 1), true,
    'an authored physical projectile the renderer draws may opt in');
  assert.equal(isAttachable({ ...drawnRound, data: { weaponId: 'missile' } }, 1), false,
    'the transient gate still governs a drawn projectile that does not opt in');
  assert.equal(isAttachable({ ...base, id: 34, type: 'unregistered-world-object' }, 1), true,
    'durable world objects must not require a central eligibility-list edit');
});

test('without telemetry a taut line mirrors the spring submitted at latch, including its fitted head', () => {
  for (const [isPlayer, head] of [[true, null], [true, 'tractor'], [true, 'elastic_whip'], [false, null]]) {
    const rock = asteroid(20, { pos: { x: 120, z: 0 } });
    const h = buildHarness([rock], {
      aimWorld: rock.pos,
      player: player({ isPlayer, data: { derived: { masslineHeadId: head } } }),
    });
    const physics = h.helpers.combatPhysics;
    const create = physics.createAttachment;
    let captureS;
    physics.createAttachment = input => {
      captureS = input.spring.captureS;
      return create(input);
    };
    fireLatch(h);
    assert.equal(h.events.latched.length, 1);
    assert.ok(captureS > 0 && captureS < 1);
    const attachment = h.attachments.get(h.system._active.attachmentId);
    // A deployed head keeps its snapshot even if the ship's current fitting changes.
    h.p.data.derived.masslineHeadId = 'frame_coupler';
    rock.pos.x = 140;
    for (let elapsed = 0; elapsed < captureS + DT; elapsed += DT) {
      h.state.tick++;
      h.state.simTime += DT;
      stepTether(h);
      assert.equal(h.state.player.tether.phase, elapsed < captureS ? 'capture' : 'loaded',
        `player=${isPlayer}, head=${head}, elapsed=${elapsed}`);
    }
    assert.equal(h.system._phaseFor(h.state, attachment, DT, 0, { phase: 'slack' }), 'slack');
    if (isPlayer && !head) {
      h.system._resetPhaseMirror();
      const legacy = { ...attachment, tetherPolicy: undefined, ownerId: undefined };
      assert.equal(h.system._phaseFor(h.state, legacy, DT, 0), 'capture');
      assert.equal(h.system._phaseMirror.captureS, captureS);
    }
  }
});

test('Ctrl-nearest bypasses a farther selected target and attaches the nearest physical object', () => {
  const selected = asteroid(41, { pos: { x: 280, z: 0 } });
  const nearest = station(42, { pos: { x: 75, z: 0 }, radius: 10 });
  const h = buildHarness([selected, nearest], {
    targetId: selected.id,
    tetherMode: 'nearest',
    aimWorld: { x: selected.pos.x, z: selected.pos.z },
  });

  fireLatch(h);

  assert.equal(h.events.denied.length, 0);
  assert.equal(h.events.latched[0]?.targetId, nearest.id);
});

test('invalid Focus hints fall through to valid candidates in scored and explicit-nearest acquisition', () => {
  const farFocus = hostileShip(43, { pos: { x: 500, z: 0 } });
  const reachable = station(44, { pos: { x: 85, z: 0 }, radius: 12 });
  const scored = buildHarness([farFocus, reachable], {
    playerState: {
      flybyFocus: { active: true, targetId: farFocus.id, until: 99, latchScale: 2.6 },
    },
  });
  fireLatch(scored);
  assert.equal(scored.events.denied.length, 0);
  assert.equal(scored.events.latched[0]?.targetId, reachable.id,
    'an out-of-range Focus hint cannot suppress a reachable scored candidate');

  const deadFocus = hostileShip(45, { alive: false, pos: { x: 60, z: 0 } });
  const nearest = asteroid(46, { pos: { x: 70, z: 0 } });
  const explicit = buildHarness([deadFocus, nearest], {
    tetherMode: 'nearest',
    playerState: {
      flybyFocus: { active: true, targetId: deadFocus.id, until: 99, latchScale: 2.6 },
    },
  });
  fireLatch(explicit);
  assert.equal(explicit.events.denied.length, 0);
  assert.equal(explicit.events.latched[0]?.targetId, nearest.id,
    'Ctrl-nearest ignores an invalid Focus lease and still performs its explicit geometry search');
});

test('released World Site payload selection is resolved directly on the latch tick', () => {
  const relayCore = asteroid(26, {
    pos: { x: 100, z: 0 },
    data: {
      worldSiteId: 'world_site_test',
      worldSiteComponentId: 'relay_core',
      worldRecordId: 'world_site_test/component/relay_core',
    },
  });
  const payload = {
    id: 27,
    type: 'payload',
    alive: true,
    pos: { x: 145, z: 30 },
    vel: { x: 0, z: 0 },
    radius: 6,
    mass: 180,
    collides: false,
    data: {
      role: 'world_site_payload',
      worldSiteTargetable: true,
      worldRecordId: 'world_site_test/payload/coil',
    },
  };
  const h = buildHarness([relayCore, payload], {
    aimWorld: { x: relayCore.pos.x, z: relayCore.pos.z },
  });

  stepTether(h);
  // Idle flight now PUBLISHES a live acquisition receipt every tick and latches nothing. That
  // inversion is the point of the change: "you can see what the Massline will grab before you
  // press, and it updates as you move" (chunk definition-of-done #1). The old assertion here
  // demanded state.masslineAcquisition stay null, which was only true while
  // _refreshAcquisitionPreview had zero callers. What still must hold — and is what this test was
  // really guarding — is that publishing a preview is not an attachment.
  assert.ok(h.state.masslineAcquisition,
    'idle flight must publish a live acquisition receipt');
  assert.equal(h.events.latched.length, 0, 'a published preview must never latch on its own');
  assert.equal(h.state.player.tether.active, false, 'a published preview must not open a line');

  // W2-A: this is now a real FRAME SEQUENCE, not two updates inside one sim tick, because the
  // press no longer rebuilds the receipt before consuming it (tetherGameplay.js — the press-tick
  // rebuild is what let a latch disagree with the highlight the player had already been shown).
  // Selecting the payload and pressing must therefore be at least two frames, which is exactly
  // what Tab-then-Space is: frame N publishes the payload as the candidate, the HUD draws it,
  // frame N+1 presses and consumes that record. Collapsing them into one update tested a
  // press-tick re-resolution that production can no longer perform.
  // The publish cadence is ACQUISITION_REFRESH_S (0.08s), so the candidate re-resolves within ~5
  // frames of the scanner selection, not on the very next one. That bounded lag is the whole
  // staleness cost of consuming the published record instead of rebuilding at the press.
  h.state.player.targetId = payload.id;
  h.state.tick += 6;
  h.state.simTime += DT * 6;
  stepTether(h);
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, payload.id,
    'the frame after the scanner selection must publish the payload as the candidate');
  assert.equal(h.events.latched.length, 0, 'publishing the payload candidate must not latch it');

  h.state.tick += 1;
  h.state.simTime += DT;
  fireLatch(h);

  assert.equal(h.events.denied.length, 0);
  assert.equal(h.events.latched.length, 1);
  assert.equal(h.events.latched[0]?.targetId, payload.id);
  // previewMatched was hardcoded false while the latch and the preview were separate algorithms.
  // Now the press CONSUMES the receipt the HUD last rendered, so the flag reports the truth: it is
  // true exactly when the latched body is the one the player was shown. A highlight that could
  // disagree with the latch is the failure this field exists to make visible — and it is a real
  // signal now, not a tautology: the comparison is against the candidate published BEFORE this
  // tick, so a press that re-resolves onto a different body reports false.
  assert.equal(h.state.masslineAcquisition?.selected?.targetId, payload.id,
    'the receipt in force at the press must have selected the player-chosen payload');
  assert.equal(h.events.latched[0]?.previewMatched, true,
    'previewMatched must report that the latch consumed the rendered candidate');
});

// ── §2 duplicate attach / F-toggle cut ─────────────────────────────────────────────────────────

test('T04 §2: F while attached cuts (toggle); second create hits owner_attachment_limit', () => {
  const rock = asteroid(20, { pos: { x: 120, z: 0 } });
  const harness = buildHarness([rock], { aimWorld: { x: 120, z: 0 } });
  fireLatch(harness);
  assert.equal(harness.events.latched.length, 1);
  assert.ok(harness.system._active, 'mirror tracks active attachment');
  const firstId = harness.system._active.attachmentId;

  // While attached, the free→latch branch is not taken; F-toggle is cut.
  harness.state.simTime += 1;
  harness.state.tick += 60;
  // Clear latch-release grace so tap-cut is accepted.
  tapCut(harness);
  assert.equal(harness.events.released.length, 1, 'F while attached cuts the line');
  assert.equal(harness.system._active, null);

  // Authority maxPerOwner: inject an active owned line that does NOT occupy the player spool
  // socket, so create reaches the maxPerOwner gate (spool maxAttachments would otherwise fire first).
  const rock2 = asteroid(21, { pos: { x: 100, z: 0 } });
  harness.state.entities.set(rock2.id, rock2);
  harness.state.entityList.push(rock2);
  harness.state.combat.attachments.byId.att_injected = {
    id: 'att_injected',
    defId: 'tether_standard',
    ownerId: harness.p.id,
    targetId: rock.id,
    sourceSocketId: 'socket_not_spool',
    targetSocketId: 'socket_tether_anchor',
    state: 'active',
    restLength: 100,
    lastTension: 0,
    lastImpulse: 0,
    physicsHandle: null,
    createdTick: harness.state.tick,
    brokenTick: null,
    breakReason: null,
  };
  // Direct test injection must bump the roster revision like the service's own writes do:
  // orderedAttachments(true) caches the active list by container.revision.
  noteAttachmentRosterChanged(harness.state.combat.attachments);
  const blocked = harness.attachments.create({
    defId: 'tether_standard',
    ownerId: harness.p.id,
    targetId: rock2.id,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'owner_attachment_limit', 'pin maxPerOwner=1');

  // Gameplay passthrough of the authority reason (stub create so adoptExisting cannot re-bind).
  const passthrough = buildHarness([rock2], { aimWorld: { x: 100, z: 0 } });
  passthrough.kernel.attachments = {
    get: () => null,
    listForEntity: () => [],
    create: () => ({ ok: false, reason: 'owner_attachment_limit' }),
    cut: () => ({ ok: false, reason: 'attachment_missing' }),
    breakPolicy: () => null,
    reelPolicy: () => null,
  };
  fireLatch(passthrough);
  assert.equal(passthrough.events.latched.length, 0);
  assert.equal(passthrough.events.denied[0]?.reason, 'owner_attachment_limit');
  assert.equal(passthrough.events.denied[0]?.targetId, rock2.id);
  assert.equal(firstId.startsWith('att_'), true);
});

// ── §3 denial-reason events ────────────────────────────────────────────────────────────────────

test('T04 §3: cooldown, empty reach including distant Focus, and create passthrough', () => {
  // cooldown
  {
    const rock = asteroid(30, { pos: { x: 100, z: 0 } });
    const h = buildHarness([rock], { aimWorld: { x: 100, z: 0 }, simTime: 10 });
    h.system._noRelatchUntil = 99;
    fireLatch(h);
    assert.deepEqual(h.events.denied[0], { reason: 'cooldown' });
    assert.equal(h.events.latched.length, 0);
  }

  // no-target (empty space)
  {
    const h = buildHarness([], { aimWorld: { x: 200, z: 0 } });
    fireLatch(h);
    assert.equal(h.events.denied[0]?.reason, 'no-target');
  }

  // Ownership is not a denial: stations are physical anchors.
  {
    const stn = station(31, { pos: { x: 140, z: 0 } });
    const h = buildHarness([stn], { aimWorld: { x: 140, z: 0 } });
    fireLatch(h);
    assert.equal(h.events.denied.length, 0);
    assert.equal(h.events.latched[0]?.targetId, stn.id);
  }

  // A Focus lease beyond tether reach cannot manufacture a target.
  {
    const foe = hostileShip(32, { pos: { x: 500, z: 0 } });
    const h = buildHarness([foe], {
      aimWorld: { x: 500, z: 0 },
      targetId: foe.id,
      playerState: {
        flybyFocus: { active: true, targetId: foe.id, until: 99, latchScale: 2.4 },
      },
    });
    fireLatch(h);
    assert.equal(h.events.denied[0]?.reason, 'no-target');
    assert.equal(h.events.denied[0]?.targetId, undefined);
    assert.equal(h.events.latched.length, 0);
  }

  // create passthrough: physics_port_unavailable
  {
    const rock = asteroid(33, { pos: { x: 110, z: 0 } });
    const h = buildHarness([rock], { aimWorld: { x: 110, z: 0 } });
    h.helpers.combatPhysics.createAttachment = null;
    // Rebuild attachments service without createAttachment.
    const attachments = createAttachmentService({
      state: h.state,
      catalog: h.catalog,
      helpers: { combatPhysics: {} },
      bus: h.bus,
    });
    h.kernel.attachments = attachments;
    // Re-init system kernel pointer via registry already returns kernel.
    h.system._active = null;
    fireLatch(h);
    assert.equal(h.events.denied[0]?.reason, 'physics_port_unavailable');
    assert.equal(h.events.denied[0]?.targetId, rock.id);
  }

  // Silent-path repair: missing attachment authority emits attachment_authority_unavailable.
  {
    const rock = asteroid(34, { pos: { x: 100, z: 0 } });
    const h = buildHarness([rock], { aimWorld: { x: 100, z: 0 } });
    h.system.registry = { get: () => null };
    fireLatch(h);
    assert.equal(h.events.latched.length, 0);
    assert.equal(h.events.denied[0]?.reason, 'attachment_authority_unavailable');
  }

  // Silent-path repair: missing tether def emits authority's unknown_attachment_def.
  {
    const rock = asteroid(35, { pos: { x: 100, z: 0 } });
    const h = buildHarness([rock], { aimWorld: { x: 100, z: 0 } });
    h.kernel.catalog.attachments.delete('tether_standard');
    fireLatch(h);
    assert.equal(h.events.latched.length, 0);
    assert.equal(h.events.denied[0]?.reason, 'unknown_attachment_def');
  }

  // Overlapping physical geometry remains a valid direct latch.
  {
    const rock = asteroid(36, { pos: { x: 0, z: 0 }, radius: 14 });
    const h = buildHarness([rock], { aimWorld: { x: 0, z: 0 } });
    fireLatch(h);
    assert.equal(h.events.denied.length, 0);
    assert.equal(h.events.latched[0]?.targetId, rock.id);
  }
});

// ── §4 save/load round-trip ────────────────────────────────────────────────────────────────────

test('T04 §4: active attachment survives serializeCombatState/restoreCombatState; cut works after adopt', () => {
  const rock = asteroid(40, {
    pos: { x: 130, z: 0 },
    flags: { persistent: true },
  });
  const h = buildHarness([rock], { aimWorld: { x: 130, z: 0 } });
  fireLatch(h);
  assert.equal(h.events.latched.length, 1);
  const attachmentId = h.system._active.attachmentId;
  const before = h.attachments.get(attachmentId);
  assert.equal(before.state, 'active');
  assert.equal(before.targetId, rock.id);

  const payload = serializeCombatState(h.state);
  assert.ok(payload.attachments.byId[attachmentId], 'attachment present in combat blob');

  // Simulate reload: clear runtime combat + gameplay mirror, restore blob, re-init system.
  const entities = h.state.entities;
  const entityList = h.state.entityList;
  const playerId = h.state.playerId;
  h.state.combat = null;
  ensureCombatState(h.state);
  const summary = restoreCombatState(h.state, payload, (ref) => {
    if (!ref) return null;
    if (ref.kind === 'player') return playerId;
    if (ref.kind === 'persistent') {
      const id = Number(ref.saveId);
      return entities.has(id) ? id : null;
    }
    return null;
  });
  assert.equal(summary.restoredAttachments, 1, 'one attachment restored');
  assert.equal(h.state.combat.attachments.byId[attachmentId].state, 'active');
  assert.equal(h.state.combat.attachments.byId[attachmentId].physicsHandle, null);

  // Fresh tetherGameplay instance adopts the restored line.
  const bus2 = createBus();
  const events2 = { released: [], cut: [], latched: [], denied: [] };
  bus2.on('tether:released', (p) => events2.released.push(p));
  bus2.on('tether:cut', (p) => events2.cut.push(p));
  bus2.on('tether:latched', (p) => events2.latched.push(p));
  bus2.on('tether:latchDenied', (p) => events2.denied.push(p));
  const helpers2 = { combatPhysics: stubCombatPhysics() };
  const attachments2 = createAttachmentService({
    state: h.state,
    catalog: h.catalog,
    helpers: helpers2,
    bus: bus2,
  });
  // Seed the restored records into the service-backed combat map (already on state.combat).
  const kernel2 = { attachments: attachments2, catalog: { attachments: h.catalog.attachments } };
  const system2 = Object.assign({}, tetherGameplay);
  system2.init({
    state: h.state,
    bus: bus2,
    helpers: helpers2,
    registry: { get: (n) => (n === 'actions' || n === 'combat' ? { kernel: kernel2 } : null) },
  });
  h.state.entities = entities;
  h.state.entityList = entityList;
  h.state.mode = 'flight';
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  system2.update(DT, h.state);
  assert.ok(system2._active, 'adoptExisting recovers active tether after restore');
  assert.equal(system2._active.attachmentId, attachmentId);
  assert.equal(h.state.player.tether.active, true);
  assert.equal(h.state.player.tether.targetId, rock.id);

  h.state.input.actions = { tetherFire: false, tetherCut: true, massline: { cut: true }, reelDelta: 0 };
  system2.update(DT, h.state);
  h.state.tick += 1;
  h.state.simTime += DT;
  h.state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0 };
  system2.update(DT, h.state);
  assert.equal(events2.released.length, 1, 'cut-after-restore works');
  assert.equal(system2._active, null);
  assert.equal(attachments2.get(attachmentId).state, 'broken');
});

test('T04 §4: same-instance save load adopts the canonical remapped target, not its stale private cache', () => {
  const original = asteroid(41, { pos: { x: 120, z: 0 }, flags: { persistent: true } });
  const h = buildHarness([original], { aimWorld: { x: 120, z: 0 } });
  fireLatch(h);
  const attachmentId = h.system._active.attachmentId;
  assert.equal(h.system._active.targetId, original.id);

  const remapped = asteroid(410, { pos: { x: 120, z: 0 }, flags: { persistent: true } });
  h.state.entities.delete(original.id);
  h.state.entities.set(remapped.id, remapped);
  h.state.entityList.splice(h.state.entityList.indexOf(original), 1, remapped);
  h.state.combat.attachments.byId[attachmentId].targetId = remapped.id;
  h.state.player.tether.targetId = original.id;

  h.bus.emit('save:loaded', { slot: 'continue' });
  stepTether(h);

  assert.equal(h.system._active.attachmentId, attachmentId);
  assert.equal(h.system._active.targetId, remapped.id);
  assert.equal(h.state.player.tether.active, true);
  assert.equal(h.state.player.tether.targetId, remapped.id);
});

// ── §5 determinism ─────────────────────────────────────────────────────────────────────────────

test('T04 §5: two identical runs produce byte-equal observed event streams', () => {
  function runOnce() {
    const foe = hostileShip(50, { pos: { x: 190, z: 0 }, vel: { x: 0, z: 55 } });
    const rock = asteroid(51, { pos: { x: 200, z: 10 } });
    // 177 wu — still nearer than the hostile's 190, but its 40-radius body sits 50 wu off the
    // aim line. A station ON the line physically blocks the latch and the pick cannot be scored
    // on aim at all, which is what this fixture used to build by accident.
    const stn = station(52, { pos: { x: 170, z: -50 } });
    const h = buildHarness([stn, rock, foe], { aimWorld: { x: 190, z: 0 }, simTime: 2, tick: 120 });
    // Live input stamps aimIntentActive every tick alongside aimWorld (input.js:2029/2076);
    // without it the cursor axis contributes 0 and this fixture models stale reticle, not aim.
    h.state.input.aimIntentActive = true;
    fireLatch(h);
    assert.equal(h.events.latched.length, 1, 'run should latch once');
    // Which context made the pick matters as much as which body won: without aim intent
    // this same fixture STILL latches 50 — through 'closing-hostile' at 0.558 vs the
    // station's 0.431 — so targetId alone cannot catch a regression that stops scoring
    // the cursor axis. The acquisition receipt's intent.source records the decider.
    const intentSource = h.state.masslineAcquisition?.intent?.source ?? null;

    // Break authority + mirror so adoptExisting cannot re-bind, then press under cooldown.
    const attId = h.system._active.attachmentId;
    h.attachments.cut(attId, h.p.id, 'tether_cut');
    h.system._active = null;
    h.state.player.tether.active = false;
    h.state.player.tether.targetId = null;
    h.system._noRelatchUntil = h.state.simTime + 10;
    h.events.released.length = 0;
    h.events.cut.length = 0;
    fireLatch(h);
    return {
      latched: h.events.latched,
      denied: h.events.denied,
      intentSource,
      stream: JSON.stringify({ latched: h.events.latched, denied: h.events.denied }),
    };
  }
  const a = runOnce();
  const b = runOnce();
  assert.equal(a.stream, b.stream, 'byte-equal event streams');
  // The aim is (190,0) — exactly the hostile ship. Under the old nearest-body-by-distance latch the
  // station at ~177 wu won purely on being ~13 wu closer, which is the headline defect this chunk
  // exists to fix: what the Massline grabs is now what the player meant, not what happened to be
  // nearest. The scored path picks the hostile the player is aiming at and swinging past. This
  // test's own subject — that two identical runs produce byte-equal streams — is asserted above and
  // still holds; only the expected pick moved.
  assert.equal(a.latched[0].targetId, 50, 'the scored latch takes the aimed-at hostile, not the marginally nearer station');
  assert.equal(a.intentSource, 'cursor-paint',
    'the pick must be decided by the painted cursor — an aim-blind ranking still lands on 50 via closing-hostile');
  assert.equal(a.denied.length, 1);
  assert.equal(a.denied[0].reason, 'cooldown');
});

// Sanity: TETHER_DEF still matches catalog maxLength used by harness kernel.
test('an empty submitted picture never vetoes F: the sim latches the selection it owns', () => {
  const rock = asteroid(15, { pos: { x: 100, z: 0 } });
  const h = buildHarness([rock], { aimWorld: { x: 100, z: 0 } });
  stepTether(h);
  assert.equal(h.state.masslineAcquisition.selected?.targetId, rock.id);
  h.state.tick++;
  const noShownMark = { submittedPicture: true, selected: null, aim: { active: false } };
  fireLatch(h, { tetherPreview: noShownMark });
  assert.equal(h.events.latched.at(-1)?.targetId, rock.id);
  assert.equal(h.events.denied.length, 0);
});

test('T04 fixture: tether_standard maxLength matches TETHER_DEF', () => {
  const catalog = createCombatCatalog();
  assert.equal(catalog.attachments.get('tether_standard').maxLength, TETHER_DEF.maxLength);
});

test('PQ-003 normalized pay-out reaches attachment authority, respects max length, and reports the boundary', () => {
  const h = buildHarness([asteroid(701, { pos: { x: 120, z: 0 } })], { aimWorld: { x: 120, z: 0 } });
  fireLatch(h);
  const attachment = h.attachments.get(h.system._active.attachmentId);
  const before = attachment.restLength;

  h.state.input.actions = {
    tetherFire: false, tetherCut: false, reelDelta: 0,
    massline: { lineControl: true, lineLength: 1, payOut: 1, reelIn: 0, orbitDirection: 0, pump: false },
  };
  stepTether(h);
  assert.ok(attachment.restLength > before, 'positive normalized line rate pays out authoritative rest length');
  assert.equal(h.events.reel.length, 1);
  assert.ok(h.events.reel[0].after > h.events.reel[0].before);

  attachment.restLength = TETHER_DEF.maxLength;
  stepTether(h);
  assert.equal(attachment.restLength, TETHER_DEF.maxLength, 'pay-out cannot exceed authored max length');
  assert.equal(h.events.lineControlDenied.at(-1)?.reason, 'maximum_length');
});

test('Massline Spools share the fitted reach with the latch and snapshot it for payout', () => {
  const catalog = createCombatCatalog();
  const standard = catalog.attachments.get('tether_standard');
  const cases = [
    { label: 'bare line', mult: undefined, maxLength: 390 },
    { label: 'heavy-duty winch', mult: 1.5, maxLength: 585 },
    { label: 'industrial spool', mult: 3, maxLength: 1170 },
    { label: 'capital spool', mult: 6, maxLength: 2340 },
  ];

  for (const entry of cases) {
    const derived = entry.mult == null ? {} : { tetherSpoolMult: entry.mult };
    const p = player({ data: { derived } });
    const rock = asteroid(710 + cases.indexOf(entry), { pos: { x: 120, z: 0 } });
    const h = buildHarness([rock], { player: p, aimWorld: { x: 120, z: 0 } });
    fireLatch(h);
    const attachment = h.attachments.get(h.system._active.attachmentId);
    assert.equal(h.attachments.reelPolicy(attachment.id).maxLength, entry.maxLength, entry.label);

    p.data.derived.tetherSpoolMult = 6;
    assert.equal(h.attachments.reelPolicy(attachment.id).maxLength, entry.maxLength,
      `${entry.label} remains the deployed line's snapshot after refit`);
  }

  for (const malformed of ['3', true, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    assert.equal(
      effectiveTetherPolicy(standard, { data: { derived: { tetherSpoolMult: malformed } } }).maxLength,
      TETHER_DEF.maxLength,
      `malformed multiplier ${String(malformed)} fails closed`,
    );
  }

  const tooFar = asteroid(719, { pos: { x: 470, z: 0 }, radius: 14 });
  const longSpool = buildHarness([tooFar], {
    player: player({ data: { derived: { tetherSpoolMult: 6 } } }),
    aimWorld: { x: 470, z: 0 },
  });
  fireLatch(longSpool);
  assert.equal(longSpool.events.latched[0]?.targetId, tooFar.id,
    'the same longer spool shown on the radar reaches the rock');
  assert.ok(longSpool.attachments.get(longSpool.system._active.attachmentId).restLength > standard.maxLength);
});

test('Massline Spool payout and controller share the saved policy ceiling', () => {
  const p = player({ data: { derived: { tetherSpoolMult: 3 } } });
  const h = buildHarness([asteroid(720, { pos: { x: 120, z: 0 } })], {
    player: p,
    aimWorld: { x: 120, z: 0 },
  });
  fireLatch(h);
  const attachment = h.attachments.get(h.system._active.attachmentId);
  const policy = h.attachments.reelPolicy(attachment.id);
  assert.equal(policy.maxLength, 1170);

  h.state.input.actions = {
    tetherFire: false, tetherCut: false, reelDelta: 0,
    massline: { lineControl: true, lineLength: 1, payOut: 1, reelIn: 0, orbitDirection: 0, pump: false },
  };
  attachment.restLength = TETHER_DEF.maxLength;
  stepTether(h);
  assert.ok(attachment.restLength > TETHER_DEF.maxLength, 'the fitted spool pays beyond the base line');

  attachment.restLength = policy.maxLength;
  stepTether(h);
  assert.equal(attachment.restLength, policy.maxLength, 'manual payout stops at the snapshotted ceiling');
  assert.equal(h.events.lineControlDenied.at(-1)?.reason, 'maximum_length');

  attachment.restLength = 500;
  h.state.tick += 10;
  h.helpers.combatPhysics.getAttachmentTelemetry = () => ({
    restLength: 500,
    distance: 500,
    stretch: 0,
    relativeSpeed: 0,
    yank: 0,
    tension: 0,
    impulse: 0,
  });
  h.attachments.updateTelemetryAndBreak();
  assert.equal(attachment.restLength, 500,
    'the Massline controller does not normalize an extended payout back to the catalog base');
});

test('Massline Spool payout policy survives Continue and legacy or corrupt saves fail closed', () => {
  const rock = asteroid(721, { pos: { x: 130, z: 0 }, flags: { persistent: true } });
  const h = buildHarness([rock], {
    player: player({ data: { derived: { tetherSpoolMult: 3 } } }),
    aimWorld: { x: 130, z: 0 },
  });
  fireLatch(h);
  const attachmentId = h.system._active.attachmentId;
  const payload = serializeCombatState(h.state);
  assert.equal(payload.attachments.byId[attachmentId].tetherPolicy.maxLength, 1170);
  payload.attachments.byId[attachmentId].restLength = 2341;

  h.state.combat = null;
  ensureCombatState(h.state);
  const summary = restoreCombatState(h.state, payload, (ref) => {
    if (!ref) return null;
    if (ref.kind === 'player') return h.state.playerId;
    if (ref.kind === 'persistent' && Number(ref.saveId) === rock.id) return rock.id;
    return null;
  });
  assert.equal(summary.restoredAttachments, 1);
  const restoredService = createAttachmentService({
    state: h.state,
    catalog: h.catalog,
    helpers: h.helpers,
    bus: h.bus,
  });
  assert.equal(restoredService.reelPolicy(attachmentId).maxLength, 1170,
    'an explicit bounded payout snapshot survives Continue');
  assert.deepEqual(restoredService.reconcilePhysics(), { recreated: 1, pending: 0 });
  assert.equal(restoredService.get(attachmentId).restLength, 1170,
    'Continue clamps a corrupt saved rest length before recreating the physics joint');

  const standard = h.catalog.attachments.get('tether_standard');
  const current = payload.attachments.byId[attachmentId].tetherPolicy;
  const legacy = { ...current };
  delete legacy.maxLength;
  delete legacy.payoutRevision;
  assert.equal(rebasePersistedTetherPolicy(standard, legacy).maxLength, TETHER_DEF.maxLength,
    'a legacy policy without a payout snapshot keeps the base line');
  for (const corrupt of ['1170', Number.NaN, Number.POSITIVE_INFINITY, 389, 2341]) {
    assert.equal(
      rebasePersistedTetherPolicy(standard, { ...current, maxLength: corrupt }).maxLength,
      TETHER_DEF.maxLength,
      `corrupt saved ceiling ${String(corrupt)} fails closed`,
    );
  }
});

test('Heavy-Duty Winch scales normalized line input by its snapshotted reel rate', () => {
  const reelFor = ({ mult, axis, dt, ticks = 1, legacyStrain }) => {
    const derived = mult == null ? {} : { tetherReelRateMult: mult };
    const h = buildHarness([asteroid(722, { pos: { x: 120, z: 0 } })], {
      player: player({ data: { derived } }),
      aimWorld: { x: 120, z: 0 },
    });
    fireLatch(h);
    const attachment = h.attachments.get(h.system._active.attachmentId);
    const before = attachment.restLength;
    if (legacyStrain) h.state.lineProgression = legacyStrain;
    h.state.input.actions = {
      tetherFire: false, tetherCut: false, reelDelta: 0,
      massline: {
        lineControl: true,
        lineLength: axis,
        payOut: Math.max(0, axis),
        reelIn: Math.max(0, -axis),
        orbitDirection: 0,
        pump: false,
      },
    };
    for (let tick = 0; tick < ticks; tick += 1) {
      h.system.update(dt, h.state);
      h.state.tick += 1;
      h.state.simTime += Number.isFinite(dt) ? Math.max(0, dt) : 0;
    }
    return {
      delta: attachment.restLength - before,
      rate: h.attachments.reelPolicy(attachment.id).reelRate,
      attachment,
      h,
    };
  };

  const base = reelFor({ mult: undefined, axis: 0.5, dt: 0.25 });
  const restored = reelFor({ axis: 0.5, dt: 0.25, legacyStrain: {
    winchHeat: 1, overClass: true, overClassReelFactor: .62, overClassTurnFactor: .55, overClassSnapTensionFactor: 1.35,
  } });
  assert.equal(restored.delta, base.delta, 'old mass-only strain never reduces the first winch command');
  // CADENCE authored change: the old pins were linear, delta = rate × axis × dt. The normalized
  // axis now goes through the precision response curve (deadzone 0.08, 0.3·u + 0.7·u³) and a
  // bounded motor spin-up (0.12 s to full rate). At dt = 0.25 one tick exceeds the spin-up window,
  // so the single-step delta is exactly cadenceAxis(axis) × rate × dt. The Winch-multiplier
  // plumbing this test exists to pin is unchanged: the fitted 1.8x rate scales the same delta.
  assert.ok(Math.abs(base.delta - cadenceAxis(0.5) * base.rate * 0.25) < 1e-9,
    'a partial positive axis pays out at cadenceAxis(0.5) × base rate × dt');

  const winch = reelFor({ mult: 1.8, axis: 0.5, dt: 0.25 });
  assert.ok(Math.abs(winch.rate - TETHER_DEF.reelRate * 1.8) < 1e-9);
  assert.ok(Math.abs(winch.delta - cadenceAxis(0.5) * winch.rate * 0.25) < 1e-9,
    'the fitted winch applies its authored 1.8x speed to the same cadence payout');

  const reelIn = reelFor({ mult: 1.8, axis: -0.25, dt: 0.2 });
  assert.ok(Math.abs(reelIn.delta - cadenceAxis(-0.25) * reelIn.rate * 0.2) < 1e-9,
    'negative axis uses the same response curve, rate and dt scaling for reel-in');

  const sixtyHz = reelFor({ mult: undefined, axis: 1, dt: 1 / 60, ticks: 60 });
  const thirtyHz = reelFor({ mult: undefined, axis: 1, dt: 1 / 30, ticks: 30 });
  // CADENCE authored change: the old pins required a sustained full-axis second to pay out exactly
  // reelRate and to be dt-independent. The 0.12 s spin-up is time-based, so one second pays out
  // just under the authored rate and the discretization differs by under one percent:
  // 60 Hz: 7 partial ramp ticks (k·rate/7.2) then 53 full ticks; 30 Hz: 3 partial (k·rate/3.6) then 27.
  const expected60 = TETHER_DEF.reelRate * (28 / 7.2 + 53) / 60;
  const expected30 = TETHER_DEF.reelRate * (6 / 3.6 + 27) / 30;
  assert.ok(Math.abs(sixtyHz.delta - expected60) < 1e-9,
    'a one-second full-axis command pays out the ramp-adjusted amount at 60 Hz');
  assert.ok(Math.abs(thirtyHz.delta - expected30) < 1e-9,
    'a one-second full-axis command pays out the ramp-adjusted amount at 30 Hz');
  assert.ok(Math.abs(sixtyHz.delta - thirtyHz.delta) < 0.01 * TETHER_DEF.reelRate,
    'the same one-second command stays within one percent across 30 Hz and 60 Hz');

  assert.equal(reelFor({ mult: 1.8, axis: 1, dt: 0 }).delta, 0,
    'zero dt cannot move the line');
  assert.equal(reelFor({ mult: 1.8, axis: 1, dt: Number.NaN }).delta, 0,
    'non-finite dt cannot move the line');

  const snapshot = reelFor({ mult: 1.8, axis: 0.5, dt: 0.1 });
  snapshot.h.p.data.derived.tetherReelRateMult = 9;
  assert.equal(snapshot.h.attachments.reelPolicy(snapshot.attachment.id).reelRate, TETHER_DEF.reelRate * 1.8,
    'a refit cannot rewrite the deployed line rate');

  for (const malformed of ['1.8', true, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    const policy = effectiveTetherPolicy(
      createCombatCatalog().attachments.get('tether_standard'),
      { data: { derived: { tetherReelRateMult: malformed } } },
    );
    assert.equal(policy.reelRate, TETHER_DEF.reelRate,
      `malformed reel multiplier ${String(malformed)} fails closed`);
  }
});

test('PQ-003 ordinary high-load reel-in remains available without a fictitious load-limit denial', () => {
  const h = buildHarness([asteroid(702, { pos: { x: 120, z: 0 } })], { aimWorld: { x: 120, z: 0 } });
  fireLatch(h);
  const attachment = h.attachments.get(h.system._active.attachmentId);
  const breakPolicy = h.attachments.breakPolicy(attachment.id);
  attachment.lastTension = breakPolicy.maxTension * 0.95;
  const before = attachment.restLength;

  h.state.input.actions = {
    tetherFire: false, tetherCut: false, reelDelta: 0,
    massline: { lineControl: true, lineLength: -1, payOut: 0, reelIn: 1, orbitDirection: 0, pump: false },
  };
  stepTether(h);
  assert.ok(attachment.restLength < before,
    'ordinary load telemetry cannot block the normal Massline winch');
  assert.equal(h.events.lineControlDenied.length, 0);
  assert.equal(h.events.toasts.length, 0);
});

test('PQ-003 explicit extreme-load endpoint denies dangerous reel-in while pay-out remains available', () => {
  const extremeTarget = asteroid(704, {
    pos: { x: 120, z: 0 },
    data: { masslineBreakPolicy: 'extreme_overload' },
  });
  const h = buildHarness([extremeTarget], { aimWorld: { x: 120, z: 0 } });
  fireLatch(h);
  const attachment = h.attachments.get(h.system._active.attachmentId);
  const breakPolicy = h.attachments.breakPolicy(attachment.id);
  attachment.lastTension = breakPolicy.maxTension * 0.95;
  const before = attachment.restLength;

  h.state.input.actions = {
    tetherFire: false, tetherCut: false, reelDelta: 0,
    massline: { lineControl: true, lineLength: -1, payOut: 0, reelIn: 1, orbitDirection: 0, pump: false },
  };
  stepTether(h);
  assert.equal(attachment.restLength, before);
  assert.equal(h.events.lineControlDenied.at(-1)?.reason, 'load_limit');
  assert.equal(h.events.toasts.at(-1)?.text, 'Line reel-in blocked: line load too high');
  stepTether(h);
  assert.equal(h.events.toasts.length, 1, 'a held blocked command produces one feedback pulse');

  h.state.input.actions.massline.lineLength = 1;
  h.state.input.actions.massline.reelIn = 0;
  h.state.input.actions.massline.payOut = 1;
  stepTether(h);
  assert.ok(attachment.restLength > before, 'pay-out can unload a highly strained line');
});

test('PQ-003 normalized quick cut executes in the same tether tick', () => {
  const h = buildHarness([asteroid(703, { pos: { x: 120, z: 0 } })], { aimWorld: { x: 120, z: 0 } });
  fireLatch(h);
  h.state.input.actions = {
    tetherFire: false, tetherCut: false, reelDelta: 0,
    massline: { cut: true, lineControl: false, lineLength: 0, payOut: 0, reelIn: 0, orbitDirection: 0, pump: false },
  };

  stepTether(h);
  assert.equal(h.events.released.length, 1);
  assert.equal(h.state.player.tether.active, false);
});

test('a latched target with non-finite position is cut as target_lost', () => {
  const rock = asteroid(801, { pos: { x: 120, z: 0 } });
  const h = buildHarness([rock], { aimWorld: { x: 120, z: 0 }, tetherMode: 'nearest' });
  fireLatch(h);
  assert.ok(h.system._active, `latch should succeed, denied=${JSON.stringify(h.events.denied)}`);
  h.state.tick += 1;
  h.state.simTime += DT;
  stepTether(h);
  assert.equal(h.state.player.tether.active, true, 'next tick mirrors the live line');
  rock.pos.x = Number.NaN;
  h.state.tick += 1;
  h.state.simTime += DT;
  stepTether(h);
  assert.equal(h.system._active, null, 'NaN-position target must drop the line');
  assert.equal(h.state.player.tether.active, false);
  assert.equal(h.events.broke.at(-1)?.targetId, rock.id);
});

test('a Swarm round boundary cuts a line carried over from the last round; wave 1 and other runs keep it', () => {
  const latched = (run, wave) => {
    const rock = asteroid(20, { pos: { x: 120, z: 0 } });
    const h = buildHarness([rock], { aimWorld: { x: 120, z: 0 } });
    fireLatch(h);
    assert.ok(h.system._active, 'line latched');
    h.state.run = run;
    h.bus.emit('run:wavePlanned', { wave });
    h.state.tick += 1;
    h.state.simTime += DT;
    stepTether(h);
    return h;
  };
  const swarm2 = latched({ kind: 'survival', ruleset: 'swarm', wave: 2 }, 2);
  assert.equal(swarm2.system._active, null, 'round 2 opens with a free ship');
  assert.equal(swarm2.events.released.length, 1, 'released through the ordinary cut');
  assert.ok(latched({ kind: 'survival', ruleset: 'swarm', wave: 1 }, 1).system._active, 'wave 1 keeps it');
  assert.ok(latched({ kind: 'survival', ruleset: 'classic', wave: 2 }, 2).system._active, 'non-Swarm keeps it');
});

test('direct line outcomes retain only the matching current input receipt', () => {
  let receipt = { sequence: 51, tick: 60, phase: 'latch' };
  const inputSystem = { currentLineActionReceipt: () => receipt };
  const empty = buildHarness([], { inputSystem });
  fireLatch(empty);
  assert.deepEqual(empty.events.denied.at(-1).lineActionReceipt, receipt);
  receipt = { ...receipt, tick: 59 };
  fireLatch(empty);
  assert.equal(empty.events.denied.at(-1).lineActionReceipt, undefined);

  const rock = asteroid(20, { pos: { x: 120, z: 0 } });
  const h = buildHarness([rock], { aimWorld: rock.pos, inputSystem });
  receipt = { sequence: 52, tick: 60, phase: 'latch' };
  fireLatch(h);
  assert.deepEqual(h.events.latched.at(-1).lineActionReceipt, receipt);

  h.state.input.actions.massline = { cut: true };
  receipt = { sequence: 53, tick: 60, phase: 'cut' };
  h.kernel.attachments = { ...h.attachments, cut: () => ({ ok: false, reason: 'cut_rejected' }) };
  stepTether(h);
  assert.deepEqual(h.events.cutDenied.at(-1).lineActionReceipt, receipt);

  h.kernel.attachments = h.attachments;
  receipt = { sequence: 54, tick: 60, phase: 'cut' };
  stepTether(h);
  assert.deepEqual(h.events.cut.at(-1).lineActionReceipt, receipt);
});

test('without a pointer or reachable body the pill says Nothing to rope', () => {
  for (const x of [560, 694, 1500]) {
    const rock = asteroid(40, { pos: { x, z: 0 }, radius: 20, mass: 640 });
    const h = buildHarness([rock], {
      aimWorld: { x: 0, z: -300 },
      targetId: rock.id,
      playerState: { targetKind: 'object' },
    });
    fireLatch(h);
    assert.equal(h.events.latched.length, 0, `rock at ${x} is out of reach`);
    assert.equal(h.events.denied.length, 1, `a selected rock ${x} wu away gets a refusal; got ${JSON.stringify(h.events.denied)}`);
    assert.equal(h.events.denied[0].reason, 'no-target');
    assert.equal(h.events.denied[0].targetId, undefined);
    assert.equal(denialPillPaintText(resolveMasslineBracketRead('invalid', h.events.denied[0].reason), false),
      'Nothing to rope');
  }
});

// A rock inside reach is roped when nothing stands between; a fixed station on the line is a real "blocked"
// that names the pick, so its pill reads.
test('F on a selected rock 286 wu away ropes it when clear and refuses blocked, naming it, behind a station', () => {
  const clear = asteroid(41, { pos: { x: 286, z: 0 }, radius: 20, mass: 640 });
  const a = buildHarness([clear], { aimWorld: { x: 0, z: -300 }, targetId: clear.id, playerState: { targetKind: 'object' } });
  fireLatch(a);
  assert.equal(a.events.denied.length, 0, JSON.stringify(a.events.denied));
  assert.equal(a.events.latched[0]?.targetId, clear.id);
  const wall = station(42, { pos: { x: 150, z: 0 }, radius: 60 });
  const behind = asteroid(43, { pos: { x: 286, z: 0 }, radius: 20, mass: 640 });
  const b = buildHarness([wall, behind], { aimWorld: { x: 0, z: -300 }, targetId: behind.id, playerState: { targetKind: 'object' } });
  fireLatch(b);
  assert.equal(b.events.latched.length, 0);
  assert.equal(b.events.denied[0]?.reason, 'blocked', JSON.stringify(b.events.denied));
  assert.equal(b.events.denied[0]?.targetId, behind.id);
});

test('F ignores a distant Shift-Tab pick when neighbours are in reach', () => {
  const far = asteroid(50, { pos: { x: 694, z: 0 }, radius: 20, mass: 640 });
  const near1 = asteroid(51, { pos: { x: 120, z: 30 }, radius: 14, mass: 300 });
  const near2 = asteroid(52, { pos: { x: 200, z: -40 }, radius: 14, mass: 300 });
  const h = buildHarness([far, near1, near2], { aimWorld: { x: 694, z: 0 }, targetId: far.id,
    playerState: { targetKind: 'object' } });
  h.state.run = { kind: 'survival', phase: 'active' };
  fireLatch(h);
  assert.ok([near1.id, near2.id].includes(h.events.latched[0]?.targetId));
  assert.equal(h.events.denied.length, 0);
});

test('F on a reachable pick with a loose rock on the line ropes the pick, not blocked', () => {
  const pick = asteroid(53, { pos: { x: 286, z: 0 }, radius: 20, mass: 640 });
  const loose = asteroid(54, { pos: { x: 140, z: 2 }, radius: 14, mass: 200 });
  const h = buildHarness([pick, loose], { aimWorld: { x: 286, z: 0 }, targetId: pick.id,
    playerState: { targetKind: 'object' } });
  fireLatch(h);
  assert.deepEqual(h.events.denied, [], JSON.stringify(h.events.denied));
  assert.equal(h.events.latched[0]?.targetId, pick.id);
});
