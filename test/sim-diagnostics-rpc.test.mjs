// FND-SIM-27: sectorSim and flightV3 diagnostics cross the worker lane through one named
// `simDiagnostics` RPC on the existing laneRpc surface, gated by the `simDiagnostics` host flag
// passed in the worker init payload. Sim systems publish no page globals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { buildSimInitPayload } from '../src/runtime/simWorkerChannel.js';

const scenarioContract = JSON.parse(readFileSync(
  new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8',
));

test('simDiagnostics RPC returns flight and sector reports and honors its host flag', { timeout: 60000 }, async () => {
  const host = createSimHost();
  try {
    await host.init({ profile: 'production', seed: 47, scenarioContract, simDiagnostics: true });
    const rpc = host.host.rpcHandlers.get('simDiagnostics');
    assert.equal(typeof rpc, 'function');
    const all = rpc({});
    assert.equal(all.flightV3?.version, 3, 'flightV3 report comes from the live flight system');
    assert.equal(typeof all.flightV3.tickMs, 'number');
    assert.equal(typeof all.sectorSim?.perSector, 'object');
    assert.equal(typeof all.sectorSim?.digest, 'number');
    assert.equal(typeof all.sectorSim?.rngSeed, 'number');
    const onlyFlight = rpc({ systems: ['flightV3'] });
    assert.deepEqual(Object.keys(onlyFlight), ['flightV3']);
    const onlySector = rpc({ systems: ['sectorSim'] });
    assert.deepEqual(Object.keys(onlySector), ['sectorSim']);
  } finally {
    host.shutdown();
  }
  const off = createSimHost();
  try {
    await off.init({ profile: 'production', seed: 47, scenarioContract, simDiagnostics: false });
    const rpc = off.host.rpcHandlers.get('simDiagnostics');
    assert.deepEqual(rpc({}), { ok: false, reason: 'sim-diagnostics-disabled' });
  } finally {
    off.shutdown();
  }
});

test('worker init payload carries the simDiagnostics host flag from the build mode', () => {
  const payload = buildSimInitPayload({ seq: 1 });
  assert.equal(payload.simDiagnostics, true, 'dev/test builds enable the diagnostics RPC');
});
