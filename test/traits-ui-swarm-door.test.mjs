// TRAITS-UI-1 — the Swarm door's ship choice is the New Game trio, read from the one list both
// doors share, with the Saucer kept as the locked exotic (never a fourth ring choice). The bars are
// the mode's own numbers: the Swarm profile over the hull + chosen opening gun.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { shipStatSheet } from '../src/ui/ship/shipStats.js';
import {
  swarmDoorFittings, swarmDoorRoleWord, swarmDoorStarterCards, swarmDoorStarterSheet,
  swarmDoorExotic,
} from '../src/ui/swarmDoorTraits.js';

const SWARM_PLAYER = { combatProfile: 'crucible', isPlayer: true };

test('the door offers exactly the three New Game starters, in the list order', () => {
  const cards = swarmDoorStarterCards();
  assert.equal(cards.length, 3, 'the trio, not the 14-hull roster');
  assert.deepEqual(cards.map((card) => card.starterId), NEW_GAME_STARTERS.map((starter) => starter.id));
  assert.deepEqual(cards.map((card) => card.shipId), NEW_GAME_STARTERS.map((starter) => starter.shipId));
  for (const card of cards) {
    assert.ok(card.name, `${card.starterId} has its name from the list`);
    assert.ok(card.role, `${card.name} carries a role word`);
    assert.ok(card.sheet, `${card.name} carries the six-stat sheet`);
    assert.equal(card.sheet.stats.length, 6);
    assert.ok(card.sheet.stats.every((stat) => stat.value >= 1 && stat.value <= 10));
    assert.ok(card.massT > 0, 'the ring needs a mass to answer the hand');
  }
});

test('the door bars are the Swarm profile over the real launch fit', () => {
  NEW_GAME_STARTERS.forEach((starter) => {
    const expected = shipStatSheet({
      shipId: starter.shipId,
      fittings: swarmDoorFittings(starter),
      player: SWARM_PLAYER,
    });
    const card = swarmDoorStarterCards().find((entry) => entry.starterId === starter.id);
    assert.deepEqual(
      card.sheet.stats.map((stat) => [stat.id, stat.value, stat.tenths]),
      expected.stats.map((stat) => [stat.id, stat.value, stat.tenths]),
      `${starter.name}: the door reads the run's derived block`,
    );
    // The launch fit is the hull plus one opening gun, not Adventure's starter kit.
    assert.equal(swarmDoorFittings(starter).filter(Boolean).length, 1, `${starter.name}: one free gun`);
  });
});

test('changing the starting gun moves the door sheet', () => {
  const starter = NEW_GAME_STARTERS[0];
  const slug = swarmDoorStarterSheet(starter, 'wpn_autocannon_s');
  const bolt = swarmDoorStarterSheet(starter, 'wpn_pulse_laser_s');
  assert.ok(slug && bolt);
  const changed = slug.stats.some((stat, index) => stat.tenths !== bolt.stats[index].tenths);
  assert.ok(changed, 'the six bars answer the gun choice, not just the hull');
});

test('the role word comes from the starter data and follows a retuned field', () => {
  for (const starter of NEW_GAME_STARTERS) {
    assert.equal(swarmDoorRoleWord(starter), starter.role || starter.roleWord || starter.archetype || starter.tag);
  }
  assert.equal(swarmDoorRoleWord({ tag: 'Skater', role: 'Balanced' }), 'Balanced');
  assert.equal(swarmDoorRoleWord({ tag: 'Skater' }), 'Skater');
});

test('the Saucer goal appears only after the flight', () => {
  assert.equal(swarmDoorExotic(), null);
  const exotic = swarmDoorExotic({ crossover: { saucerFlown: true } });
  assert.ok(exotic, 'the earned hull is the door goal');
  assert.equal(exotic.hullId, 'ship_saucer');
  assert.equal(exotic.name, 'Saucer');
  assert.equal(exotic.earned, false, 'a clean profile has not earned it');
  assert.equal(exotic.earnText, 'Clear Round 10.');
  assert.ok(!swarmDoorStarterCards().some((card) => card.shipId === exotic.hullId));
});
