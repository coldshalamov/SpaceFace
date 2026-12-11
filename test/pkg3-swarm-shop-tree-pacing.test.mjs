// Package 3 — Swarm shop window, pilot tree fantasies, hangar carryover retirement, floor pacing.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emptyCrossover, migrateCrossover, recordSwarmDiscovery,
  adventureSourceClueForWeapon, adventureSourceClueForHull, swarmShopWindowEntries,
  SWARM_CROSSOVER_CATALOG,
} from '../src/data/swarmCrossover.js';
import {
  PILOT_NODES, PILOT_BEND_GROUPS, pilotHas, lockedPilotNodeIds, isPilotCardEligible,
} from '../src/data/pilotTree.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import {
  PILOT_HUMMINGBIRD_MULT, pilotCueSightBounces, swarmModFireRateScale, swarmWeaponImpulseScale,
} from '../src/systems/playerModifiers.js';
import {
  playerFieldSpec, PILOT_VORTEX_RADIUS, PILOT_VORTEX_STRENGTH, PILOT_VORTEX_DURATION,
  PILOT_SHOVE_WAVE_RADIUS, PILOT_SHOVE_WAVE_STRENGTH,
} from '../src/core/fields/fieldReadModel.js';
import { pilotPowerCooldownScale } from '../src/systems/powerVerbs.js';
import { shouldAutoDozerPlow } from '../src/systems/plow.js';
import {
  purseBonusFor, brokerMultiplier, magnetMultiplier, migrateHangar,
} from '../src/data/swarmHangar.js';
import { applyHangarToPlayer } from '../src/systems/swarmHangar.js';
import { SWARM_TAP_PRICES, SWARM_FORGE_PRICE } from '../src/data/swarmMods.js';
import { WEAPONS } from '../src/data/weapons.js';

function pilotState(nodes, extra = {}) {
  return {
    playerId: 'pilot',
    run: { kind: 'survival', phase: 'active', pilot: { nodes, points: {} } },
    player: { tether: null, ...extra },
    entities: new Map(),
  };
}

// ── 1: the Shop Window ledger ────────────────────────────────────────────────
test('the crossover catalog keeps its earn entries (hull, permit, milestone fittings); old profiles migrate clean', () => {
  assert.equal(SWARM_CROSSOVER_CATALOG.length, 5);
  assert.deepEqual(SWARM_CROSSOVER_CATALOG.map((e) => e.id), ['hull:ship_saucer', 'permit:yard_chit', 'blueprint:bank_shot', 'blueprint:incendiary_payload', 'blueprint:strong_mind']);
  const legacy = migrateCrossover({ earned: { 'hull:ship_saucer': { wave: 30, at: 'x' } } });
  assert.deepEqual(legacy.seenWeapons, {});
  assert.deepEqual(legacy.seenHulls, {});
  assert.ok(legacy.earned['hull:ship_saucer'], 'the earn row survives migration');
  assert.deepEqual(emptyCrossover(), { earned: {}, seenWeapons: {}, seenHulls: {} });
});

test('recordSwarmDiscovery tracks first/best wave idempotently and drops unknown ids', () => {
  let bag = emptyCrossover();
  let out = recordSwarmDiscovery(bag, { weaponIds: ['wpn_pulse_laser_s', 'wpn_not_real'], hullId: 'ship_kestrel', wave: 4, at: 't1' });
  assert.deepEqual(out.freshWeapons, ['wpn_pulse_laser_s']);
  assert.deepEqual(out.freshHulls, ['ship_kestrel']);
  // A later, shallower wave never rewinds firstWave; a deeper wave advances bestWave.
  out = recordSwarmDiscovery(out.crossover, { weaponIds: ['wpn_pulse_laser_s'], hullId: 'ship_kestrel', wave: 2 });
  assert.equal(out.freshWeapons.length, 0, 'already-seen rows never re-fire');
  assert.equal(out.crossover.seenWeapons.wpn_pulse_laser_s.firstWave, 2, 'first wave is the earliest sighting');
  out = recordSwarmDiscovery(out.crossover, { weaponIds: ['wpn_pulse_laser_s'], hullId: 'ship_kestrel', wave: 9 });
  assert.equal(out.crossover.seenWeapons.wpn_pulse_laser_s.bestWave, 9, 'best wave is the deepest');
  assert.equal(out.crossover.seenHulls.ship_kestrel.bestWave, 9);
});

test('Adventure source clues read in plain English for every weapon shape', () => {
  assert.equal(adventureSourceClueForWeapon('wpn_tumbler_m'), 'Prototype vault heist in Sedna Dark');
  const salvage = WEAPONS.find((w) => w.salvageOnly);
  assert.equal(adventureSourceClueForWeapon(salvage.id), 'Salvage find in Adventure wrecks');
  const priced = WEAPONS.find((w) => !w.salvageOnly && w.id !== 'wpn_tumbler_m' && Number(w.price) > 0);
  assert.match(adventureSourceClueForWeapon(priced.id), /^Sold at Adventure shipyards \([\d,]+ cr\)$/);
  assert.equal(adventureSourceClueForWeapon('wpn_not_real'), null);
  assert.equal(adventureSourceClueForHull('ship_saucer'), 'Clear Swarm Round 30, then buy at any Adventure shipyard');
  assert.match(adventureSourceClueForHull('ship_pelican'), /^Sold at Adventure shipyards \([\d,]+ cr\)$/);
  assert.equal(adventureSourceClueForHull('ship_not_real'), null);
});

test('swarmShopWindowEntries returns sorted rows with clues and wave facts', () => {
  const out = recordSwarmDiscovery(emptyCrossover(), {
    weaponIds: ['wpn_pulse_laser_s'], hullId: 'ship_kestrel', wave: 3,
  });
  const rows = swarmShopWindowEntries(out.crossover);
  assert.equal(rows.length, 2);
  const hull = rows.find((r) => r.kind === 'hull');
  const gun = rows.find((r) => r.kind === 'weapon');
  assert.equal(hull.defId, 'ship_kestrel');
  assert.equal(gun.defId, 'wpn_pulse_laser_s');
  assert.ok(hull.clue && gun.clue, 'every row carries its Adventure clue');
  assert.equal(gun.firstWave, 3);
  assert.deepEqual(swarmShopWindowEntries(emptyCrossover()), []);
});

// ── 2: pilot tree fantasies ──────────────────────────────────────────────────
const NEW_NODES = ['rigger_hummingbird', 'bruiser_cue_sight', 'juggernaut_dozer_blade',
  'conjurer_vortex', 'conjurer_shove_wave', 'conjurer_plow_scoop', 'conjurer_plow_sluice'];

test('all seven fantasy nodes exist in the tree and are live', () => {
  for (const id of NEW_NODES) {
    const node = PILOT_NODES.find((n) => n.id === id);
    assert.ok(node, `${id} exists in PILOT_NODES`);
    assert.ok(PILOT_LIVE_NODE_IDS.has(id), `${id} is live`);
    assert.ok(node.text.length > 10, `${id} carries its fantasy line`);
  }
});

test('the three bend groups lock their siblings mutually', () => {
  assert.equal(PILOT_BEND_GROUPS.length, 3);
  const pull = PILOT_BEND_GROUPS.find((g) => g.id === 'bend_pull');
  assert.deepEqual([...pull.bends], ['conjurer_implode', 'conjurer_vortex']);
  const shove = PILOT_BEND_GROUPS.find((g) => g.id === 'bend_shove');
  assert.deepEqual([...shove.bends], ['conjurer_heavy_shove', 'conjurer_shove_wave']);
  const plow = PILOT_BEND_GROUPS.find((g) => g.id === 'bend_plow');
  assert.deepEqual([...plow.bends], ['conjurer_plow_scoop', 'conjurer_plow_sluice']);

  const pilot = { nodes: ['conjurer_implode'], points: { conjurer: 6 } };
  assert.ok(lockedPilotNodeIds(pilot).has('conjurer_vortex'), 'taking Implode locks Vortex');
  const vortex = PILOT_NODES.find((n) => n.id === 'conjurer_vortex');
  assert.equal(isPilotCardEligible(vortex, pilot, null), false, 'the locked bend is never dealt');
  const implode = PILOT_NODES.find((n) => n.id === 'conjurer_implode');
  assert.equal(isPilotCardEligible(implode, { nodes: [], points: { conjurer: 6 } }, null), true,
    'the untouched sibling stays open');
});

test('Hummingbird: on the Line the ship and guns run a third faster; off it, nothing', () => {
  assert.equal(PILOT_HUMMINGBIRD_MULT, 1.3);
  const offLine = pilotState(['rigger_hummingbird']);
  assert.equal(swarmModFireRateScale(offLine), 1, 'no tether, no hummingbird');
  const onLine = pilotState(['rigger_hummingbird'], { tether: { active: true } });
  assert.ok(Math.abs(swarmModFireRateScale(onLine) - 1.3) < 1e-9, 'the guns wind a third faster on the Line');
  const noNode = pilotState([], { tether: { active: true } });
  assert.equal(swarmModFireRateScale(noNode), 1, 'the tether alone changes nothing');
});

test('Cue Sight: one more bounce previewed, harder rock hits', () => {
  assert.equal(pilotCueSightBounces(pilotState([])), 1);
  assert.equal(pilotCueSightBounces(pilotState(['bruiser_cue_sight'])), 2);
  const state = pilotState(['bruiser_cue_sight']);
  const entity = { id: 'pilot' };
  assert.ok(Math.abs(swarmWeaponImpulseScale(state, entity, 'wpn_railgun_m') - 1.15) < 1e-9,
    'the kick-gun hits rocks harder');
  assert.equal(swarmWeaponImpulseScale(pilotState([]), entity, 'wpn_railgun_m'), 1);
});

test('Dozer Blade: boosting rides the plow on the bow', () => {
  assert.equal(shouldAutoDozerPlow(pilotState(['juggernaut_dozer_blade']), null), false, 'no boost, no blade');
  const boosting = pilotState(['juggernaut_dozer_blade'], { boostActive: true });
  assert.equal(shouldAutoDozerPlow(boosting, null), true);
  assert.equal(shouldAutoDozerPlow(pilotState([], { boostActive: true }), null), false, 'boost without the node is just boost');
});

function pilotEntity(state) {
  return { id: 'pilot', pos: { x: 0, z: 0 }, rot: 0, team: 1 };
}

test('Vortex: the Pull well is wider, a touch stronger, twice as long', () => {
  const base = playerFieldSpec('well', pilotEntity(), pilotState([]));
  const bent = playerFieldSpec('well', pilotEntity(), pilotState(['conjurer_vortex']));
  assert.ok(Math.abs(bent.radius / base.radius - PILOT_VORTEX_RADIUS) < 1e-9);
  assert.ok(Math.abs(bent.strength / base.strength - PILOT_VORTEX_STRENGTH) < 1e-9);
  assert.ok(Math.abs(bent.durationS / base.durationS - PILOT_VORTEX_DURATION) < 1e-9, 'the maelstrom lasts twice as long');
});

test('Shockwave: the Shove sweeps wider and recharges a quarter faster', () => {
  const base = playerFieldSpec('repulsor', pilotEntity(), pilotState([]));
  const bent = playerFieldSpec('repulsor', pilotEntity(), pilotState(['conjurer_shove_wave']));
  assert.ok(Math.abs(bent.radius / base.radius - PILOT_SHOVE_WAVE_RADIUS) < 1e-9);
  assert.ok(Math.abs(bent.strength / base.strength - PILOT_SHOVE_WAVE_STRENGTH) < 1e-9);
  assert.ok(Math.abs(pilotPowerCooldownScale(pilotState(['conjurer_shove_wave']), 'shove') - 0.75) < 1e-9);
  assert.equal(pilotPowerCooldownScale(pilotState(['conjurer_shove_wave']), 'pull'), 1,
    'the recharge bend is Shove only');
  assert.equal(pilotPowerCooldownScale(pilotState([]), 'shove'), 1);
  assert.equal(pilotPowerCooldownScale(pilotState(['conjurer_quick_cast'])), 0.75,
    'the quick-cast read with no power argument is unchanged');
});

test('the Plow bends tune capacity, grip, launch and mass — and compose with Landslide', async () => {
  const { FIELD_DEFS } = await import('../src/core/fields/fieldDefs.js').catch(() => ({}));
  // plowTuning is module-private; shouldAutoDozerPlow is the public seam, so the tuning
  // contract is verified through the constants the spec pins: read them off the module source.
  const src = (await import('node:fs')).readFileSync('src/systems/plow.js', 'utf8');
  assert.match(src, /out\.capacity = out\.capacity \* 1\.5/, 'Deep Scoop catches half again as many');
  assert.match(src, /out\.dropDistance = out\.dropDistance \* 1\.35/, 'Deep Scoop holds them tighter');
  assert.match(src, /out\.launchSpeed = out\.launchSpeed \* 1\.5/, 'High Sluice fires half again as fast');
  assert.match(src, /out\.maxMass = out\.maxMass \* 1\.5/, 'High Sluice handles heavier rock');
  assert.match(src, /conjurer_avalanche/, 'Landslide still composes');
});

// ── 3: hangar carryover retirement ───────────────────────────────────────────
test('hangar stat carryover is retired; hull unlocks still apply (04_SWARM.md §5 / B30)', () => {
  // The retirement has no switch any more (DEAD-PATHS-1): the multipliers themselves are the
  // retired law — no hangar rank can inflate purse, prices, magnet reach or the hull.
  const hangar = migrateHangar({ ranks: { war_chest: 3, broker: 2, magnet: 2, plating: 4, shield: 4 } });
  assert.equal(purseBonusFor(hangar), 0);
  assert.equal(brokerMultiplier(hangar), 1);
  assert.equal(magnetMultiplier(hangar), 1);

  const state = {
    playerId: 'pilot',
    player: { ownedShips: [] },
    entities: new Map(),
  };
  const hull = { id: 'pilot', hull: 100, hullMax: 100, shield: 50, shieldMax: 50, data: {} };
  state.entities.set('pilot', hull);
  const bag = migrateHangar({ ranks: { plating: 4, shield: 4 }, ownedHulls: ['ship_pelican'] });
  applyHangarToPlayer(state, bag);
  assert.equal(hull.hullMax, 100, 'no hull inflation — the hull flies as the shipyard sold it');
  assert.equal(hull.shieldMax, 50, 'no shield inflation');
  assert.equal(hull.data.hangarApplied, true);
  assert.ok(state.player.ownedShips.some((row) => row.defId === 'ship_pelican'), 'bought hulls still unlock');
});

// ── 4: floor pacing ──────────────────────────────────────────────────────────
test('floor prices are the W4-1 pacing rows', () => {
  assert.deepEqual([...SWARM_TAP_PRICES], [900, 1400, 2000, 2800]);
  assert.equal(SWARM_FORGE_PRICE, 3500);
});
