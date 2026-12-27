import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { SHIPS } from '../src/data/ships.js';
import { MODULES } from '../src/data/modules.js';
import { WEAPONS } from '../src/data/weapons.js';
import { buildSlotList, mountRefusal } from '../src/data/rigShelves.js';
import { quoteRigParts, rigPurchaseLine } from '../src/ui/station/outfittingGuidance.js';
import { createRigShelf } from '../src/ui/screens/rig.js';
import { shipStatSheet } from '../src/ui/ship/shipStats.js';
import { installDom } from './helpers/mini-dom.mjs';

test('the live Rig strip requotes allied hardware, shortage and funded install without touching the ship', t => {
  const { document, restore } = installDom();
  t.after(restore);
  const hull = SHIPS.find(h => buildSlotList(h).some(s => s.type === 'utility' && s.size === 'M'));
  const slots = buildSlotList(hull);
  const slotIndex = slots.findIndex(s => s.type === 'utility' && s.size === 'M');
  const fittings = Array(slots.length).fill(null);
  const part = MODULES.find(d => d.id === 'mod_sanction_spool');
  const state = createGameState(42);
  state.player.ownedShips = [{ defId: hull.id, fittings }];
  state.player.credits = part.price - 103;
  const { factionId, minRep } = part.exclusivity;
  state.factions[factionId] = { rep: minRep - 1 };
  const shelf = () => quoteRigParts(state, [part], slots, fittings, hull, 'station_helios');
  let prices = shelf();
  const fitted = { sheet: shipStatSheet({ shipId: hull.id, fittings, player: state.player }) };
  const header = document.createElement('header');
  const rig = createRigShelf({
    host: header, fitted, columns: true,
    preview(quote) {
      const testFit = fittings.slice();
      testFit[slotIndex] = part.id;
      return { sheet: shipStatSheet({ shipId: hull.id, fittings: testFit, player: state.player }), word: rigPurchaseLine(quote) };
    },
    paint: p => p.word || 'Empty',
  });
  const strip = header.querySelector('.sf-rig__strip');
  const focus = () => rig.focus(prices.byId.get(part.id));
  focus();
  assert.match(strip.textContent, /Allied/);
  assert.doesNotMatch(strip.textContent, /103 cr/);
  assert.equal(prices.stale(), false);
  state.factions[factionId].rep = minRep;
  assert.equal(prices.stale(), true);
  prices = shelf();
  focus();
  assert.ok(prices.byId.get(part.id).disabled);
  // A separator is tied to the reading before it (a word joiner ahead of each dot), so no line can open
  // on "· Handling"; the wording is read without it.
  const words = () => strip.textContent.replace(/\u2060/g, '');
  assert.match(words(), /88,000 cr · Need 103 cr more.*Mass.*→.*Handling/);
  assert.match(strip.querySelector('.sf-rig__status').textContent, /Need 103 cr more/);
  assert.deepEqual([...strip.querySelectorAll('.sf-rig__reading')].map(cell => cell.textContent.split(' ')[0]),
    ['Mass', 'Handling', 'DPS']);
  assert.equal(strip.textContent.split('·').length - 1, (strip.textContent.match(/ \u2060· /g) || []).length);
  state.player.credits += 103;
  assert.equal(prices.stale(), true);
  prices = shelf();
  focus();
  assert.equal(prices.byId.get(part.id).disabled, false);
  assert.doesNotMatch(strip.textContent, /Need/);
  rig.clear();
  assert.doesNotMatch(strip.textContent, /88,000|→/);
  assert.ok(fittings.every(f => f === null));
});

test('a physical refusal beats missing credits on the wrong hardpoint', () => {
  const slot = SHIPS.flatMap(buildSlotList).find(s => s.facing === 'turret' && s.size === 'L');
  const missile = WEAPONS.find(d => d.id === 'wpn_missile_rack_m');
  const refusal = mountRefusal(slot, missile);
  const prices = quoteRigParts({ player: { credits: 0 } }, [missile], [slot], [], null, 'station_helios');
  assert.match(refusal, /fixed hardpoint/);
  assert.equal(rigPurchaseLine(prices.byId.get(missile.id), refusal), refusal);
});
