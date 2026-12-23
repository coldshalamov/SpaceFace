// The Ceres bar host reads the worksite's own slip — never a written-for-the-bar account.
// Two real replies, one line each; a stale choice is caught by the record signature baked
// into the choice id, so a superseded record can never be "answered" as current.
import { furnaceDetailRead } from '../../missions/furnaceArrivalScene.js';

const PREFIX = 'furnace_detail:';
const STATION = 'station_ceres';
const HOST_ID = 'contact_station_ceres_0';

function currentRead(state, stationId, contact) {
  if (stationId !== STATION || contact?.id !== HOST_ID
    || contact.role !== 'barkeep' || state?.ui?.docked !== true
    || state.ui.dockedStationId !== STATION || state.world?.currentSectorId !== 'sector_ceres_belt'
    || state.save?.restoring || (state.run?.kind && !['adventure', 'campaign'].includes(state.run.kind))) return null;
  const read = furnaceDetailRead(state);
  return read?.active || read?.settled ? read : null;
}

export function furnaceDetailChoices(state, stationId, contact) {
  const read = currentRead(state, stationId, contact);
  if (!read) return [];
  const signature = encodeURIComponent(JSON.stringify([state.meta?.seed ?? null, read.missionId,
    read.received, read.lost, read.pending, read.cleared, read.active, read.settled, read.rewardCr]));
  return [
    { id: `${PREFIX}read:${signature}`, label: read.settled
      ? 'What did the furnace pay?' : 'Where’s the furnace?' },
    { id: `${PREFIX}log:${signature}`, label: read.active
      ? 'Mark the furnace.' : 'Show my pay.' },
  ];
}

export function isFurnaceDetailChoice(id) {
  return typeof id === 'string' && id.startsWith(PREFIX);
}

export function furnaceDetailReply(ctx, stationId, contact, choiceId) {
  if (!isFurnaceDetailChoice(choiceId)) return null;
  const read = currentRead(ctx?.state, stationId, contact);
  if (!read || !furnaceDetailChoices(ctx.state, stationId, contact)
    .some(choice => choice.id === choiceId)) {
    return { furnaceDetailAnswer: true,
      text: 'That count’s old.' };
  }
  if (choiceId.startsWith(`${PREFIX}log:`)) {
    if (read.active) ctx.bus?.emit('ui:trackMission', { missionId: read.missionId });
    ctx.bus?.emit('ui:pushScreen', { id: 'missionLog', source: 'station-bar:ceres-furnace' });
    return { furnaceDetailAnswer: true, text: read.active
      ? 'Marked it for you.' : 'Pay’s in your log.' };
  }
  return { furnaceDetailAnswer: true, text: read.active
    ? `Try the sealed one. Jorah’s got this yard. ${read.cleared}/4 sites, ${read.received}/3 pods, ${read.lost} lost.`
    : `${read.received}/3 received, ${read.lost} lost, ${read.rewardCr} cr. I pay for what came in.` };
}
