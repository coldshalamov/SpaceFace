// The post office has a mechanical sorter that hears real rounds.
// The observatory sees the same gaps as a gunner. The ice survey
// listens for a ship crossing a pair of open pressure gates.
import { pitchedVolleyLineOfSight } from '../combat/lineOfSight.js';
import { distXZ } from '../core/math.js';
import { projectileAtContact } from '../core/projectileFlight.js';
import { isSurfaceContactReceipt } from '../core/surfaceContact.js';
import { PASSAGE_ENTRY, passagePoint } from '../data/flightPassages.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { VAULT_BY_SECTOR } from '../data/wreckVaults.js';
import { getDressingRow, isSolidDressingRow } from '../world/dressingTable.js';
import { mountedPassageRows } from '../world/flightPassageRun.js';

const point = (site, x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
export const exchange = VAULT_BY_SECTOR.sector_eunomia_gulf;
export const orrery = VAULT_BY_SECTOR.sector_orcus_shadow;
export const blowhole = VAULT_BY_SECTOR.sector_veil_nebula;
const iceOrigin = point(blowhole, 0, 0);
const vents = blowhole.vents.map(({ index, side, y }) => {
  const z = blowhole.bars[index][2];
  return { side, y, z, weave: point(blowhole, side, z), rise: point(blowhole, 0, z) };
});
const stamps = exchange.bars.flatMap(([kind, x, z], i) => kind === 'drum'
  ? [{ key: exchange.id + '/structure/' + i, pos: point(exchange, x, z) }] : []);
const floor = point(exchange, 0, 0);
const dark = point(orrery, 6, 2);
const source = point(orrery, 0, -237);

export const postOffice = {
  site: exchange, mouths: [point(exchange, 0, PASSAGE_ENTRY)], goal: stamps[0].pos,
  factionId: 'faction_free', radius: 39,
  log: 'Last slip in the sorter. “Lower the buoy at the ledger.” Try a Signal Decoy Buoy near the Gulf Ledger Plate.',
};

export const darkroom = {
  site: orrery, mouths: [point(orrery, 0, PASSAGE_ENTRY)], goal: point(orrery, -66, -5),
  factionId: 'faction_free', radius: 78,
  log: 'The plate shows a line of ships under tow. At the Last Lantern, restore power, focus the dish and relight the lantern to free the approach.',
};

export function vaultSignalHint(run) {
  if (run.job.site === blowhole) {
    if (!run.steep) return run.intake ? 'Weave through the far gold gap' : 'Weave through the near gold gap';
    return run.intake ? 'Climb above the bow' : 'Dive · pull up at the blue spar';
  }
  if (run.job.site === exchange) return run.stamped ? 'Fly inside · shoot far drum' : 'Shoot the near drum';
  if (run.job.site === orrery) return !run.exposed ? 'Slip past the end or dive under'
    : run.since == null ? 'Hide behind the crossing spar' : 'Stay in shadow for 2s';
  return null;
}

// The beacon can change sides with the view, even in the middle of a
// crossing. Only the piloted trajectory determines which passage counted.
export function iceSignal(run, steep) {
  run.steep = steep;
  const vent = vents[run.intake ? 1 : 0];
  return steep ? vent.rise : vent.weave;
}

export function sampleIceGate(run) {
  const p = run.p.pos, dx = p.x - iceOrigin.x, dz = p.z - iceOrigin.z;
  const x = dx * blowhole.cos + dz * blowhole.sin;
  const z = dz * blowhole.cos - dx * blowhole.sin;
  const y = p.y || 0;
  const last = run.last;
  run.last = { x, y, z };
  if (!last) return;
  const vent = vents[run.intake ? 1 : 0];
  if (!(last.z < vent.z && z >= vent.z)) return;
  // Ambient plants sample at 6 Hz. Interpolate all three coordinates at
  // the actual threshold, including a late roll out of a climb.
  if (Math.hypot(x-last.x, z-last.z) > 180) return 'miss';
  const t = (vent.z - last.z) / (z - last.z);
  const side = last.x + (x - last.x) * t, height = last.y + (y - last.y) * t;
  const weave = Math.abs(side - vent.side) <= 40 && Math.abs(height) <= 23;
  const rise = Math.abs(side) <= 40 && (vent.y < 0 ? height <= -33 : height >= 36);
  if (!rise && !weave) return 'miss';
  const path = rise ? 'rise' : 'weave';
  if (run.intake) return path === run.intake ? path : 'mixed';
  run.intake = path;
  return 'next';
}

export function postOfficeHit(state, run, e, light) {
  const r = e?.receipt;
  if (!light?.alive || !isSurfaceContactReceipt(r) || e.tick !== state.tick || r.tick !== state.tick
      || e.ownerId !== run.p.id || r.surfaceId !== e.targetId || r.projectileId !== e.projectileId) return;
  const shot = projectileAtContact(state, e);
  if (shot?.type !== 'projectile' || shot.ownerId !== run.p.id || shot.id !== e.projectileId
      || (e.bolt?.sourceLife != null && e.bolt.sourceLife !== run.life)) return;
  const row = getDressingRow(state, e.targetId);
  const step = run.stamped ? 1 : 0;
  if (!isSolidDressingRow(row) || row.homeSectorId !== exchange.sectorId || row.data?.vaultId !== exchange.id
      || row.data.worldRecordId !== stamps[step].key || distXZ(row.pos, r.point) > row.radius + 10
      || !mountedPassageRows(state)?.some(d => d.id === row.id && d.passageId === exchange.id)) return;
  if (!step) {
    run.stamped = true;
    Object.assign(light.pos, stamps[1].pos);
    return 'marked';
  }
  // Reach the sorting floor. Sniping both targets from the far side of
  // the hull would bypass the two diagonal loading arms.
  const dx = run.p.pos.x - floor.x, dz = run.p.pos.z - floor.z;
  return Math.abs(dx * exchange.cos + dz * exchange.sin) < 163
    && Math.abs(dz * exchange.cos - dx * exchange.sin) < 205 ? 'sent' : 'outside';
}

// A two-part exposure. The flat route goes around the end of the spar.
// A pilot can also take one reading under the spar and rise into cover
// in the central chamber, without a second trip around the outer ring.
export function exposePlate(state, run, light) {
  const { p } = run;
  const inBay = distXZ(light.pos, p.pos) <= darkroom.radius;
  if (!inBay) { run.since = null; return false; }
  const lit = pitchedVolleyLineOfSight(state, p, source, [], [{ from:p.pos, to:source, radius:0.5 }]);
  if (!run.exposed) {
    if (!lit) return false;
    run.exposed = true;
    Object.assign(light.pos, dark);
    run.remind = state.simTime;
  } else if (lit) run.since = null;
  else if (run.since == null) {
    run.since = run.remind = state.simTime;
  } else if (state.simTime - run.since >= 2) return true;
  return false;
}
