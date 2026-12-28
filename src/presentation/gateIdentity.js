// Loaded sectors can have rings to the same destination. Older gates may
// lack a home stamp, but an explicit foreign home never serves a local jump.
export function isLocalGate(state, gate, destination = null) {
  const data = gate?.data;
  if (!data?.isGate || gate.alive === false) return false;
  const current = state?.world?.currentSectorId;
  const home = gate.homeSectorId || data.homeSectorId || data.sectorId;
  if (current && home && home !== current) return false;
  return destination == null || (data.gateTo || data.targetSectorId || data.linkSectorId) === destination;
}
