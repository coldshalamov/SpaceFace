// One desk, two books: the paid local shift and the existing 47-A campaign.
// This presenter reads receipts; missions, world and stationContacts remain the writers.
import { stationContactMemoryFor } from '../../data/stationContacts.js';
import { kesslerScaleWaypoint } from '../../systems/kesslerScaleWorksite.js';

const HOME = 'station_helios';
const SECTOR = 'sector_helios_prime';
const RECOVERY = 'campaign47a:b0:recovery';
const ALLOYS = 'campaign47a:b1:alloy_run';
const FILE = 'helios_47a_file';
const ORIGINAL = 'helios_47a_original';
const positive = n => Number.isSafeInteger(n) && n > 0;
const nonNegInt = n => Number.isSafeInteger(n) && n >= 0;
const SETTLED_OUTCOMES = new Set(['completed', 'failed', 'expired', 'abandoned']);
const finitePoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.z);

function atDesk(s, stationId) {
  return stationId === HOME && s?.ui?.docked === true && s.ui.dockedStationId === HOME
    && s.world?.currentSectorId === SECTOR && !s.save?.restoring
    && (!s.run?.kind || ['adventure', 'campaign'].includes(s.run.kind))
    && Number.isFinite(s.simTime) && s.simTime >= 0;
}
function completed(s, beat) {
  const list = s.story?.campaign47a?.stepProgress?.[String(beat)]?.completed;
  return Array.isArray(list) ? list : [];
}
// The first paid shift, whatever the hull: the Hitch's iron ticket, the Pelican's buoy, the Mule's or
// Wasp's ram job, or any other desk job that paid out. The chair opens on one clean receipt, so a
// duplicated or half-written row never counts. (It used to read the Hitch mining ticket alone, which
// left every other starter hull without the 47-A conversation.)
export function isFirstShiftDeskReceipt(s, r, { paidOnly = true } = {}) {
  const receipts = s?.missions?.receipts;
  if (!Array.isArray(receipts) || !r || !Number.isFinite(s?.simTime)) return false;
  if (/^contract_47a/.test(String(r.sourceOfferId || '')) // the campaign's own settlement is not a desk wage
    || /^campaign47a:/.test(String(r.storyTag || ''))) return false;
  if (typeof r.missionId !== 'string' || !r.missionId.trim()) return false;
  if (!SETTLED_OUTCOMES.has(r.outcome) || r.id !== `${r.missionId}:${r.outcome}`) return false;
  if (!Number.isFinite(r.at_s) || r.at_s < 0 || r.at_s > s.simTime) return false;
  if (receipts.filter(other => other?.missionId === r.missionId).length !== 1) return false;
  if (paidOnly) return r.outcome === 'completed' && positive(r.rewardCr);
  return nonNegInt(r.rewardCr);
}
export function paidFirstShift(s) {
  const receipts = s?.missions?.receipts;
  return Array.isArray(receipts) && receipts.some(r => isFirstShiftDeskReceipt(s, r, { paidOnly: true }));
}
function originalKept(s) {
  return stationContactMemoryFor(s, 'contact_station_helios_kessler')?.flags?.[`choice_${ORIGINAL}`] === true;
}
function soleMission(s, tag) {
  const rows = s.missions.active.filter(m => m?.status === 'active' && m.storyTag === tag);
  if (rows.length !== 1) return null;
  const m = rows[0];
  return typeof m.id === 'string' && !!m.id.trim() && typeof m.title === 'string' && !!m.title.trim()
    && s.missions.active.filter(other => other?.id === m.id).length === 1 ? m : null;
}
function alloyOffer(s) {
  const slots = s.missions?.boards?.[HOME]?.slots;
  if (!Array.isArray(slots)) return null;
  const matches = slots.filter(o => o?.storyTag === ALLOYS);
  if (matches.length !== 1) return null;
  const o = matches[0];
  return typeof o.id === 'string' && !!o.id.trim() && typeof o.title === 'string' && !!o.title.trim()
    && o.type === 'cargo_delivery' && o.stationId === HOME && o.destStationId === 'station_tethys'
    && o.destSectorId === 'sector_tethys_junction' && o.preloadedCargo === true
    && slots.filter(other => other?.id === o.id).length === 1
    && o.params?.cmdtyId === 'cmdty_alloys' && positive(o.params.qty)
    && Number.isSafeInteger(o.reward_cr) && o.reward_cr >= 0 ? o : null;
}
function scaleRead(s) {
  const r = s.story?.flags?.kessler_comparison_watch?.first;
  return s.story?.flags?.kessler_comparison_watch?.version === 1 && Number.isFinite(r?.plate) && Number.isFinite(r?.stamp) && r.plate > 0 && r.plate < r.stamp
    && positive(r.count) ? r : null;
}

export function heliosCampaignStage(s, stationId) {
  if (!atDesk(s, stationId) || !Array.isArray(s.missions?.active)) return null;
  const beat = s.story?.beatIndex;
  const coldDone = ['mine', 'skim', 'dock'].every(id => completed(s, 0).includes(id));
  if (beat === 0) {
    if (!paidFirstShift(s)) return null;
    const mission = soleMission(s, RECOVERY);
    if (!mission || mission.type !== 'salvage_retrieval' || mission.destStationId !== HOME
      || mission.destSectorId !== SECTOR || mission.params?.cmdtyId !== 'cmdty_47a_assay_sample') return null;
    return { stage: mission.params.sampleRecovered === true ? 'sample_return' : 'sample_outbound', mission };
  }
  if (beat !== 1 || !coldDone || s.story.flags?.contract_47a_payment_withheld !== true) return null;
  const steps = completed(s, 1);
  if (!steps.includes('alloy_run')) {
    const matches = s.missions.active.filter(m => m?.status === 'active' && m.storyTag === ALLOYS);
    if (matches.length) {
      const mission = soleMission(s, ALLOYS);
      return mission?.destStationId === 'station_tethys' && mission.destSectorId === 'sector_tethys_junction'
        ? { stage: 'alloy_outbound', mission } : null;
    }
    const offer = alloyOffer(s);
    return offer ? { stage: 'alloy_ready', offer } : { stage: 'alloy_wait' };
  }
  if (!steps.includes('scale_4')) {
    const course = kesslerScaleWaypoint(s);
    return course && finitePoint(course.pos) ? { stage: 'scale_outbound', course } : null;
  }
  const reading = scaleRead(s);
  return reading ? { stage: 'scale_return', reading } : { stage: 'scale_recorded' };
}
function actionFor(s, f) {
  if (!f) return null;
  const identity = { seed: s.meta?.seed ?? null, stage: f.stage };
  if (f.mission) return { ...identity, kind: 'mission', missionId: f.mission.id,
    storyTag: f.mission.storyTag, title: f.mission.title,
    // The fixed sample source and recovery state are part of the shown assignment.
    fingerprint: JSON.stringify([f.mission.acceptedAt_s ?? null, f.mission.params?.sampleSource ?? null,
      f.mission.params?.samplePos ?? null, f.mission.params?.sampleRecovered === true,
      f.mission.params?.skimResolved === true]) };
  if (f.offer) return { ...identity, kind: 'offer', missionId: f.offer.id,
    fingerprint: JSON.stringify(f.offer) };
  if (f.course) return { ...identity, kind: 'course', sectorId: f.course.sectorId,
    pos: { ...f.course.pos }, label: f.course.label, reason: f.course.reason };
  return null;
}
export function heliosCampaignChoices(s, stationId) {
  const f = heliosCampaignStage(s, stationId);
  if (!f) return [];
  return [{ id: FILE, label: f.stage === 'scale_return' ? 'Show the Scale 4 reading.'
    : f.stage.startsWith('alloy') ? 'What comes after the withheld payment?' : 'What about Contract 47-A?' },
  ...(!originalKept(s) && !f.stage.startsWith('scale')
    ? [{ id: ORIGINAL, label: 'Leave the old weight on my copy.' }] : [])];
}
export function heliosCampaignReply(s, stationId, choiceId) {
  if (![FILE, ORIGINAL].includes(choiceId)) return null;
  const f = heliosCampaignStage(s, stationId);
  if (!f) return { text: 'That one’s out of date.' };
  const kept = originalKept(s);
  const opening = choiceId === ORIGINAL
    ? 'I’ll leave the old weight. A note, not a payment. '
    : kept ? 'You asked me to leave it. I did. '
      : '';
  let text;
  switch (f.stage) {
    case 'sample_outbound':
      text = 'Rope the marked sample in Helios Prime. Watch for the black ship. Bring it home to Helios.'; break;
    case 'sample_return':
      text = f.mission.params.skimResolved === true
        ? 'Got your reading. Dock again at Helios with the sample.'
        : 'Keep the Rope on the sample. Launch and dock again at Helios.'; break;
    case 'alloy_ready':
      text = `They’re holding the freight pay. ${paidFirstShift(s) ? 'Your wages stand.' : 'Old claim’s still open.'} Take the job and I’ll load ${f.offer.params.qty} units. ${f.offer.reward_cr} cr for an intact seal at Tethys. Leave the crate on Scale 4.`; break;
    case 'alloy_outbound':
      text = 'Don’t sell it. Don’t dump it. Dock at Tethys at walking pace. Then watch your crate on Scale 4.'; break;
    case 'alloy_wait':
      text = 'They’re holding the freight pay. No crate for you yet. Check the board.'; break;
    case 'scale_outbound':
      text = 'Fly to Scale 4 at Tethys. Your crate’s still there. Wait for the needle to stop.'; break;
    case 'scale_return':
      text = `Your stamp says ${f.reading.stamp.toFixed(1)}. My scale says ${f.reading.plate.toFixed(1)}. ${kept ? 'You kept the first weight.' : 'Keep both.'} They’re still holding the freight pay. Pick up Furnace detail at Tethys.`; break;
    default:
      text = 'I’m missing a weight. I won’t guess. Pick up Furnace detail at Tethys.';
  }
  return { text: opening + text, campaignHandoffAnswer: true,
    ...(f.offer ? { missionOffer: f.offer } : {}),
    ...(actionFor(s, f) ? { campaignHandoff: actionFor(s, f) } : {}) };
}
export function heliosCampaignActionCurrent(s, stationId, action) {
  const current = actionFor(s, heliosCampaignStage(s, stationId));
  return !!(action && current && JSON.stringify(action) === JSON.stringify(current));
}
export function takeHeliosCampaignAction(ctx, stationId, action) {
  if (!ctx?.bus?.emit || !heliosCampaignActionCurrent(ctx.state, stationId, action)
    || action.kind === 'offer') return false;
  if (action.kind === 'mission') {
    ctx.bus.emit('ui:trackMission', { missionId: action.missionId });
    ctx.bus.emit('ui:pushScreen', { id: 'missionLog', source: 'station-bar' });
  } else {
    ctx.bus.emit('ui:setCourse', { pos: { ...action.pos }, sectorId: action.sectorId,
      label: action.label, reason: action.reason, autopilot: false, source: 'station-bar:kessler' });
  }
  return true;
}
