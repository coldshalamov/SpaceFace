/**
 * The awake recheck remembers which keys a body's bag carried and hands what it measured to the
 * evaluation that follows. A key that appears, vanishes or swaps in mid-life must still count.
 * SF_CLASSIFY_VERIFY re-evaluates every retained body inside the runtime, so a stale mask throws.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SF_CLASSIFY_VERIFY = '1';
const { ensureActivityClassified } = await import('../src/world/activityRuntime.js');
const { PIN_REASON } = await import('../src/world/activityClassification.js');

function makeWorld() {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 6, maxSpeed: 120, data: { combat: {} }, flags: {} };
  // Far off the glass and at rest: nothing but its own bag can change its class.
  const rock = { id: 2, type: 'asteroid', alive: true, pos: { x: 6000, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, data: { hue: 1 }, flags: {} };
  const list = [player, rock];
  return {
    state: {
      tick: 1, simTime: 1, playerId: 1, entities: new Map(list.map((e) => [e.id, e])), entityList: list,
      entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, physicsStaticVersion: 1,
        projectiles: [], closedFormMovers: [] },
      camera: { zoom: 144, tilt: 60 }, settings: { video: { fov: 50 } }, runtime: { profileId: 'production' },
      player: {}, combat: { trace: { events: [] } }, world: { currentSectorId: 'sector_test', records: { byId: {} } },
    },
    rock,
  };
}

function step(state) {
  state.tick++;
  state.simTime += 1 / 60;
  ensureActivityClassified(state);
}

const pinned = (rock) => rock.activity.pins.includes(PIN_REASON.MISSION_CRITICAL);

test('a bag key that appears, swaps or vanishes is seen by the next recheck', () => {
  const { state, rock } = makeWorld();
  for (let i = 0; i < 4; i++) step(state);
  assert.equal(pinned(rock), false);
  rock.data.missionId = 'm1'; // appended
  step(state);
  assert.equal(pinned(rock), true);
  delete rock.data.missionId; // removed
  step(state);
  step(state);
  assert.equal(pinned(rock), false);
});

test('a swapped key is seen though the key count stays', () => {
  const { state, rock } = makeWorld();
  for (let i = 0; i < 4; i++) step(state);
  delete rock.data.hue;
  rock.data.missionTag = 'x';
  step(state);
  assert.equal(pinned(rock), true);
});

test('a replaced bag with the same keys still reads the live values', () => {
  const { state, rock } = makeWorld();
  rock.data = { missionId: null };
  for (let i = 0; i < 4; i++) step(state);
  assert.equal(pinned(rock), false);
  rock.data = { missionId: 'm2' };
  step(state);
  assert.equal(pinned(rock), true);
});

test('an authored envelope that arrives later brings a body onto the runway', () => {
  const { state, rock } = makeWorld();
  for (let i = 0; i < 4; i++) step(state);
  const before = rock.activity.presentationTier;
  rock.data.visualRadius = 6000;
  step(state);
  assert.notEqual(rock.activity.presentationTier, before);
  assert.equal(rock.activity.pins.includes(PIN_REASON.VISIBLE_ON_GLASS), true);
});
