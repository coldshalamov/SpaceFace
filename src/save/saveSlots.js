import { adventureSaveIssue, compareOccupiedSlotNewestFirst, isSaveSlotId } from './saveSlotIdentity.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';
import { isSaveVersionSupported } from './saveVersionWindow.js';
import { validSaveName } from './store/sfsCodec.js';
import { createSharedPass } from './store/saveFileStore.js';

export const AUTO_SLOTS = ['auto', 'auto-2', 'auto-3'];

// Timer saves replace each other first, so quiet flight never pushes out the
// saves made at a dock, a jump or a finished contract.
export function isTimerAutosave(reason) {
  return reason === 'interval' || reason === 'unload-home';
}

// Qualified ids travel through the existing slot commands. They are never paths.
// F5/F9 and manual saves without a campaign always address the active flight.
export function slotAddress(id, active) {
  const parts = String(id).split(':');
  const slot = parts.pop();
  const campaignId = parts.length ? parts.pop() : active;
  if (parts.length || !validSaveName(campaignId) || !validSaveName(slot) || !isSaveSlotId(slot))
    throw new Error('Invalid campaign slot');
  return { campaignId, slot };
}

export function slotName(id) {
  return String(id).split(':').at(-1);
}

function headerCard(header) {
  const card = { ...header.card, savedAt: header.savedAt, playtimeS: header.playtime, version: header.schema };
  const reason = header.schema > CURRENT_VERSION ? 'newer_version'
    : !isSaveVersionSupported(header.schema) ? 'older_version'
      : adventureSaveIssue(card) || card.reason;
  if (reason) card.reason = reason;
  card.round = null;
  if (card.summary) card.summary = { ...card.summary, round: null };
  return card;
}

async function fetchSlotRows(store) {
  // A folder already verifies its slots in parallel, including backup bytes.
  // Finish that work before reading the next campaign's files.
  const campaigns = [];
  for (const campaignId of await store.campaignIds()) {
    campaigns.push({ campaignId, rows: await store.campaign(campaignId).list() });
  }
  return campaigns;
}

// Share disk reads by store. Each caller still needs its own active and autoRank cards.
const slotPasses = createSharedPass();

// No cross-call snapshot is kept. A reader generation owned by one realm
// cannot be invalidated by a mutation in another realm (the page receipt
// bumps only the page's generation, never the save worker's), and a failed
// or partial mutation may land bytes without any receipt at all, so a
// reused projection can outlive the files it describes. Every sequential
// list re-reads the verified rows; concurrent lists still share the one
// pass above, and notifyCampaignChange below marks an in-flight pass dirty
// so its waiters re-read instead of settling on pre-mutation rows.

function projectCards(campaigns, active) {
  const cards = {};
  for (const { campaignId, rows } of campaigns) {
    for (const { slot: name, header, damaged, backupHeader, recovery, hasBackup } of rows) {
      const slot = campaignId + ':' + name;
      let card = damaged ? { reason: 'damaged', playtimeS: 0 } : headerCard(header);
      let earlier = recovery;
      const backup = backupHeader ? headerCard(backupHeader) : null;
      if (card.reason && card.reason !== 'newer_version' && backup && !backup.reason) {
        card = backup; earlier = true;
      }
      // Restore backup obeys the same window/content rule as a normal load: never offer
      // a backup that would itself be refused as older_version or newer_version.
      const backupUsable = !!backup && !backup.reason;
      cards[slot] = { ...card, slot, campaignId, active: campaignId === active,
        generation: header?.generation, recoveryAvailable: !!hasBackup && !earlier && (!backupHeader || backupUsable),
        ...(earlier ? { integrity: 'recovery' } : {}) };
    }
    const autos = AUTO_SLOTS.map(name => cards[campaignId + ':' + name]).filter(Boolean)
      .sort(compareOccupiedSlotNewestFirst);
    autos.forEach((card, rank) => { card.autoRank = rank; });
  }
  return cards;
}

export async function listCampaignSlots(store, active) {
  const pending = slotPasses.share(store, () => fetchSlotRows(store));
  return projectCards(await pending, active);
}

// A detached simulation can finish a write after the next title has mounted.
const listeners = new Set();
export function onCampaignChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyCampaignChange() {
  for (const listener of listeners) listener();
}

onCampaignChange(() => {
  slotPasses.bumpAll();
});
