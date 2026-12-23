import { cinderReturnRead, cinderReturnContact, cinderReturnChoices, cinderReturnReply } from './cinderReturnConversation.js';
// The disposal slip meets the bounty book. These are projections and UI intents;
// missions, law, economy and aftermath retain every consequential writer.
import { furnaceDetailRead } from '../../missions/furnaceArrivalScene.js';
import { authoredCinderRoute, cinderAccounting, CINDER_TAG } from '../../missions/cinderRoute.js';
import { isPlayerWanted } from '../../systems/heat.js';
import { pluralWord } from '../../core/numberFormat.js';
import { SECTOR_BY_ID } from '../../data/sectors.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

const PREFIX = 'cinder_departure:';
const DESK = 'station_tethys';
const CERES = 'station_ceres';
const SECTOR = { [DESK]: 'sector_tethys_junction', [CERES]: 'sector_ceres_belt' };
const positive = n => Number.isFinite(n) && n > 0;

export function cinderCeresFine(state) {
  const key = 'warrant:wanted:station_ceres:scan';
  const row = state?.lawSecurity?.composed?.[key];
  return row?.key === key && row.kind === 'warrant' && row.causeId === 'wanted:station_ceres:scan'
    && row.status === 'open' && positive(row.remainingCr) ? row.remainingCr : null;
}

export function cinderDepartureRead(state, stationId, contact) {
  const returned = cinderReturnRead(state, stationId, contact);
  if (returned) return returned;
  const host = stationId === CERES && contact?.id === 'contact_station_ceres_0' && contact.role === 'barkeep';
  const rook = stationId === DESK && contact?.id === 'contact_station_tethys_rook' && contact.canonicalKey === 'rook';
  if ((!host && !rook) || state?.ui?.docked !== true || state.ui.dockedStationId !== stationId
    || state.world?.currentSectorId !== SECTOR[stationId] || state.save?.restoring
    || (state.run?.kind && !['adventure', 'campaign'].includes(state.run.kind))
    || state.story?.beatIndex !== 2 || !Array.isArray(state.missions?.active)) return null;
  const furnace = furnaceDetailRead(state);
  const steps = state.story.campaign47a?.stepProgress?.['2']?.completed || [];
  if (!furnace?.settled || !Array.isArray(steps) || steps.includes('cinder_board')) return null;
  const active = state.missions.active.filter(m => m?.storyTag === CINDER_TAG && m.status === 'active');
  if (active.length > 1) return null;
  let job = active[0] || null, offer = null;
  if (job && (!authoredCinderRoute(job) || !cinderAccounting(job, state).valid
    || typeof job.id !== 'string' || !job.id || job.type !== 'patrol_clear'
    || job.destSectorId !== 'sector_charon_expanse' || job.destStationId !== 'station_expanse'
    || state.missions.active.filter(m => m?.id === job.id).length !== 1)) return null;
  if (!job && rook) {
    const slots = state.missions.boards?.[DESK]?.slots || [];
    const matches = slots.filter(o => o?.storyTag === CINDER_TAG);
    if (matches.length > 1) return null;
    const o = matches[0];
    if (o && (!authoredCinderRoute(o) || typeof o.id !== 'string' || !o.id
      || o.type !== 'patrol_clear' || o.stationId !== DESK
      || o.destSectorId !== 'sector_charon_expanse' || o.destStationId !== 'station_expanse'
      || !Number.isSafeInteger(o.reward_cr) || o.reward_cr < 0
      || slots.filter(row => row?.id === o.id).length !== 1)) return null;
    offer = o || null;
  }
  // Stable records only. Moving target poses and ticking heat do not invalidate a reader
  // every frame; the relevant WANTED boundary and receipt/contract changes do.
  return { place: host ? 'ceres' : 'rook', furnace, fineCr: cinderCeresFine(state),
    wanted: isPlayerWanted(state), withheld: state.story.flags?.contract_47a_payment_withheld === true,
    job: job ? { id: job.id, acceptedAt: job.acceptedAt_s ?? null,
      cleared: new Set(job.completedTargetSlots || []).size, delivered: cinderAccounting(job, state).delivered } : null,
    offer: offer ? JSON.parse(JSON.stringify(offer)) : null };
}
function idFor(state, read, action) {
  return PREFIX + action + ':' + encodeURIComponent(JSON.stringify([state.meta?.seed ?? null, read]));
}
export function cinderDepartureContact(state, stationId) {
  const returned = cinderReturnContact(state, stationId);
  if (returned) return returned;
  const contact = { id: 'contact_station_tethys_rook', canonicalKey: 'rook', name: 'Rook',
    role: 'bounty_hunter', roleLabel: 'Bounty Broker · desk relay', factionId: 'faction_scn',
    return { ...answer(`${read.offer.reward_cr} cr for the job. I buy the hull separately. ${terms} ${fine}${legal}`), missionOffer:undefined
  return cinderDepartureRead(state, stationId, contact) ? contact : null;
}
export function isCinderDepartureChoice(id) { return typeof id === 'string' && id.startsWith(PREFIX); }
export function cinderDepartureChoices(state, stationId, contact) {
  const read = cinderDepartureRead(state, stationId, contact);
  if (!read) return [];
  const choice = (action, label) => ({ id: idFor(state, read, action), label });
  if (read.place === 'return') return cinderReturnChoices(read).map(([action, label]) => choice(action, label));
  if (read.place === 'ceres') return [choice('next', 'Who is offering the next job?'),
    choice(read.job ? 'track' : 'desk', read.job ? 'Track my Cinder contract.' : 'Mark Rook’s desk at Tethys.')];
  return [choice('read', read.job ? 'Read back my Cinder contract.' : 'What do you want from the Cinder lane?'),
    choice('proof', 'Why bring a whole hull?'),
    choice(read.job ? 'track' : 'offer', read.job ? 'Track the Wasps.' : 'What’s it pay?')];
}
export function cinderDepartureOfferCurrent(state, stationId, contact, token) {
  return !!(token && token.stationId === stationId && token.contactId === contact?.id
    && token.choiceId?.startsWith(PREFIX + 'offer:')
    && cinderDepartureChoices(state, stationId, contact).some(choice => choice.id === token.choiceId));
}
export function cinderDepartureReply(ctx, stationId, contact, choiceId) {
  if (!isCinderDepartureChoice(choiceId)) return null;
  const state = ctx?.state, read = cinderDepartureRead(state, stationId, contact);
  const answer = text => ({ text, cinderDepartureAnswer: true });
  if (!read || !cinderDepartureChoices(state, stationId, contact).some(c => c.id === choiceId)) {
    return answer('Job’s changed. Ask again.');
  }
  const action = choiceId.slice(PREFIX.length).split(':')[0];
  if (read.place === 'return') return cinderReturnReply(ctx, read, action);
  const legal = read.wanted
    ? 'You’re wanted. Clear that or Rook’s ring stays dark.'
    : '';
  const fine = read.fineCr ? `Ceres still wants ${read.fineCr} cr. ` : '';
  const held = read.withheld ? 'Still no freight pay. ' : '';
  if (action === 'desk') {
    const sector = SECTOR_BY_ID.get(SECTOR[DESK]);
    const station = sector?.stations?.find(s => s.id === DESK);
    if (!station?.pos) return answer('The host cannot verify the Tethys berth on this chart. Check the Mission Log.');
    ctx.bus?.emit('ui:setCourse', { pos: sectorLocalToGlobalForSector(station.pos, sector.id), sectorId: sector.id,
      stationId: DESK, label: 'Tethys · Rook’s Cinder posting',
      reason: 'Dock Tethys and speak to Rook in the Bar. Read the Cinder contract before accepting it.',
      autopilot: false, source: 'station-bar:ceres-cinder' });
    return answer('Marked Tethys for you. That’s where Rook hires. His ring’s at Expanse.');
  }
  if (action === 'track') {
    ctx.bus?.emit('ui:trackMission', { missionId: read.job.id });
    ctx.bus?.emit('ui:pushScreen', { id: 'missionLog', source: 'station-bar:cinder' });
    return answer(`Marked. ${read.job.cleared}/3 down. ${read.job.delivered ? 'Rook’s got his hull.' : 'Rook still wants a hull.'} ${legal}`);
  }
  if (action === 'next') {
    const r = read.furnace;
    const worms = r.casketLosses ? `${r.casketLosses} ${pluralWord(r.casketLosses, 'worm', 'worms')} dead. Couldn’t tell whose blast. `
      : 'No dead worms on the count. ';
    return answer(`${r.received}/3 pods in, ${r.lost} lost. ${r.rewardCr} cr. ${worms}${fine}${held}Try Rook at Tethys. Three Wasps in Charon. He wants one wreck back at Expanse. ${legal}`);
  }
  if (action === 'proof') return answer(`One name, two payers. Quiet Line buys the hull and keeps it. Sell them the last one and I pay nothing. ${legal}`);
  const terms = 'Clear Cinder One, Two and Three in Charon. Bring one hull to my ring at Expanse. Dead slow.';
  if (action === 'offer') {
    if (!read.offer) return answer('Check the board. I don’t sell the same job twice.');
    return { ...answer(`${read.offer.reward_cr} cr for the job. I buy the hull separately. ${terms} ${fine}${legal}`), missionOffer: read.offer, cinderDepartureOffer: { stationId, contactId: contact.id, choiceId } };
  }
  const r = read.furnace;
  return answer(`Ceres paid for ${r.received} pods. I pay for hulls. ${terms} ${fine}${legal}`);
}
