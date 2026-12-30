// Bond-mouth (fh2-bond-mouth): feed the Maw while the foreman's repo tug tries to
// collect it. Confirms the three routes the director's review left unconfirmed:
// cutting the rival loose (disable the tug, its line dies with it, then deliver),
// counter-towing past the attached tug, and sector re-entry leaving no phantom
// carrier — lost bodies are never refilled (covered in maw-recovery, asserted here
// through the park/restore lane).
//
// Run: node --test test/bond-mouth.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import * as maw from '../src/missions/mawWorksite.js';
import { sectorLocalToGlobalForSector as globalPos } from '../src/data/sectorCoordinates.js';

async function bootTug() {
  const { bootRealPath } = await import('../scripts/lib/bench/realPath.mjs');
  const { combat } = await import('../src/systems/combat.js');
  const { missions } = await import('../src/systems/missions.js');
  const center = globalPos({ x: 1880, z: 2140 }, 'sector_ceres_belt');
  const h = await bootRealPath({ seed: 23, systems: [missions, combat, 'physics'],
    hulls: [{ hullId: 'ship_kestrel', isPlayer: true, pos: { x: center.x + 120, z: center.z + 75 } }] });
  const state = h.state, owner = h.runtime.getSystem('missions');
  const kernel = h.runtime.getSystem('combat').kernel;
  const m = { id: 'tow-maw', type: 'tow_recovery', storyTag: 'campaign47a:b3:maw', status: 'active',
    destSectorId: 'sector_ceres_belt', destStationId: 'station_ceres', targetEntityIds: [], needsTargets: true,
    params: { mawWorksiteVersion: 1, mawRecoveryVersion: 1, mawStunsNeeded: 3 } };
  state.mode = 'flight';
  state.run.kind = 'adventure';
  state.world.currentSectorId = m.destSectorId;
  state.missions.active = [m];
  maw.syncMawWorksite(owner, m, globalPos);
  h.step(1);
  const lot = state.entities.get(m.params.mawBodies[0].entityId);
  const tugs = () => state.entityList.filter(e => e.alive && e.data?.mawSlot === 'collector');
  for (const row of m.params.mawBodies.slice(1)) {
    assert.ok(maw.acceptMawImpact(owner, m, { victimId: lot.id, targetId: row.entityId, rating: 'solid' }));
  }
  assert.equal(tugs().length, 1, 'the third stun launches the repo tug');
  h.step(40);
  const tug = tugs()[0];
  const line = Object.values(state.combat.attachments.byId).find(a => a.ownerId === tug.id);
  assert.equal(line?.state, 'active', 'the rival line is on the Maw');
  return { h, state, owner, kernel, m, lot, tug, line, tugs };
}

function deliverAtReceiver(f) {
  f.owner._onPhysicalTetherLatched({ sourceId: f.state.playerId, targetId: f.lot.id });
  f.lot.pos = { ...maw.mawReceivingLayout().receiver };
  f.lot.vel = { x: 0, z: 0 };
  maw.syncMawWorksite(f.owner, f.m, globalPos);
}

test('cut the rival loose: disabling the tug drops its line and the delivery completes', async () => {
  const f = await bootTug();
  try {
    const routed = f.kernel.routeDamage({
      attackerId: f.state.playerId, targetId: f.tug.id,
      packet: scalarHitToDamagePacket({ damage: 9999, damageType: 'kinetic', pos: f.tug.pos }),
    });
    assert.equal(routed?.ok, true, 'the tug takes the player\'s fire');
    f.h.step(30);
    assert.equal(f.tug.alive, false, 'the disabled tug is down');
    assert.notEqual(f.line.state, 'active', 'the rival line dies with its owner');
    deliverAtReceiver(f);
    assert.equal(f.m.status, 'completed', 'the Maw reaches the receiver once the rival is cut loose');
    assert.equal(maw.validMawAftermath(f.state.missions.mawWorksiteAftermath), true);
  } finally { f.h.dispose(); }
});

test('counter-tow: delivery completes while the rival line is still attached', async () => {
  const f = await bootTug();
  try {
    assert.equal(f.line.state, 'active');
    deliverAtReceiver(f);
    assert.equal(f.m.status, 'completed', 'receiver entry resolves even against the tug');
  } finally { f.h.dispose(); }
});

test('re-entry after park leaves no phantom carrier and refills no lost body', async () => {
  const f = await bootTug();
  try {
    const parkedPos = { ...f.lot.pos };
    maw.parkMawWorksite(f.owner, f.m);
    assert.equal(f.tugs().length, 0, 'parking dismisses the rival');
    // Sector unload + re-entry: exact-owned bodies gone, ledger rows remain.
    f.state.entities.clear();
    f.state.entityList = f.state.entityList.filter(e => e.id === f.state.playerId);
    maw.syncMawWorksite(f.owner, f.m, globalPos);
    assert.equal(f.tugs().length, 0, 'no phantom carrier is recreated on re-entry');
    const restored = f.state.entities.get(f.m.params.mawBodies[0].entityId);
    assert.ok(restored?.alive, 'the Maw itself is restored from its parked snapshot');
    assert.deepEqual({ x: restored.pos.x, z: restored.pos.z }, { x: parkedPos.x, z: parkedPos.z });
    assert.equal(f.m.params.mawStuns, 3, 'the spent lots stay spent');
    assert.equal(
      f.state.entityList.filter(e => e.alive && Number.isInteger(e.data?.mawSlot)).length, 1,
      'only the Maw body returns — spent slag is never refilled');
    const restoredId = restored.id;
    maw.syncMawWorksite(f.owner, f.m, globalPos);
    assert.equal(f.tugs().length, 0, 'repeated syncs spawn no rival either');
    assert.equal(f.m.params.mawBodies[0].entityId, restoredId, 'the restored Maw keeps its identity');
  } finally { f.h.dispose(); }
});
