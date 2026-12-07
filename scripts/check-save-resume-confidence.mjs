#!/usr/bin/env node
// check-save-resume-confidence.mjs - guards the title-screen Continue/Load confidence loop.
//
// A Steam-demo player should know exactly what Continue will restore before clicking it. This
// contract keeps the main menu tied to the save-system index metadata instead of drifting back to a
// blind enabled/disabled button. It also pins the existing save/load signal surface used by toasts,
// menus, and probes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fmtCredits,
  fmtPlaytime,
  latestOccupiedSlot,
  shipLabel,
  slotBadges,
  slotObjectiveSummary,
  slotSummaryLines,
} from '../src/ui/screens/saveLoad.js';
import { save as saveSystem } from '../src/save/saveSystem.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const menu = read('src/ui/screens/mainMenu.js');
const save = read('src/save/saveSystem.js');
const saveLoad = read('src/ui/screens/saveLoad.js');
const uiRoot = read('src/ui/uiRoot.js');
const saveFeedback = read('src/ui/saveFeedback.js');
const missions = read('src/systems/missions.js');
const localizedCoreCopy = read('src/ui/localizedCoreCopy.js');

// Main menu: Continue must be informative, not a blind button.
assert.match(menu, /sf-menu-save-summary/, 'mainMenu must render a latest-save summary beside Continue');
assert.match(menu, /function readSaveIndex\(ctx\)/, 'mainMenu must read the save index through one helper');
assert.match(menu, /listSlots/, 'mainMenu should prefer save.listSlots() when the save system is available');
assert.match(menu, /LS_PREFIX \+ 'index'/, 'mainMenu should fall back to the canonical localStorage save index');
assert.match(menu, /function latestSave\(slots\)/, 'mainMenu must resolve the latest occupied save slot');
assert.match(menu, /function saveSummaryText\(slot, meta\)/, 'mainMenu must format human-readable save metadata');
assert.match(menu, /function objectiveSummaryText\(meta\)/,
  'mainMenu must accept nav, mission, or story resume metadata from the save index');
assert.match(localizedCoreCopy, /continueSummary:\s*\{\s*label:\s*'Continue: \{summary\}'\s*\}/,
  'localized core copy must explicitly label what Continue will load');
assert.match(menu, /continueDoorLine\(latest\.meta\)/,
  'mainMenu Continue door shows the ship, place and time from the selected save');
assert.match(menu, /saveSummaryText\(latest\.slot, latest\.meta\)/,
  'Continue still carries the full save record as its accessible title');
// 2026-09-30 cb8320ea7 (perf wave 7 restore guards): the click frame reads the summary's cached
// `this._latestSave` first and only falls back to a fresh scan — the slot it loads is still the
// one the title summary displays, which is the contract this pin guards.
assert.match(menu, /const latest = (?:this\._latestSave !== undefined\s*\?\s*this\._latestSave\s*:\s*)?latestSave\(readSaveIndex\(ctx\)\);[\s\S]*ctx\.bus\.emit\('game:load',\s*\{\s*slot:\s*latest\.slot\s*\}\)/,
  'Continue should load the exact latest slot displayed in the title summary');
assert.doesNotMatch(menu, /slot:\s*'latest'/,
  'Continue must not ask a second latest resolver to reinterpret the player-visible summary');
assert.doesNotMatch(menu, /boots straight into flight/,
  'mainMenu comments must not claim a divergent/stale boot path');

// Save system: the index must contain enough data for trustworthy resume copy.
for (const field of ['savedAt', 'playtimeS', 'credits', 'sectorName', 'shipName', 'objectiveSummary', 'version']) {
  assert.match(save, new RegExp(field), `save index should include ${field} metadata`);
}
// 2026-09-30 cb8320ea7 (perf wave 7) split the write into a local card so the blob hash can be
// stamped before it lands in the index; the prefer-frozen-envelope-then-live contract is unchanged.
assert.match(save, /const card = fromFile\s*\|\|\s*liveSlotSummary\(slot,\s*envelope,\s*this\.state\);[\s\S]{0,1400}?idx\[slot\]\s*=\s*card;/,
  'save index write should prefer the card frozen from the written envelope, with live state as fallback');
assert.match(save, /slotCardFromEnvelopeData\(slot,\s*envelope/,
  'save index card should be built from the envelope that was just written, not post-encode live state');
// Both index-card builders must emit the full resume context the menu reads.
for (const builder of ['liveSlotSummary', 'slotCardFromEnvelopeData']) {
  assert.match(save, new RegExp(`function ${builder}\\([\\s\\S]*?return \\{[\\s\\S]*?sectorName[\\s\\S]*?shipName[\\s\\S]*?navObjectiveSummary[\\s\\S]*?missionSummary[\\s\\S]*?storySummary[\\s\\S]*?objectiveSummary[\\s\\S]*?version`),
    `save index card builder ${builder} should include sector, ship, and objective context for the main menu`);
}
assert.match(save, /const navSummary = navObjectiveSummary\(state && state\.nav\)/,
  'live save index fallback should preserve active navigation as the first resume hint');
assert.match(save, /const navSummary = navObjectiveSummary\(data\.nav\)/,
  'envelope-frozen save card should read navigation from the written save bytes');
assert.match(save, /const missionSummary = missionObjectiveSummary\(state && state\.missions,\s*state && state\.ui && state\.ui\.trackedMissionId\)/,
  'live save index fallback should fall back to active mission context when nav is clear');
assert.match(save, /const missionSummary = missionObjectiveSummary\(missions,\s*null\)/,
  'envelope-frozen save card should read mission context from the written save bytes');
assert.match(save, /const storySummary = storyObjectiveSummary\(state && state\.story\)/,
  'live save index fallback should fall back to story context when no nav or active mission exists');
assert.match(save, /const storySummary = storyObjectiveSummary\(story\)/,
  'envelope-frozen save card should read story context from the written save bytes');
assert.match(save, /objectiveSummary:\s*resumeObjectiveSummary\(\{\s*navSummary,\s*missionSummary,\s*storySummary\s*\}\)/,
  'save index objective metadata should pick nav, then active mission, then story');
assert.match(save, /import \{ STORY_BEATS \} from '\.\.\/data\/missions\.js'/,
  'save index story fallback should use the canonical story beat table');
assert.match(save, /this\.bus\.emit\('save:completed'/, 'save system must emit save:completed for UI confidence feedback');
assert.match(save, /this\.bus\.emit\('save:error'/, 'save system must emit save:error for failed saves/loads');
assert.match(save, /this\.bus\.emit\('save:loaded'/, 'save system must emit save:loaded after restore');
assert.doesNotMatch(save, /Start or load a game before saving/,
  'save system should leave no-player save feedback to uiRoot save-event listeners');
assert.match(save, /bus\.on\('dock:undocked',\s*\(\)\s*=>\s*this\.requestAutosave\('undock',\s*\{\s*force:\s*true\s*\}\)\)/,
  'station departure must force an autosave so cargo and nav intent are durable before the debounce window');
assert.match(save, /TRANSIENT_ENTITY_FLAGS = new Set\(\[[^\]]*'docked'/,
  'docked must be a transient entity flag so dock autosaves do not freeze Continue');
assert.match(save, /_reconcileFlightReadyAfterLoad\(\)/,
  'load restore must clear stale dock state before save:loaded');
for (const eventName of [
  'dock:docked',
  'jump:arrive',
  'mission:completed',
  'mission:failed',
  'mission:expired',
  'story:beatAdvanced',
  'player:respawn',
]) {
  assert.match(save, new RegExp(`bus\\.on\\('${eventName}'[\\s\\S]*requestAutosave`),
    `save system must autosave on ${eventName}`);
}
assert.doesNotMatch(save, /bus\.on\('sector:enter'[\s\S]*?requestAutosave/,
  'sector entry is not an autosave milestone: the live rules checkpoint undock, jump arrival, mission settlement, story, large payments, and respawn');
assert.doesNotMatch(save, /bus\.on\('mission:accepted'[\s\S]*?requestAutosave/,
  'accepting a mission is not durable progress until it settles');
for (const eventName of ['economy:tradeCompleted', 'ship:purchased', 'module:purchased']) {
  assert.match(save, new RegExp(`bus\\.on\\('${eventName}'[\\s\\S]*AUTOSAVE_PAYMENT_MIN_CR[\\s\\S]*requestAutosave\\('payment'`),
    `save system must autosave ${eventName} only when the payment reaches the checkpoint threshold`);
}
assert.match(save, /if \(!options\.force && now - this\._lastAutosaveAt < AUTOSAVE_DEBOUNCE_MS\) return false;/,
  'forced autosaves should bypass only the debounce gate');
assert.match(save, /_slotIndexWithFallback\(\)/,
  'save system must recover slot metadata from stored envelopes when sf.save.index is missing or corrupt');
// cb8320ea7 (wave 7) gave _scanStoredSlots an (indexed, raws) signature for the blob-hash trust path.
assert.match(save, /_scanStoredSlots\(/,
  'save system must scan stored slot envelopes as a best-effort index recovery path');

const previousLocalStorage = globalThis.localStorage;
globalThis.localStorage = makeStorage();
try {
  localStorage.setItem('sf.save.quick', JSON.stringify(makeEnvelope({
    slot: 'quick',
    savedAt: '2026-06-27T12:00:00.000Z',
    playtimeS: 120,
    credits: 900,
    shipName: 'ship_kestrel',
    objective: { kind: 'story', label: 'Cold Start', reason: 'Mine the marked rock' },
  })));
  localStorage.setItem('sf.save.auto', JSON.stringify(makeEnvelope({
    slot: 'auto',
    savedAt: '2026-06-27T12:05:00.000Z',
    playtimeS: 420,
    credits: 1300,
    shipName: 'ship_kestrel_runner',
    objective: { kind: 'trade', label: 'Probe Buyer', commodityId: 'cmdty_food' },
  })));
  localStorage.setItem('sf.save.index', '{corrupt');

  const recovered = saveSystem.listSlots();
  assert.equal(recovered.quick.slot, 'quick', 'save.listSlots should recover quick when index is corrupt');
  assert.equal(recovered.auto.slot, 'auto', 'save.listSlots should recover autosave when index is corrupt');
  assert.match(recovered.auto.objectiveSummary, /Route: Probe Buyer/,
    'recovered slot metadata should preserve objective summary for Continue/Load trust');
  assert.equal(saveSystem._latestSlot(), 'auto',
    'save.load("latest") resolver should use recovered slot metadata, not only sf.save.index');

  localStorage.setItem('sf.save.index', JSON.stringify({
    auto: { slot: 'auto', savedAt: '2026-01-01T00:00:00.000Z', playtimeS: 1 },
  }));
  assert.equal(saveSystem.listSlots().auto.savedAt, '2026-06-27T12:05:00.000Z',
    'slot scan should beat stale index metadata when the stored envelope is newer');
} finally {
  if (previousLocalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = previousLocalStorage;
}

// Save system: player-authored navigation intent must survive Continue/Load.
assert.match(save, /data\.nav\s*=\s*this\._serializeNav\(\)/,
  'save data must include the active navigation intent');
assert.match(save, /_restoreNav\(data\.nav\)/,
  'load restore must rebuild navigation intent before save:loaded listeners run');
assert.match(save, /function sanitizeNavState\(nav\b/,
  'saved navigation must be sanitized into a plain JSON contract');
assert.match(save, /function sanitizeNavWaypoint\(waypoint\b[\s\S]*commodityId/s,
  'trade route waypoints must persist the commodity id needed at the destination market');
assert.match(save, /this\.bus\.emit\('nav:waypoint',\s*restored\.waypoint \|\| null\)/,
  'restoring a save must rebroadcast the restored or cleared waypoint');
assert.match(missions, /_restoreNavigationAfterLoad\(\)[\s\S]*_trackedOrFirstActiveMission\(\)[\s\S]*existing && existing\.kind === 'trade'/,
  'mission save-load repair should preserve saved trade waypoints when no active mission owns navigation');
assert.match(missions, /_restoreNavigationAfterLoad\(\)[\s\S]*_refreshNavigation\(\{\s*silent:\s*true\s*\}\)/,
  'active missions should still reclaim navigation after load');

// Save/Load remains the fuller slot inspector. Main menu and Save/Load must share the same source
// of truth instead of inventing separate storage schemes.
assert.match(saveLoad, /function readSlots\(ctx\)/, 'saveLoad must keep reading slots defensively');
assert.match(saveLoad, /listSlots/, 'saveLoad should also prefer save.listSlots()');
assert.match(saveLoad, /function latestOccupiedSlot\(slots\)/, 'saveLoad must preserve latest-slot resolution for export/selection');
assert.match(saveLoad, /sf-slot-context/, 'saveLoad slot rows must show ship/sector context');
assert.match(saveLoad, /sf-slot-detail/, 'saveLoad slot rows must show save details');
assert.match(saveLoad, /sf-slot-badge/, 'saveLoad slot rows must show status/version badges');
assert.match(saveLoad, /slotSummaryLines\(meta\)/, 'saveLoad must render slot summaries through the tested formatter');
assert.match(saveLoad, /function slotObjectiveSummary\(meta\)/,
  'saveLoad slot details must read nav, mission, or story resume metadata');
assert.match(saveLoad, /slotBadges\(id,\s*meta,\s*currentSlot,\s*latestSlot\)/,
  'saveLoad must render current/latest/version badges through the tested formatter');
assert.match(menu, /objectiveSummary/, 'mainMenu Continue summary must include saved objective context when available');
assert.match(saveLoad, /objectiveSummary/, 'saveLoad slot details must include saved objective context when available');
assert.match(saveLoad, /const ids = \['quick'\];[\s\S]*if \(slots\.autosave \|\| slots\.auto\) ids\.push[\s\S]*for \(let i = 1; i <= SLOT_COUNT - 1; i\+\+\)/,
  'saveLoad should list autosave directly after quick, before manual slots');

assert.equal(fmtPlaytime(3660), '1h 1m played', 'saveLoad should format hour-scale playtime');
assert.equal(fmtCredits(12345.4), '12,345 CR', 'saveLoad should format credits with separators');
assert.equal(shipLabel('ship_kestrel_runner'), 'Kestrel Runner', 'saveLoad should turn ship ids into readable labels');
const summary = slotSummaryLines({
  savedAt: '2026-06-27T12:00:00Z',
  playtimeS: 3660,
  credits: 12345,
  sectorName: 'Helios Reach',
  shipName: 'ship_kestrel_runner',
  objectiveSummary: 'Route: Tethys Trade Hub - Provisions',
  version: 5,
});
assert.equal(summary.context, 'Helios Reach - Kestrel Runner', 'saveLoad context should combine sector and ship');
assert.match(summary.detail, /Route: Tethys Trade Hub - Provisions/, 'saveLoad detail should include saved objective context');
assert.match(summary.detail, /1h 1m played/, 'saveLoad detail should include playtime');
assert.match(summary.detail, /12,345 CR/, 'saveLoad detail should include credits');
assert.equal(slotObjectiveSummary({ storySummary: 'Story: Honest Work - Accept a haul' }), 'Story: Honest Work - Accept a haul',
  'saveLoad should show story context for quiet saves without active nav');
assert.equal(slotObjectiveSummary({ missionSummary: 'Mission: Supply Run', storySummary: 'Story: Honest Work' }), 'Mission: Supply Run',
  'saveLoad should prefer active mission context over story context');
assert.equal(slotObjectiveSummary({ navObjectiveSummary: 'Route: Helios Gate', missionSummary: 'Mission: Supply Run' }), 'Route: Helios Gate',
  'saveLoad should prefer active navigation context over mission context');
assert.equal(slotObjectiveSummary({ missionSummary: 'Mission: Contract 47-A: Mass Variance Sample' }),
  'Mission: Recover the 47-A sample',
  'Load shows the player-facing 47-A job, not the filing title');
assert.deepEqual(slotBadges('quick', { savedAt: '2026-06-27T12:00:00Z', version: 5 }, 'quick', 'auto'), ['Current', 'v5'],
  'current occupied slot should get current and version badges');
assert.deepEqual(slotBadges('auto', { savedAt: '2026-06-27T12:00:00Z', version: 5 }, 'quick', 'auto'), ['Latest', 'v5'],
  'latest non-current occupied slot should get latest and version badges');
assert.equal(latestOccupiedSlot({
  quick: { playtimeS: 120, version: 5 },
  auto: { playtimeS: 420, version: 5 },
}), 'auto', 'saveLoad latest-slot badges should fall back to playtime when timestamps are absent');
assert.equal(latestOccupiedSlot({
  quick: { savedAt: '2026-06-27T12:00:00Z', playtimeS: 900, version: 5 },
  auto: { lastSavedAt: '2026-06-27T12:05:00Z', playtimeS: 1, version: 5 },
}), 'auto', 'saveLoad latest-slot badges should prefer savedAt/lastSavedAt timestamps when present');

// UI save feedback: F5/F9/autosave and Save/Load screen actions all converge through save events.
// 'save:started' is intentionally not toasted — the write lands in milliseconds and 'Saved …'
// follows, so two receipts for one press only crowded the lane (wireSaveFeedback's own comment).
assert.match(uiRoot, /function wireSaveFeedback\(bus,/,
  'uiRoot must centralize save/load feedback');
for (const eventName of ['save:completed', 'save:loaded', 'save:error']) {
  assert.match(uiRoot, new RegExp(`bus\\.on\\('${eventName}'`), `uiRoot must listen for ${eventName}`);
}
assert.doesNotMatch(uiRoot, /bus\.on\('save:started'[\s\S]{0,200}emit\('toast'/,
  'save:started stays silent by design — the completion receipt is the one toast');
assert.match(uiRoot, /import \{ saveErrorText, saveSlotLabel, shouldToastSaveError \} from '\.\/saveFeedback\.js'/,
  'uiRoot must use the shared save feedback formatter and title suppression policy');
assert.match(uiRoot, /export \{ saveErrorText \}/,
  'uiRoot must preserve its public saveErrorText export');
assert.match(saveFeedback, /function saveErrorText\(payload = \{\}\)/,
  'shared save feedback module must translate save error reasons into player copy');
assert.match(uiRoot, /Autosaved/, 'uiRoot should show a short autosave completion toast');
assert.match(saveFeedback, /Start or load a game before saving/,
  'shared save feedback should explain no-player save failures');
assert.match(saveFeedback, /No save found for /,
  'shared save feedback should explain load misses');
assert.doesNotMatch(saveLoad, /Saving to /, 'saveLoad should not duplicate the centralized save:started toast');

console.log('Save/resume confidence OK - title Continue shows latest-save context and loads the displayed slot.');

function makeEnvelope({ slot, savedAt, playtimeS, credits, shipName, objective }) {
  return {
    fmt: 'spaceface-save',
    version: 5,
    savedAt,
    playtimeS,
    slot,
    data: {
      meta: { playtimeS, lastSavedAt: savedAt },
      player: { credits, activeShipIndex: 0, ownedShips: [{ defId: shipName }] },
      entities: {
        player: {
          id: 'saved-player',
          type: 'ship',
          defId: shipName,
          pos: { x: 0, z: 0 },
          vel: { x: 0, z: 0 },
          rot: 0,
          angVel: 0,
          flags: {},
          data: {},
        },
        persistent: [],
      },
      world: {
        currentSectorId: 'sector_helios_prime',
        sectors: { sector_helios_prime: { id: 'sector_helios_prime', name: 'Helios Prime' } },
      },
      nav: { waypoint: objective || null },
      missions: { active: [], story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 } },
    },
  };
}

function makeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] || null; },
    getItem(key) { key = String(key); return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(String(key)); },
    clear() { map.clear(); },
  };
}
