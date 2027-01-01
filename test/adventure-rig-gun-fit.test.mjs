// What the Adventure counter may promise for a Shot or Pierce rig, given the guns on that fit.
// The rank numbers still decide the sale, so a pilot can buy the rig before the gun.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { economy } from '../src/systems/economy.js';
import { ships, buildSlotList } from '../src/systems/ships.js';
import { buildWeaponList } from '../src/systems/shipSpec.js';
import { episodeRewardQuote } from '../src/systems/adventureEpisodes.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { MODULE_BY_ID } from '../src/data/modules.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RANK_PIERCE_ID, SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { adventureRigQuote } from '../src/combat/adventureAttackReaders.js';
import { hasSalvoGun } from '../src/combat/adventureSalvoView.js';
import { shipworksSlotComparison } from '../src/ui/station/shipworksComparison.js';

const TWIN_I = MODULE_BY_ID.get('mod_twin_mount_mk1');
const TWIN = MODULE_BY_ID.get('mod_twin_mount');
const CORE = MODULE_BY_ID.get('mod_piercing_core');
const BANK = MODULE_BY_ID.get('mod_bank_shot');
const BOLT = 'wpn_pulse_laser_s', BEAM = 'wpn_heavy_beam_l';
const FANS = ['wpn_micro_barrage_m', 'wpn_plasma_cone_s'];
const SHOT_IDLE = 'No fitted gun can add shots yet';
const PIERCE_IDLE = 'No fitted gun can pierce yet, but throws can';

/** One open slot after the guns, as the counter quotes it. */
const quote = (rig, ...fit) => adventureRigQuote(null, [...fit, null], fit.length, rig);

test('a full rack that cannot fire the rank gets no number, and still counts as a purchase', () => {
  const beam = WEAPONS.find(w => w.continuous && !w.emergentPrimitive);
  const cone = WEAPONS.find(w => w.coneHalfAngleDeg > 0);
  const mine = WEAPONS.find(w => w.tracking === 'deploy');
  const emergent = WEAPONS.find(w => w.emergentPrimitive);
  for (const gun of [beam, cone, mine, emergent]) {
    assert.deepEqual(quote(TWIN, gun.id, gun.id), { before: 0, after: 2, text: SHOT_IDLE, dormant: true }, gun.id);
    assert.deepEqual(quote(CORE, gun.id), { before: 0, after: 1, text: PIERCE_IDLE, dormant: true }, gun.id);
  }
  assert.equal(quote(TWIN, beam.id, mine.id, cone.id).dormant, true);
});

test('a fixed fan keeps its own bolt count but each of its bolts can pierce', () => {
  for (const fan of FANS) {
    assert.equal(quote(TWIN_I, fan).text, SHOT_IDLE, fan);
    assert.equal(quote(CORE, fan).text, 'Rank 0 → 1', fan);
  }
});

test('one gun that fires the rank keeps the number for the whole rack', () => {
  for (const other of [BEAM, ...FANS]) {
    assert.equal(quote(TWIN, other, BOLT).text, 'Shots 1 → 3', other);
    assert.equal(quote(CORE, other, BOLT).text, 'Rank 0 → 1', other);
  }
});

test('the cap is quoted exactly and a full cap says so on any rack', () => {
  assert.equal(quote(TWIN, BOLT, TWIN.id).text, 'Shots 3 → 4', 'a two rank rig adds the one rank left');
  for (const gun of [BOLT, BEAM]) {
    const full = quote(TWIN_I, gun, TWIN.id, TWIN_I.id);
    assert.deepEqual(full, { before: 3, after: 3, text: 'No rank gain', dormant: false }, gun);
  }
  const worse = adventureRigQuote(null, [BEAM, TWIN.id], 1, TWIN_I);
  assert.deepEqual([worse.before, worse.after, worse.text], [2, 1, 'No rank gain']);
  assert.equal(quote(CORE, 'wpn_railgun_m').text, 'Rank 2 → 3', 'the railgun brings two of its own');
  assert.equal(quote(CORE, 'wpn_railgun_m', CORE.id).text, 'No rank gain');
});

test('a loadout nobody can name keeps the plain quote, and other rigs are left alone', () => {
  assert.equal(quote(TWIN_I).text, 'Shots 1 → 2');
  assert.equal(quote(TWIN_I, 'mod_drill_amp').text, 'Shots 1 → 2');
  assert.equal(quote(TWIN_I, BEAM, 'wpn_from_a_removed_mod').text, 'Shots 1 → 2');
  assert.equal(adventureRigQuote(null, [null], 0, TWIN_I, []).text, SHOT_IDLE, 'a mount list with no gun is known');
  assert.equal(quote(BANK, BEAM).text, 'Rank 0 → 1');
  assert.equal(quote(MODULE_BY_ID.get('mod_drill_amp'), BEAM), null);
});

test('the counter and the flight readout agree on every gun in the catalog', () => {
  for (const { id } of WEAPONS) {
    const ship = { data: { weapons: [{ defId: id }] } };
    for (const [rig, rank] of [[TWIN_I, SWARM_RANK_SHOT_ID], [CORE, SWARM_RANK_PIERCE_ID]]) {
      const row = adventureRigQuote(null, [null], 0, rig, ship.data.weapons);
      assert.equal(row.dormant, !hasSalvoGun(ship, rank), `${id} / ${rig.id}`);
    }
  }
});

function shelf(shipId, guns, rig, owned = {}) {
  const def = SHIP_BY_ID.get(shipId);
  const slots = buildSlotList(def);
  const fittings = slots.map((slot, i) => guns[i] || null);
  const index = slots.findIndex(slot => slot.type === 'utility');
  const state = createGameState(3);
  state.player.ownedShips = [{ defId: shipId, fittings, ...owned }];
  state.player.activeShipIndex = 0;
  const fit = shipworksSlotComparison(state, def, fittings, index, 0).compareFit(rig);
  // What flight would mount from that same fit.
  const flown = { data: { weapons: buildWeaponList(def, fit.prospective, true, fit.derived,
    owned.legacyWeaponFallback !== false) } };
  return { ...fit, flown };
}

test('Shipworks asks the guns the hull really mounts', () => {
  const death = 'wpn_saucer_death_ray';
  for (const [label, hull, guns, owned, dormant] of [
    ['bolt gun', 'ship_hornet', [BOLT], {}, false],
    ['the Saucer battery fires from an empty mount', 'ship_saucer', [BEAM, BEAM], {}, false],
    ['a beam in the battery mount replaces it', 'ship_saucer', [BEAM, null, BEAM], {}, true],
    ['two beams', 'ship_warden', [BEAM, BEAM], {}, true],
    ['an old save with no gun still fires its starter', 'ship_kestrel', [], {}, false],
    ['a stripped hull fires nothing', 'ship_kestrel', [], { legacyWeaponFallback: false }, true],
  ]) {
    const row = shelf(hull, guns, TWIN_I, owned);
    assert.equal(row.rank.dormant, dormant, label);
    assert.equal(row.rank.dormant, !hasSalvoGun(row.flown), `${label}: flight agrees`);
    assert.match(row.chips, dormant ? /No fitted gun can add shots yet/ : /is-up">Shots 1 → 2/, label);
    if (dormant) assert.doesNotMatch(row.chips, /Shots \d/, label);
  }
  assert.ok(shelf('ship_saucer', [BEAM, null, BEAM], TWIN_I).flown.data.weapons.some(w => w.defId === death));
});

test('an idle rank is a plain chip: it takes a place in the row without posing as a gain', () => {
  const { chips } = shelf('ship_warden', [BEAM, BEAM], CORE);
  assert.ok(chips.includes(`<span class="sx-modrow__chip">${PIERCE_IDLE}</span>`), chips);
  assert.ok(chips.match(/sx-modrow__chip/g).length <= 3);
});

test('a beam pilot can buy the rig for later, and only a full cap is refused', () => {
  const state = createGameState(5);
  const bus = createBus();
  const helpers = { spawnEntity(spec) {
    const e = { ...spec, id: state.entities.size + 1, alive: true };
    state.entities.set(e.id, e);
    return e;
  } };
  const ctx = { state, bus, helpers, registry: { get: name => ({ ships, economy })[name] } };
  economy.init(ctx);
  ships.init(ctx);
  economy.newGame();
  ships.newGame({ unfittedHullId: 'ship_warden' });
  const hull = state.player.ownedShips[state.player.activeShipIndex];
  const slots = buildSlotList(SHIP_BY_ID.get(hull.defId));
  hull.fittings = slots.map((slot, i) => (i < 2 ? BEAM : null));
  const utility = slots.flatMap((slot, i) => (slot.type === 'utility' ? [i] : []));
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  state.player.credits = 10000;
  const refused = [];
  bus.on('module:fitRefused', p => refused.push(p.reason));
  const buy = index => bus.emit('ui:buyModule', { defId: TWIN_I.id, fitSlotIndex: index });

  assert.equal(adventureRigQuote(state.player.pilot, hull.fittings, utility[0], TWIN_I).dormant, true);
  hull.fittings[utility[1]] = TWIN.id;
  hull.fittings[utility[2]] = TWIN.id;
  buy(utility[0]);
  assert.deepEqual(refused, ['no_rank_gain']);
  assert.equal(state.player.credits, 10000);

  hull.fittings[utility[1]] = hull.fittings[utility[2]] = null;
  buy(utility[0]);
  assert.deepEqual(refused, ['no_rank_gain'], 'the idle rank is not refused');
  assert.equal(hull.fittings[utility[0]], TWIN_I.id);
  assert.equal(state.player.credits, 10000 - TWIN_I.shopOffers.station_helios.price);
});

test('an episode pays cash instead of a rig only at the cap, whatever the guns', () => {
  const row = ADVENTURE_EPISODES.find(e => e.rewardItemId === TWIN.id && e.salvageCr);
  const pay = fittings => episodeRewardQuote({ player: { activeShipIndex: 0, ownedShips: [{ fittings }] } }, row).salvageCr;
  for (const gun of [BOLT, BEAM]) {
    assert.equal(pay([gun]), 0, gun);
    assert.equal(pay([gun, TWIN.id, TWIN_I.id]), row.salvageCr, gun);
  }
});
