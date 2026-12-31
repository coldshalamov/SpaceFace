// The public chart marks an entrance. Only a live scanner resolve can add
// the load inside it, and its position then belongs to the moving wreck.
import { entityIndexLane } from '../core/entityIndexRead.js';
import { displayedPlayerLine } from '../core/inputCapture.js';
import { finiteXZ } from '../core/math.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { tareMatches, tareTargetAt, tareWeighable } from '../characters/tareRules.js';
import { PASSAGE_BY_SECTOR } from '../data/flightPassages.js';
import { passageBroadcast } from '../data/passageBroadcast.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { commodityCatalogLegality } from '../data/salvageLegality.js';
import { sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';
import { TARE } from '../data/tare.js';
import { worldLoadRecovery } from '../data/worldOneOffs.js';
import { VAULT_BY_SECTOR } from '../data/wreckVaults.js';
import { stableRecordId } from '../world/worldRecords.js';
import { commodityDisplayName } from './commodityNames.js';
import { lineBodyMassT } from '../core/flight/lineRelation.js';
import { isHeldPointerTarget } from './pointerToolLane.js';
import { formatDistance, formatSpeed } from './units.js';

// Recognize even an unresolved subject so the generic wreck UI cannot
// accidentally print its salvage pool or its internal yard-tug class.
export function isPassageLoad(entity) {
  if (entity?.type !== 'wreck') return false;
  const id = entity.data?.oneOffId;
  return typeof id === 'string' && (id.startsWith('passage_') || id.startsWith('vault_')) && id.endsWith('_load');
}

export function discoveredPassageSite(state, entity) {
  if (!isPassageLoad(entity) || entity.data.scanned !== true || entity.alive !== true
      || !finiteXZ(entity.pos) || !Number.isFinite(state?.meta?.seed)) return null;
  const live = state.entities?.get(entity.id);
  // A drawn-pose overlay inherits the live occupant. Never accept a detached
  // copy, a stale pose from another generation or a recycled map slot.
  if (!live?.alive || (live !== entity && live !== Object.getPrototypeOf(entity))
      || live.data !== entity.data || !Number.isSafeInteger(live.occupantGeneration)
      || live.occupantGeneration <= 0 || live.occupantGeneration !== entity.occupantGeneration) return null;
  const d = live.data, sectorId = d.homeSectorId;
  if (sectorId !== state.world?.currentSectorId || sectorId !== d.sectorId
      || !finiteXZ(live.pos) || sectorMembershipAtGlobal(live.pos) !== sectorId
      || !d.masslineTetherable || d._salvaged || d.physicalCustodyOnly) return null;
  const recovery = worldLoadRecovery(live);
  if (!recovery || d.salvagePool?.[recovery.commodityId] !== recovery.amount) return null;
  const id = stableRecordId(state.meta.seed, sectorId, 'wreck', d.identityKey);
  const record = state.world.records?.byId?.[id];
  if (d.worldRecordId !== id || (record && (record.recordId !== id || record.identityKey !== d.identityKey
      || record.kind !== 'wreck' || record.alive === false || record.outcome === 'destroyed'
      || record.outcome === 'defeated'))) return null;
  return d.oneOffId.startsWith('vault_') ? VAULT_BY_SECTOR[sectorId] : PASSAGE_BY_SECTOR[sectorId];
}

export function passageLoadClass(entity) {
  const mass = lineBodyMassT(entity);
  return mass ? `${mass} t load` : 'Movable load';
}

// Read the actual scale's current request. TARE alone weighs the body,
// advances the ladder and pays a fragment on its next calendar pass.
function scaleAdvice(state, load) {
  const flags = state.story?.flags;
  if (load.data.homeSectorId !== TARE.sectorId || !flags || flags[TARE.goneFlag]
      || !tareMatches(load.mass, tareTargetAt(flags[TARE.stepFlag]))) return '';
  const drones = entityIndexLane(state, 'drones') || state.entities.values();
  for (const drone of drones) {
    if (!drone?.alive || !drone.data?.tare || !drone.pos || state.entities.get(drone.id) !== drone) continue;
    const dx = TARE.post.x - load.pos.x, dz = TARE.post.z - load.pos.z;
    const distance = Math.hypot(dx, dz);
    if (tareWeighable(load)) return 'TARE · hold steady on the plate for the reading';
    const approach = distance > TARE.deckRadius
      ? `tow ${formatDistance(distance)} ${playerBearingLetter(dx, dz)} · stay within ${formatDistance(TARE.deckRadius)}`
      : 'on the plate · slow the load';
    return `TARE · ${approach} · ${formatSpeed(TARE.settleSpeed)} or less`;
  }
  return '';
}

export function passageLoadRead(state, entity) {
  const site = discoveredPassageSite(state, entity);
  if (!site) return null;
  const live = state.entities.get(entity.id);
  const { commodityId, amount } = site.recovery;
  const legality = commodityCatalogLegality(commodityId);
  const warning = legality === 'contraband' ? ' · Contraband' : legality === 'restricted' ? ' · Restricted' : '';
  const material = `${commodityDisplayName(commodityId)} ×${amount}${warning}`;
  const line = resolveActionLabel(state, 'tether'), beam = resolveActionLabel(state, 'mine');
  const rope = !line ? 'Bind Line in Settings'
    : isHeldPointerTarget(state, live) ? `${line} cut loose`
    : displayedPlayerLine(state) ? `${line} release current load first` : `${line} latch`;
  const cut = beam ? `Hold ${beam} to dismantle for ${material}` : `${material} · Bind mining beam in Settings`;
  const scale = scaleAdvice(state, live);
  const beacon = passageBroadcast(state, site.id);
  const pulse = beacon && resolveActionLabel(state, 'scanPulse');
  const reply = pulse ? `Optional · ${pulse} again while towing calls a ${beacon.name}` : '';
  const note = [scale, rope, reply, cut].filter(Boolean).join(' · ');
  return { name: site.load[4], classLine: passageLoadClass(live), material, note };
}
