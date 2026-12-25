// A machine that comes with a claim is a crate lying beside the rock: the pilot ropes it and sets it down there.
import { SITE_MACHINE_BY_ID } from '../data/sites.js';
import { DRILL_CONST } from './drillReadModel.js';
import { findClearSpawnPoint } from './spawnClearance.js';

const CRATE_RADIUS = 12, CRATE_MASS = 24;
const CRATE_OUT_WU = 600, LAND_WU = 140, LAND_SPEED = 60;
// The free cell of the pocket commissionFieldAsteroid opens, where the Spike's power already reaches.
const GIFT_COL = Math.floor(DRILL_CONST.COLS / 2) + 1, GIFT_ROW = 2;

/** The crate of this claim that is still loose in the sector, or null. */
export function looseKit(state, siteId) {
  return state.entityList.find(e => e.alive !== false && e.data?.machineKit && e.data.siteId === siteId) || null;
}

/** Give a claim a machine to be flown into place. site.pendingKit is saved with the claim. */
export function grantKit(host, site, defId) {
  site.pendingKit = defId;
  spawnKit(host, site);
}

/** Put the crate of a claim out, unless it is already there. An unplaced one is waiting after every return. */
export function spawnKit(host, site) {
  const { state } = host;
  if (!site.pendingKit || state.world?.currentSectorId !== site.sectorId || looseKit(state, site.id)) return;
  const rock = state.entities.get(site.asteroidId), pilot = state.entities.get(state.playerId);
  if (!rock?.pos) return;
  let x = pilot?.pos ? pilot.pos.x - rock.pos.x : 1, z = pilot?.pos ? pilot.pos.z - rock.pos.z : 0;
  const far = Math.hypot(x, z);
  if (far < 1) { x = 1; z = 0; } else { x /= far; z /= far; }
  const wish = { x: rock.pos.x + x * CRATE_OUT_WU, z: rock.pos.z + z * CRATE_OUT_WU };
  const seat = findClearSpawnPoint(state, { ...wish, radius: CRATE_RADIUS }) || wish;
  host.ctx.helpers.spawnEntity?.({
    type: 'payload', name: 'Winch crate', pos: { x: seat.x, z: seat.z }, vel: { x: 0, z: 0 },
    radius: CRATE_RADIUS, mass: CRATE_MASS, collides: true, homeSectorId: site.sectorId,
    physicsBody: { schemaVersion: 1, radius: CRATE_RADIUS, mass: CRATE_MASS, inertiaY: CRATE_MASS * CRATE_RADIUS ** 2 / 2,
      dynamic: true, ccd: true, material: 'payload', revision: 0 },
    data: { machineKit: site.pendingKit, siteId: site.id, sectorId: site.sectorId, homeSectorId: site.sectorId,
      payloadType: 'machine_kit', name: 'Winch crate', tetherable: true, nonHostile: true, scanLabel: 'Winch · yours' },
  });
}

/** Let go gently beside its rock, the crate becomes the machine. Too fast or too far and it only drifts. */
export function onKitReleased(host, p) {
  const { state } = host;
  const crate = state.entities.get(p?.targetId), kit = crate?.data?.machineKit;
  if (!kit || crate.alive === false) return;
  const site = host.getSite(crate.data.siteId), rock = site && state.entities.get(site.asteroidId);
  if (!rock || site.pendingKit !== kit) return;
  if (Math.hypot(crate.pos.x - rock.pos.x, crate.pos.z - rock.pos.z) > rock.radius + LAND_WU
    || Math.hypot(crate.vel.x, crate.vel.z) >= LAND_SPEED) return;
  host.ctx.helpers.removeEntity(crate.id, { immediate: true });
  delete site.pendingKit;
  const def = SITE_MACHINE_BY_ID.get(kit);
  const taken = site.machines.some(m => m.defId === kit || (m.col === GIFT_COL && m.row === GIFT_ROW));
  if (taken) {
    for (const [good, n] of Object.entries(def.cost)) site.exportBuffer[good] = (site.exportBuffer[good] || 0) + n;
    host._ledger(site, 'info', 'No room for the Winch. Its parts are in the yard.');
    return;
  }
  host._placeMachine(site, rock, def, GIFT_COL, GIFT_ROW);
  const text = 'Winch is up. Bring it something dead.';
  host._ledger(site, 'good', text);
  host.bus.emit('alert', { key: 'claim-winch', sev: 'info', text, ttl: 6 });
}
