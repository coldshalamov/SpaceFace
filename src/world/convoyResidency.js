import { isOrchardFrame, isOrchardPod } from '../data/anvilOrchardIdentity.js';

// A work order reserves identity, not a physics body. Only normal traffic has a
// reversible far-row projection. Other job producers still own their live actors.
export function isRoutineConvoy(entity, state) {
  const d = entity?.data;
  if (!d?.jobId || entity.type !== 'ship' || !d.trafficRole
      || d.trafficRole === 'tug' || d.trafficRole === 'salvor' || d.trafficRole === 'prospector'
      || typeof d.worldRecordId !== 'string' || !d.worldRecordId.startsWith('wr_convoy_')
      || d.jobId !== 'job:' + d.worldRecordId) return false;
  // Pure classifiers and the presentation mirror can only see the actor. On
  // the simulation side reject a non-routine lease before walking owner tags.
  if (state?.npcJobs) {
    const entry = state.npcJobs.byId?.[d.jobId], job = entry?.job;
    if (!job || entry.entityId !== entity.id || entry.worldRecordId !== d.worldRecordId
        || entry.control || entry.transient || entry.towAttachmentId != null || entry.towAssist
        || entry.threatId != null || job.phase === 'flee' || job.corrupt || job.payload?.role
        || job.payload?.requirePhysicalArrival || job.payload?.prospectorField) return false;
    if (job.kind !== 'hauler' && job.kind !== 'miner' && job.kind !== 'patrol'
        && job.kind !== 'surveyor' && job.kind !== 'tender') return false;
  }
  const ai = d.ai;
  return !(d.transitCritical || d.named || ai?.namedLaneContactId || d.authoredCharacter
    || d.authoredActivityCast || d.onboarding || d.escort || ai?.escort || ai?.follow
    || d.npcMasslineLatch || jobPersistenceAnchorReason(entity));
}

// `flags.persistent` on a traffic/durable worker exists to carry mid-job state across
// save/Continue. Once the job is gone the mark is dead weight: the hull's durable record
// already preserves it across rematerialize, and an un-marked hull may demote to a far
// row instead of serializing forever (PQ-033.02: jobless stamped hulls grew the save
// ~1 hull / 10 cycles at ~8 KB each). Only the job's own release may clear it, and only
// while no independent owner still needs the hull serialized.
export function jobPersistenceAnchorReason(entity) {
  const d = (entity && entity.data) || {};
  const f = (entity && entity.flags) || {};
  const ai = d.ai || {};
  // The finite Orchard owner needs the authored source/lot body in the save.
  // A durable record alone reconstructs a generic wreck, not its native compound.
  if (isOrchardFrame(entity) || isOrchardPod(entity)) return 'orchard';
  if (d.persistent) return 'data.persistent';
  if (d.persistenceOwner) return 'persistence-owner';
  if (f.missionPinned || d.missionPinned || d.missionId || d.missionTag
    || d.missionTargetSlot || d.contractId) return 'mission';
  if (d.itinerary || d.claimDepotId || d.claimTravelTrafficHookId) return 'itinerary';
  if (d.freightCustodyPersistence || d.surrenderRecovery || d.freightCustody
    || d.freightCustodyPod) return 'custody';
  if (d.ceresActivityCast || d.ceresActivityJobOwned || d.activityActorSlotId
    || d.activityObjectSlotId) return 'activity';
  if (d.worldSiteTrafficHookId || d.worldRecordSlotId) return 'site';
  if (d.namedLaneContactId || d.scenarioActorId || d.scenarioRole
    || d.namedAceId || d.uniqueWreckId || d.uniqueWreck) return 'scripted';
  if (d.boss?.kind === 'sector' || d.encounterBoss) return 'boss';
  if (d.npcTowedByJobId != null) return 'tow';
  if (f.tethered || d.tethered) return 'tethered';
  if (d.wingman || d.role === 'wingman') return 'wingman';
  // Terminal statuses ('cleared', 'cargo_escape', 'cargo_recovery', 'cargo_respilled') are
  // cleanup residue the director never deletes — only live predation binds the hull.
  if (d.predationRole || d.predationIdentityKey || ai.predationRole
    || ai.predationStatus === 'standby' || ai.predationStatus === 'telegraph'
    || ai.predationStatus === 'active') return 'predation';
  if (ai.securityTargetId || ai.witnessRole) return 'security';
  if (d.lotId || d.lotSource || d.custody) return 'lot';
  if (d.manifestId || d.payloadType) return 'manifest-payload';
  const manifest = d.cargoManifest;
  if (manifest && (manifest.active === true || manifest.custody || manifest.lotId
    || manifest.lotSource || manifest.special === true || manifest.protected === true
    || manifest.reservedBy)) return 'manifest';
  return null;
}

