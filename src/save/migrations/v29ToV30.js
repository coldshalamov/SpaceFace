// v29 -> v30: Adventure ship fittings hold primitive ranks (fh2-feel-swarm-curve-27).
// The pilot record gains `fitted` ({primitiveId: rank} — the same ranked primitives
// Swarm drafts per run, bought and fitted persistently). Only the four Adventure
// single-use Pilot Tree nodes that duplicated Bounce/Knockback/Long Reel/Wide Mind move
// onto fitted ranks at their old promises (ricochet → Bounce 1, heavy_slugs → Knockback 1,
// long_reel → Long Reel 2 = +50%, wide_mind → Wide Mind 2 = +2 boxes) and leave the node
// list; their spent points stay spent.
// The active ship's trait rigs (Twin/Triad, Bank Shot, Piercing Core, Incendiary Payload)
// are NOT copied into the pilot-wide record: they stay hull fittings, so stripping one in
// Shipworks or switching hulls stops it firing (CX-fh2-fix-v29-rig-migration).
// A record with no pilot stays pilot-less (v26 law). Pure + idempotent: re-running max-folds
// the same conversions into the same record.
import {
  normalizeAdventurePilot, fittedFromLegacyAdventure, ADVENTURE_FITTED_LEGACY_NODES,
} from '../../data/pilotAdventure.js';

export function migrateV29ToV30(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const player = data.player;
  if (!player || typeof player !== 'object' || Array.isArray(player)) return;
  if (!Object.hasOwn(player, 'pilot') || player.pilot == null) return;
  let pilot = normalizeAdventurePilot(player.pilot);
  pilot = { ...pilot, fitted: fittedFromLegacyAdventure(pilot) };
  pilot.nodes = pilot.nodes.filter((id) => !Object.hasOwn(ADVENTURE_FITTED_LEGACY_NODES, id));
  player.pilot = normalizeAdventurePilot(pilot);
}
