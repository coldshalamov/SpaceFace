// §22 F10 — the three starter cards speak the stat sheet and the mass the sim derives.
import assert from 'node:assert/strict';
import test from 'node:test';

import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { fittingsFromDefaultModules, getDerivedStats } from '../src/systems/ships.js';
import { shipStatSheet } from '../src/ui/ship/shipStats.js';
import { starterAirCard } from '../src/ui/starterAirCard.js';

test('each starter card carries that hull derived mass and its own sheet label', () => {
  const labels = new Set();
  for (const starter of NEW_GAME_STARTERS) {
    const card = starterAirCard(starter);
    const fittings = fittingsFromDefaultModules(starter.shipId, starter.fittedModules);
    const derived = getDerivedStats(starter.shipId, fittings, null);
    const sheet = shipStatSheet({ shipId: starter.shipId, fittings });
    assert.equal(card.massT, Math.round(derived.operationalMass));
    assert.deepEqual(card.sheet, sheet);
    assert.equal(card.railLabel, `${sheet.roleLabel} \u00b7 ${sheet.identity.label}`);
    labels.add(card.railLabel);
  }
  assert.equal(labels.size, 3, 'no two starters share a whole rail label');
});
