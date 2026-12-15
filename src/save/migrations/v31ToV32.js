// v31 -> v32: the Rope only lets go (owner ruling 2026-12-13, fix:rope-ruling). The
// three Line nodes that pushed a release (Sweet Spot, Whip Snap, the Hurricane capstone)
// and the Slingshot evolution are cut. The v29 rebuild already refunds them for a save
// older than v29; a save written at v29..v31 kept them, still paid for. Each leaves the
// record and gives its point back: a Line node decrements the rigger spend, and a cut
// evolution holds no branch spend (normalize counts evolution ids in spent, so dropping
// the id refunds it). A granted copy leaves neutral, as in v29. The frozen literal below
// is the cut list; it never reads the live table. Pure + idempotent: the second run finds
// no cut id and changes nothing.
import { normalizeAdventurePilot } from '../../data/pilotAdventure.js';

export function migrateV31ToV32(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const player = data.player;
  if (!player || typeof player !== 'object' || Array.isArray(player)) return;
  if (!Object.hasOwn(player, 'pilot') || player.pilot == null) return;
  const CUT = { rigger_sweet_spot: 'rigger', rigger_whip_snap: 'rigger', rigger_hurricane: 'rigger', evolution_slingshot: null };
  const pilot = normalizeAdventurePilot(player.pilot);
  const cut = pilot.nodes.filter((id) => Object.hasOwn(CUT, id));
  if (!cut.length) return;
  for (const id of cut) {
    const branch = CUT[id];
    if (!branch || !(pilot.points[branch] > 0)) continue;
    pilot.points[branch] -= 1;
    if (!pilot.points[branch]) delete pilot.points[branch];
  }
  pilot.nodes = pilot.nodes.filter((id) => !cut.includes(id));
  pilot.granted = pilot.granted.filter((id) => !cut.includes(id));
  player.pilot = normalizeAdventurePilot(pilot);
}
