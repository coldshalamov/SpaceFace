// §22 F10 — the three starters say what they are for, in the numbers the sim already derives.

import { fittingsFromDefaultModules, getDerivedStats } from '../systems/shipSpec.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { shipStatSheetFromDerived } from './ship/shipStats.js';

const ROLE = Object.freeze({
  starter_hitch: 'Lives on the line',
  starter_mule: 'Drives through the pack',
  starter_wasp: 'Burns past and fires back',
});

export function starterAirCard(starter) {
  const fittings = fittingsFromDefaultModules(starter.shipId, starter.fittedModules || []);
  const derived = getDerivedStats(starter.shipId, fittings, null);
  const massT = Math.round(Number(derived.operationalMass) || 0);
  const role = ROLE[starter.id] || 'Flies its own job';
  // P1 — the card carries the one stat sheet, so the starter choice and the ship screen speak the
  // same six numbers. Its rail label is the sheet's authored class beside its build word, exactly
  // as the dock and flight sheets print them, so two starters can never share a whole label.
  const def = SHIP_BY_ID.get(starter.shipId);
  const sheet = def ? shipStatSheetFromDerived(def, fittings, derived) : null;
  return {
    role,
    // Both the carousel's spin and the loaded mass beside the guns use this fit.
    massT,
    sheet,
    identity: sheet ? sheet.identity.label : null,
    railLabel: sheet ? `${sheet.roleLabel} \u00b7 ${sheet.identity.label}` : null,
  };
}
