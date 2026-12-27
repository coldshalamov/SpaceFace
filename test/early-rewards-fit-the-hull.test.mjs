// The first ten jobs pay in parts. A part the hull left the yard with, one already paid, or one
// the hull has no mount for changes nothing about the next flight, so none may be a reward.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { FIRST_BOARD_TICKETS, starterJobForShip } from '../src/data/starterJobs.js';
import { STORY_PARTS } from '../src/data/storyParts.js';
import { WEAPONS } from '../src/data/weapons.js';
import { CAREER_ORIGIN_CONTRACTS, originRoleKitFor } from '../src/careers/origins/careerOriginContracts.js';
import { issuedProvenance, quoteModuleSale } from '../src/shipjack/componentProvenance.js';
import { missions } from '../src/systems/missions.js';
import { buildSlotList, fits, fittingsFromDefaultModules, outfitBudgetBlocker, ships } from '../src/systems/ships.js';

const DEFS = new Map([...MODULES, ...WEAPONS].map((def) => [def.id, def]));

function boot(starter) {
  const sim = createSimulation({ seed: 4242, systems: [ships, missions], updateOrder: [] });
  const { state } = sim;
  sim.registry.get('ships').newGame();
  Object.assign(state.player.ownedShips[0], { defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules) });
  state.mode = 'station';
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  state.world.currentSectorId = 'sector_helios_prime';
  const parts = [];
  sim.bus.on('story:partGranted', (part) => parts.push(part));
  return { sim, state, parts, ships: sim.registry.get('ships'), missions: sim.registry.get('missions'),
    ship: state.player.ownedShips[state.player.activeShipIndex || 0] };
}

/** The story pays through the beat's own advance, never by setting a flag. */
function payBeat(h, beatIndex) {
  h.state.story.beatIndex = beatIndex;
  h.missions._advanceStory(STORY_BEATS[beatIndex]);
  return h.parts.at(-1);
}

function held(state) {
  return [...state.player.moduleInventory.map((item) => item.defId),
    ...state.player.ownedShips.flatMap((ship) => ship.fittings.filter(Boolean))];
}

/** The mounts this hull could put a part in within its own weight and room. */
function mounts(shipId, fittings, defId) {
  const hull = SHIPS.find((ship) => ship.id === shipId);
  return buildSlotList(hull).flatMap((slot, index) => {
    const next = fittings.slice();
    next[index] = defId;
    return fits(slot, DEFS.get(defId)) && !outfitBudgetBlocker(hull, next) ? [index] : [];
  });
}

test('every part paid in the first ten jobs is new to the hull and mounts on it', () => {
  for (const starter of NEW_GAME_STARTERS) {
    const h = boot(starter);
    try {
      const owned = new Set(held(h.state));
      const rewards = [];
      const check = (what, defId) => {
        assert.ok(DEFS.has(defId), `${what}: ${defId} is a real part`);
        assert.ok(!owned.has(defId), `${starter.name}, ${what}: already carries ${defId}`);
        assert.ok(mounts(starter.shipId, h.ship.fittings, defId).length, `${starter.name}, ${what}: cannot mount ${defId}`);
        rewards.push(defId);
      };
      for (const beat of STORY_BEATS.slice(0, 3)) {
        assert.equal(/^(mod|wpn)_/.test(String(beat.reward.unlock)), false, 'a paid part comes from storyParts, where the hull is known');
        if (!beat.reward.part) continue;
        const before = new Set(held(h.state));
        const part = payBeat(h, beat.beat);
        assert.ok(!before.has(part.defId));
        check(`${beat.id} reward`, part.defId);
        assert.ok(part.line && part.line.split(/\s+/).length <= 12 && part.note, 'one short line and where the part is');
        owned.add(part.defId);
        const blockers = mounts(starter.shipId, h.ship.fittings, part.defId)
          .map((slotIndex) => h.ships.moduleFitBlocker({ slotIndex, def: DEFS.get(part.defId) }));
        assert.ok(blockers.includes(null), `${starter.name} may fit ${part.defId} with no research stop: ${blockers[0]?.text}`);
      }
      assert.equal(rewards.length, 2);
      // The bar's three careers each pay a kit; any one of them can be the pilot's first.
      for (const careerId of Object.keys(CAREER_ORIGIN_CONTRACTS)) {
        check(`${careerId} kit`, originRoleKitFor(careerId, h.state.player).defId);
      }
      // Jobs that hand over a part would name it; the chain and the first board pay credits.
      for (const job of [...starterJobForShip(starter.shipId).steps, ...FIRST_BOARD_TICKETS]) {
        assert.ok(job.rewardCr > 0, job.title);
        for (const key of ['rewardModule', 'unlock', 'part']) if (job[key]) check(job.title, job[key]);
      }
    } finally { h.sim.dispose(); }
  }
});

test('the first payment is bolted on at the desk, and it is a different move for each hull', () => {
  const first = new Set();
  for (const starter of NEW_GAME_STARTERS) {
    const h = boot(starter);
    try {
      const stock = h.ship.fittings.slice();
      const part = payBeat(h, 0);
      first.add(part.defId);
      const slot = h.ship.fittings.indexOf(part.defId);
      assert.ok(slot >= 0, `${starter.name} flies out with ${part.defId} fitted`);
      assert.ok(h.state.player.moduleInventory.some((item) => item.defId === stock[slot]), 'the part it replaced is in the hold');
      assert.match(part.note, /^Fitted\. .+ is safe in Shipworks\.$/);
      const spare = h.state.player.moduleInventory.find((item) => item.defId === stock[slot]);
      assert.match(quoteModuleSale(h.state, spare).reason, /Issued by Helios/, 'the swapped-out yard part is a spare, not a payday');
      assert.ok(h.ship.fittings.includes(starterJobForShip(starter.shipId).requiredModule), 'the hull can still take its own jobs');

      // The next job on the board is one it helps with, and says so.
      h.state.missions.boards = {};
      const board = h.missions.ensureBoard('station_helios').slots;
      const next = board.find((offer) => offer.source === 'starterJob');
      const step = starterJobForShip(starter.shipId).steps[0];
      assert.equal(step.withPart.defId, part.defId);
      assert.equal(next.params.starterStep, 1);
      assert.ok(next.brief.endsWith(step.withPart.line), next.brief);

      // It can come off and go back on with no research, but nobody buys it.
      assert.equal(h.ships.unfitModule({ shipIndex: 0, slotIndex: slot }), true);
      const item = h.state.player.moduleInventory.find((row) => row.defId === part.defId);
      assert.match(quoteModuleSale(h.state, item).reason, /Issued by Kessler/);
      h.missions.ensureBoard('station_helios');
      assert.equal(h.missions.ensureBoard('station_helios').slots.find((offer) => offer.id === next.id).brief.includes(step.withPart.line),
        false, 'the board does not talk about a part that is not on the ship');
      assert.equal(h.ships.fitModule({ shipIndex: 0, slotIndex: slot, instanceId: item.instanceId }), true);
    } finally { h.sim.dispose(); }
  }
  assert.equal(first.size, NEW_GAME_STARTERS.length);
});

test('a pilot who changed the mount or bought the part first still gets something new', () => {
  const hitch = NEW_GAME_STARTERS.find((starter) => starter.shipId === 'ship_kestrel');
  const h = boot(hitch);
  try {
    const slot = h.ship.fittings.indexOf('mod_drill_amp');
    h.ship.fittings[slot] = 'mod_winch_hd';
    const part = payBeat(h, 0);
    assert.equal(part.defId, 'mod_swing_drive_s');
    assert.equal(h.ship.fittings[slot], 'mod_winch_hd', 'their own fit is left alone');
    assert.match(part.note, /Saved in Shipworks/);
  } finally { h.sim.dispose(); }
  const rich = boot(hitch);
  try {
    rich.ships.grantModule({ defId: 'mod_swing_drive_s', reason: 'test' });
    assert.notEqual(payBeat(rich, 0).defId, 'mod_swing_drive_s');
  } finally { rich.sim.dispose(); }
});

test('an older save keeps the part it was paid and is not paid again', () => {
  const h = boot(NEW_GAME_STARTERS[0]);
  try {
    h.state.story.flags = { part_granted_mod_mining_laser_s: true };
    const before = held(h.state).length;
    h.state.story.beatIndex = 0;
    h.missions._advanceStory(STORY_BEATS[0]);
    assert.equal(h.parts.length, 0);
    assert.equal(held(h.state).length, before);
  } finally { h.sim.dispose(); }
  assert.equal(STORY_PARTS.rook.legacyDefId, 'wpn_pulse_laser_s');
  assert.equal(issuedProvenance('KESSLER').label, 'Issued by Kessler');
});

test('two-iron work is one ticket in the whole opening, and the rest use the ship', () => {
  const opening = [...NEW_GAME_STARTERS.flatMap((starter) => starterJobForShip(starter.shipId).steps), ...FIRST_BOARD_TICKETS];
  assert.equal(opening.filter((job) => job.type === 'mining_quota').length, 1);
  assert.deepEqual(starterJobForShip('ship_kestrel').steps.map((step) => step.type),
    ['tow_recovery', 'mining_quota', 'demolition', 'rescue_under_fire']);
});
