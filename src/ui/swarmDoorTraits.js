// TRAITS-UI-1 — the Swarm door's three starters, read from the ONE list both doors share.
//
// The owner asked for a recognizable ship system on Swarm's door. The trio is not a second
// roster: it is `NEW_GAME_STARTERS` from `src/data/newGameDefaults.js`, the same list Adventure's
// New Game ring reads. That list owns the names, role words, starter fits and, when the ship work
// ships one, each hull's Swarm profile. Change the list — a retuned role word, a different heavy
// hull — and the Swarm door follows without an edit here.
//
// THE NUMBERS ARE THE MODE'S OWN. A Swarm run starts a bare hull with one free opening gun, and
// SHIP-TRIAD-1's Swarm profile scales that hull's plating and damage to Swarm's budget. So the
// sheet beside the ring is `shipStatSheet()` over the actual launch fit (hull + chosen opening
// gun) with a `combatProfile: 'crucible'` player — the same derived block the run flies. Change
// the starting gun and the bars move; that is the gear story the owner asked for, before launch.
// Adventure's starter fit stays Adventure's: each door shows the power level its own run uses.
//
// `starterAirCard` is still the mass source (the yard ring's spin feel); its sheet is not used for
// the Swarm bars because it is the Adventure fit.

import { NEW_GAME_STARTERS } from '../data/newGameDefaults.js';
import { SHIPS } from '../data/ships.js';
import { buildSlotList, fittingsFromDefaultModules } from '../systems/ships.js';
import { shipStatSheet } from './ship/shipStats.js';
import { starterAirCard } from './starterAirCard.js';
import { SWARM_DEFAULT_GUN_ID, crucibleHullChoices, swarmOpeningGuns } from './crucibleLaunch.js';

const STARTER_BY_ID = new Map(NEW_GAME_STARTERS.map((starter) => [starter.id, starter]));
const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));

/** The starter's own role word, falling back to the authored tag the list has always carried. */
export function swarmDoorRoleWord(starter) {
  if (!starter) return '';
  for (const value of [starter.role, starter.roleWord, starter.archetype, starter.tag]) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text) return text;
  }
  return '';
}

/** The player shape the Swarm derived block reads: the run's combat profile, not Adventure's. */
export function swarmDoorPlayerFor(starter) {
  return starter && starter.swarmProfile ? { combatProfile: 'crucible', isPlayer: true } : null;
}

/**
 * The fit the door's sheet describes.
 *
 * A starter that ships a Swarm-only fitting profile (`swarmFittedModules` or
 * `swarmProfile.fittedModules`) uses that. Otherwise it is the real Swarm launch fit: the hull's
 * slots with the chosen opening gun in the slot the run will fit it to, everything else empty.
 * No Adventure starter module is counted that the Swarm run will not carry.
 */
export function swarmDoorFittings(starter, gunDefId = SWARM_DEFAULT_GUN_ID) {
  if (!starter || !starter.shipId) return [];
  const swarmModules = Array.isArray(starter.swarmFittedModules)
    ? starter.swarmFittedModules
    : (starter.swarmProfile && Array.isArray(starter.swarmProfile.fittedModules)
      ? starter.swarmProfile.fittedModules
      : null);
  if (swarmModules) {
    return fittingsFromDefaultModules(starter.shipId, swarmModules);
  }
  const ship = SHIP_BY_ID.get(starter.shipId);
  if (!ship) return [];
  const slots = buildSlotList(ship);
  const fittings = new Array(slots.length).fill(null);
  const guns = swarmOpeningGuns(starter.shipId);
  const gun = guns.find((entry) => entry.defId === gunDefId)
    || guns.find((entry) => entry.defId === SWARM_DEFAULT_GUN_ID)
    || guns[0]
    || null;
  if (gun && Number.isInteger(gun.slotIndex) && gun.slotIndex >= 0 && gun.slotIndex < fittings.length) {
    fittings[gun.slotIndex] = gun.defId;
  }
  return fittings;
}

/** The six-stat sheet the Swarm door prints for one starter and starting gun. */
export function swarmDoorStarterSheet(starter, gunDefId = SWARM_DEFAULT_GUN_ID) {
  if (!starter || !starter.shipId) return null;
  return shipStatSheet({
    shipId: starter.shipId,
    fittings: swarmDoorFittings(starter, gunDefId),
    player: swarmDoorPlayerFor(starter),
  });
}

/**
 * One card per starter, in the list's own order. Each carries the six-stat sheet for the default
 * opening gun, the role word, and the mass the yard ring answers with. The trio is exactly the
 * starters: no other hull joins them.
 */
export function swarmDoorStarterCards() {
  return NEW_GAME_STARTERS.map((starter) => {
    const card = starterAirCard(starter);
    return Object.freeze({
      starterId: starter.id,
      shipId: starter.shipId,
      name: starter.name,
      role: swarmDoorRoleWord(starter),
      blurb: starter.blurb || '',
      line: starter.line || '',
      // TRAITS-UI-1 continue #2: the one-line strength/weakness printed under the bars. It lives
      // on the starter so both doors read the same sentence from the one list.
      summary: starter.summary || '',
      massT: Math.round(Number(card && card.massT) || 0),
      sheet: swarmDoorStarterSheet(starter),
    });
  });
}

/** The door's one card for a hull id, or null. */
export function swarmDoorCardForHull(hullId, cards = swarmDoorStarterCards()) {
  return (Array.isArray(cards) ? cards : []).find((card) => card.shipId === hullId) || null;
}

/** The starter definition behind a door card id, or null. */
export function swarmDoorStarterById(starterId) {
  return STARTER_BY_ID.get(starterId) || null;
}

/** The sheet for a card id at the currently chosen gun; null for an unknown id. */
export function swarmDoorSheetForStarterId(starterId, gunDefId = SWARM_DEFAULT_GUN_ID) {
  return swarmDoorStarterSheet(STARTER_BY_ID.get(starterId) || null, gunDefId);
}

/**
 * The whole offered set at one starting gun: the exact sheets the door's bars are compared
 * against. Every sheet is built from the same raw readings `shipStatSheet()` derives; the
 * comparison band is a presentation scale over these, never a second calculator.
 */
export function swarmDoorComparisonSheets(gunDefId = SWARM_DEFAULT_GUN_ID) {
  return NEW_GAME_STARTERS
    .map((starter) => swarmDoorStarterSheet(starter, gunDefId))
    .filter(Boolean);
}

/**
 * The locked exotic the owner wants kept as a goal: the Saucer, which a Swarm run earns. It is not
 * part of the trio and never becomes a fourth ring choice; its plate says whether this pilot has
 * the earn and, if not, what opens it.
 */
export function swarmDoorExotic() {
  const choice = crucibleHullChoices().find((entry) => entry && entry.swarmEarned);
  if (!choice) return null;
  return Object.freeze({
    hullId: choice.hullId,
    name: choice.name || 'Saucer',
    earned: !!choice.earned,
    earnText: choice.earnText || 'Earned in a Swarm run.',
    earnId: choice.swarmEarned || null,
  });
}
