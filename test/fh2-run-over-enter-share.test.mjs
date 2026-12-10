// FH2 fix (CX-fh2-fix-run-over-enter-and-share): Enter on a Run Over download
// link downloads instead of starting another run, and the settled-run share
// code carries the opening rules the launch remembered.
import assert from 'node:assert/strict';
import test from 'node:test';

import { mountRunOverKeys } from '../src/ui/screens/crucible.js';
import {
  clearCrucibleSetup,
  crucibleSetupFor,
  lastCrucibleSetup,
  requestCrucibleRun,
  swarmPlaySetup,
} from '../src/ui/crucibleLaunch.js';
import { applyRunShareCode, runShareCodeForRun } from '../src/ui/screens/shareCode.js';
import { useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { installDom } from './helpers/mini-dom.mjs';

test('Enter on a focused Run Over download link does not trigger Play again', () => {
  const { document, restore } = installDom();
  try {
    const anchor = document.createElement('a');
    anchor.setAttribute('download', 'spaceface-run-4242.txt');
    document.body.appendChild(anchor);
    const listeners = [];
    const doc = {
      addEventListener: (type, fn) => { if (type === 'keydown') listeners.push(fn); },
      removeEventListener: () => {},
    };
    const screenDef = {};
    let presses = 0;
    mountRunOverKeys(screenDef, doc, () => true, { owns: () => false, press: () => { presses += 1; } });
    screenDef._runOverOpenedAt = -1e9; // past the mash guard
    const fireEnter = (target) => {
      let prevented = false;
      for (const fn of listeners) fn({
        key: 'Enter', code: 'Enter', target,
        preventDefault() { prevented = true; },
        stopPropagation() {},
      });
      return prevented;
    };
    assert.equal(fireEnter(anchor), false, 'the Again capture leaves the anchor Enter alone');
    assert.equal(presses, 0, 'Enter on the focused download link does not start another run');
    assert.equal(fireEnter(document.body), true, 'Enter elsewhere is still swallowed for Again');
    assert.equal(presses, 1, 'Enter elsewhere still triggers Play again');
  } finally {
    restore();
  }
});

function memoryStorage() {
  const rows = new Map();
  return { getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, String(value)), removeItem: (key) => rows.delete(key) };
}

test('settled-run share code carries zeroScrapOpening, openingLesson and swarmThreats and round-trips', () => {
  useCrucibleMetaStorage(memoryStorage());
  clearCrucibleSetup();
  try {
    const bus = { emit() {}, on() {}, off() {}, once() {} };
    // The title route: a bare-hull, zero-Scrap launch, wagering a Threat and
    // taking the one-enemy opening through the real launch producer.
    const titleLaunch = swarmPlaySetup({ seed: 4242 });
    assert.ok(titleLaunch, 'title Swarm setup builds');
    assert.equal(titleLaunch.zeroScrapOpening, true);
    const launch = { ...titleLaunch, swarmThreats: ['thick_pack'], openingLesson: true };
    assert.equal(requestCrucibleRun(bus, launch, 'swarm'), true);
    const remembered = lastCrucibleSetup();
    assert.equal(remembered.zeroScrapOpening, true, 'launch remembers the zero-Scrap opening');
    assert.equal(remembered.openingLesson, true, 'launch remembers the one-enemy opening');
    assert.deepEqual(remembered.swarmThreats, ['thick_pack'], 'launch remembers the Threat wager');

    const wreck = {
      v: 1, sectorId: 'sector_helios_prime', pos: { x: 123.25, z: -456.5 },
      hullId: remembered.hullId, loadout: [],
    };
    const code = runShareCodeForRun(remembered, {
      seed: 4242, ruleset: 'swarm', arenaId: remembered.arenaId,
      outcome: 'defeat', mutators: [], wreck,
    }, { ghostHash: 424242 });
    assert.equal(typeof code, 'string', 'settled code encodes');
    const applied = applyRunShareCode(code);
    assert.equal(applied.ok, true, applied.error || 'settled code decodes');
    assert.equal(applied.zeroScrapOpening, true, 'pasted code reopens at zero Scrap');
    assert.equal(applied.openingLesson, true, 'pasted code keeps the one-enemy opening');
    assert.deepEqual(applied.swarmThreats, ['thick_pack'], 'pasted code keeps the Threat wager');
    assert.equal(applied.ghostHash, 424242, 'the ghost hash still rides the settled envelope');
    assert.deepEqual(applied.wreck?.pos, { x: 123.25, z: -456.5 },
      'the wreck still rides beside the opening rules');

    // A code written before the opening fields existed still decodes, without them.
    const plain = crucibleSetupFor({ starterId: 'physics_toolkit', seed: 4242, arenaId: 'helios_core' }).value;
    const oldApplied = applyRunShareCode(runShareCodeForRun(plain, { seed: 4242, ruleset: 'swarm', mutators: [] }));
    assert.equal(oldApplied.ok, true, 'old-shaped code still decodes');
    assert.equal(oldApplied.zeroScrapOpening, undefined);
    assert.equal(oldApplied.swarmThreats, undefined);
  } finally {
    useCrucibleMetaStorage(null);
    clearCrucibleSetup();
  }
});
