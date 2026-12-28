// Production boot, no injected readiness: the opening raid adopts the working Helios ore barge.
import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';

import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { heliosFreightTallies } from '../src/systems/traffic.js';

const LIMIT_S = 240;

function hullId(entity) {
  const data = entity && entity.data || {};
  return data.defId || data.shipId || entity && (entity.defId || entity.shipId) || null;
}

async function raidOnProductionSeed(seed) {
  os.setPriority?.(os.constants.priority.PRIORITY_LOW);
  const origin = sectorGlobalOrigin('sector_helios_prime');
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed });
  try {
    const { state, bus } = runtime;
    state.mode = 'flight';
    state.settings.gameplay.tutorialHints = false;
    runtime.getSystem('ships').newGame();
    state.playerId = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
      team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
      fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
      pos: { x: origin.x, z: origin.z }, rot: 0,
    })).id;
    runtime.getSystem('world').newGame();
    runtime.getSystem('economy').newGame();
    runtime.getSystem('world').enterSector(NEW_GAME.startingSectorId, {});
    bus.emit('game:started', {});
    await runtime.getSystem('physics').prepareBackend(state, { reset: true });

    const tallied = [];
    bus.on('traffic:freightTallied', (payload) => tallied.push({ t: state.simTime, ...payload }));
    let raid = null;
    let preAdoption = null;
    for (let second = 0; second < LIMIT_S && !raid; second++) {
      runtime.runTicks(60, 1 / 60);
      // Independently capture the working barge's hold straight off the hull
      // while the raid is still telegraphing: this is the pre-adoption truth
      // the adopted manifest and its reported commodity must follow.
      if (!preAdoption || preAdoption.frozen !== true) {
        for (const entity of state.entityList) {
          if (entity && entity.alive !== false && entity.data?.activityActorSlotId === 'helios_starter_ore_carrier') {
            const hold = entity.data.cargoManifest;
            if (hold && hold.totalQty > 0) preAdoption = { manifestId: hold.manifestId, totalQty: hold.totalQty, lines: structuredClone(hold.lines) };
          }
        }
      }
      for (const live of Object.values(state.encounterDirector.live || {})) {
        if (live && live.shapeId === 'opening_hauler_raid' && live.phase !== 'telegraph') {
          raid = live;
          if (preAdoption) preAdoption.frozen = true;
          break;
        }
      }
    }
    assert.ok(preAdoption, `seed ${seed}: working barge hold captured before interception`);
    assert.ok(raid, `seed ${seed}: opening raid must leave telegraph within ${LIMIT_S}s`);
    const adopted = raid.data && raid.data.adoptedCarrier;
    assert.ok(adopted, `seed ${seed}: the raid adopts the working barge instead of spawning the mule`);
    assert.equal(adopted.slotId, 'helios_starter_ore_carrier');
    const hauler = state.entities.get(adopted.entityId);
    assert.ok(hauler, `seed ${seed}: adopted hull is still in the world`);
    assert.equal(hullId(hauler), 'ship_ironback');
    assert.equal(hauler.data.activityActorSlotId, 'helios_starter_ore_carrier');
    assert.equal(raid.causality.adoptedWorkingBarge, true);
    assert.equal(raid.causality.manifestId, adopted.manifestId);
    assert.equal(raid.data.freightManifest.manifestId, adopted.manifestId);
    assert.equal(raid.causality.carrierWorldRecordId, hauler.data.worldRecordId);
    assert.equal(typeof raid.causality.commodityId, 'string');
    assert.ok(raid.causality.totalQty > 0);
    assert.match(raid.causality.evidence, new RegExp(adopted.manifestId));
    assert.equal(hauler.data.encounterFingerprint, raid.causality.fingerprint);
    const ledger = heliosFreightTallies(state);
    console.log([
      `REAL_PATH seed=${seed}`,
      `t=${state.simTime.toFixed(1)}`,
      `manifest=${adopted.manifestId}`,
      `qty=${raid.causality.totalQty}`,
      `commodity=${raid.causality.commodityId}`,
      `tallies=${ledger.length}`,
      `tallyEvents=${tallied.length}`,
    ].join(' '));
    return { seed, raid, tallied, ledger, preAdoption };
  } finally {
    runtime.dispose();
  }
}

// B3: the contract intentionally follows the working cargo. The reported
// commodity is the primary-line choice (first positive line) of the hold the
// barge actually worked at the seam — captured off the hull before adoption,
// never a literal. Seed 4242's seam output is iron (authored metallic
// boulders in f_helios_starter); a second seed controls the rule.
function assertFollowsWorkingHold(result) {
  const { raid, preAdoption } = result;
  assert.equal(raid.causality.manifestId, preAdoption.manifestId, 'adopted manifest is the working hold');
  assert.equal(raid.causality.totalQty, preAdoption.totalQty, 'positive working quantity preserved');
  assert.deepEqual(
    raid.data.freightManifest.lines,
    preAdoption.lines.filter((line) => line && line.qty > 0).map((line) => ({ commodityId: line.commodityId, qty: line.qty })),
    'adopted lines match the pre-adoption hold line for line');
  const primary = preAdoption.lines.find((line) => line && line.qty > 0);
  assert.ok(primary, 'working hold has a primary line');
  assert.equal(raid.causality.commodityId, primary.commodityId, 'reported commodity names the primary working line');
}

test('production seed 4242: the opening raid hits the Helios ore barge and names its hold', { timeout: 240_000 }, async () => {
  const first = await raidOnProductionSeed(4242);
  assert.equal(first.raid.causality.adoptedWorkingBarge, true);
  assertFollowsWorkingHold(first);
  assert.equal(first.tallied.length, 0, '4242 is intercepted before the tally post counts the hold');
});

test('production seed 47 control: the reported commodity follows its own working hold', { timeout: 240_000 }, async () => {
  const control = await raidOnProductionSeed(47);
  assert.equal(control.raid.causality.adoptedWorkingBarge, true);
  assertFollowsWorkingHold(control);
});
