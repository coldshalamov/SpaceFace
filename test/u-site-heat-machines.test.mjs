// fh2-u-site-heat-machines — Radiator Mast, Coolant Loop and Battery Bank on a live rock.
//
// Every placement goes through the real palette item + asteroidSites.installMachine (the request
// asteroidScreen.commitPlacement builds), and every effect is read back from a real _tickSite
// run — the same live thermal tick a player produces. The hollow-hall baseline replicates the
// inf-mine-heat-4242 fixture: a Line Core in a fully dug pocket faults on its first watch. What
// is new here is that installing the cooling machines on real rock seats changes that outcome
// through the thermal kernel's neighbour-cooling count, the powered loop throttles before it
// faults on poor rock, and the Battery Bank charges/discharges through the existing site power
// buffer pool. Stored heat must survive a save round-trip and default on an old save.
import test from 'node:test';
import assert from 'node:assert/strict';

import { generateDrillField, tileIndex } from '../src/systems/drill.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { stepSiteThermal, THERMAL_DERATE } from '../src/systems/siteThermalModel.js';
import { SUBTERRANEAN_SYNERGY_RULES } from '../src/data/beltEmpireData.js';
import { heatBandForStatus, heatTickVisible } from '../src/ui/asteroid/asteroidRenderer3d.js';
import { SITE_MACHINE_BY_ID } from '../src/data/sites.js';
import { PALETTE_ITEMS, PALETTE_GLYPHS } from '../src/ui/asteroid/buildPalette.js';
import { paintMachine, STATUS_COLORS } from '../src/ui/asteroid/asteroidRenderer2d.js';
import { COMMODITIES } from '../src/data/commodities.js';

const EMPTY = () => ({ type: 'empty', hp: 0, maxHp: 0, ore: null, hazard: false, tierReq: 1, hardness: 0 });
const POCKET = [[14, 2], [14, 0], [14, 1], [13, 2], [15, 2], [13, 1], [15, 1], [13, 3], [14, 3]];
const RING = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const HEAT_IDS = ['sm_radiator_mast', 'sm_coolant_loop', 'sm_battery_bank'];

function paletteItem(defId) {
  const item = PALETTE_ITEMS.find((row) => row.id === defId);
  assert.ok(item, `palette lists ${defId}`);
  const def = SITE_MACHINE_BY_ID.get(defId);
  assert.ok(def, `catalog row exists for ${defId}`);
  assert.equal(item.kind, 'machine');
  assert.equal(item.name, def.name, 'palette label rides the catalog row');
  assert.equal(item.verb, def.verb);
  assert.deepEqual(item.cost, def.cost, 'palette price rides the catalog bill');
  const glyph = PALETTE_GLYPHS[defId];
  assert.ok(typeof glyph === 'string' && glyph.startsWith('<svg') && glyph.includes('</svg>'),
    `${defId} has a real palette glyph like its siblings`);
  return item;
}

/** A claimed rock with a hollow pocket around the core seat (14,1), as inf-mine-heat-4242. */
function harness() {
  const toasts = [];
  const bus = {
    on() { return () => {}; },
    emit(name, payload) { if (name === 'toast') toasts.push(payload); },
  };
  const entities = new Map();
  const state = {
    simTime: 4,
    tick: 240,
    meta: { seed: 4242 },
    entities,
    playerId: 1,
    player: {
      cargo: {
        items: {
          cmdty_regocrete: 400,
          cmdty_control_unit: 80,
          cmdty_refined_metals: 120,
          cmdty_electronics: 80,
          cmdty_purified_silica: 60,
          cmdty_comp_circuitry: 20,
        },
        usedVolume: 0,
        usedMass: 0,
        capVolume: 9000,
        capMass: 14000,
      },
    },
    world: { currentSectorId: 'sector_ashfall_reach' },
    content: { commodities: COMMODITIES },
    rng: { next() { return 0.42; } },
  };
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const ent = { id: nextId++, alive: true, ...spec, data: spec.data || {} };
      entities.set(ent.id, ent);
      return ent;
    },
  };
  const sys = Object.create(asteroidSites);
  sys.init({ state, bus, helpers, registry: { get() { return null; } } });
  entities.set(42, {
    id: 42, type: 'asteroid', alive: true, pos: { x: 40, z: 12 }, radius: 9,
    data: { typeId: 'ast_common_rock', yieldU: 18, drillCleared: [], fieldId: 'field_ash' },
  });
  const field = generateDrillField(42);
  for (const [c, r] of POCKET) field[c][r] = EMPTY();
  entities.get(42).data.drillCleared = POCKET.map(([c, r]) => tileIndex(c, r));
  state.drill = { active: true, asteroidId: 42, field, avatar: { col: 14, row: 2 } };
  const core = sys.installMachine({ asteroidId: 42, defId: 'sm_massline_core', col: 14, row: 1 });
  assert.equal(core.ok, true, core.reason || 'core installs');
  const site = sys.getSite(core.siteId);
  for (const [dc, dr] of RING) {
    const id = tileIndex(14 + dc, 1 + dr);
    if (!site.cleared.includes(id)) site.cleared.push(id);
  }
  const rt = sys._rt && sys._rt.get(site.id);
  if (rt) rt.fieldDirty = true;
  return { sys, state, site, field, toasts };
}

/** Clear one extra seat cell the way a player digs it, then install through the palette row. */
function installHeatMachine(h, defId, col, row) {
  const item = paletteItem(defId);
  // The rover cannot stand in the seat being built (canInstall's rover-here rule); step it aside.
  if (h.state.drill?.avatar?.col === col && h.state.drill?.avatar?.row === row) {
    h.state.drill.avatar = { col: 13, row: 2 };
  }
  h.field[col][row] = EMPTY();
  const idx = tileIndex(col, row);
  if (!h.site.cleared.includes(idx)) h.site.cleared.push(idx);
  const rt = h.sys._rt && h.sys._rt.get(h.site.id);
  if (rt) rt.fieldDirty = true;
  const res = h.sys.installMachine({ asteroidId: 42, defId: item.id, col, row, source: 'player' });
  assert.equal(res.ok, true, `${defId} installs at ${col},${row}: ${res.reason || ''}`);
  return h.site.machines.find((m) => m.id === res.machineId);
}

function machineStatus(h, machine) {
  return h.sys._runtime(h.site).status[machine.id];
}

test('the three heat machines are ordinary catalog rows the palette draws', () => {
  for (const defId of HEAT_IDS) {
    const def = SITE_MACHINE_BY_ID.get(defId);
    assert.ok(Number.isFinite(def.power), `${defId} declares power like its siblings`);
    assert.ok(def.cost && Object.keys(def.cost).length > 0, `${defId} declares a cost bill`);
    assert.ok(Number.isFinite(def.installS) && def.installS > 0, `${defId} declares install time`);
    assert.equal(typeof def.desc, 'string');
    paletteItem(defId);
  }
  assert.ok(SITE_MACHINE_BY_ID.get('sm_radiator_mast').mastCoolingPerRockSink > 0, 'mast declares its thermal term');
  assert.ok(SITE_MACHINE_BY_ID.get('sm_coolant_loop').loopCoolingBase > 0, 'loop declares its thermal term');
  assert.ok(SITE_MACHINE_BY_ID.get('sm_battery_bank').batteryMwS > 0, 'battery declares its storage term');
});

test('a hollow-hall core faults, a Radiator Mast on rock rescues it, and a Coolant Loop throttles it first', () => {
  // Baseline: the pocketed core faults (inf-mine-heat-4242's live proof).
  const h = harness();
  const core = h.site.machines.find((m) => m.defId === 'sm_massline_core');
  h.sys._tickSite(h.site, 1, h.state);
  assert.equal(machineStatus(h, core).state, 'overheat', 'precondition: hollow core faults without cooling');

  // Radiator Mast on a rock seat two cells east: its own ring still touches solid generated
  // rock, so its fin stack sheds the core's heat into that rock and the fault clears.
  const mast = installHeatMachine(h, 'sm_radiator_mast', 16, 1);
  h.sys._tickSite(h.site, 1, h.state);
  const rescued = machineStatus(h, core);
  assert.notEqual(rescued.state, 'overheat', 'mast on rock pulls the core out of thermal fault');
  assert.notEqual(rescued.thermalBand, 'fault');
  assert.equal(machineStatus(h, mast).state, 'running', 'the mast itself runs');
  const thermal = h.sys._runtime(h.site).thermal;
  const coreRow = thermal.machines.find((r) => r.id === core.id);
  assert.ok(coreRow.neighbourCooling > 0, 'kernel credits the mast neighbour cooling to the core');
  assert.ok(Number.isFinite(core.storedHeat) && core.storedHeat >= 0, 'stored heat persists on the machine');

  // Coolant Loop in the hollow pocket south of the core: powered, but its ring is all dug-out
  // cells, so it only carries its small base flow — the core throttles instead of faulting.
  const h2 = harness();
  const core2 = h2.site.machines.find((m) => m.defId === 'sm_massline_core');
  const loop = installHeatMachine(h2, 'sm_coolant_loop', 14, 2);
  h2.sys._tickSite(h2.site, 1, h2.state);
  const looped = machineStatus(h2, core2);
  assert.equal(looped.thermalBand, 'throttle', 'a loop on poor rock lands the core in throttle, not fault');
  assert.equal(looped.state, 'throttled', 'the throttled core reads as throttled on its status');
  assert.equal(looped.limit, 'thermal');
  assert.equal(machineStatus(h2, loop).state, 'throttled', 'the loop itself sits in the same poor pocket and throttles');
  assert.equal(machineStatus(h2, loop).thermalBand, 'throttle');

  // Geology is the price, stated at the kernel too: a mast in a hollow ring sheds exactly
  // nothing, the same mast against basalt sheds real heat, and an unpowered loop sheds nothing.
  const hollow = { matrix: 0, basalt: 0, gas: 0, ores: {} };
  const basalt = { matrix: 0, basalt: 7, gas: 0, ores: {} };
  const solve = (mastProfile, loopRatio) => stepSiteThermal({
    dtS: 60,
    machines: [
      { id: 'core', defId: 'sm_massline_core', col: 14, row: 1, profile: hollow, powerRatio: 1 },
      { id: 'mast', defId: 'sm_radiator_mast', col: 15, row: 1, profile: mastProfile, powerRatio: 0 },
      { id: 'loop', defId: 'sm_coolant_loop', col: 14, row: 2, profile: basalt, powerRatio: loopRatio },
    ],
  });
  const noHelp = solve(hollow, 0);
  const noHelpCore = noHelp.machines.find((r) => r.id === 'core');
  assert.equal(noHelpCore.neighbourCooling, 0, 'hollow mast + dead loop credit no cooling');
  assert.equal(noHelpCore.band, 'fault', 'and the hollow-hall core still faults');
  const helped = solve(basalt, 1);
  const helpedCore = helped.machines.find((r) => r.id === 'core');
  assert.ok(helpedCore.neighbourCooling > 0, 'mast on basalt + powered loop credit real cooling');
  assert.ok(helpedCore.load < noHelpCore.load, 'cooling lowers the steady-state load');
});

test('Battery Bank charges and drains through the existing power pool; stored heat survives save/load with old-save defaults', () => {
  const h = harness();
  const core = h.site.machines.find((m) => m.defId === 'sm_massline_core');
  const battery = installHeatMachine(h, 'sm_battery_bank', 15, 1);
  assert.ok(Number.isFinite(battery.storedHeat), 'a fresh machine record carries storedHeat from install');

  // The core's surplus charges the shared buffer through the normal power pass.
  for (let i = 0; i < 5; i++) h.sys._tickSite(h.site, 1, h.state);
  const charged = Number(h.site.capacitorMwS) || 0;
  assert.ok(charged > 0, 'surplus charges the buffer pool');
  const batteryDef = SITE_MACHINE_BY_ID.get('sm_battery_bank');
  assert.ok(charged <= batteryDef.batteryMwS, 'charge is capped at the bank capacity');
  const synergies = h.sys._runtime(h.site).synergies;
  assert.equal(synergies.summary.batteryBanks, 1);
  assert.equal(synergies.summary.batteryCapacityMwS, batteryDef.batteryMwS, 'the bank feeds the one buffer pool');
  assert.ok(synergies.summary.capacitorCapacityMwS >= batteryDef.batteryMwS);
  const kernel = h.sys._runtime(h.site).thermal;
  assert.equal(kernel.batteryCapacityMwS, batteryDef.batteryMwS, 'the thermal kernel counts installed storage');

  // A neighbour that out-draws the core drains the same pool instead of browning out.
  // The synthesizer is only the test load (a 14 MW draw); it is not the feature under test, so
  // it installs without the player-skill gate its palette row would apply.
  const synth = h.sys.installMachine({ asteroidId: 42, defId: 'sm_deep_synthesizer', col: 15, row: 2 });
  assert.equal(synth.ok, true, synth.reason || 'synthesizer installs beside the bank');
  h.sys._tickSite(h.site, 1, h.state);
  const drainedTo = Number(h.site.capacitorMwS) || 0;
  assert.ok(drainedTo < charged, `the bank drains into the draw (${charged} -> ${drainedTo})`);

  // Save/load: heat accrued by ticks round-trips; a pre-field old save defaults to cold,
  // and a corrupt storedHeat is repaired to the same default instead of poisoning the tick.
  const saved = h.sys.serialize();
  const savedSite = saved.byId[h.site.id];
  const savedBattery = savedSite.machines.find((m) => m.defId === 'sm_battery_bank');
  assert.ok(savedBattery && Number.isFinite(savedBattery.storedHeat), 'storedHeat is in the save payload');
  delete savedBattery.storedHeat; // an old save from before the field existed
  const savedCore_ = savedSite.machines[0];
  savedCore_.storedHeat = -50;
  h.sys.deserialize(saved);
  const loaded = h.sys.getSite(h.site.id);
  assert.ok(loaded, 'the site loads back');
  for (const m of loaded.machines) {
    assert.equal(m.storedHeat, 0, `${m.defId} defaults/repairs storedHeat to 0 on load`);
  }
  h.sys._tickSite(loaded, 1, h.state);
  for (const m of loaded.machines) {
    assert.ok(Number.isFinite(m.storedHeat) && m.storedHeat >= 0, `${m.defId} ticks finite after load`);
  }
});

test('a throttled loop cools at the derate and a faulted loop cools at zero (previous-tick band, real kernel + live tick)', () => {
  const hollow = { matrix: 0, basalt: 0, gas: 0, ores: {} };
  const basalt = { matrix: 0, basalt: 7, gas: 0, ores: {} };
  const solve = (loopBand) => stepSiteThermal({
    dtS: 60,
    machines: [
      { id: 'core', defId: 'sm_massline_core', col: 14, row: 1, profile: hollow, powerRatio: 1 },
      { id: 'loop', defId: 'sm_coolant_loop', col: 14, row: 2, profile: basalt, powerRatio: 1, thermalBand: loopBand },
    ],
  });
  const credit = (band) => solve(band).machines.find((r) => r.id === 'core').neighbourCooling;
  const full = credit('nominal');
  assert.ok(Math.abs(full - 13.2) < 1e-9, `powered loop on basalt-7 credits its full 13.2 (got ${full})`);
  assert.ok(Math.abs(credit('warm') - full) < 1e-9, 'a warm loop still cools in full');
  assert.ok(Math.abs(credit('throttle') - full * THERMAL_DERATE.throttle) < 1e-9,
    `a throttled loop cools at ${THERMAL_DERATE.throttle} (got ${credit('throttle')})`);
  assert.equal(credit('fault'), 0, 'a faulted loop cools at zero');
  assert.equal(credit('bogus'), full, 'an unknown band reads nominal, like a fresh install');

  // Live route: the powered loop in the hollow pocket throttles/faults, and once its persisted
  // band is fault the NEXT tick credits the core no loop cooling at all.
  const h = harness();
  const core = h.site.machines.find((m) => m.defId === 'sm_massline_core');
  // Clear the one solid ring cell the pocket leaves the loop at (14,2) — (15,3) — dug out the
  // way a player digs it, so the loop's own ring conducts nothing and it faults outright.
  h.field[15][3] = EMPTY();
  const idx33 = tileIndex(15, 3);
  if (!h.site.cleared.includes(idx33)) h.site.cleared.push(idx33);
  const rt0 = h.sys._rt && h.sys._rt.get(h.site.id);
  if (rt0) rt0.fieldDirty = true;
  const loop = installHeatMachine(h, 'sm_coolant_loop', 14, 2);
  const seen = [];
  let faultTick = -1;
  let stoppedAfterFault = false;
  for (let t = 0; t < 8; t++) {
    h.sys._tickSite(h.site, 1, h.state);
    const loopStatus = machineStatus(h, loop);
    const coreRow = h.sys._runtime(h.site).thermal.machines.find((r) => r.id === core.id);
    seen.push(`${loopStatus.thermalBand}/${coreRow.neighbourCooling}`);
    if (loopStatus.thermalBand === 'fault' && faultTick < 0) faultTick = t;
    else if (faultTick >= 0 && t > faultTick) {
      assert.equal(coreRow.neighbourCooling, 0, 'the tick after the loop faults, it credits the core no cooling');
      assert.equal(loop.thermalBand, loopStatus.thermalBand, 'the loop band persists on the machine record');
      stoppedAfterFault = true;
      break;
    }
  }
  assert.ok(faultTick >= 0, `the hollow-pocket loop reaches fault live (seen ${seen.join(', ')})`);
  assert.ok(stoppedAfterFault, 'faulted loop stops cooling on a following live tick');
});

test('mast stacking diminishes: 1, 2 and 8 basalt masts credit 100% / 160% / 270% of one mast', () => {
  const hollow = { matrix: 0, basalt: 0, gas: 0, ores: {} };
  const basalt = { matrix: 0, basalt: 7, gas: 0, ores: {} };
  const seats = [[12, 1], [13, 1], [15, 1], [16, 1], [12, 2], [16, 2], [12, 3], [16, 3]];
  const credit = (n) => stepSiteThermal({
    dtS: 60,
    machines: [
      { id: 'core', defId: 'sm_massline_core', col: 14, row: 2, profile: hollow, powerRatio: 1 },
      ...seats.slice(0, n).map(([col, row], i) => ({
        id: `mast${i}`, defId: 'sm_radiator_mast', col, row, profile: basalt, powerRatio: 0,
      })),
    ],
  }).machines.find((r) => r.id === 'core').neighbourCooling;
  const one = credit(1);
  assert.ok(Math.abs(one - 18.48) < 1e-9, `one basalt-7 mast credits 18.48 (got ${one})`);
  assert.ok(Math.abs(credit(2) - one * 1.6) < 1e-9, 'second mast adds 60%');
  const eight = credit(8);
  assert.ok(Math.abs(eight - one * 2.7) < 1e-9, `eight masts credit 270% of one (got ${eight})`);
  assert.ok(eight < one * 8, 'eight masts cannot stack linearly');
});

test('thermal band + stored heat persist mid-fault through the real save chain; old/corrupt saves default', () => {
  const h = harness();
  const core = h.site.machines.find((m) => m.defId === 'sm_massline_core');
  h.sys._tickSite(h.site, 1, h.state);
  assert.equal(core.thermalBand, 'fault', 'precondition: hollow core faults and persists its band');
  const heatBefore = core.storedHeat;
  assert.ok(heatBefore > 0, 'heat accrued in the fault tick');

  const saved = h.sys.serialize();
  const savedCore = saved.byId[h.site.id].machines.find((m) => m.defId === 'sm_massline_core');
  assert.equal(savedCore.thermalBand, 'fault', 'band is in the save payload');
  assert.equal(savedCore.storedHeat, heatBefore, 'stored heat is in the save payload');
  h.sys.deserialize(saved);
  let loadedCore = h.sys.getSite(h.site.id).machines.find((m) => m.defId === 'sm_massline_core');
  assert.equal(loadedCore.thermalBand, 'fault', 'a save/load mid-fault restores the band');
  assert.equal(loadedCore.storedHeat, heatBefore, 'and the stored heat');

  // An old save predates the band field; a corrupt one names no band. Both read nominal.
  const old = h.sys.serialize();
  const oldCore = old.byId[h.site.id].machines.find((m) => m.defId === 'sm_massline_core');
  delete oldCore.thermalBand;
  h.sys.deserialize(old);
  loadedCore = h.sys.getSite(h.site.id).machines.find((m) => m.defId === 'sm_massline_core');
  assert.equal(loadedCore.thermalBand, 'nominal', 'old save defaults the band to nominal');
  const corrupt = h.sys.serialize();
  corrupt.byId[h.site.id].machines.find((m) => m.defId === 'sm_massline_core').thermalBand = 'bogus';
  h.sys.deserialize(corrupt);
  loadedCore = h.sys.getSite(h.site.id).machines.find((m) => m.defId === 'sm_massline_core');
  assert.equal(loadedCore.thermalBand, 'nominal', 'corrupt band repairs to nominal');
  h.sys._tickSite(h.sys.getSite(h.site.id), 1, h.state);
  assert.ok(Number.isFinite(loadedCore.storedHeat) && loadedCore.storedHeat >= 0, 'ticks finite after load');
});

test('the pool discharge cap is read from the installed storage rows (both authored at the global 10 MW)', () => {
  const batteryDef = SITE_MACHINE_BY_ID.get('sm_battery_bank');
  const capacitorDef = SITE_MACHINE_BY_ID.get('sm_capacitor_bank');
  assert.equal(batteryDef.maxDischargeMw, SUBTERRANEAN_SYNERGY_RULES.capacitorMaxDischargeMw,
    'Battery Bank declares the global discharge cap on its row');
  assert.equal(capacitorDef.maxDischargeMw, SUBTERRANEAN_SYNERGY_RULES.capacitorMaxDischargeMw,
    'Capacitor Bank row value matches the global, so its behaviour is unchanged');

  const h = harness();
  installHeatMachine(h, 'sm_battery_bank', 15, 1);
  for (let i = 0; i < 5; i++) h.sys._tickSite(h.site, 1, h.state);
  const charged = Number(h.site.capacitorMwS) || 0;
  assert.ok(charged > 0, 'precondition: pool charged');
  const synth = h.sys.installMachine({ asteroidId: 42, defId: 'sm_deep_synthesizer', col: 15, row: 2 });
  assert.equal(synth.ok, true, synth.reason || 'synthesizer installs');
  h.sys._tickSite(h.site, 1, h.state);
  const drained = charged - (Number(h.site.capacitorMwS) || 0);
  assert.ok(drained > 0, 'the pool discharges into the draw');
  assert.ok(drained <= batteryDef.maxDischargeMw + 1e-9,
    `one 1s tick discharges at most the row cap (${drained} <= ${batteryDef.maxDischargeMw})`);
});

test('the 3D heat ring reads throttle/fault by shape: throttle ticks whole, fault ticks broken', () => {
  assert.equal(heatBandForStatus({ state: 'running', thermalBand: 'throttle' }), 'throttle');
  assert.equal(heatBandForStatus({ state: 'overheat', thermalBand: 'fault' }), 'fault');
  assert.equal(heatBandForStatus({ state: 'overheat' }), 'fault', 'overheat alone reads fault, as in 2D');
  assert.equal(heatBandForStatus({ state: 'throttled', limit: 'thermal' }), 'throttle',
    'a thermally throttled status reads throttle even without a band field');
  assert.equal(heatBandForStatus({ state: 'throttled', limit: 'power' }), null,
    'a power-throttled machine draws no heat ring');
  assert.equal(heatBandForStatus({ state: 'running', thermalBand: 'nominal' }), null);
  assert.equal(heatBandForStatus(null), null);
  for (let i = 0; i < 12; i++) {
    assert.equal(heatTickVisible('throttle', i), true, `throttle tick ${i} present`);
  }
  const faultTicks = Array.from({ length: 12 }, (_, i) => heatTickVisible('fault', i));
  assert.equal(faultTicks.filter(Boolean).length, 8, 'fault ring is broken: every third tick missing');
  assert.deepEqual(faultTicks.map((v, i) => (v ? i : -1)).filter((i) => i >= 0), [0, 1, 3, 4, 6, 7, 9, 10]);
});

test('the machine painter reads hot: overheat is coral (not idle blue) and a fault band ticks around the housing', () => {
  assert.equal(STATUS_COLORS.overheat, '#ff6242', 'overheat has its own coral, shared by the 2D and 3D lamps');

  // A recording stand-in for the canvas context: paintMachine only strokes/fills, so count the
  // coral strokes a faulting machine earns over a nominal one (the gear-tick heat ring).
  function recordingCtx() {
    const strokes = [];
    return {
      strokes,
      fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', globalAlpha: 1,
      save() {}, restore() {}, translate() {}, scale() {},
      fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
      moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, quadraticCurveTo() {}, rect() {},
      fill() {}, stroke() { strokes.push(this.strokeStyle); },
    };
  }
  const nominal = recordingCtx();
  paintMachine(nominal, 'sm_refinery', 0, 0, { status: { state: 'running', thermalBand: 'nominal' }, timeS: 1 });
  const fault = recordingCtx();
  paintMachine(fault, 'sm_refinery', 0, 0, { status: { state: 'overheat', thermalBand: 'fault' }, timeS: 1 });
  const coralStrokes = fault.strokes.filter((s) => s === '#ff6242').length;
  assert.ok(coralStrokes >= 12, `fault paint ticks a coral ring around the housing (got ${coralStrokes} coral strokes)`);
  assert.equal(nominal.strokes.filter((s) => s === '#ff6242').length, 0, 'a nominal machine draws no heat ring');

  // The three new housings paint through the same painter without falling through silently.
  for (const defId of HEAT_IDS) {
    const g = recordingCtx();
    assert.doesNotThrow(() => paintMachine(g, defId, 0, 0, { status: { state: 'running' }, timeS: 1 }), `${defId} paints`);
  }
});
