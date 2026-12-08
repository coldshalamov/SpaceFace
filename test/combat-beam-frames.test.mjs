import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { PersistentCombatBeamPool } from '../src/render/combat/persistentBeams.js';
import { createCombatBeamDrawView, fillCombatBeamRows } from '../src/runtime/combatBeamFrames.js';
import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketReader, createCombatDrawPacketWriter } from '../src/runtime/combatDrawPacket.js';
import { tableSlotFromFrame } from './helpers/combatTableFeed.mjs';

test('the committed beam moves and cools without compatibility updates, preserving its exact life and clipped endpoint', () => {
  const nativeBeam = { ownerId: 4, sourceLife: 11, beamBurst: 6, weaponId: 'wpn_beam_laser_m', beamKey: '4:0',
    from: { x: 8, z: 10 }, to: { x: 27, z: 10 } };
  const state = { combat: { beams: [nativeBeam] } };
  const writer = createCombatDrawPacketWriter();
  const reader = createCombatDrawPacketReader();
  const view = createCombatBeamDrawView();
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 2 });
  const publish = (tick) => {
    const coverage = { epoch: 1, schema: COMBAT_DRAW_PACKET_SCHEMA, contentVersion: 1, scope: 2,
      coverageTick: tick, gameplayCommit: tick, physicsCommit: tick, simTime: tick / 60,
      timeOrigin: 1, monotonicMs: tick * 1000 / 60, resolvedInputSequence: 0,
      outcomeSequence: 0, playerId: 4, admissionGeneration: 1 };
    assert(writer.write(coverage, columns => ({ rowCount: 0, beamCount: fillCombatBeamRows(state, columns) })));
    writer.returnCredit(reader.acceptTransfer(writer.takeTransfer()));
    const frame = reader.read();
    assert(view.applyTable(tableSlotFromFrame(frame)));
    pool.applyCombatFrame({ active: true, epoch: view.epoch, sequence: view.sequence,
      tick: view.tick, beams: view.beams }, tick / 60, () => ({ sizeMul: 1 }));
  };
  try {
    publish(20);
    const entry = pool._byKey.get('4:0');
    assert.equal(entry.toX, 27);
    assert.equal(entry.ownerGeneration, 11);
    assert(pool.upsert({ ...nativeBeam, ownerGeneration: 11, tick: 20, to: { x: 400, z: 10 } }, 0.33));
    assert.equal(entry.toX, 27, 'a compatibility begin at the same tick cannot replace the clipped ray');
    assert.equal(pool.retarget({ attackerId: 4, weaponId: nativeBeam.weaponId, pos: { x: 150, z: 10 } }, 0.4), 0);
    nativeBeam.to.x = 45;
    publish(21);
    assert.equal(pool._byKey.get('4:0'), entry);
    assert.equal(entry.toX, 45);
    assert.equal(pool.startCount, 1);
    nativeBeam.beamBurst++;
    publish(23); // Tick 22's empty table was coalesced away.
    assert.equal(pool.startCount, 2);
    assert.equal(pool._byKey.get('4:0').bornAt, 23 / 60);
    assert.equal(pool.stop({ beamKey: '4:0', beamBurst: 6, ownerGeneration: 11, tick: 23 }, 0.4), false);
    nativeBeam.sourceLife = 12;
    nativeBeam.beamBurst++;
    publish(24);
    assert.equal(pool._byKey.get('4:0').ownerGeneration, 12);
    assert.equal(pool.startCount, 3);
    assert.equal(pool.stop({ beamKey: '4:0', ownerGeneration: 11, tick: 20 }, 0.4), false);
    assert.equal(pool.upsert({ ...nativeBeam, ownerGeneration: 11, tick: 20 }, 0.4), false);
    state.combat.beams.length = 0;
    publish(25);
    assert(pool._byKey.get('4:0').stopping);
    assert.equal(pool.update(1, null), 0);
  } finally {
    pool.dispose();
  }
});
