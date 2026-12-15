#!/usr/bin/env node
// Milestone-3 engineering preview contract.
// Every Shipyard/Outfitting preview path must derive from ships.getDerivedStats
// with real hull + fittings — never fabricated module.mods key diffs or fake fittings.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SHIPS } from '../src/data/ships.js';
import { MODULES } from '../src/data/modules.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  buildSlotList,
  fittingsFromDefaultModules,
  getDerivedStats,
} from '../src/systems/ships.js';
import { forwardAccelFor } from '../src/systems/shipCapabilities.js';
import {
  ENGINEERING_PREVIEW_SCHEMA,
  normalizeFittings,
  presentDerivedReadout,
  presentGaugePacket,
  presentLoadoutDelta,
  presentModuleFitPreview,
} from '../src/ui/presenters/engineeringPreview.js';

const presenterSrc = readFileSync(new URL('../src/ui/presenters/engineeringPreview.js', import.meta.url), 'utf8');
const liveShipworksSrc = readFileSync(new URL('../src/ui/station/screens/shipworks.js', import.meta.url), 'utf8');

assert.equal(typeof window, 'undefined', 'engineering preview contract runs headless');
assert.equal(ENGINEERING_PREVIEW_SCHEMA, 'spaceface.engineeringPreview.v1');

let sections = 0;
function ok(label) {
  sections++;
  console.log('  PASS ' + label);
}

function guarded(fn) {
  const random = Math.random;
  const now = Date.now;
  Math.random = () => { throw new Error('Math.random forbidden in engineering preview'); };
  Date.now = () => { throw new Error('Date.now forbidden in engineering preview'); };
  try { return fn(); } finally {
    Math.random = random;
    Date.now = now;
  }
}

assert.match(presenterSrc, /getDerivedStats/,
  'presenter must call ships.getDerivedStats');
assert.doesNotMatch(presenterSrc, /document\.|createElement|innerHTML/,
  'presenter must stay pure (no DOM)');
assert.match(liveShipworksSrc, /presentModuleFitPreview/,
  'live Shipworks must consume the canonical module fit preview the Rig shows');
assert.doesNotMatch(liveShipworksSrc, /function\s+shipStats\s*\(|function\s+moduleStat\s*\(/,
  'live Shipworks must not retain simplified parallel stat authorities');
assert.doesNotMatch(liveShipworksSrc, /allowFastFallback:\s*true/,
  'live Shipworks must refuse the fabricated fast preview fallback');
assert.match(liveShipworksSrc, /if\s*\(!\(ghostActive\s*&&\s*ghostSource\s*===\s*['"]module['"]\)\)\s*renderCenter\(\)/,
  'periodic station refresh must preserve an active pointer/focus module preview while still refreshing ordinary and preset views');
assert.match(liveShipworksSrc, /if\s*\(chooserEl\.hidden\)\s*renderSide\(\)/,
  'periodic station refresh must not rebuild the active module chooser');
assert.match(liveShipworksSrc, /if\s*\(periodicCtx\s*===\s*ctx\)\s*return/,
  'station cadence must not replace event-driven Shipworks pointer targets');
ok('live Shipworks uses the canonical engineering presenter');

// ---- gauge packet equals live getDerivedStats ----
const kestrel = SHIPS.find((s) => s.id === 'ship_kestrel');
const starterFit = fittingsFromDefaultModules('ship_kestrel', ['wpn_pulse_laser_s', 'mod_engine_ion_m']);
const live = getDerivedStats('ship_kestrel', starterFit, null);
const gauges = presentGaugePacket('ship_kestrel', starterFit, null);
assert.equal(gauges.ok, true);
assert.equal(gauges.shieldMax, live.shieldMax);
assert.equal(gauges.cargoCap, live.cargoCap);
// NXB-030: the 'Thrust' gauge quotes the live forward accel the kernel commands, not the
// legacy maxSpeed spec field the key used to read.
assert.equal(gauges.thrust, forwardAccelFor(live));
assert.equal(gauges.mass, live.mass);
assert.equal(gauges.continuousDrain, live.continuousDrain);
ok('gauge packet matches getDerivedStats');

// ---- loadout delta: cargo pod on mule changes cargo + handling ----
const muleSlots = buildSlotList(SHIPS.find((s) => s.id === 'ship_mule'));
const cargoIdx = muleSlots.findIndex((s) => s.type === 'cargo');
assert.ok(cargoIdx >= 0);
const cargoPod = MODULES.find((m) => m.id === 'mod_cargo_pod_m') || MODULES.find((m) => m.slotType === 'cargo' && m.size === 'M');
assert.ok(cargoPod, 'need a cargo module for delta proof');
const afterFit = normalizeFittings('ship_mule', []);
afterFit[cargoIdx] = cargoPod.id;
const delta = presentLoadoutDelta({
  defId: 'ship_mule',
  beforeFittings: [],
  afterFittings: afterFit,
  player: null,
});
assert.equal(delta.ok, true);
const cargoRow = delta.rows.find((r) => r.key === 'cargoCap');
assert.ok(cargoRow && cargoRow.delta > 0, 'cargo module must raise derived cargoCap');
const beforeLive = getDerivedStats('ship_mule', [], null);
const afterLive = getDerivedStats('ship_mule', afterFit, null);
assert.equal(cargoRow.before, beforeLive.cargoCap);
assert.equal(cargoRow.after, afterLive.cargoCap);
ok('loadout delta rows are live getDerivedStats before/after');

// ---- NXI-118: worse-is-lower stats never tone 'better' when they rise ----
const massRow = delta.rows.find((r) => r.higherIsBetter === false && r.delta > 0);
assert.ok(massRow, 'fitting a cargo pod must raise a lower-is-better stat (mass or draw)');
assert.equal(massRow.tone, 'worse',
  `rising ${massRow.key} must read worse, got ${massRow.tone}`);
assert.equal(cargoRow.tone, 'better', 'rising cargo cap is the neighboring legitimate gain');
ok('lower-is-better stats tone worse when they rise');

// ---- module fit preview: live before/after values, install, replace, unavailable reasons ----
const install = guarded(() => presentModuleFitPreview({
  defId: 'ship_mule',
  fittings: [],
  moduleId: cargoPod.id,
}));
assert.equal(install.ok, true);
assert.equal(install.mode, 'install');
assert.equal(install.slotIndex, cargoIdx);
const installRow = install.rows.find((r) => r.key === 'cargoCap');
assert.ok(installRow && installRow.delta > 0);
const installBefore = getDerivedStats('ship_mule', install.beforeFittings, null);
const installAfter = getDerivedStats('ship_mule', install.afterFittings, null);
assert.equal(install.before.cargoCap, installBefore.cargoCap, 'fit preview before cargoCap is the live hull value');
assert.equal(install.after.cargoCap, installAfter.cargoCap, 'fit preview after cargoCap is the live fitted value');
assert.equal(install.before.operationalMass, installBefore.operationalMass,
  'fit preview before mass is the live hull value');
assert.equal(install.after.operationalMass, installAfter.operationalMass,
  'fit preview after mass is the live fitted value');
assert.equal(installRow.before, installBefore.cargoCap, 'row.before equals the live before value');
assert.equal(installRow.after, installAfter.cargoCap, 'row.after equals the live after value');

const impossible = presentModuleFitPreview({
  defId: 'ship_kestrel',
  fittings: [],
  moduleId: cargoPod.id, // M cargo on S-only kestrel cargo
});
assert.equal(impossible.ok, false);
assert.ok(['size_mismatch', 'no_compatible_slot', 'slot_occupied'].includes(impossible.reason),
  'impossible fit reason was ' + impossible.reason);
assert.match(String(impossible.detail || ''), /hardpoint|size|slot|compatible/i);

const shield = MODULES.find((m) => m.id === 'mod_shield_booster_s') || MODULES.find((m) => m.slotType === 'shield');
const wpn = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s') || WEAPONS[0];
const filled = fittingsFromDefaultModules('ship_kestrel', [wpn.id, shield.id]);
const swap = presentModuleFitPreview({
  defId: 'ship_kestrel',
  fittings: filled,
  moduleId: shield.id,
  allowReplace: true,
});
// Same shield re-fit may be no-op deltas but must resolve a slot
assert.ok(swap.ok === true || swap.reason === 'slot_occupied' || swap.mode === 'replace' || swap.mode === 'install');

const missing = presentModuleFitPreview({ defId: 'ship_kestrel', fittings: [], moduleId: 'mod_does_not_exist' });
assert.equal(missing.ok, false);
assert.equal(missing.reason, 'unknown_module');

const removed = presentModuleFitPreview({
  defId: 'ship_kestrel',
  fittings: filled,
  remove: true,
  slotIndex: 0,
});
assert.equal(removed.ok, true);
assert.equal(removed.mode, 'remove');
assert.equal(removed.afterFittings[0], null, 'unfit preview clears the chosen hardpoint');
ok('fit preview gives live before/after values and install/unavailable reasons');

// ---- open a module preview with a loaded player: the Rig shows the real hold, not a stock zero ----
const loadedPlayer = { isPlayer: true, cargo: { usedMass: 20 }, efficiencyMods: {} };
const loadedPreview = presentModuleFitPreview({
  defId: 'ship_kestrel',
  fittings: starterFit,
  moduleId: shield.id,
  player: loadedPlayer,
});
assert.equal(loadedPreview.ok, true);
const loadedBeforeLive = getDerivedStats('ship_kestrel', loadedPreview.beforeFittings, loadedPlayer);
const loadedAfterLive = getDerivedStats('ship_kestrel', loadedPreview.afterFittings, loadedPlayer);
assert.equal(loadedPreview.before.operationalMass, loadedBeforeLive.operationalMass,
  'module preview before mass follows the loaded player');
assert.equal(loadedPreview.after.operationalMass, loadedAfterLive.operationalMass,
  'module preview after mass follows the loaded player');
const shieldRow = loadedPreview.rows.find((r) => r.key === 'shieldMax');
assert.ok(shieldRow && shieldRow.tone === 'better' && shieldRow.after === loadedAfterLive.shieldMax,
  'shield row is the live fitted shield value');
ok('module preview keeps the loaded player\'s live before and after values');

// ---- shop packet coverage moved to the live Rig preview above; no retired shop presenter ----

// ---- readout fail-closed ----
const bad = presentDerivedReadout('ship_not_real', [], null);
assert.equal(bad.ok, false);
assert.equal(bad.reason, 'unknown_ship');
assert.ok(typeof bad.detail === 'string' && bad.detail.length > 0, 'unknown hull names its reason');
ok('fail-closed unknown ship');

console.log('[check-engineering-preview] PASS — ' + sections + ' sections green');
