// fh2-engine-sim-47 — the presentation-only family read slices its bolt/mine
// scans across ticks instead of sorting and testing every bolt every tick.
// Through the live path: real fields system, real spawns, real sim steps.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields, readFieldFamily, FAMILY_BOLTS_PER_TICK, FAMILY_MINES_PER_TICK } from '../src/systems/fields.js';
import { FIELD_FAMILY_READ } from '../src/data/fields.js';
import { stampOccupantGeneration } from '../src/core/entity.js';
import { BOMB_DEFS } from '../src/data/bombs.js';

const SEED = 4242;

function boot() {
  const sim = createSimulation({ seed: SEED, bus: createBus(), systems: [fields] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 900, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0,
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, dynamic: true, material: 'ship' },
    data: {},
  });
  state.playerId = player.id;
  return { sim, state, player, sys: sim.registry.get('fields') };
}

function spawnBody(sim, spec) {
  const body = {
    alive: true,
    collides: true,
    vel: { x: spec.velX || 0, z: spec.velZ || 0 },
    rot: 0,
    radius: spec.radius || 6,
    team: spec.team != null ? spec.team : 1,
    type: spec.type,
    pos: { x: spec.x, z: spec.z },
    physicsBody: spec.physicsBody || {
      schemaVersion: 1,
      radius: spec.radius || 6,
      mass: spec.mass,
      dynamic: spec.dynamic !== false,
      material: 'ship',
    },
    data: spec.data || {},
    ownerId: spec.ownerId,
  };
  if (spec.id != null) body.id = spec.id;
  return sim.spawn(body);
}

function plantWell(sys, spec = {}) {
  return sys._kernel.register({
    durationS: Infinity,
    damping: 0,
    falloff: 1,
    strength: 220,
    radius: 100,
    center: { x: 0, z: 0 },
    kind: 'well',
    ownerId: 5,
    sourceId: 5,
    ...spec,
  });
}

function rowById(rows, id) {
  return (rows || []).find((row) => String(row.id) === String(id));
}

test('exported slice caps and the diag counters exist for the next reader', () => {
  assert.equal(FAMILY_BOLTS_PER_TICK, 256);
  assert.equal(FAMILY_MINES_PER_TICK, 64);
  assert.equal(FIELD_FAMILY_READ.maxProjectiles, 8);
  assert.equal(FIELD_FAMILY_READ.maxMines, 8);
  const t = boot();
  plantWell(t.sys, { id: 'cap_well' });
  t.sim.step(1 / 60);
  assert.ok(t.sys._familyDiag, 'diag lives on the fields instance');
  assert.equal(typeof t.sys._familyDiag.familyBoltsScanned, 'number');
  assert.equal(typeof t.sys._familyDiag.familyMinesScanned, 'number');
  t.sim.dispose();
});

test('a 2,000-bolt storm scans at most 256 bolts a tick and refreshes every bolt within 8 ticks', () => {
  const t = boot();
  plantWell(t.sys, { id: 'storm_well' });
  const bolts = [];
  for (let i = 0; i < 2000; i++) {
    bolts.push(spawnBody(t.sim, {
      type: 'projectile',
      x: 10 + (i % 25) * 2,
      z: ((i / 25) | 0) % 25 * 2 - 24,
      mass: 0.2,
      radius: 1,
      ownerId: 77,
      team: 3,
      velX: 5,
    }));
  }
  const ids = bolts.map((b) => b.id);
  for (let stepIdx = 0; stepIdx < 8; stepIdx++) {
    t.sim.step(1 / 60);
    assert.ok(
      t.sys._familyDiag.familyBoltsScanned <= FAMILY_BOLTS_PER_TICK,
      `tick ${stepIdx} scanned ${t.sys._familyDiag.familyBoltsScanned} bolts`,
    );
    assert.ok(t.sys._familyDiag.familyBoltsScanned > 0, 'the storm slice makes progress');
  }
  assert.equal(t.sys._familySlice.boltRows.size, 2000, 'every bolt was visited and hit within 8 ticks');
  const read = t.state.fields.familyRead;
  assert.equal(read.bend.projectiles.length, FIELD_FAMILY_READ.maxProjectiles);
  // Spawn (insertion) order, not a per-tick string sort of every bolt.
  assert.deepEqual(read.bend.projectiles.map((r) => r.id), ids.slice(0, 8));
  for (const row of read.bend.projectiles) {
    assert.equal(row.ownerId, 77);
    assert.equal(row.bent, true);
    assert.ok(row.ax < 0, 'the well pulls every shown bolt inward');
  }
  // A dead bolt leaves the table and the shown rows on the next tick.
  const victim = bolts[0];
  victim.alive = false;
  t.sim.step(1 / 60);
  assert.ok(t.sys._familyDiag.familyBoltsScanned <= FAMILY_BOLTS_PER_TICK);
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, victim.id), undefined);
  assert.equal(t.sys._familySlice.boltRows.has(victim.id), false);
  assert.ok(rowById(t.state.fields.familyRead.bend.projectiles, ids[8]), 'the next bolt takes the freed row');
  t.sim.dispose();
});

test('300 mines scan at most 64 a tick and every inside mine is read within one cycle', () => {
  const t = boot();
  plantWell(t.sys, { id: 'mine_well', radius: 500 });
  for (let i = 0; i < 300; i++) {
    spawnBody(t.sim, {
      type: 'mine',
      x: 10 + (i % 25) * 2,
      z: ((i / 25) | 0) % 25 * 2 - 24,
      mass: 8,
      radius: 6,
      data: { kind: 'mine', mine: true, ownerId: 11, armed: true, triggered: false },
    });
  }
  for (let stepIdx = 0; stepIdx < 5; stepIdx++) {
    t.sim.step(1 / 60);
    assert.ok(
      t.sys._familyDiag.familyMinesScanned <= FAMILY_MINES_PER_TICK,
      `tick ${stepIdx} scanned ${t.sys._familyDiag.familyMinesScanned} mines`,
    );
    assert.ok(t.sys._familyDiag.familyMinesScanned > 0);
  }
  assert.equal(t.sys._familySlice.mineRows.size, 300, 'every mine was visited within one cycle');
  const read = t.state.fields.familyRead;
  assert.equal(read.breakout.mines.length, FIELD_FAMILY_READ.maxMines);
  for (const row of read.breakout.mines) {
    assert.equal(row.inside, true);
    assert.equal(row.armed, true);
  }
  t.sim.dispose();
});

test('mass death shrinking the mine cycle does not strip unvisited survivors of their left cue', () => {
  const t = boot();
  plantWell(t.sys, { id: 'shrink_well', radius: 500 });
  const mines = [];
  for (let i = 0; i < 300; i++) {
    mines.push(spawnBody(t.sim, {
      type: 'mine',
      x: 10 + (i % 25) * 2,
      z: ((i / 25) | 0) % 25 * 2 - 24,
      mass: 8,
      radius: 6,
      data: { kind: 'mine', mine: true, ownerId: 11, armed: true, triggered: false },
    }));
  }
  // One full cycle at 64/tick: every mine is inside the well and remembered.
  for (let i = 0; i < 5; i++) t.sim.step(1 / 60);
  assert.equal(t.sys._familySlice.mineRows.size, 300);
  const survivors = mines.slice(200);
  for (const mine of mines.slice(0, 200)) mine.alive = false;
  for (const mine of survivors) mine.pos.x = 5000;
  // Harvest left rows across the ticks the survivors are revisited in: the
  // cycle shrank with the deaths, but unvisited survivors keep their was
  // history until their own visit retires it.
  const leftIds = new Set();
  for (let i = 0; i < 4; i++) {
    t.sim.step(1 / 60);
    for (const entry of t.sys._familySlice.mineRows.values()) {
      if (entry.row.left === true) leftIds.add(entry.row.id);
    }
    for (const row of t.state.fields.familyRead.breakout.mines) {
      if (row.left === true) leftIds.add(row.id);
    }
  }
  assert.equal(leftIds.size, survivors.length, 'every survivor earned its left row');
  for (const mine of survivors) assert.ok(leftIds.has(mine.id), `survivor ${mine.id} kept its left cue`);
  t.sim.dispose();
});

test('an ordinary small fight reads the same rows as the whole-bucket pass', () => {
  const t = boot();
  plantWell(t.sys, { id: 'small_well', radius: 120 });
  const bolts = [];
  for (let i = 0; i < 5; i++) {
    bolts.push(spawnBody(t.sim, {
      type: 'projectile', x: 20 + i * 5, z: 0, mass: 0.2, radius: 1,
      ownerId: 77, team: 4, velX: 30,
    }));
  }
  const far = spawnBody(t.sim, {
    type: 'projectile', x: 5000, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4, velX: 30,
  });
  const mine = spawnBody(t.sim, {
    type: 'mine', x: 20, z: 0, mass: 8, radius: 6,
    data: { kind: 'mine', mine: true, ownerId: 12, armed: true, triggered: false },
  });
  t.sim.step(1 / 60);
  assert.equal(t.sys._familyDiag.familyBoltsScanned, 6, 'under the cap every bolt is scanned every tick');
  const rows = t.state.fields.familyRead.bend.projectiles;
  assert.deepEqual(rows.map((r) => r.id), bolts.map((b) => b.id));
  assert.equal(rowById(rows, far.id), undefined, 'the bolt outside the well has no bend row');
  for (const row of rows) {
    assert.equal(row.ownerId, 77);
    assert.equal(row.reassigned, false);
    assert.equal(row.ambiguous, false);
    assert.equal(row.fieldOwnerId, 5);
    assert.equal(row.bent, true);
    assert.ok(row.ax < 0);
  }
  const held = rowById(t.state.fields.familyRead.breakout.mines, mine.id);
  assert.ok(held);
  assert.equal(held.held, true);
  assert.equal(held.breakout, false);
  // Leaving the well still yields the one-tick left/breakout cue.
  mine.pos.x = 430;
  t.sim.step(1 / 60);
  const left = rowById(t.state.fields.familyRead.breakout.mines, mine.id);
  assert.ok(left, 'the mine that just left is still read');
  assert.equal(left.left, true);
  assert.equal(left.breakout, true);
  assert.equal(left.inside, false);
  t.sim.dispose();
});

test('with no tool field the bolt pass is skipped and nothing is bent', () => {
  const t = boot();
  for (let i = 0; i < 10; i++) {
    spawnBody(t.sim, {
      type: 'projectile', x: 20 + i, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4,
    });
  }
  t.sim.step(1 / 60);
  assert.equal(t.sys._familyDiag.familyBoltsScanned, 0);
  assert.equal(t.state.fields.familyRead.bend.projectiles.length, 0);
  assert.equal(t.state.fields.familyRead.bend.active, false);
  t.sim.dispose();
});

// GP03 — one body-profile evaluation per bolt that reaches the contains gate.
// fieldBodyProfile's membership pass reads occupantGeneration exactly once per
// evaluation and nothing else in readFieldFamily reads it on a projectile, so a
// counting getter isolates family-read evaluations. Counts are taken around a
// direct readFieldFamily call on the live state and production slice (the
// stepped force pass reads generations too); published rows are asserted
// through the stepped live publish and must match the direct read exactly.
function countedShot(t, spec, counter) {
  const shot = spawnBody(t.sim, spec);
  const gen = shot.occupantGeneration != null ? shot.occupantGeneration : 7;
  Object.defineProperty(shot, 'occupantGeneration', {
    enumerable: true, configurable: true,
    get() { counter.reads++; return gen; },
  });
  return shot;
}

function directFamilyRead(t) {
  const diag = { familyBoltsScanned: 0, familyMinesScanned: 0 };
  const out = readFieldFamily({
    state: t.state,
    fields: t.sys._kernel.list(),
    now: t.state.simTime,
    dt: 1 / 60,
    familySlice: t.sys._familySlice,
    diag,
  });
  return { out, diag };
}

function boltRowShape(row) {
  return {
    id: row.id, ownerId: row.ownerId, team: row.team,
    ambiguous: row.ambiguous, fieldId: row.fieldId, fieldOwnerId: row.fieldOwnerId,
    ax: row.ax, az: row.az, bent: row.bent, x: row.x, z: row.z,
  };
}

test('GP03 zero contained fields: inside the box but never gated, the profile stays cold', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp03_west', center: { x: -80, z: 0 }, radius: 50 });
  plantWell(t.sys, { id: 'gp03_east', center: { x: 80, z: 0 }, radius: 50 });
  const counter = { reads: 0 };
  const shot = countedShot(t, {
    type: 'projectile', x: 0, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4,
  }, counter);
  t.sim.step(1 / 60);
  assert.equal(t.sys._familyDiag.familyBoltsScanned, 1, 'the bolt was scanned inside the bounding box');
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, shot.id), undefined);
  assert.equal(t.sys._familySlice.boltRows.has(shot.id), false);
  counter.reads = 0;
  const { out, diag } = directFamilyRead(t);
  assert.equal(diag.familyBoltsScanned, 1);
  assert.equal(counter.reads, 0, 'no containing field: fieldBodyProfile never ran');
  assert.equal(out.bend.projectiles.length, 0);
  t.sim.dispose();

  // Contained but filter-excluded: the gate is reached, so exactly one
  // evaluation decides the exclusion and still yields no row.
  const t2 = boot();
  plantWell(t2.sys, { id: 'gp03_ships_only', filters: { types: ['ship'] } });
  const counter2 = { reads: 0 };
  const shot2 = countedShot(t2, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4,
  }, counter2);
  t2.sim.step(1 / 60);
  assert.equal(t2.sys._familyDiag.familyBoltsScanned, 1);
  assert.equal(rowById(t2.state.fields.familyRead.bend.projectiles, shot2.id), undefined);
  counter2.reads = 0;
  const direct2 = directFamilyRead(t2);
  assert.equal(direct2.diag.familyBoltsScanned, 1);
  assert.equal(counter2.reads, 1, 'the affects test ran once against the one profile');
  assert.equal(direct2.out.bend.projectiles.length, 0);
  t2.sim.dispose();
});

test('GP03 one field: one evaluation feeds the gate and the sample, row unchanged', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp03_one' });
  const counter = { reads: 0 };
  const shot = countedShot(t, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4, velX: 30,
  }, counter);
  t.sim.step(1 / 60);
  const stepped = rowById(t.state.fields.familyRead.bend.projectiles, shot.id);
  assert.ok(stepped);
  assert.equal(stepped.fieldId, 'gp03_one');
  assert.equal(stepped.fieldOwnerId, 5);
  assert.equal(stepped.ambiguous, false);
  assert.equal(stepped.bent, true);
  assert.ok(stepped.ax < 0);
  assert.equal(stepped.az, 0);
  counter.reads = 0;
  const { out, diag } = directFamilyRead(t);
  assert.equal(diag.familyBoltsScanned, 1);
  assert.equal(counter.reads, 1, 'one containing field: exactly one profile evaluation');
  assert.deepEqual(
    boltRowShape(rowById(out.bend.projectiles, shot.id)),
    boltRowShape(stepped),
    'the reused profile publishes the identical row and acceleration',
  );
  t.sim.dispose();
});

test('GP03 two overlapping fields: still one evaluation, ambiguous row, identical acceleration', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp03_ov_a' });
  plantWell(t.sys, { id: 'gp03_ov_b' });
  const counter = { reads: 0 };
  const shot = countedShot(t, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4, velX: 30,
  }, counter);
  t.sim.step(1 / 60);
  const stepped = rowById(t.state.fields.familyRead.bend.projectiles, shot.id);
  assert.ok(stepped);
  assert.equal(stepped.ambiguous, true, 'two containing fields collapse provenance');
  assert.equal(stepped.fieldId, null);
  assert.equal(stepped.fieldOwnerId, null);
  assert.equal(stepped.bent, true);
  assert.ok(stepped.ax < 0);
  counter.reads = 0;
  const { out, diag } = directFamilyRead(t);
  assert.equal(diag.familyBoltsScanned, 1);
  assert.equal(counter.reads, 1, 'the second overlapping field reuses the one profile');
  assert.deepEqual(
    boltRowShape(rowById(out.bend.projectiles, shot.id)),
    boltRowShape(stepped),
    'one evaluation publishes the identical summed acceleration',
  );
  t.sim.dispose();
});

test('GP03 excluded external fields never reach the gate', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp03_ext_only', tag: 'external' });
  const counter = { reads: 0 };
  const shot = countedShot(t, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4,
  }, counter);
  t.sim.step(1 / 60);
  assert.equal(t.sys._familyDiag.familyBoltsScanned, 0, 'external-only: the bolt pass is skipped entirely');
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, shot.id), undefined);
  counter.reads = 0;
  const { diag } = directFamilyRead(t);
  assert.equal(diag.familyBoltsScanned, 0);
  assert.equal(counter.reads, 0, 'external field excluded before any profile work');
  t.sim.dispose();

  const t2 = boot();
  plantWell(t2.sys, { id: 'gp03_real' });
  plantWell(t2.sys, { id: 'gp03_ext', tag: 'external' });
  const counter2 = { reads: 0 };
  const shot2 = countedShot(t2, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4, velX: 30,
  }, counter2);
  t2.sim.step(1 / 60);
  const stepped = rowById(t2.state.fields.familyRead.bend.projectiles, shot2.id);
  assert.ok(stepped);
  assert.equal(stepped.fieldId, 'gp03_real', 'only the non-external field counts as a hit');
  assert.equal(stepped.ambiguous, false);
  counter2.reads = 0;
  const direct2 = directFamilyRead(t2);
  assert.equal(direct2.diag.familyBoltsScanned, 1);
  assert.equal(counter2.reads, 1);
  assert.deepEqual(
    boltRowShape(rowById(direct2.out.bend.projectiles, shot2.id)),
    boltRowShape(stepped),
  );
  t2.sim.dispose();
});

test('GP03 a second shot with a different profile keeps its own evaluation', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp03_team_gate', filters: { excludeTeams: [9] } });
  const counterA = { reads: 0 };
  const counterB = { reads: 0 };
  const a = countedShot(t, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4,
  }, counterA);
  const b = countedShot(t, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 88, team: 9,
  }, counterB);
  t.sim.step(1 / 60);
  const steppedA = rowById(t.state.fields.familyRead.bend.projectiles, a.id);
  assert.ok(steppedA, 'team 4 couples to the well');
  assert.equal(steppedA.fieldId, 'gp03_team_gate');
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, b.id), undefined,
    'team 9 is excluded by its own profile, not by the first shot’s');
  counterA.reads = 0;
  counterB.reads = 0;
  const { out, diag } = directFamilyRead(t);
  assert.equal(diag.familyBoltsScanned, 2);
  assert.equal(counterA.reads, 1, 'first shot evaluated once');
  assert.equal(counterB.reads, 1, 'second shot evaluated once, against its own team');
  assert.equal(rowById(out.bend.projectiles, b.id), undefined);
  assert.deepEqual(
    boltRowShape(rowById(out.bend.projectiles, a.id)),
    boltRowShape(steppedA),
  );
  t.sim.dispose();
});

test('GP03 dense rollover: one evaluation per visited bolt at the slice cap', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp03_dense' });
  const counter = { reads: 0 };
  const bolts = [];
  for (let i = 0; i < 300; i++) {
    bolts.push(countedShot(t, {
      type: 'projectile',
      x: 10 + (i % 25) * 2,
      z: ((i / 25) | 0) % 25 * 2 - 24,
      mass: 0.2, radius: 1, ownerId: 77, team: 3, velX: 5,
    }, counter));
  }
  t.sim.step(1 / 60);
  t.sim.step(1 / 60);
  assert.equal(t.sys._familySlice.boltRows.size, 300, 'every bolt was visited within the rollover');
  const read = t.state.fields.familyRead;
  assert.equal(read.bend.projectiles.length, FIELD_FAMILY_READ.maxProjectiles);
  assert.deepEqual(read.bend.projectiles.map((r) => r.id), bolts.slice(0, 8).map((b) => b.id));
  counter.reads = 0;
  const first = directFamilyRead(t);
  assert.equal(first.diag.familyBoltsScanned, FAMILY_BOLTS_PER_TICK);
  assert.equal(counter.reads, FAMILY_BOLTS_PER_TICK, 'every visited bolt evaluated exactly once');
  counter.reads = 0;
  const second = directFamilyRead(t);
  assert.equal(second.diag.familyBoltsScanned, FAMILY_BOLTS_PER_TICK);
  assert.equal(counter.reads, FAMILY_BOLTS_PER_TICK, 'the wrapped cursor still evaluates once per visit');
  t.sim.dispose();
});

// GP04 — live goo is collected through bucketSource + isLiveGoo, sorted only
// after filtering, and each live cloud's bomb definition is resolved exactly
// once per read into scratch (never cached by bombId or across reads).
// resolvedBombDef reads data.radiusScale exactly once per call and nothing
// else in readFieldFamily reads it, so a counting getter on radiusScale
// isolates definition resolutions. Counts are taken around direct
// readFieldFamily calls on the live state; stepped publishes are asserted
// through the real sim step and must match the direct read exactly.
function countedGoo(t, { x, z = 0, id, dataOverrides = {}, counter }) {
  const bomb = spawnBody(t.sim, {
    id,
    type: 'bomb',
    x,
    z,
    radius: 6,
    mass: 8,
    team: 1,
    data: {
      bombId: 'bomb_goo',
      phase: 'field',
      fieldStartedAt: 0,
      ownerId: 42,
      radiusScale: 1,
      ...dataOverrides,
    },
  });
  const scale = bomb.data.radiusScale;
  Object.defineProperty(bomb.data, 'radiusScale', {
    enumerable: true, configurable: true,
    get() { counter.reads++; return scale; },
  });
  return bomb;
}

function gooRowShape(row) {
  return {
    id: row.id, ownerId: row.ownerId, x: row.x, z: row.z, radius: row.radius,
    envelope: row.envelope, overlap: row.overlap, share: row.share,
    centerDrag: row.centerDrag, edgeDrag: row.edgeDrag,
    trackedId: row.trackedId, stacks: row.stacks, movement: row.movement,
  };
}

function resetCounts(...counters) {
  for (const counter of counters) counter.reads = 0;
}

test('GP04 mixed bomb families: only live goo publishes, and only live goo resolves', () => {
  const t = boot();
  const goo = BOMB_DEFS.bomb_goo;
  const cLiveA = { reads: 0 };
  const cLiveB = { reads: 0 };
  const cExpired = { reads: 0 };
  const cSingularity = { reads: 0 };
  const cFrag = { reads: 0 };
  const cArmed = { reads: 0 };
  const cRetired = { reads: 0 };
  const cDead = { reads: 0 };
  const liveA = countedGoo(t, { x: 0, counter: cLiveA, dataOverrides: { ownerId: 42 } });
  const liveB = countedGoo(t, { x: 1000, counter: cLiveB, dataOverrides: { ownerId: 43 } });
  const expired = countedGoo(t, {
    x: 2000, counter: cExpired,
    dataOverrides: { fieldStartedAt: t.state.simTime - goo.field.durationS - 1 },
  });
  const singularity = countedGoo(t, {
    x: 3000, counter: cSingularity, dataOverrides: { bombId: 'bomb_singularity' },
  });
  const frag = countedGoo(t, { x: 4000, counter: cFrag, dataOverrides: { bombId: 'bomb_frag' } });
  const armed = countedGoo(t, { x: 5000, counter: cArmed, dataOverrides: { phase: 'armed' } });
  const retired = countedGoo(t, { x: 6000, counter: cRetired, dataOverrides: { retired: true } });
  const dead = countedGoo(t, { x: 7000, counter: cDead });
  dead.alive = false;
  t.sim.step(1 / 60);
  const stepped = t.state.fields.familyRead;
  assert.equal(stepped.edge.active, true);
  assert.deepEqual(stepped.edge.clouds.map((r) => r.id), [liveA.id, liveB.id],
    'expired, non-goo, armed, retired and dead bombs publish no cloud');
  for (const other of [expired, singularity, frag, armed, retired, dead]) {
    assert.equal(rowById(stepped.edge.clouds, other.id), undefined,
      `bomb ${other.id} stays out of the goo read`);
  }
  const rowA = rowById(stepped.edge.clouds, liveA.id);
  assert.equal(rowA.ownerId, 42);
  assert.equal(rowById(stepped.edge.clouds, liveB.id).ownerId, 43);
  assert.equal(rowA.overlap, 1);
  assert.equal(rowA.share, 1);
  assert.equal(rowA.centerDrag, goo.field.dragPerS);
  resetCounts(cLiveA, cLiveB, cExpired, cSingularity, cFrag, cArmed, cRetired, cDead);
  const { out } = directFamilyRead(t);
  assert.deepEqual(out.edge.clouds.map(gooRowShape), stepped.edge.clouds.map(gooRowShape),
    'the direct read publishes the identical stepped rows');
  assert.equal(cLiveA.reads, 1, 'live cloud A resolved once');
  assert.equal(cLiveB.reads, 1, 'live cloud B resolved once');
  for (const [name, counter] of [
    ['expired', cExpired], ['singularity', cSingularity], ['frag', cFrag],
    ['armed', cArmed], ['retired', cRetired], ['dead', cDead],
  ]) {
    assert.equal(counter.reads, 0, `${name} goo is filtered before any definition resolve`);
  }
  // Fallback bucket: no entity index, so bucketSource walks entityList with
  // the type rule. The same live entities publish the same clouds.
  resetCounts(cLiveA, cLiveB, cExpired, cSingularity, cFrag, cArmed, cRetired, cDead);
  const diag = { familyBoltsScanned: 0, familyMinesScanned: 0 };
  const fallback = readFieldFamily({
    state: { ...t.state, entityIndex: null },
    fields: t.sys._kernel.list(),
    now: t.state.simTime,
    dt: 1 / 60,
    familySlice: t.sys._familySlice,
    diag,
  });
  assert.deepEqual(fallback.edge.clouds.map((r) => r.id), [liveA.id, liveB.id],
    'the entityList fallback collects the same live goo');
  assert.equal(cLiveA.reads, 1);
  assert.equal(cLiveB.reads, 1);
  assert.equal(cExpired.reads, 0);
  t.sim.dispose();
});

test('GP04 two differently configured live clouds keep their own definitions', () => {
  const t = boot();
  const goo = BOMB_DEFS.bomb_goo;
  const cBig = { reads: 0 };
  const cSmall = { reads: 0 };
  // Same bombId, different per-bomb radiusScale: caching by bombId would
  // collapse the two radii (and every drag/overlap below) into one.
  const big = countedGoo(t, { x: 0, counter: cBig, dataOverrides: { radiusScale: 2, ownerId: 51 } });
  const small = countedGoo(t, { x: 150, counter: cSmall, dataOverrides: { radiusScale: 0.5, ownerId: 52 } });
  t.sim.step(1 / 60);
  const clouds = t.state.fields.familyRead.edge.clouds;
  const bigRow = rowById(clouds, big.id);
  const smallRow = rowById(clouds, small.id);
  assert.ok(bigRow && smallRow, 'both clouds publish');
  assert.equal(bigRow.radius, goo.radius * 2);
  assert.equal(smallRow.radius, goo.radius * 0.5);
  // The inner radius is per-bomb too: the small cloud's centre 150wu away is
  // outside its own 55wu radius (no count toward big) but inside big's
  // 220wu radius (counts toward small).
  assert.equal(bigRow.overlap, 1);
  assert.equal(bigRow.share, 1);
  assert.equal(smallRow.overlap, 2);
  assert.equal(smallRow.share, 0.5);
  assert.equal(bigRow.centerDrag, goo.field.dragPerS);
  assert.equal(smallRow.centerDrag, goo.field.dragPerS * 0.5,
    'the shared drag splits by the small cloud’s own overlap count');
  assert.equal(t.state.fields.familyRead.edge.focusId, big.id,
    'the player is in neither cloud, so focus falls back to the first published cloud');
  resetCounts(cBig, cSmall);
  const { out } = directFamilyRead(t);
  assert.equal(cBig.reads, 1, 'big cloud resolved once for outer row and inner loop');
  assert.equal(cSmall.reads, 1, 'small cloud resolved once for outer row and inner loop');
  assert.deepEqual(out.edge.clouds.map(gooRowShape), clouds.map(gooRowShape));
  resetCounts(cBig, cSmall);
  directFamilyRead(t);
  assert.equal(cBig.reads, 1, 'the next read re-resolves — no cross-read cache');
  assert.equal(cSmall.reads, 1);
  t.sim.dispose();
});

test('GP04 lexicographic order with more live clouds than the published prefix', () => {
  const t = boot();
  const goo = BOMB_DEFS.bomb_goo;
  const c30 = { reads: 0 };
  const c3 = { reads: 0 };
  const c20 = { reads: 0 };
  const c100 = { reads: 0 };
  const c2 = { reads: 0 };
  const c11 = { reads: 0 };
  // Reserved numeric ids whose String(id) order ('100'<'11'<'2'<'20'<'3'<'30')
  // is neither spawn order nor numeric order. Spawn order is scrambled.
  countedGoo(t, { id: 30, x: 4000, counter: c30 });
  countedGoo(t, { id: 3, x: 90, counter: c3 });
  countedGoo(t, { id: 20, x: 3000, counter: c20 });
  countedGoo(t, { id: 100, x: 0, counter: c100 });
  countedGoo(t, { id: 2, x: 2000, counter: c2 });
  countedGoo(t, { id: 11, x: 1000, counter: c11 });
  t.player.pos.x = 1030; // deepest inside the id11 cloud, clear of contact
  t.sim.step(1 / 60);
  const stepped = t.state.fields.familyRead;
  const clouds = stepped.edge.clouds;
  assert.equal(clouds.length, FIELD_FAMILY_READ.maxClouds, 'only a prefix publishes');
  assert.deepEqual(clouds.map((r) => r.id), [100, 11, 2, 20],
    'published prefix follows String(id) order, not spawn or numeric order');
  assert.deepEqual(clouds.map((r) => r.x), [0, 1000, 2000, 3000]);
  const first = rowById(clouds, 100);
  assert.equal(first.overlap, 2,
    'the unpublished id3 cloud at x90 still counts toward id100’s overlap');
  assert.equal(first.share, 0.5);
  assert.equal(first.centerDrag, goo.field.dragPerS * 0.5);
  assert.equal(rowById(clouds, 11).overlap, 1);
  assert.equal(stepped.edge.focusId, 11, 'focus is the cloud the player is deepest in');
  resetCounts(c30, c3, c20, c100, c2, c11);
  const { out } = directFamilyRead(t);
  assert.deepEqual(out.edge.clouds.map(gooRowShape), clouds.map(gooRowShape),
    'the direct read publishes the identical stepped rows');
  for (const [name, counter] of [
    ['id30', c30], ['id3', c3], ['id20', c20], ['id100', c100], ['id2', c2], ['id11', c11],
  ]) {
    assert.equal(counter.reads, 1, `${name} resolved once, published or not`);
  }
  t.sim.dispose();
});

test('GP04 string ids sort lexicographically and equal keys keep source order', () => {
  const t = boot();
  const cTieA = { reads: 0 };
  const cTieB = { reads: 0 };
  const cFirst = { reads: 0 };
  const tieA = countedGoo(t, { x: 5000, counter: cTieA });
  const tieB = countedGoo(t, { x: 5100, counter: cTieB });
  const first = countedGoo(t, { x: 7000, counter: cFirst });
  t.sim.step(1 / 60);
  assert.equal(t.state.fields.familyRead.edge.clouds.length, 3,
    'all three clouds publish through the stepped live path');
  // Rename the live entities' ids, then read directly (no step after the
  // rename): the sort key is String(id), and the two 'tie' clouds tie.
  tieA.id = 'tie';
  tieB.id = 'tie';
  first.id = 'aaa';
  resetCounts(cTieA, cTieB, cFirst);
  const { out } = directFamilyRead(t);
  assert.deepEqual(out.edge.clouds.map((r) => r.id), ['aaa', 'tie', 'tie']);
  assert.deepEqual(out.edge.clouds.map((r) => r.x), [7000, 5000, 5100],
    'equal String(id) keys keep their source order');
  const tieRows = out.edge.clouds.filter((r) => r.id === 'tie');
  assert.equal(tieRows[0].overlap, 2, 'the tied clouds 100wu apart overlap each other');
  assert.equal(tieRows[1].overlap, 2);
  assert.equal(out.edge.clouds[0].overlap, 1);
  assert.equal(cTieA.reads, 1);
  assert.equal(cTieB.reads, 1);
  assert.equal(cFirst.reads, 1);
  t.sim.dispose();
});

// GP05 — a reused id must not inherit its predecessor's bend or breakout
// cue. Live interleaving mirrored between fields scans: the predecessor is
// retired through the live core removal and a replacement takes the id via
// the live spawn — all before
// the next fields read, outside the visited cursor where the slice applies.
// Same-occupant history must survive: the mass-removal survivor test above
// and the small-fight left cue still pass unchanged.
function retireBetweenScans(t, ent) {
  // Live core retirement between fields scans: dead, out of the entities
  // map/list AND stripped from the entity index. Index stripping matters —
  // appendEntityIndex dedupes by id, so a half-retired predecessor would
  // keep the replacement's id out of its bucket lane entirely.
  t.sim.helpers.removeEntity(ent.id, { immediate: true });
}

function orphanBetweenScans(t, ent) {
  // Replacement while the old object still reads alive (out of the map only).
  t.state.entities.delete(ent.id);
}

function gp05Mine(t, spec) {
  return spawnBody(t.sim, {
    type: 'mine',
    data: { kind: 'mine', mine: true, ownerId: 11, armed: true, triggered: false },
    ...spec,
  });
}

test('GP05 a mine respawned under a retired id inherits no left/breakout cue', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp05_mine_well', radius: 100 });
  const oldMine = gp05Mine(t, { x: 20, z: 0, mass: 8, radius: 6 });
  t.sim.step(1 / 60);
  const held = rowById(t.state.fields.familyRead.breakout.mines, oldMine.id);
  assert.ok(held);
  assert.equal(held.held, true);
  assert.equal(held.left, false);
  const oldId = oldMine.id;
  const oldGen = oldMine.occupantGeneration;
  retireBetweenScans(t, oldMine);
  const replacement = gp05Mine(t, {
    id: oldId, x: 5000, z: 0, mass: 8, radius: 6,
    data: { kind: 'mine', mine: true, ownerId: 33, armed: true, triggered: false },
  });
  assert.notEqual(replacement.occupantGeneration, oldGen, 'the replacement is a new occupant');
  t.sim.step(1 / 60);
  assert.ok(t.sys._familyDiag.familyMinesScanned <= FAMILY_MINES_PER_TICK, 'scan budget unchanged');
  assert.equal(rowById(t.state.fields.familyRead.breakout.mines, oldId), undefined,
    'a new occupant outside the well gets no inherited left cue');
  assert.equal(t.sys._familySlice.mineRows.has(oldId), false);
  assert.equal(t.sys._familyPrevMines.has(oldId), false,
    'stale history is rejected before was is derived');
  t.sim.dispose();
});

test('GP05 a pooled mine restamped with a new generation inherits no left/breakout cue', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp05_pooled_well', radius: 100 });
  const mine = gp05Mine(t, { x: 20, z: 0, mass: 8, radius: 6 });
  t.sim.step(1 / 60);
  assert.equal(rowById(t.state.fields.familyRead.breakout.mines, mine.id).held, true);
  const oldGen = mine.occupantGeneration;
  stampOccupantGeneration(t.state, mine);
  assert.notEqual(mine.occupantGeneration, oldGen, 'same object, new occupant');
  mine.pos.x = 5000;
  t.sim.step(1 / 60);
  assert.ok(t.sys._familyDiag.familyMinesScanned <= FAMILY_MINES_PER_TICK, 'scan budget unchanged');
  assert.equal(rowById(t.state.fields.familyRead.breakout.mines, mine.id), undefined,
    'the restamped occupant never was inside, so no left/breakout row');
  assert.equal(t.sys._familySlice.mineRows.has(mine.id), false);
  assert.equal(t.sys._familyPrevMines.has(mine.id), false);
  t.sim.dispose();
});

test('GP05 a mine replacement expires the entry even while the old object reads alive', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp05_orphan_well', radius: 100 });
  const oldMine = gp05Mine(t, { x: 20, z: 0, mass: 8, radius: 6 });
  t.sim.step(1 / 60);
  assert.equal(rowById(t.state.fields.familyRead.breakout.mines, oldMine.id).held, true);
  const oldId = oldMine.id;
  orphanBetweenScans(t, oldMine);
  const replacement = gp05Mine(t, {
    id: oldId, x: 5000, z: 0, mass: 8, radius: 6,
    data: { kind: 'mine', mine: true, ownerId: 44, armed: true, triggered: false },
  });
  assert.equal(oldMine.alive, true, 'the old object was never marked dead');
  assert.notEqual(replacement.occupantGeneration, oldMine.occupantGeneration);
  t.sim.step(1 / 60);
  assert.equal(rowById(t.state.fields.familyRead.breakout.mines, oldId), undefined,
    'known replacement expires the entry; no inherited left cue');
  assert.equal(t.sys._familySlice.mineRows.has(oldId), false);
  assert.equal(t.sys._familyPrevMines.has(oldId), false);
  t.sim.dispose();
});

test('GP05 a bolt respawned under a retired id publishes its own row and generation', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp05_bolt_well', radius: 100 });
  const oldShot = spawnBody(t.sim, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4, velX: 10,
  });
  t.sim.step(1 / 60);
  const oldRow = rowById(t.state.fields.familyRead.bend.projectiles, oldShot.id);
  assert.ok(oldRow);
  assert.equal(oldRow.ownerId, 77);
  const oldId = oldShot.id;
  const oldGen = oldShot.occupantGeneration;
  retireBetweenScans(t, oldShot);
  const replacement = spawnBody(t.sim, {
    id: oldId, type: 'projectile', x: 30, z: 0, mass: 0.2, radius: 1, ownerId: 88, team: 4, velX: 10,
  });
  assert.notEqual(replacement.occupantGeneration, oldGen);
  t.sim.step(1 / 60);
  assert.ok(t.sys._familyDiag.familyBoltsScanned <= FAMILY_BOLTS_PER_TICK, 'scan budget unchanged');
  // This first scan after the respawn is the intermediate scan: the row it
  // publishes must be the replacement's own, never the predecessor's.
  const row = rowById(t.state.fields.familyRead.bend.projectiles, oldId);
  assert.ok(row);
  assert.equal(row.ownerId, 88, 'the bend row is the replacement occupant’s own');
  assert.equal(row.x, 30);
  const entry = t.sys._familySlice.boltRows.get(oldId);
  assert.equal(entry.entity, replacement);
  assert.equal(entry.generation, replacement.occupantGeneration,
    'the entry carries the current occupant’s generation scalar');
  t.sim.dispose();
});

test('GP05 a pooled bolt restamped with a new generation updates its entry generation', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp05_pooled_bolt_well', radius: 100 });
  const shot = spawnBody(t.sim, {
    type: 'projectile', x: 20, z: 0, mass: 0.2, radius: 1, ownerId: 77, team: 4, velX: 10,
  });
  t.sim.step(1 / 60);
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, shot.id).ownerId, 77);
  const oldGen = shot.occupantGeneration;
  stampOccupantGeneration(t.state, shot);
  assert.notEqual(shot.occupantGeneration, oldGen, 'same object, new occupant');
  shot.ownerId = 99;
  shot.pos.x = 35;
  t.sim.step(1 / 60);
  const row = rowById(t.state.fields.familyRead.bend.projectiles, shot.id);
  assert.ok(row);
  assert.equal(row.ownerId, 99, 'no inherited owner or pose from the prior occupant');
  assert.equal(row.x, 35);
  const entry = t.sys._familySlice.boltRows.get(shot.id);
  assert.equal(entry.entity, shot);
  assert.equal(entry.generation, shot.occupantGeneration);
  t.sim.dispose();
});

test('GP05 an unvisited bolt replacement cannot inherit the bend row (dense slice)', () => {
  const t = boot();
  plantWell(t.sys, { id: 'gp05_dense_well', radius: 100 });
  const bolts = [];
  for (let i = 0; i < 300; i++) {
    bolts.push(spawnBody(t.sim, {
      type: 'projectile',
      x: 10 + (i % 25) * 2,
      z: ((i / 25) | 0) % 25 * 2 - 24,
      mass: 0.2, radius: 1, ownerId: 77, team: 3,
    }));
  }
  // Six stepped scans at 256/tick over 300 bolts: every bolt visited, and
  // the cursor lands at 36 — the next scan visits lane slots 36..291 plus
  // none of slot 0 (the victim, still in its old lane slot) or the appended
  // replacement at the lane end.
  for (let i = 0; i < 6; i++) {
    t.sim.step(1 / 60);
    assert.equal(t.sys._familyDiag.familyBoltsScanned, FAMILY_BOLTS_PER_TICK);
  }
  assert.equal(t.sys._familySlice.boltRows.size, 300, 'every bolt was visited');
  const victim = bolts[0];
  assert.ok(rowById(t.state.fields.familyRead.bend.projectiles, victim.id),
    'the victim bend row is published before replacement');
  // Slot 1 is also outside the next pass. Reusing the object itself keeps
  // both Map identity and id unchanged while its occupant generation changes.
  const pooled = bolts[1];
  assert.ok(rowById(t.state.fields.familyRead.bend.projectiles, pooled.id));
  const generation = pooled.occupantGeneration;
  stampOccupantGeneration(t.state, pooled);
  assert.notEqual(pooled.occupantGeneration, generation);
  pooled.ownerId = 98;
  pooled.pos.x = 5000;
  orphanBetweenScans(t, victim);
  spawnBody(t.sim, {
    id: victim.id, type: 'projectile', x: 40, z: 0, mass: 0.2, radius: 1, ownerId: 88, team: 3,
  });
  t.sim.step(1 / 60);
  assert.ok(t.sys._familyDiag.familyBoltsScanned <= FAMILY_BOLTS_PER_TICK, 'scan budget unchanged');
  assert.equal(t.sys._familySlice.boltRows.has(victim.id), false,
    'the sweep expires the knowingly replaced entry before publishing it');
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, victim.id), undefined,
    'no inherited bend row for the reused id');
  assert.equal(t.sys._familySlice.boltRows.has(pooled.id), false,
    'an unvisited pooled bolt cannot retain the previous life’s acceleration');
  assert.equal(rowById(t.state.fields.familyRead.bend.projectiles, pooled.id), undefined);
  t.sim.dispose();
});
