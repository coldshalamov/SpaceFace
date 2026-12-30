import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTenderNativeContacts, ceresTenderClearanceFixture } from './fixtures/ceres-tender-clearance.mjs';
import { ceresRecoveryBend } from '../src/systems/ceresTenderLane.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { WORLD_ONE_OFFS } from '../src/data/worldOneOffs.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

test('only a recovery tug crossing the weld bay for The Long Berth takes the outside bend', () => {
  const body = WORLD_ONE_OFFS.find(e => e.id === 'oneoff_abandoned_tug');
  const station = SECTOR_ANCHORS[body.sectorId].stations.find(e => e.id === body.anchor.id);
  const yard = sectorLocalToGlobalForSector(station.pos, body.sectorId);
  const at = (x, z) => ({ x: yard.x + x, z: yard.z + z });
  const wreck = { pos: at(body.offsetLocal.x, body.offsetLocal.z), data: { oneOffId: body.id } };
  const tug = { pos: at(60, -94) };
  const lease = { control: { holder: 'pl09RecoveryTug' } };
  const turn = ceresRecoveryBend(lease, tug, wreck, 140);
  assert.ok(turn.velocity.x < 0 && turn.velocity.z < 0, 'stay below the berth while crossing to the west');
  const last = ceresRecoveryBend(lease, { pos: at(-310, 375) }, wreck, 140);
  assert.ok(last.velocity.x > 0 && Math.hypot(last.velocity.x, last.velocity.z) < 15, 'ease up beside the load');
  assert.equal(ceresRecoveryBend(lease, { pos: at(-310, 365) }, wreck, 140), null, 'resume the latch');
  assert.equal(ceresRecoveryBend({ control: { holder: 'towAssist' } }, tug, wreck, 140), null, 'paid tow');
  assert.equal(ceresRecoveryBend(lease, tug, { ...wreck, data: {} }, 140), null, 'other load');
  assert.equal(ceresRecoveryBend(lease, tug, { ...wreck, pos: at(0, -250) }, 140), null, 'moved wreck');
});

test('Ceres call-out clears the refinery and Echo Gallery, repairs a drifting miner and returns to the berth', async () => {
  const f = await ceresTenderClearanceFixture();
  try {
    const { state, owner, physics, runtime } = f;
    // This checks the repair route, and the barge rightly runs from raiders. Keep the shift quiet.
    runtime.getSystem('encounterDirector').update = () => {};
    const raiders = [];
    runtime.bus.on('entity:spawned', ({ id }) => { if (state.entities.get(id)?.team === 1) raiders.push(id); });
    const tender = state.entityList.find(e => e.data?.activityActorSlotId === 'ceres_refinery_tender');
    const miner = state.entityList.find(e => e.data?.activityActorSlotId === 'ceres_seam_miner');
    f.step();
    const gallery = state.entityList.find(e => e.data?.spectrumKey === 'occluder:gallery-rock');
    assert.ok(tender && miner && gallery);
    const native = physics._sg02;
    const entry = state.npcJobs.byId[tender.data.jobId];
    const berth = entry.job.route[0].pos;
    const originalMiner = { ...miner.pos };
    const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const drive = () => state.combat.entities[miner.id].subsystems.subsystem_drive;
    let pulses = 0;
    runtime.bus.on('propulsion:pulse', event => { if (event.shipId === tender.id) pulses++; });

    // Trigger the real service owner. No actor poses, timers, damage, native
    // contacts or flight intents are edited by the fixture.
    const incident = owner._beginCeresTenderServiceIncident();
    assert.ok(incident);
    let outbound = false, inbound = false, restored = false, berthed = false;
    let disabled = false, worked = false;
    for (let i = 0; i < 7200; i++) {
      f.step();
      for (const id of raiders.splice(0)) owner.helpers.removeEntity(id, { immediate: true, reason: 'quiet-shift' });
      const record = native.records.get(tender.id);
      assert.strictEqual(record?.entity, tender);
      assert.strictEqual(state.entities.get(miner.id), miner);
      assert.strictEqual(state.npcJobs.byId[tender.data.jobId], entry);
      assertTenderNativeContacts(native, record, state.tick);
      const repaired = incident.state === 'succeeded';
      if (Math.abs(tender.pos.x - gallery.pos.x) < 40 && tender.pos.z < gallery.pos.z - 300) {
        if (repaired) inbound = true;
        else outbound = true;
      }
      assert.notEqual(incident.state, 'failed', incident.failureReason);
      if (incident.state === 'approach') {
        disabled ||= drive().effectiveDisabled === true;
        assert.equal(entry.control?.holder, 'traffic:ceresTenderService');
      }
      if (incident.state === 'holding') {
        const gap = distance(tender.pos, miner.pos) - tender.radius - miner.radius;
        worked ||= gap >= 9 && gap <= 15 && distance(miner.pos, originalMiner) > 30;
      }
      if (repaired) {
        restored ||= drive().effectiveDisabled === false && drive().destroyed === false;
        if (inbound && distance(tender.pos, berth) < 4 && Math.hypot(tender.vel.x, tender.vel.z) < 4) {
          berthed = true;
          break;
        }
      }
    }
    assert.deepEqual({ disabled, outbound, worked, restored, inbound, berthed, pulses },
      { disabled: true, outbound: true, worked: true, restored: true, inbound: true, berthed: true, pulses: 0 });
    assert.ok(!entry.control);
  } finally { f.close(); }
});
