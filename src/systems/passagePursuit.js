// Scanning a prize identifies it. A deliberate second pulse on a warned,
// live tow answers its transponder. A passing ship or a quiet tow owes nothing.
import { playerTetherLink } from '../combat/attachments.js';
import { guardBondedLot } from '../combat/bondedClaim.js';
import { playerBearingLetter } from '../core/playerCompass.js';
import { PASSAGE_APPROACH, PASSAGE_BY_SECTOR, passagePoint } from '../data/flightPassages.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { passageBroadcast } from '../data/passageBroadcast.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { worldLoadRecovery } from '../data/worldOneOffs.js';
import { VAULT_BY_SECTOR } from '../data/wreckVaults.js';
import { openingHostileQuiet } from '../onboarding/openingQuiet.js';
import { mountedPassageRows } from '../world/flightPassageRun.js';
import { bindPassageActivity, canFightInPassage } from '../world/passageActivity.js';
import { stableRecordId } from '../world/worldRecords.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';
import { firstHaulProtectionActive } from './firstHaulProtection.js';
import { raceLeaseActive } from './racingSteer.js';
import { findClearSpawnPoint } from './spawnClearance.js';

const REPLY = Object.freeze({ id: 'passage_reply', tier: 'ambient', deck: 'combat', pressureCost: 6 });
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const point = (site, x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);

function receiver(state, attachmentId) {
  if (!canFightInPassage(state) || !Number.isFinite(state.meta?.seed)
      || (attachmentId == null && !state.player?.tether?.active)) return;
  const link = playerTetherLink(state, attachmentId);
  if (!link || link.defId !== 'tether_standard') return;
  const load = state.entities.get(link.targetId), pilot = state.entities.get(state.playerId);
  if (!pilot?.alive || !pilot.pos || pilot.flags?.docked || !load?.alive || !load.pos
    || link.targetGeneration !== load.occupantGeneration || link.ownerGeneration !== pilot.occupantGeneration) return;
  const d = load.data, sector = state.world.currentSectorId;
  if (d?.homeSectorId !== sector || d.sectorId !== sector || !d.masslineTetherable || d._salvaged
    || d.physicalCustodyOnly || d.missionId || d.encounterId || d.salvorClaimedBy != null || d.npcTowedByJobId != null) return;
  const site = d.oneOffId?.startsWith?.('vault_') ? VAULT_BY_SECTOR[sector] : PASSAGE_BY_SECTOR[sector];
  const beacon = site && passageBroadcast(state, site.id);
  if (!beacon || d.oneOffId !== site.id + '_load' || worldLoadRecovery(load) !== site.recovery
    || d.salvagePool?.[site.recovery.commodityId] !== site.recovery.amount
    || d.worldRecordId !== stableRecordId(state.meta.seed, sector, 'wreck', d.identityKey)) return;
  const center = point(site, 0, 0);
  if (range(center, pilot.pos) > PASSAGE_APPROACH || range(center, load.pos) > PASSAGE_APPROACH
      || !mountedPassageRows(state)?.some(row => row.passageId === site.id)) return;
  return { pilot, load, site, link, beacon };
}

function launch(owner, { pilot, load, site, beacon }) {
  const { state, helpers } = owner;
  const budget = helpers.spawnBudget;
  if (!budget?.available?.() || !helpers.spawnEntity) return false;
  const key = site.id + '_broadcast';
  const spec = makeEnemySpawnSpec(beacon.archetype, beacon.level, point(site, beacon.x, beacon.z), {
    startedTick: state.tick, zoneId: 'zone_' + site.id, noFireResponseWindowS: 3,
    motive: 'recover_transmitter', engagementTrigger: 'player_broadcast',
  });
  // Keep the entrance in the warning honest. No fallback inside the wreck
  // or on top of the pilot if a convoy is already crossing this approach.
  for (const shift of [0, 68, -68]) {
    const pos = point(site, beacon.x + shift, beacon.z);
    if (range(pos, pilot.pos) < 190 || !findClearSpawnPoint(state, { ...pos, radius: spec.radius, attempts: 1 })) continue;
    if (!budget.request(1, key)) return false;
    spec.pos = pos;
    spec.rot = Math.atan2(pilot.pos.z - pos.z, pilot.pos.x - pos.x);
    const ai = spec.data.ai;
    ai.squadId = key;
    ai.sectorId = site.sectorId;
    ai.hostileTeams = [pilot.team];
    ai.forcePlayerTarget = true;
    spec.data.combat.targetId = pilot.id;
    let pirate;
    try { pirate = helpers.spawnEntity(spec); }
    finally { if (!pirate) budget.releaseSome(key, 1); }
    if (!pirate) return false;
    budget.bindEntity(pirate.id, key);
    if (beacon.post) guardBondedLot(state, pilot, load, pirate, point(site, ...beacon.post));
    state.story.flags[key] = true;
    const bearing = playerBearingLetter(pos.x - pilot.pos.x, pos.z - pilot.pos.z);
    owner.emit('ai:telegraph', { entityId: pirate.id, kind: ai.approachTelegraph, pos: { ...pos }, tick: state.tick });
    owner.emit('toast', { kind: 'warn', channel: 'combat', ttl: 4,
      text: `Signal answered · ${beacon.name} ${bearing} · ${beacon.hint}` });
    return true;
  }
  return false;
}

export function installPassagePursuit(owner, ensureDirectorState, encounterPacingBlockReason) {
  bindPassageActivity(owner);
  function admit(tow) {
    const state = owner.state, dir = ensureDirectorState(state), now = state.simTime;
    if (owner._saveRestoring || raceLeaseActive(state) || openingHostileQuiet(state)
      || firstHaulProtectionActive(state) || encounterPacingBlockReason(dir, state, REPLY, now)
      || Object.values(dir.live).some(row => row?.deck === 'combat')) return false;
    if (!launch(owner, tow)) return false;
    dir.pressure.combat -= REPLY.pressureCost;
    dir.window.push({ t: now, tier: REPLY.tier });
    dir.lastAmbientAt = now;
    return true;
  }
  // An attachment can outlive a pulse, never a cut or a restored save.
  const warned = new WeakMap();
  function warn(tow, seq) {
    const key = resolveActionLabel(owner.state, 'scanPulse');
    if (!key) return;
    warned.set(tow.link, { load: tow.load, seq });
    owner.emit('toast', { kind: 'warn', channel: 'combat', ttl: 5,
      text: `Quiet tow · ${key} again calls a ${tow.beacon.name}` });
  }
  owner.bus.on('tether:latched', e => {
    if (e?.sourceId !== owner.state.playerId) return;
    const tow = receiver(owner.state, e.attachmentId);
    if (tow?.load.data.scanned && tow.link.id === e.attachmentId && tow.load.id === e.targetId) {
      warn(tow, owner.registry?.get?.('scanner')?._pulseSeq || 0);
    }
  });
  owner.bus.on('scan:pulse', e => {
    const { state } = owner;
    if (e?.source !== 'player-scanner' || e.scannerId !== state.playerId || e.simTime !== state.simTime
      || !Number.isSafeInteger(e.seq) || e.seq !== owner.registry?.get?.('scanner')?._pulseSeq) return;
    const tow = receiver(state);
    if (!tow || e.scannerGeneration !== tow.pilot.occupantGeneration || e.pos?.x !== tow.pilot.pos.x
      || e.pos?.z !== tow.pilot.pos.z || !(range(e.pos, tow.load.pos) <= e.radius)) return;
    const arm = warned.get(tow.link);
    if (!tow.load.data.scanned || arm?.load !== tow.load) return warn(tow, e.seq);
    if (e.seq <= arm.seq) return;
    arm.seq = e.seq;
    if (!admit(tow)) {
      owner.emit('toast', { kind: 'warn', channel: 'combat', ttl: 3,
        text: `No ${tow.beacon.name} answered · tow quietly or try later` });
    }
  });
}
