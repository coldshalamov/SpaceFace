import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { buildAcquisitionSnapshot, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { isThrowableRock } from '../src/combat/masslinePayload.js';
import { MASSIVE_ANCHOR_MIN_MASS } from '../src/combat/masslineTargetScoring.js';

const DEF = { id: 'tether_standard', maxLength: 390 };
const INTENT = { turn: 0, moveX: 0, moveZ: 1, dir: { x: 1, z: 0 }, reversed: false };

function player() {
  return {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 200, data: { combat: {}, weapons: [] },
  };
}

function rock(id, x, z, { mass, physicsMass } = {}) {
  const body = {
    id, type: 'asteroid', alive: true, team: 0,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: 10, data: {},
  };
  if (mass !== undefined) body.mass = mass;
  if (physicsMass !== undefined) body.physicsBody = { mass: physicsMass, dynamic: true };
  return body;
}

function harness(ordinary, { playerState = {} } = {}) {
  const pilot = player();
  const state = {
    mode: 'flight', tick: 120, simTime: 2, playerId: pilot.id,
    player: {
      targetId: null, targetKind: undefined,
      tether: { active: false, targetId: null },
      flybyFocus: { active: false, targetId: null },
      ...playerState,
    },
    entities: new Map([[pilot.id, pilot]]),
    entityList: [pilot],
    nav: { route: null, waypoint: null, autopilot: { targetEntityId: null } },
    input: {
      turnIntent: 0, moveX: 0, moveZ: 1,
      aimWorld: { x: 390, z: 0 }, aimAngle: 0,
      aimIntentActive: false,
      pointerScreen: { active: false, x: 0, y: 0 },
      actions: { tetherFire: false, tetherCut: false, reelDelta: 0, massline: null },
    },
    world: {},
    nextEntityId: 10000, freeIds: [],
  };
  for (const entity of ordinary) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
  }
  const kernel = {
    attachments: {
      listForEntity: () => [], get: () => null,
      create: () => ({ ok: true, attachment: null }), cut: () => ({ ok: true }),
    },
    catalog: { attachments: new Map([[DEF.id, DEF]]) },
  };
  const system = Object.assign({}, tetherGameplay);
  system.init({
    state, bus: createBus(),
    helpers: { isMasslineObstructed: () => false },
    registry: { get: (name) => (name === 'actions' || name === 'combat' ? { kernel } : null) },
  });
  return { state, system, player: pilot };
}

// Both rocks sit behind the ship, so the aim cone is empty and the press must
// use the nearest-in-reach fallback. The fallback's throwable bucket has to
// agree with the canonical throw-credit judgement (isThrowableRock), which
// reads entity.mass and requires 0 < mass < MASSIVE_ANCHOR_MIN_MASS.
function fallbackLeadId(ordinary) {
  const { state, system, player: pilot } = harness(ordinary);
  const snapshot = buildAcquisitionSnapshot(system, pilot, DEF, state, INTENT);
  assert.ok(snapshot.ranked.length, 'fallback ranked the eligible rocks');
  return { leadId: snapshot.ranked[0].id, rankedIds: snapshot.ranked.map((r) => r.id) };
}

test('fallback: rock exactly at the anchor threshold is not throwable-first, even with a light physics body', () => {
  const atThreshold = rock(10, -110, -60, { mass: MASSIVE_ANCHOR_MIN_MASS, physicsMass: 10 });
  const throwable = rock(11, -190, 70, { mass: MASSIVE_ANCHOR_MIN_MASS - 1 });
  assert.equal(isThrowableRock(atThreshold), false, 'canonical: mass at the floor is an anchor');
  assert.equal(isThrowableRock(throwable), true, 'canonical: one below the floor is throwable');
  const { leadId, rankedIds } = fallbackLeadId([atThreshold, throwable]);
  assert.equal(leadId, 11, 'nearer threshold rock must not outrank the throwable rock in the fallback');
  assert.ok(rankedIds.includes(10), 'the massive rock stays ranked as a deliberate anchor choice');
});

test('fallback: rock with missing mass is not throwable-first, even with a light physics body', () => {
  const missingMass = rock(20, -110, -60, { physicsMass: 10 });
  const throwable = rock(21, -190, 70, { mass: 500 });
  assert.equal(isThrowableRock(missingMass), false, 'canonical: no actual mass is not throwable');
  assert.equal(isThrowableRock(throwable), true);
  const { leadId, rankedIds } = fallbackLeadId([missingMass, throwable]);
  assert.equal(leadId, 21, 'nearer missing-mass rock must not outrank the throwable rock in the fallback');
  assert.ok(rankedIds.includes(20), 'the missing-mass rock stays ranked');
});

test('fallback: actual entity mass decides, not physicsBody.mass', () => {
  const throwable = rock(30, -110, -60, { mass: 500, physicsMass: 9999 });
  const atThreshold = rock(31, -190, 70, { mass: MASSIVE_ANCHOR_MIN_MASS, physicsMass: 10 });
  assert.equal(isThrowableRock(throwable), true, 'canonical: entity mass below the floor is throwable');
  assert.equal(isThrowableRock(atThreshold), false);
  const { leadId } = fallbackLeadId([throwable, atThreshold]);
  assert.equal(leadId, 30, 'throwable-by-entity-mass rock leads despite a heavy physics body');
});

test('explicit pointer still picks a massive anchor rock over a nearer throwable rock', () => {
  const anchor = rock(40, 120, 0, { mass: MASSIVE_ANCHOR_MIN_MASS, physicsMass: 10 });
  const throwable = rock(41, 90, -40, { mass: 500 });
  const { state, system, player: pilot } = harness([anchor, throwable]);
  const snapshot = buildAcquisitionSnapshot(system, pilot, DEF, state, INTENT, null,
    { active: true, x: 120, z: 0 });
  assert.equal(snapshot.pointerPick, true);
  assert.equal(snapshot.ranked[0].id, 40, 'a deliberate pointer paint on the anchor stands');
});
