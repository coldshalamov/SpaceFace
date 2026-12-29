// Both the shelf and a frayed knot can consume goods. Test custody again at
// the breath edge because a pilot can grab or move a load during the inhale.
export function looseBolusCargo(state, body) {
  if (!body || body.alive === false || body.id === state.playerId
    || (body.type !== 'payload' && body.type !== 'pickup')) return false;
  const data = body.data, flags = body.flags || {};
  if (!data) return false;
  if (flags.missionPinned || flags.protected || flags.durable || flags.invuln
    || data.missionId || data.missionTag || data.missionPinned || data.wreckMissionId
    || data.contractSeals?.length || data.contractClaimSiteOf || data.physicalCustodyOnly
    || data.claimId || data.claimedBy || data.custodyOwner || data.freightCustodyPod
    || data.freightCustody || data.salvorClaimedBy || data.caughtByNet || data.playerOwned
    || data.recoveryEncounterId || data.berthConsign || data.activityObjectSlotId || data.siteId
    || data.survivorPod || data.storyPropKind || data.worldRecordId || data.worldOneOff
    || data.uniqueWreckId || data.authoredWreckId || data.oneOffId || data.worldObjectId
    || data.worldSiteId || data.worldSitePayloadId || data.runtimeOwner || data.persistenceOwner
    || data.anchored || data.protected || data.durable || data.plants) return false;
  const line = state.player?.tether;
  if (line?.active && line.targetId === body.id) return false;
  const links = state.combat?.attachments?.byId;
  for (const key in links) {
    const link = links[key];
    if (link?.state === 'active' && (link.targetId === body.id || link.ownerId === body.id)) return false;
  }
  return true;
}
