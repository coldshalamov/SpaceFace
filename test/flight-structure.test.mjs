import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { loadModelTruthCensus, modelTruthRow } from '../src/data/modelTruth.js';

// Pre-refit flight contracts from the parent of 1bee0daea7 (yard machinery)
// and 7800b1cc6d (aftermath). Draw size alone missed changed contact shapes.
const before = {
  place_container_rack: '9e9156617be48715f0fc503f65a90f0036e45565de628a6c50e1d02a9fec6cde',
  place_transfer_arm: '80d053969882fbf4cfbaf2bfce43b25c182ff19f2ff29d1ff0e6f543b51f5705',
  place_conveyor_truss: '9b3a56367d1d815e98ed1a4beb496a9d324e3a652429899c3b534b0408116bd4',
  place_aftermath_aft_cargo_module: '8a34f935ca8b13ad0d63617b28edf791ae5b20d6a6606595fe8bb79cb3e4c304',
  place_aftermath_aft_cockpit_section: 'b7c4785500fbb8f1bff1b6b7b736ca0ccecbf0b9ec43c6cadaeda575fde9db28',
  place_aftermath_aft_engine_section: '995685b4fcfbb9adfb7c42820a7248665432c36ec30fcc2874e73efd4b1e8c13',
  place_aftermath_aft_pressure_tank: 'f717f9e75d5dad171dd030e0c18d5a0cc3b5eba79141e2cfc511af6a65507413',
  place_aftermath_aft_weapon_spar: '59919795628e89862c856bc3b1bde443f0e810b6fc8c26d4683051ae819a4bd9',
  place_aftermath_wreck_corvette_turret: '70df9994c6675af5f59d4a204c5c006cbe60ad0300cd7ec856aefddde77f59fb',
};

test('re-plating the freight yard and its wrecks preserves every capsule and anchor', async () => {
  await loadModelTruthCensus();
  for (const [id, signature] of Object.entries(before)) {
    const { proposedSkin: skin, drawScale, drawOffset, sockets, collider } = modelTruthRow(id);
    assert.ok(skin.adopted, id);
    assert.equal(collider.physicalSource.path, 'assets/incubator/flight_structure/' + id + '.glb');
    const contract = JSON.stringify({ skin, drawScale, drawOffset, sockets });
    assert.equal(createHash('sha256').update(contract).digest('hex'), signature, id);
  }
});
