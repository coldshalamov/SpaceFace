import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmBench } from './helpers/swarm-bench.mjs';

for (const hull of ['ship_kestrel', 'ship_bastion']) for (const wave of [10, 20]) {
  test(`round ${wave} on ${hull} leads with a fitting answer and allows a skip`, t => {
    const { state, offers, pick, yard } = swarmBench(t, { hull, wave, clear: true });
    const lead = offers().find(row => row.dealt);
    assert.ok(lead.available);
    assert.match(lead.name, wave === 10 ? /Warden/ : /Wall/);
    assert.ok((wave === 10 ? ['mod_charge_rack', 'wpn_mass_driver', 'wpn_concussion_cannon_s']
      : ['mod_frame_coupler_m', 'mod_winch_hd', 'mod_massline_spool_m']).includes(lead.defId), lead.defId);
    const balance = state.run.credits;
    const pilot = structuredClone(state.run.pilot);
    pick(lead.id);
    assert.equal(yard.ownedShip().fittings[lead.slotIndex], lead.defId);
    assert.equal(state.run.credits, balance - lead.price);
    assert.deepEqual(state.run.pilot, pilot);
    pick(null);
    assert.equal(state.run.credits, balance - lead.price);
  });
}
