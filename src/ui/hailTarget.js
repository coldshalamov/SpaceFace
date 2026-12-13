// The one rule for "hail with nobody selected": talk to the nearest ship or drone in range that
// will actually answer. Holding Alt (commsRadial) and tapping the HUD HAIL chip
// (contactHailPrompt) both read it here, so the key and the chip can never disagree about who
// the player is talking to.

import {
  CONTACT_HAIL_RANGE,
  CONTACT_HAIL_REQUEST_TTL_S,
  contactHailAvailability,
  createContactHailOffer,
} from '../data/contactHail.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { laneInputWrite } from '../core/simLaneCommands.js';

function entityById(state, id) {
  if (!state || id == null) return null;
  if (state.entities && typeof state.entities.get === 'function') return state.entities.get(id) || null;
  return null;
}

// Nearest ship/drone whose channel answers with at least one action. Read-only: unlike a hail
// request it never writes the selection, so the caller decides when the pilot's bracket moves.
function nearestAnsweringHailAvailability(state) {
  const playerEntity = entityById(state, state && state.playerId);
  if (!playerEntity || !playerEntity.pos || !state || !state.player) return null;
  let bestId = null;
  let bestAvailability = null;
  let bestDistance = Infinity;
  // A contact whose answer carries the player's ticket (the first job's seam cutter offering Mark
  // first iron) wins over a nearer hull that only says hello: on the claim the fence salvor and
  // the freight pocket sit closer to the pilot than the cutter the ticket names.
  let bestTicket = false;
  const candidates = indexedShipLikeScan(state);
  const now = Number(state.simTime) || 0;
  const px = Number(playerEntity.pos.x) || 0;
  const pz = Number(playerEntity.pos.z) || 0;
  const rangeSq = CONTACT_HAIL_RANGE * CONTACT_HAIL_RANGE;
  // One probe per scan: the same read-only copy of the state with the selection pointed at each
  // candidate in turn (copying the whole state once per candidate was most of this scan's cost).
  let probeState = null;
  for (const candidate of candidates) {
    if (!candidate || candidate.alive === false || (candidate.type !== 'ship' && candidate.type !== 'drone')) continue;
    const dx = (Number(candidate.pos && candidate.pos.x) || 0) - px;
    const dz = (Number(candidate.pos && candidate.pos.z) || 0) - pz;
    const distanceSq = dx * dx + dz * dz;
    if (!(distanceSq <= rangeSq)) continue;
    const distance = Math.sqrt(distanceSq);
    if (probeState === null) probeState = { ...state, player: { ...state.player } };
    probeState.player.targetId = candidate.id;
    const availability = contactHailAvailability(probeState);
    if (!availability.enabled) continue;
    const offer = createContactHailOffer(probeState, availability, '__probe__', now + CONTACT_HAIL_REQUEST_TTL_S);
    if (!offer || !Array.isArray(offer.actions) || offer.actions.length === 0) continue;
    const ticket = !!offer.firstIronHail;
    if ((ticket && !bestTicket) || (ticket === bestTicket && distance < bestDistance)) {
      bestDistance = distance;
      bestId = candidate.id;
      bestAvailability = availability;
      bestTicket = ticket;
    }
  }
  if (bestId == null || !bestAvailability) return null;
  return bestTicket ? { ...bestAvailability, firstIron: true } : bestAvailability;
}

/**
 * The nearest answering contact when the player has not chosen a ship to talk to, else null.
 * Holding hail already works this way: a rock, wreck or crate under the bracket (Shift-Tab picks
 * those) is not someone to talk to, so it must not turn HAIL dead beside a ship that would answer
 * (the first job's seam cutter). In a live arena run (Swarm) any selection is a throw being lined
 * up: never steal it there. Returns the availability (with its targetId) and never writes state.
 */
export function hailFallbackAvailability(state) {
  if (!state || !state.player) return null;
  const availability = contactHailAvailability(state);
  if (availability && availability.enabled) return null;
  const chosen = state.player.targetId != null ? entityById(state, state.player.targetId) : null;
  const choseShip = !!chosen && (chosen.type === 'ship' || chosen.type === 'drone');
  const liveArena = !!(state.run && state.run.kind === 'survival' && state.run.phase !== 'inactive');
  if (liveArena) return state.player.targetId != null ? null : nearestAnsweringHailAvailability(state);
  // The ticket names the seam cutter anywhere in hail range: it comes first, even when the pilot's
  // selection is a ship that cannot answer (a selection that does answer already returned above).
  const found = nearestAnsweringHailAvailability(state);
  if (found && found.firstIron) return found;
  return choseShip ? null : found;
}

// The same selection write the radial performs when the fallback wins. Callers send their hail
// request only after this, so the scanner reads the new selection before the request.
export function selectHailTarget(state, targetId) {
  if (targetId == null) return false;
  return laneInputWrite(state, 'player.targetId', targetId);
}
