// fh2-engine-sim-47 — the presentation-only family read slices its bolt/mine
// scans across ticks instead of sorting and testing every bolt every tick.
// Through the live path: real fields system, real spawns, real sim steps.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { fields, FAMILY_BOLTS_PER_TICK, FAMILY_MINES_PER_TICK } from '../src/systems/fields.js';
import { FIELD_FLAGS, FIELD_FAMILY_READ } from '../src/data/fields.js';

const SEED = 4242;

function withFields(fn) {
  const prev = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  try {
    return fn();
  } finally {
    FIELD_FLAGS.enabled = prev;
  }
}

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
  return sim.spawn({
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
  });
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
  withFields(() => {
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
});

test('a 2,000-bolt storm scans at most 256 bolts a tick and refreshes every bolt within 8 ticks', () => {
  withFields(() => {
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
});

test('300 mines scan at most 64 a tick and every inside mine is read within one cycle', () => {
  withFields(() => {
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
});

test('mass death shrinking the mine cycle does not strip unvisited survivors of their left cue', () => {
  withFields(() => {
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
});

test('an ordinary small fight reads the same rows as the whole-bucket pass', () => {
  withFields(() => {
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
});

test('with no tool field the bolt pass is skipped and nothing is bent', () => {
  withFields(() => {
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
});
