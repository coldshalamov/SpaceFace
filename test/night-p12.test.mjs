// P12 — same-step pair geometry reuse, byte-identical impulses/angular response.
//
// Before census (derived, both write-set files):
// - Release calculation (_cutActive): the owner↔payload pair was derived 2x —
//   rateRelease's readCadencePair (delta, distance hypot, radial/tangential speed,
//   omega, reduced mass; systems/masslineControlLaw.js) and then _launchOffLine's
//   delta + relative-velocity cross + omega, with attachments.cut between them.
//   The cut can rewrite velocity (elastic-whip spend in
//   core/physics/attachmentSprings.js cutAttachment), so reuse is only valid
//   against a snapshot of the eight pos/vel fields. Those eight Object.is
//   checks alone prove reuse: launch consumes only them, so
//   refs/generations/restLength never gate it — a same-fields
//   swap (new occupant, identical fields) reuses bit-identical.
// - Monofilament force application (impartMonofilamentMomentum): the contact
//   lever vector rx/rz was derived 2x — once for the torque impulse in
//   tetherGameplay and once inside impulseKernel.signedHitSide.
// After: one derivation per release calculation (a frame-local snapshot captured
// in _cutActive feeds the rating and, if still valid after the cut, the launch;
// a cut-mutated or swapped pair falls back to the legacy live re-read), and one
// hitContactGeometry for the contact. Impulses, angular response and event
// order unchanged; nothing is retained between applications.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import {
  hitContactGeometry,
  measureHitLeverArm,
  signedHitSide,
} from '../src/combat/impulseKernel.js';
import {
  impartMonofilamentMomentum,
  rateRelease,
  tetherGameplay,
} from '../src/systems/tetherGameplay.js';

function ship({ id, mass, pos, vel, team = 0, radius = 12, occupantGeneration = null }) {
  return {
    id, type: 'ship', alive: true, mass, hull: 200, hullMax: 200, shield: 0,
    radius, team, rot: 0, occupantGeneration,
    pos: { x: pos.x, z: pos.z },
    vel: { x: vel.x, z: vel.z },
    data: {},
  };
}

function queued(entity) {
  const command = consumePhysicsCommand(entity);
  if (!command) return { impulses: [], torqueImpulses: [] };
  return {
    impulses: command.impulses.map((p) => ({ x: p.x, z: p.z })),
    torqueImpulses: command.torqueImpulses.map((p) => ({ x: p.x, y: p.y, z: p.z })),
  };
}

/** The whole launch, added up over the two steps it lands in: one blow, not a push (8e9ffa77f3). These
 *  lines were never swung on, so each is a quarter of what half a lap earns (launchShare). */
function launched({ host, state, player }) {
  const total = { x: 0, z: 0 };
  let steps = 0;
  for (let i = 0; i < 12; i++) {
    host._stepRopePushes(state);
    for (const p of queued(player).impulses) { total.x += p.x; total.z += p.z; steps++; }
  }
  return { x: Math.round(total.x * 1e6) / 1e6, z: Math.round(total.z * 1e6) / 1e6, steps };
}

function buildTowScenario({
  playerVel = { x: 0, z: 40 },
  enemyPos = { x: 120, z: 0 },
  enemyVel = { x: 0, z: 120 },
  enemyGeneration = 101,
  onCut = null,
} = {}) {
  const player = ship({ id: 1, mass: 40, pos: { x: 0, z: 0 }, vel: playerVel, occupantGeneration: 11 });
  const enemy = ship({
    id: 2, mass: 16, pos: enemyPos, vel: enemyVel, team: 1, occupantGeneration: enemyGeneration,
  });
  const entities = new Map([[1, player], [2, enemy]]);
  const state = {
    tick: 10,
    simTime: 10 / 60,
    mode: 'flight',
    playerId: 1,
    entities,
    entityList: [player, enemy],
    player: {
      tether: {
        active: true, targetId: 2, attachmentId: 'line', phase: 'loaded',
        restLength: 120, strain: 0.4, load: 0.55,
      },
    },
  };
  const bus = createBus();
  const events = [];
  const rated = [];
  for (const name of ['tether:cut', 'tether:released', 'tether:releaseRated', 'tether:broken', 'tether:cutDenied']) {
    bus.on(name, (payload) => {
      events.push(name);
      if (name === 'tether:releaseRated') rated.push(payload);
    });
  }
  const host = Object.create(tetherGameplay);
  host.bus = bus;
  host.registry = { get: () => null };
  host._active = { attachmentId: 'line', targetId: 2 };
  const attachments = {
    get: (id) => ({
      id, state: 'active', ownerId: 1, targetId: 2, targetGeneration: enemyGeneration,
    }),
    cut: () => {
      if (onCut) onCut();
      return { ok: true };
    },
  };
  return { state, bus, player, enemy, entities, host, attachments, events, rated };
}

test('P12(i) tow rotating body: frame-local pair snapshot feeds rating + launch, literals unchanged', () => {
  const s = buildTowScenario();
  assert.equal(s.host._cutActive(s.attachments, s.state, s.player, 0), true);
  assert.deepEqual(launched(s), { x: 0, z: 180, steps: 2 },
    'launch impulse: a quarter of 40 kg x min(40*0.45, 130*tanh(2/3/2.8)) along player velocity (PLAY-SWING: 45% share, 130 ceiling)');
  assert.deepEqual(queued(s.enemy).impulses, [], 'the thrown body receives no impulse from the cut owner');
  const rating = s.rated[0];
  assert.equal(rating.distance, 120);
  assert.equal(rating.radialSpeed, 0);
  assert.equal(rating.tangentialSpeed, 80);
  assert.equal(rating.angularSpeed, 80 / 120);
  assert.equal(rating.classification, 'razor');
  assert.equal(rating.technique, 'swing');
  assert.equal(rating.targetX, 120);
  assert.equal(rating.targetGeneration, 101);
});

test('P12(ii) recycled id: occupant swap inside the cut misses the snapshot', () => {
  // Control: no swap — launch from the towed body.
  const control = buildTowScenario();
  assert.equal(control.host._cutActive(control.attachments, control.state, control.player, 0), true);
  assert.deepEqual(launched(control), { x: 0, z: 180, steps: 2 });

  // The cut swaps id 2 to a new occupant (generation 202, slower body): the rating
  // still reads the old occupant (captured pre-cut, as before), but the launch must
  // recompute from the new occupant — stale geometry would launch at 3400*tanh scale.
  const fresh = ship({
    id: 2, mass: 16, pos: { x: 120, z: 0 }, vel: { x: 0, z: 120 }, team: 1, occupantGeneration: 202,
  });
  const swapped = buildTowScenario({
    enemyVel: { x: 0, z: 0 },
    onCut: () => swapped.entities.set(2, fresh),
  });
  assert.equal(swapped.host._cutActive(swapped.attachments, swapped.state, swapped.player, 0), true);
  assert.equal(swapped.rated[0].tangentialSpeed, -40, 'rating reads the pre-cut occupant kinematics');
  assert.equal(swapped.rated[0].targetGeneration, 101);
  assert.deepEqual(launched(swapped), { x: 0, z: 180, steps: 2 },
    'launch reads the new occupant (omega 2/3, dv a quarter of 18 = 45% of 40), not the stale derivation');

  // Reacquire after the cut: rating reads the recycled id's new occupant only.
  const reacquired = ship({
    id: 2, mass: 16, pos: { x: 90, z: 30 }, vel: { x: 0, z: 120 }, team: 1, occupantGeneration: 303,
  });
  swapped.entities.set(2, reacquired);
  const rating = rateRelease(swapped.state, 2, { deliberate: true, targetGeneration: 303 });
  assert.equal(rating.distance, Math.hypot(90, 30));
  assert.equal(rating.targetX, 90);
  assert.equal(rating.targetZ, 30);
  assert.equal(rating.targetGeneration, 303);
});

test('P12(iii) monofilament application: one contact derivation feeds torque + hit side', () => {
  const bus = createBus();
  const hits = [];
  bus.on('combat:hitstunImpulse', (payload) => hits.push(payload));
  const player = ship({ id: 1, mass: 40, pos: { x: 0, z: 0 }, vel: { x: 0, z: 40 } });
  const bladeMass = ship({ id: 5, mass: 40, pos: { x: 100, z: 0 }, vel: { x: 0, z: 40 } });
  const blocker = ship({
    id: 9, mass: 20, radius: 10, pos: { x: 70, z: 10 }, vel: { x: 0, z: 0 }, team: 1,
  });
  const state = { playerId: 1, tick: 10, simTime: 10 / 60 };

  impartMonofilamentMomentum(bus, state, blocker, player, bladeMass, { x: 50, z: 0 }, new Set());
  const q = queued(blocker);
  // x is -0, not +0: sweepKickVector's dz is +0 for this fixture (blade and player
  // share z=0), so nx=-dz/len=-0, sign is +1 (signed speed 40), and jx=-0*400=-0.
  // The before snapshot derives identically (tetherGameplay.js:4570,4581,4605).
  assert.deepEqual(q.impulses, [{ x: -0, z: 400 }]);
  assert.deepEqual(q.torqueImpulses, [{ x: 0, y: -8000, z: 0 }],
    'angular response: rx*jz - rz*jx = (-20)*400 - (-10)*0');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].hitSide, 1);
  assert.equal(hits[0].deltaV, 40);
  assert.equal(hits[0].dirZ, 1);

  // Kernel reads over the same fixture: hitContactGeometry feeds the sweep's
  // torque + hit side; measureHitLeverArm/signedHitSide keep their standalone
  // before bodies. Before derivation (snapshot impulseKernel.js
  // signedHitSide:452-455, measureHitLeverArm:426-429): rx=50-70=-20,
  // rz=0-10=-10, ix=0, iz=1, so cross=(-10)*0-(-20)*1=+20,
  // hitSide=sign(cross)=+1 and leverArm=clamp(20/10,-1,1)=+1 (radius 10).
  const geometry = hitContactGeometry(blocker, { dirX: 0, dirZ: 1 }, { pos: { x: 50, z: 0 } }, 9);
  assert.equal(geometry.rx, -20);
  assert.equal(geometry.rz, -10);
  assert.equal(geometry.hitSide, 1);
  assert.equal(measureHitLeverArm(blocker, { x: 0, z: 1 }, { pos: { x: 50, z: 0 } }), 1);
  assert.equal(signedHitSide(blocker, { x: 0, z: 1 }, { pos: { x: 50, z: 0 } }, 9), 1);

  // Centred hit: lever 0, side falls back to the hull heading read.
  assert.equal(measureHitLeverArm(blocker, { x: 0, z: 1 }, { pos: { x: 70, z: 10 } }), 0);
  assert.equal(signedHitSide(blocker, { x: 0, z: 1 }, { pos: { x: 70, z: 10 } }, 9), -1);

  // Non-finite contact coordinate: lever refuses (null), side keeps its finite()
  // fallback read — the split legacy semantics survive in the standalone bodies.
  const nanHit = { pos: { x: Number.NaN, z: 0 } };
  assert.equal(measureHitLeverArm(blocker, { x: 1, z: 0 }, nanHit), null);
  assert.equal(signedHitSide(blocker, { x: 1, z: 0 }, nanHit, 9), -1);
  assert.equal(hitContactGeometry(blocker, { x: 1, z: 0 }, nanHit, 9).hitSide, -1);
});

test('P12(iv) cross-step: each application derives from current fields', () => {
  const first = buildTowScenario();
  assert.equal(first.host._cutActive(first.attachments, first.state, first.player, 0), true);
  assert.deepEqual(launched(first), { x: 0, z: 180, steps: 2 });

  // Identical fields in a fresh application: same launch literal from fresh fields.
  const second = buildTowScenario();
  assert.equal(second.host._cutActive(second.attachments, second.state, second.player, 0), true);
  assert.deepEqual(launched(second), { x: 0, z: 180, steps: 2 });

  // Body moved: the new application derives from the moved fields (relative speed
  // zero -> no launch, rating tangential 0).
  const moved = buildTowScenario({ enemyVel: { x: 0, z: 40 } });
  assert.equal(moved.host._cutActive(moved.attachments, moved.state, moved.player, 0), true);
  assert.equal(moved.rated[0].tangentialSpeed, 0);
  assert.deepEqual(launched(moved), { x: 0, z: 0, steps: 0 });
});

test('P12(v) event order parity on a deliberate cut', () => {
  const s = buildTowScenario();
  assert.equal(s.host._cutActive(s.attachments, s.state, s.player, 0), true);
  assert.deepEqual(s.events, ['tether:cut', 'tether:released', 'tether:releaseRated']);
});

test('P12(vi) cut-mutated launch: velocity rewritten inside the cut launches from live fields', () => {
  const s = buildTowScenario();
  s.attachments.cut = () => {
    s.player.vel.x = 40;
    s.player.vel.z = 0;
    return { ok: true };
  };
  assert.equal(s.host._cutActive(s.attachments, s.state, s.player, 0), true);
  assert.equal(s.rated[0].tangentialSpeed, 80, 'rating reads the pre-cut snapshot');
  // Before derivation (snapshot _launchOffLine): x=-120, z=0, v=(40,0), speed 40,
  // cross=-120*(0-120)=14400, omega=1, dv=min(18, 130*tanh(1/2.8))=18 ->
  // impulse a quarter of 40*18*(40,0)/40 = (180, 0), not the stale snapshot's (0, 180).
  assert.deepEqual(launched(s), { x: 180, z: 0, steps: 2 });
});
