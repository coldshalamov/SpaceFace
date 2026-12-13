// w-270 B7 — arcade arsenal breadth. fh2-feel-swarm-curve-09b retired the named-synthesis shelf
// these rows used to gate: the breadth law that remains is that the gear the recipes spent — and
// the S-rig results they used to land — stay real modules on the seeded Swarm shelf, and no
// synthesis row rides beside them.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MODULES } from '../src/data/modules.js';
import { offerDraft } from '../src/data/survivalDraft.js';

const MODULE_BY_ID = new Map(MODULES.map((def) => [def.id, def]));

// The parts the retired recipes consumed and the results they produced — all gear, all still
// real module defs a build can hold.
const GEAR_IDS = [
  'mod_snap_whip_s', 'mod_battering_ram_s', 'mod_tractor_beam_s', 'mod_serrated_sweep_s',
  'mod_gravity_bumper_s_mk2', 'mod_fire_lance_s_mk2', 'mod_grip_bumper_s_mk2',
  'mod_charge_vector_rack', 'mod_twin_bridle_m', 'mod_engine_fusion_m', 'mod_pds_servo_s',
];

test('w-270: the synthesis shelf is gone, and the shelf deals stock rows only', () => {
  const shelf = offerDraft({
    seed: 4242, wave: 30, ruleset: 'swarm', hullId: 'ship_hawser',
    fittings: ['wpn_pulse_laser_m', null, null, null, null, null, null, null], count: 10000,
  });
  assert.equal(shelf.ok, true);
  assert.ok(shelf.offers.length > 0, 'the Bench still stocks');
  for (const row of shelf.offers) {
    assert.notEqual(row.kind, 'evolution', `${row.id} is stock, not a synthesis row`);
  }
});

test('w-270: every retired recipe gear def stays a real, wired module', () => {
  for (const defId of GEAR_IDS) {
    const product = MODULE_BY_ID.get(defId);
    assert.ok(product, `${defId} resolves to a module def`);
    assert.ok(['utility', 'engine'].includes(product.slotType), `${defId} sits on a real bay`);
    assert.ok(Object.keys(product.mods || {}).length > 0, `${defId} must promise a wired mod`);
  }
});
