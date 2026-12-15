// v28 -> v29: the Pilot Tree refund (fh2-engine-boot-save-input-38).
// player.pilot.nodes is rebuilt against the live node table. Diffing the table at v26
// (when the record first persisted) against today's shows no node id removed or renamed
// — the Swarm rebuild only added nodes, and card renames pin their id in the table, so
// no literal removed/rename table exists to freeze. What this step guarantees on the
// landed shape instead: any saved node id outside the table (stray, corrupt, or removed
// by a later edit) leaves the record and its paid point comes back.
//
// Landed refund arithmetic (pilotAdventure): points[branch] is points SPENT in the branch
// and banked is derived (level-1 minus spent), so a refund DECREMENTS the branch spend;
// normalizeAdventurePilot then recomputes banked. A paid removed node refunds one point.
// A granted (free) removed node is neutral: the v26 grant incremented the branch spend and
// normalize subtracts the granted count, so dropping both the node and its spend restores
// exactly the pre-grant ledger. An unknown evolution holds no branch spend; normalize
// counts evolution nodes in spent, so dropping it refunds its point there.
// Only spend in excess of the surviving known nodes in a branch can be refunded — a stray
// id the ledger never paid for refunds nothing and gains no free point.
// Duplicated ids cap at one (Adventure takes each card once; normalize de-duplicates).
// Pure + idempotent: re-running on the rebuilt record changes nothing.
import {
  normalizeAdventurePilot,
} from '../../data/pilotAdventure.js';
import { PILOT_NODES, PILOT_EVOLUTIONS, PILOT_BRANCHES } from '../../data/pilotTree.js';

export function migrateV28ToV29(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const player = data.player;
  if (!player || typeof player !== 'object' || Array.isArray(player)) return;
  if (!Object.hasOwn(player, 'pilot') || player.pilot == null) return;
  const pilot = normalizeAdventurePilot(player.pilot);
  const branchById = new Map(PILOT_NODES.map((node) => [node.id, node.branch]));
  const known = new Set([...branchById.keys(), ...PILOT_EVOLUTIONS.map((e) => e.id)]);
  const branchIds = new Set(PILOT_BRANCHES.map((b) => b.id));
  const kept = [];
  const keptInBranch = {};
  const unknownInBranch = {};
  for (const id of pilot.nodes) {
    if (known.has(id)) {
      kept.push(id);
      const branch = branchById.get(id);
      if (branch) keptInBranch[branch] = (keptInBranch[branch] || 0) + 1;
      continue;
    }
    if (id.startsWith('evolution_')) continue; // spent drops via normalize, below
    const cut = id.indexOf('_');
    const branch = cut > 0 ? id.slice(0, cut) : '';
    if (branchIds.has(branch)) unknownInBranch[branch] = (unknownInBranch[branch] || 0) + 1;
  }
  for (const [branch, unknowns] of Object.entries(unknownInBranch)) {
    const excess = Math.max(0, (pilot.points[branch] || 0) - (keptInBranch[branch] || 0));
    const refund = Math.min(unknowns, excess);
    if (refund <= 0) continue;
    pilot.points[branch] -= refund;
    if (!pilot.points[branch]) delete pilot.points[branch];
  }
  pilot.nodes = kept;
  pilot.granted = pilot.granted.filter((id) => kept.includes(id));
  player.pilot = normalizeAdventurePilot(pilot);
}
