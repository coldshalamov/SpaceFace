// Which encounters can this pilot meet right now? The pump, the slot redraw and the cadence
// backstop all ask here, so a shape that cannot fire is never the answer to an empty slot.
import { ENCOUNTERS, NAMED_CAPTAINS } from '../data/encounters.js';
import { sectorSecurityOf } from '../data/encounters/planning.js';
import { zonesForSector } from '../data/sectorZones.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { CADENCE_FALLBACK_SHAPE_ID, isHostileContact } from '../data/craftCadence.js';
import { openingHostileQuiet, openingQuiet } from '../onboarding/openingQuiet.js';
import {
  ENCOUNTER_SHAPE_BUDGET_PER_HOUR, ENCOUNTER_SHAPE_HOUR_SECONDS, encounterGrammarKey, ensureEncounterShapeMeter,
} from './encounterScripts.js';
import { nextMoralDebt } from './moralMemory.js';
import { firstHaulBlocksEncounterShape, firstHaulProtectionActive } from './firstHaulProtection.js';

export const SHAPE_UNSEEN_WEIGHT = 6;     // E6: shapes not yet met draw 6x

// Below this nobody flies a customs beat. Read when the encounter is due, never by the planner, so
// the seeded schedule stays as it was and a lawless scan's slot is redrawn as a real fight.
const POLICED_SECURITY = 0.25;

// The backstop owes a fight, so it draws only from the scripts whose squad comes for the pilot.
const BACKSTOP_SHAPES = Object.values(ENCOUNTERS).filter((enc) => isHostileContact(enc)
  && enc.tier === 'minor' && (enc.script === 'ambush' || enc.script === 'toll') && enc.zoneTypes.length);

/** The authored gates, read against live state. */
export function encounterGatesPass(director, shape, state, options = {}) {
  const g = shape.gates || {};
  // `externalOnly` means "an authored requester dispatches this" — EXCEPT for the DUST P1b
  // lane, whose append-only cohort (src/data/dustLane.js) is exactly the dark vignette
  // families that gate darkened. The option is passed by _pump for lane items only; every
  // authored-request path is unchanged.
  if (g.externalOnly && options.allowExternalOnly !== true) return false;
  // Until the first job is handed in nobody hails the pilot with a wager, a bargain or a countdown;
  // the authored opening raid is the one beat the rail itself teaches. A fight also waits for a
  // pilot who has taken other work, through openingHostileQuiet's own rule.
  if (shape.id !== 'opening_hauler_raid' && openingQuiet(state)
    && (shape.deck !== 'combat' || openingHostileQuiet(state))) return false;
  const sectorId = director._currentSectorId();
  const sector = SECTOR_BY_ID.get(sectorId);
  const completed = state.story && state.story.depthProgramEncounters
    && state.story.depthProgramEncounters.completed || {};
  if (g.uniqueOnce && completed[shape.id]) return false;
  if (g.blockAfterOutcome && completed[shape.id] && completed[shape.id].outcome === g.blockAfterOutcome) return false;
  // A second chapter must know its first happened: the named shape has to be in the
  // completed record (any outcome) before this shape can fire.
  if (g.requiresCompletedShape && !completed[g.requiresCompletedShape]) return false;
  if (Array.isArray(g.sectorIds) && !g.sectorIds.includes(sectorId)) return false;
  if (Number.isFinite(g.storyBeatMin) && ((state.story && state.story.beatIndex) | 0) < g.storyBeatMin) return false;
  if (!options.ignoreMinSectorTier
    && Number.isFinite(g.minSectorTier)
    && (!sector || (sector.tier | 0) < g.minSectorTier)) return false;
  if (g.requiredTech && !(state.player && Array.isArray(state.player.researchedNodes)
    && state.player.researchedNodes.includes(g.requiredTech))) return false;
  if (g.requiredPoiDiscovered) {
    const discovery = state.world && state.world.discovery && state.world.discovery[sectorId];
    const poi = discovery && discovery.pois && discovery.pois[g.requiredPoiDiscovered];
    if (!poi || poi.discovered !== true) return false;
    if (g.requirePriorPoiVisit) {
      const visits = state.story && state.story.depthProgramPoiVisits;
      const firstSeenAt = visits && visits[g.requiredPoiDiscovered] && visits[g.requiredPoiDiscovered].firstSeenAt;
      if (!Number.isFinite(firstSeenAt) || firstSeenAt >= (state.simTime || 0)) return false;
    }
  }
  if (g.moralDebtOnly && !nextMoralDebt(state)) return false;
  if (g.minCargoValue && director.cargoValue() < g.minCargoValue) return false;
  if (g.bountyOnly && (((state.player && state.player.bounty) | 0) <= 0)) return false;
  if (Number.isFinite(g.maxSecurity) && sectorSecurityOf(state) > g.maxSecurity) return false;
  if (Number.isFinite(g.minSecurity) && sectorSecurityOf(state) < g.minSecurity) return false;
  if (g.policedOnly && sectorSecurityOf(state) < POLICED_SECURITY) return false;
  if (g.claimsOnly) {
    const bodies = (state.claims && state.claims.bodies) || [];
    if (!bodies.some((b) => b && b.sectorId === sectorId)) return false;
  }
  if (g.namedPool) {
    const named = (state.encounterDirector && state.encounterDirector.named) || {};
    if (!NAMED_CAPTAINS.some((c) => { const n = named[c.id]; return !n || n.alive !== false; })) return false;
  }
  return true;
}

/** Could this shape start for this pilot now? Gates, plus everything that would only make a
 * freshly drawn shape wait: its cooldown, the first-haul truce, or a copy already in play. */
export function encounterEligibleNow(director, dir, shape, state, now) {
  if (now < (dir.cooldowns[shape.id] || 0)) return false;
  if (firstHaulProtectionActive(state) && firstHaulBlocksEncounterShape(shape)) return false;
  if (dir.pending.some((item) => item && item.shapeId === shape.id)) return false;
  if (Object.values(dir.live).some((live) => live && live.shapeId === shape.id)) return false;
  return encounterGatesPass(director, shape, state);
}

/** Draw one `{ enc, weight }` row whose fight can start now, favouring shapes this pilot has not
 * met. Authored guarantee beats keep their own day and are never a substitute. */
export function drawEligibleShape(director, dir, state, now, rows, rng) {
  const eligible = rows.filter(({ enc }) => isHostileContact(enc) && enc.earlyWindowGuaranteeDay == null
    && encounterEligibleNow(director, dir, enc, state, now));
  if (!eligible.length) return null;
  return weightedDraw(eligible, rng, ({ enc, weight }) => (
    weight * (dir.cooldowns[enc.id] == null ? SHAPE_UNSEEN_WEIGHT : 1)))();
}

/** Has this shape, met in this kind of place, used up the planner's own hourly shape budget? */
function shapeBudgetSpent(state, enc, zoneType, now) {
  const key = encounterGrammarKey(enc, zoneType);
  const hour = Math.floor(now / ENCOUNTER_SHAPE_HOUR_SECONDS);
  let met = 0;
  for (const seen of ensureEncounterShapeMeter(state).sightings) {
    if (seen.key === key && Math.floor(seen.t / ENCOUNTER_SHAPE_HOUR_SECONDS) === hour) met++;
  }
  return met >= ENCOUNTER_SHAPE_BUDGET_PER_HOUR;
}

/** The cadence backstop: a hostile shape that belongs in this sector and is not worn out, else
 * the drift raiders in lawless space, else null. Policed space with nothing eligible stays quiet. */
export function drawBackstopShape(director, dir, state, now, rng) {
  const zoneTypes = new Set(zonesForSector(director._currentSectorId()).map((zone) => zone.type));
  const rows = [];
  for (const enc of BACKSTOP_SHAPES) {
    const zoneType = enc.zoneTypes.find((type) => zoneTypes.has(type));
    if (zoneType && !shapeBudgetSpent(state, enc, zoneType, now)) rows.push({ enc, weight: enc.weight, zoneType });
  }
  const picked = drawEligibleShape(director, dir, state, now, rows, rng);
  if (picked) return picked;
  const fallback = ENCOUNTERS[CADENCE_FALLBACK_SHAPE_ID];
  return encounterEligibleNow(director, dir, fallback, state, now) ? { enc: fallback, zoneType: null } : null;
}

// Weighted pick over encounter shapes using their `weight`.
// A missed slot retries the same prices. Keep the original subtraction order
// (not cumulative thresholds) so floating-point boundary draws stay identical.
export function weightedDraw(list, rng, weightOf, weights = []) {
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    weights[i] = Math.max(0, Number(weightOf(list[i])) || 1);
    total += weights[i];
  }
  return () => {
    if (total <= 0) return list[0] || null;
    let r = rng() * total;
    for (let i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  };
}
