import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTenderNativeContacts, ceresTenderClearanceFixture } from './fixtures/ceres-tender-clearance.mjs';

test('Ceres call-out clears the refinery and Echo Gallery, repairs a drifting miner and returns to the berth', async () => {
  const f = await ceresTenderClearanceFixture();
  try {
    const { state, owner, physics, runtime } = f;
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
