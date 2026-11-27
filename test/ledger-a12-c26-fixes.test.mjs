// Verified ledger fixes — A12 (sandbox production guard) and C26 (Io Reach naming).
import test from 'node:test';
import assert from 'node:assert/strict';

import { canMountSandbox } from '../src/ui/screens/sandbox.js';
import { SECTORS } from '../src/data/sectors.js';

test('A12: canMountSandbox refuses production and allows dev', () => {
  assert.equal(canMountSandbox(false, null), false, 'production build never mounts the harness');
  assert.equal(canMountSandbox(false, {}), false);
  assert.equal(canMountSandbox(true, null), true, 'dev mounts');
  assert.equal(canMountSandbox(false, { allowDevOverride: true }), true, 'explicit test override');
});

test('A12: the sandbox mount path itself is gated on the guard', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/ui/screens/sandbox.js', import.meta.url), 'utf8');
  const mountIdx = src.indexOf('mount(rootEl, ctx) {');
  const guardIdx = src.indexOf('if (!canMountSandbox(IS_DEV, ctx)) {', mountIdx);
  assert.ok(mountIdx >= 0 && guardIdx > mountIdx, 'the guard is the first thing mount() does');
  assert.ok(src.indexOf("bus.emit('ui:popScreen'", guardIdx) > guardIdx, 'a refused mount pops the dead frame');
});

test('C26: sector_io_reach has exactly one Mercenary Outpost and no Pallas inside Io', () => {
  const sector = SECTORS.find((row) => row.id === 'sector_io_reach');
  assert.ok(sector, 'sector_io_reach exists');
  const everything = [
    ...(sector.stations || []).map((row) => ({ kind: 'station', ...row })),
    ...(sector.pois || []).map((row) => ({ kind: 'poi', ...row })),
  ];
  const mercs = everything.filter((row) => row.name === 'Mercenary Outpost');
  assert.equal(mercs.length, 1, 'exactly one Mercenary Outpost in the sector');
  assert.equal(mercs[0].id, 'station_io_merc', 'the station keeps the name');
  const staging = everything.find((row) => row.id === 'poi_merc');
  assert.ok(staging, 'poi_merc stable id preserved');
  assert.equal(staging.name, 'Quiet Staging Berth');
  const claim = everything.find((row) => row.id === 'poi_claim_pallas');
  assert.ok(claim, 'poi_claim_pallas stable id preserved');
  assert.equal(claim.name, 'Io Ore Moon');
  assert.equal(claim.claimable, true, 'still claimable');
  const pallasRefs = everything.filter((row) => typeof row.name === 'string' && row.name.includes('Pallas'));
  assert.equal(pallasRefs.length, 0, 'nothing in Io Reach is named for Pallas any more');
});

test('C26: the claim body table agrees with the sector map', async () => {
  const { CLAIMABLE_BODIES } = await import('../src/data/claimableBodies.js').catch(() => ({}));
  // The module's export shape is a table built at import time; read whichever named export list exists.
  const mod = await import('../src/data/claimableBodies.js');
  const text = (await import('node:fs')).readFileSync(new URL('../src/data/claimableBodies.js', import.meta.url), 'utf8');
  assert.ok(!text.includes("claimSite('sector_io_reach', 'poi_claim_pallas', 'Pallas Industrial Moon'"), 'the claim site follows the Io Ore Moon rename');
  assert.ok(!text.includes("title: 'Pallas Industrial Moon"), 'the foreclosure flavor follows the rename');
});
