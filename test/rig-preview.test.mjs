import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRigPreview } from '../src/render/rigPreview.js';
import { createRigShelf } from '../src/ui/screens/rig.js';
import { swarmDoorStarterCards, swarmDoorSheetForStarterId } from '../src/ui/swarmDoorTraits.js';
import { swarmOpeningGuns } from '../src/ui/crucibleLaunch.js';
import { installDom } from './helpers/mini-dom.mjs';
import {
  SHIPS, SHIP_BY_ID, shipDefinitionFor, shipDefinitionForPackageFile, validateShipDefinitions,
} from '../src/data/ships.js';
import { validateRoleLattice } from '../src/data/shipRoleLattice.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { loadModelTruthCensus, modelTruthMountFractions } from '../src/data/modelTruth.js';
import {
  fittingsFromDefaultModules, getDerivedStats, makeShipEntitySpec,
} from '../src/systems/ships.js';
import { shipStatSheet } from '../src/ui/ship/shipStats.js';
import { governedYawRateFor } from '../src/systems/shipCapabilities.js';

test('hovering the other armory gun paints its live mass and firepower and leaving restores the original fit', () => {
  const { starterId, shipId } = swarmDoorStarterCards()[0];
  const [first, next] = swarmOpeningGuns(shipId);
  const pose = gun => ({ gun, sheet: swarmDoorSheetForStarterId(starterId, gun.defId) });
  const fitted = Object.freeze(pose(first));
  let visible, text;
  const preview = createRigPreview({ fitted, preview: pose, paint(p, stats) { visible = p; text = stats; } });
  preview.focus(next);
  assert.equal(visible.gun, next);
  assert.equal(fitted.gun, first);
  assert.notEqual(visible.sheet.detail.mass, fitted.sheet.detail.mass);
  assert.match(text, /Mass .*→.*Handling.*DPS .*→/);
  preview.clear();
  assert.equal(visible, fitted);
  assert.doesNotMatch(text, /→/);
});

test('createRigShelf dedupes its live strip, refuses paid fits without mutating fitted state, and commits only accepted changes', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const host = dom.document.createElement('div');
  dom.document.body.appendChild(host);
  const { starterId, shipId } = swarmDoorStarterCards()[0];
  const [first, next] = swarmOpeningGuns(shipId);
  const poses = new Map();
  const pose = gun => {
    if (!poses.has(gun)) poses.set(gun, { gun, sheet: swarmDoorSheetForStarterId(starterId, gun.defId) });
    return poses.get(gun);
  };
  const firstPose = pose(first);
  const nextPose = pose(next);
  let lastPose = null;

  const shelf = createRigShelf({
    host,
    fitted: firstPose,
    preview: pose,
    paint(p, trying) {
      lastPose = p;
      return trying && p !== firstPose ? 'Preview · 1,200 cr' : 'Fitted · Free';
    },
  });
  // Mounting again on the same host reuses the one strip instead of stacking live regions.
  const shelf2 = createRigShelf({
    host,
    fitted: firstPose,
    preview: pose,
    paint(p, trying) {
      lastPose = p;
      return trying && p !== firstPose ? 'Preview · 1,200 cr' : 'Fitted · Free';
    },
  });
  assert.equal(host.querySelectorAll('.sf-rig__strip').length, 1);
  assert.equal(shelf2.el.getAttribute('role'), 'status');
  assert.equal(shelf2.el.getAttribute('aria-live'), 'polite');
  assert.equal(shelf2.el.getAttribute('aria-atomic'), 'true');

  shelf2.focus(next);
  assert.equal(lastPose, nextPose);
  assert.equal(shelf2.el.dataset.rigState, 'preview');
  assert.match(shelf2.el.textContent, /1,200 cr.*→/);

  // A refused fit speaks its reason and keeps the committed baseline untouched.
  shelf2.refuse('Need 1,200 cr — 900 cr on hand');
  assert.equal(shelf2.el.dataset.rigState, 'refused');
  assert.equal(shelf2.el.textContent, 'Need 1,200 cr — 900 cr on hand');
  assert.equal(lastPose, firstPose);

  // Clearing returns to the unchanged committed baseline without arrows.
  shelf2.clear();
  assert.equal(shelf2.el.dataset.rigState, 'fitted');
  assert.equal(lastPose, firstPose);
  assert.doesNotMatch(shelf2.el.textContent, /→/);

  // Committing an accepted fit updates the baseline and state.
  shelf2.commit(nextPose, 'Fitted · Paid 1,200 cr');
  assert.equal(shelf2.el.dataset.rigState, 'accepted');
  assert.equal(shelf2.el.textContent, 'Fitted · Paid 1,200 cr');
  shelf2.clear();
  assert.equal(lastPose, nextPose);

  // Dispose clears stale announcement text and removes the strip.
  shelf2.dispose();
  assert.equal(shelf2.el.textContent, '');
  assert.equal(host.querySelector('.sf-rig__strip'), null);
  shelf.dispose();
});

test('one ship definition gives Hitch and a fitted Wasp the same parts, handling and hardpoints in the Rig, spawn, damage and return', async () => {
  await loadModelTruthCensus();
  assert.deepEqual(validateShipDefinitions(), { ok: true, errors: [], shipCount: SHIPS.length });
  assert.equal(validateRoleLattice(SHIPS).ok, true);
  const pilots = JSON.parse(await readFile('assets/ships/render-packages/pilots.json', 'utf8')).pilots;
  const seen = new Set();
  for (const shipId of ['ship_kestrel', 'ship_wasp']) {
    const starter = NEW_GAME_STARTERS.find((entry) => entry.shipId === shipId);
    assert.ok(starter, `${shipId} has a starter fit`);
    const definition = shipDefinitionFor(shipId);
    assert.equal(SHIP_BY_ID.get(shipId), definition, 'registry returns the one authored row');
    assert.equal(shipDefinitionForPackageFile(definition.package.file), definition,
      `${shipId} package file resolves back to the same definition`);
    const pilot = pilots.find((entry) => entry.key === definition.package.key);
    assert.ok(pilot && pilot.runtimeAssetId === definition.package.runtimeAssetId,
      `${shipId} cooked package carries the definition runtime identity`);
    const metadata = JSON.parse(await readFile(pilot.metadataUrl, 'utf8'));
    for (const prefix of ['SOCKET_Weapon_', 'SOCKET_Engine_']) {
      const anchors = (metadata.anchors || []).filter((anchor) => String(anchor.nodeName).startsWith(prefix));
      assert.ok(anchors.length > 0, `${shipId} cooked package carries ${prefix}* sockets`);
      assert.ok(modelTruthMountFractions(shipId, prefix).length > 0, `${shipId} measured mounts carry ${prefix}* sockets`);
    }

    // Parts: the starter fitting resolves through the real slot list and stays per-instance.
    const fittings = fittingsFromDefaultModules(shipId, starter.fittedModules);
    assert.equal(fittings.filter(Boolean).length, starter.fittedModules.length, `${shipId} starter kit fits`);
    const spec = makeShipEntitySpec(shipId, { fittings, isPlayer: true, team: 0 });
    const second = makeShipEntitySpec(shipId, { fittings: starter.fittedModules.slice(), isPlayer: true, team: 0 });
    assert.equal(spec.data.defId, shipId);
    assert.equal(spec.data.fittings.length, definition.slots
      ? Object.values(definition.slots).reduce((sum, entries) => sum + entries.length, 0)
      : 0, `${shipId} entity carries one fitting per slot`);
    assert.notEqual(spec.data.fittings, second.data.fittings, 'fittings are planted per spawn, not shared');
    assert.notEqual(spec.data.derived, second.data.derived, 'derived blocks are per spawn');
    assert.notEqual(spec.boost, second.boost, 'boost state is per spawn');
    assert.equal(Object.hasOwn(definition, 'fittings'), false, 'static catalogue has no per-instance fittings');
    assert.equal(Object.hasOwn(definition, 'alive'), false, 'static catalogue has no spawned life');

    // Handling and damage numbers read the same derived block the Rig stat sheet prints.
    const derived = getDerivedStats(shipId, fittings, null);
    const sheet = shipStatSheet({ shipId, fittings });
    assert.equal(spec.hullMax, derived.hullMax);
    assert.equal(spec.shieldMax, derived.shieldMax);
    assert.equal(spec.mass, derived.mass);
    assert.equal(spec.turnRate, derived.turnRate);
    assert.equal(sheet.detail.hull, Math.round(derived.hullMax));
    assert.equal(sheet.detail.shield, Math.round(derived.shieldMax));
    assert.equal(sheet.detail.mass, Math.round(derived.operationalMass * 10) / 10);
    assert.equal(sheet.detail.turnRate, Math.round(governedYawRateFor(spec.data.derived) * 100) / 100);
    assert.equal(spec.propulsion.maxYawRate, governedYawRateFor(spec.data.derived));
    const empty = getDerivedStats(shipId, [], null);
    assert.equal(empty.hullMax, definition.hull, `${shipId} empty hull comes from its definition`);
    assert.equal(empty.shieldMax, definition.shield, `${shipId} empty shield comes from its definition`);

    // Return: the same fit reproduces the same named definition and stats.
    const again = makeShipEntitySpec(shipId, { fittings, isPlayer: true, team: 0 });
    assert.deepEqual(again.data.derived.propulsion, spec.data.derived.propulsion);
    assert.equal(again.data.fittings.join('|'), spec.data.fittings.join('|'));
    seen.add(definition.id);
  }
  assert.deepEqual([...seen].sort(), ['ship_kestrel', 'ship_wasp']);
});

test('missing ship definitions fail before flight instead of spawning Hitch', () => {
  for (const call of [
    () => shipDefinitionFor('ship_missing'),
    () => shipDefinitionFor(undefined),
    () => makeShipEntitySpec('ship_missing', { isPlayer: true }),
    () => makeShipEntitySpec(),
    () => getDerivedStats('ship_missing', []),
    () => getDerivedStats(),
    () => fittingsFromDefaultModules('ship_missing', []),
  ]) {
    assert.throws(call, /Unknown ship definition/);
  }
});
