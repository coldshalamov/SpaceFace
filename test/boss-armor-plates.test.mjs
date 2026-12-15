// build_map row 448 — rope-detachable boss armor plates.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  initBossArmorPlates,
  resolveBossPlateDamageMod,
  accumulateBossPlateTear,
  bossPlateAtHit,
  BOSS_PLATE_ARMORED_MULT,
  BOSS_PLATE_EXPOSED_MULT,
} from '../src/combat/bossArmorPlates.js';

function makeBoss(overrides = {}) {
  return {
    id: 900,
    type: 'ship',
    team: 2,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    mass: 400,
    radius: 34,
    alive: true,
    data: { isCapitalBoss: true, capitalBossId: 'capital_boss_hulk' },
    ...overrides,
  };
}

function makeState(boss, playerPos = { x: 120, z: 0 }) {
  const entities = new Map();
  entities.set(1, { id: 1, pos: playerPos, vel: { x: 0, z: 0 }, data: {} });
  entities.set(boss.id, boss);
  return {
    playerId: 1,
    simTime: 10,
    player: { lineHeadId: null, lineClass: 1 },
    entities,
    combat: { attachments: { byId: {
      att1: { ownerId: 1, targetId: boss.id },
    } } },
  };
}

test('init creates three deterministic plates with mass-scaled tear thresholds', () => {
  const boss = makeBoss();
  const plates = initBossArmorPlates(boss);
  assert.equal(plates.length, 3);
  assert.deepEqual(plates.map((p) => p.id), ['prow', 'port', 'starboard']);
  for (const plate of plates) {
    assert.equal(plate.intact, true);
    assert.equal(plate.tearProgress, 0);
    assert.equal(plate.tearThreshold, Math.round(400 * 0.45)); // 180
  }
  // Idempotent: second call must not reset progress.
  plates[0].tearProgress = 99;
  assert.equal(initBossArmorPlates(boss)[0].tearProgress, 99);
});

test('non-boss entities get no plates', () => {
  const rock = { id: 5, pos: { x: 0, z: 0 }, data: {} };
  assert.equal(initBossArmorPlates(rock), null);
  assert.equal(rock.data.armorPlates, undefined);
});

test('prowSurface authoring widens the prow plate arc', () => {
  const boss = makeBoss();
  const plates = initBossArmorPlates(boss, { prowSurface: { arcDeg: 120, material: 'mirror' } });
  assert.equal(plates[0].arcHalfDeg, 60);
  const boss2 = makeBoss();
  const plain = initBossArmorPlates(boss2);
  assert.equal(plain[0].arcHalfDeg, 55);
});

test('armored arcs shed at 0.55x, torn arcs expose at 1.65x', () => {
  const boss = makeBoss();
  initBossArmorPlates(boss);
  // Hit arriving from straight ahead (+X, the nose) lands on the prow plate.
  const front = resolveBossPlateDamageMod(boss, { x: 200, z: 0 });
  assert.equal(front.state, 'armored');
  assert.equal(front.mult, BOSS_PLATE_ARMORED_MULT);
  assert.equal(front.plateId, 'prow');
  // Port side (+Z at rot 0 → bearing +90°) is the port plate.
  const port = resolveBossPlateDamageMod(boss, { x: 0, z: 200 });
  assert.equal(port.plateId, 'port');
  boss.data.armorPlates[0].intact = false;
  const exposed = resolveBossPlateDamageMod(boss, { x: 200, z: 0 });
  assert.equal(exposed.state, 'exposed');
  assert.equal(exposed.mult, BOSS_PLATE_EXPOSED_MULT);
});

test('resolveBossPlateDamageMod is fail-closed on degenerate geometry and non-bosses', () => {
  const boss = makeBoss();
  assert.equal(resolveBossPlateDamageMod(boss, { x: 10, z: 0 }), null, 'no plates yet');
  initBossArmorPlates(boss);
  assert.equal(resolveBossPlateDamageMod(boss, null), null);
  assert.equal(resolveBossPlateDamageMod(boss, { x: 0, z: 0 }), null, 'coincident contact');
  assert.equal(bossPlateAtHit({ pos: { x: 0, z: 0 }, data: {} }, { x: 5, z: 0 }), null);
});

test('Massline pull accumulates tear and detaches into a physical throwable plate', () => {
  const boss = makeBoss();
  initBossArmorPlates(boss);
  const state = makeState(boss);
  // Player pulling away at 30 WU/s along the pull line.
  state.entities.get(1).vel = { x: 30, z: 0 };
  let outcome = null;
  for (let i = 0; i < 600 && !outcome; i++) {
    outcome = accumulateBossPlateTear(state, boss, 1 / 60, {});
  }
  assert.ok(outcome?.spawnSpec, 'plate detaches under sustained pull');
  assert.equal(outcome.plate.id, 'prow', 'player pulling from the nose tears the prow plate');
  assert.equal(outcome.plate.intact, true, 'a proposal cannot strip the boss before admission');
  outcome.commit({ id: 22 });
  assert.equal(outcome.plate.intact, false);
  const spec = outcome.spawnSpec;
  assert.equal(spec.type, 'debris');
  assert.ok(spec.mass >= 45 && spec.mass <= 110);
  assert.equal(spec.radius, 11);
  assert.equal(spec.hull, 240);
  assert.equal(spec.data.detachedBossPlate, true);
  assert.equal(spec.data.bossEntityId, boss.id);
  assert.equal(spec.data.plateId, 'prow');
  assert.equal(spec.data.impactDamageScale, 1.85);
  assert.equal(spec.data.lastThrowerId, 1);
  assert.ok(spec.data.thrownByPlayerUntil > state.simTime);
});

test('prow detachment opens the Mirrorjaw prow window', () => {
  const boss = makeBoss();
  initBossArmorPlates(boss);
  const state = makeState(boss);
  const outcome = accumulateBossPlateTear(state, boss, 1 / 60, { burst: 999 });
  assert.ok(outcome?.spawnSpec);
  assert.equal(boss.data._prowWindowOpen, undefined);
  outcome.commit({ id: 22 });
  assert.equal(boss.data._prowWindowOpen, true);
});

test('side tears do not open the prow window', () => {
  const boss = makeBoss();
  initBossArmorPlates(boss);
  // Player sits on the port quarter — the port plate tears, prow stays intact.
  const state = makeState(boss, { x: 0, z: 150 });
  const outcome = accumulateBossPlateTear(state, boss, 1 / 60, { burst: 999 });
  assert.ok(outcome?.spawnSpec);
  outcome.commit({ id: 22 });
  assert.equal(outcome.plate.id, 'port');
  assert.equal(boss.data._prowWindowOpen, undefined);
});

test('breaker-head bonus tears faster than a bare line', () => {
  function stepsToTear(headId) {
    const boss = makeBoss();
    initBossArmorPlates(boss);
    const state = makeState(boss);
    state.player.lineHeadId = headId;
    state.entities.get(1).vel = { x: 30, z: 0 };
    let steps = 0;
    while (steps < 2000) {
      steps += 1;
      const outcome = accumulateBossPlateTear(state, boss, 1 / 60, {});
      if (outcome?.spawnSpec) return steps;
    }
    return Infinity;
  }
  const bare = stepsToTear(null);
  const breaker = stepsToTear('breaker');
  assert.ok(breaker < bare, `breaker ${breaker} beats bare ${bare}`);
  assert.ok(Math.abs(bare / breaker - 1.5) < 0.2, 'bonus is the authored 1.5x');
});

test('no tear accrues without a player attachment or burst', () => {
  const boss = makeBoss();
  initBossArmorPlates(boss);
  const state = makeState(boss);
  state.combat.attachments.byId = {};
  const outcome = accumulateBossPlateTear(state, boss, 1 / 60, {});
  assert.equal(outcome, null);
  assert.equal(boss.data.armorPlates[0].tearProgress, 0);
});
