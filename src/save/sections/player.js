// player save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { stationLifeSaveProjection } from '../../systems/stationContactLoadBoundary.js';
import { clonePlain, freezeInventoryPage } from '../sanitize.js';
import { ceresWorkfleetRefKey, resolveCeresWorkfleetEntityRef, restoreCinderTowAttachment } from '../../combat/persistence.js';
import { defaultPlayer } from '../../core/gameState.js';
import { isUnsafePlainKey } from '../saveSlotIdentity.js';
export function serializePlayer(save) {
    // Rollback transfers the detached inventory straight back to gameplay.
    const player = serializePlayerRecord(save.state, save._rollbackCaptureActive ? null : save._modulePages);
    if (player.shipjack) save.registry?.get('shipjack')?.projectFleetVessels(player.shipjack);
    return player;
  }

export function restorePlayer(save, p) {
    if (!p) return; // missing key → keep newGame defaults
    const player = save.state.player;
    // Optional property facts replace as one record; older slots cannot inherit later custody.
    delete player.shipjack;
    delete player.shipControlTransfers;
    delete player.moduleSales;
    delete save.state.shipjack;
    const cargo = player.cargo; // preserved; restored separately (§4.5 cargo key)
    // The snapshot is laid over the SAME defaults a New Game starts from, never over what the run
    // being left accumulated. Layering it on the live record kept every property the snapshot
    // omits (research firsts, hot-customs flags, debt clocks, a nested bag's extra counters), so
    // loading an earlier save inherited progress from the later run and a first-time discovery
    // could no longer pay: its grant key was still on the ledger. The record is rebuilt in place
    // because other owners hold the object itself.
    const fresh = defaultPlayer();
    for (const key of Object.keys(player)) {
      if (key === 'cargo' || Object.hasOwn(fresh, key) || Object.hasOwn(p, key)) continue;
      delete player[key];
    }
    for (const key of Object.keys(fresh)) {
      if (key !== 'cargo') player[key] = fresh[key];
    }
    for (const k in p) {
      if (k === 'cargo' || isUnsafePlainKey(k)) continue;
      const incoming = p[k];
      const base = fresh[k];
      // Shallow-merge nested bags over the default so an older save cannot drop newer default
      // keys (hints, massSeed); a bag with no default is the save's alone.
      if (
        incoming && typeof incoming === 'object' && !Array.isArray(incoming)
        && base && typeof base === 'object' && !Array.isArray(base)
      ) {
        player[k] = Object.assign({}, base, incoming);
        continue;
      }
      player[k] = incoming;
    }
    player.cargo = cargo;
  }

export function restorePlayerTetherReference(save, d, entityIdRemap) {
    // Input and flight run before tetherGameplay re-adopts its private cache. Bind
    // the saved mirror only through its exact restored player attachment and save ref.
    const state = save.state;
    const tether = state.player?.tether;
    if (tether?.active === true) {
      const id = tether.attachmentId;
      const saved = typeof id === 'string' ? d?.attachments?.byId?.[id] : null;
      const cinderWreck = restoreCinderTowAttachment(state, d, save.registry?.get?.('aftermathWrecks'), entityIdRemap);
      const attachment = typeof id === 'string' ? state.combat?.attachments?.byId?.[id] : null;
      const savedTarget = saved?.targetRef?.kind === 'persistent' ? saved.targetRef.saveId : null;
      const semanticKey = ceresWorkfleetRefKey(saved?.targetRef);
      const semanticTarget = cinderWreck || (semanticKey ? resolveCeresWorkfleetEntityRef(state, saved.targetRef) : null);
      const mappedTarget = semanticTarget ? semanticTarget.id
        : savedTarget != null && entityIdRemap instanceof Map ? entityIdRemap.get(String(savedTarget)) : null;
      const player = state.entities?.get?.(state.playerId);
      const target = mappedTarget != null ? state.entities?.get?.(mappedTarget) : null;
      const mirrorMatches = tether.targetId === mappedTarget || (semanticTarget
        ? !(entityIdRemap instanceof Map) || !entityIdRemap.has(String(tether.targetId))
          || entityIdRemap.get(String(tether.targetId)) === mappedTarget
        : savedTarget != null && String(tether.targetId) === String(savedTarget));
      if (saved && saved.id === id && saved.ownerRef?.kind === 'player' && mirrorMatches
          && attachment?.id === id && attachment.state === 'active' && attachment.ownerId === state.playerId
          && attachment.targetId === mappedTarget && player && target && player !== target
          && player.alive !== false && target.alive !== false
          && Number.isSafeInteger(player.occupantGeneration) && player.occupantGeneration > 0
          && Number.isSafeInteger(target.occupantGeneration) && target.occupantGeneration > 0
          && attachment.ownerGeneration === player.occupantGeneration
          && attachment.targetGeneration === target.occupantGeneration) {
        tether.targetId = mappedTarget;
        save.registry?.get?.('missions')?.restoreTowCustody?.(target);
      } else {
        // A stale or unproven mirror must not steer toward a reused raw entity id.
        tether.active = false;
        tether.targetId = null;
        tether.attachmentId = null;
      }
    }
  }

function serializePlayerRecord(state, pages) {
  const source = state?.player || {};
  const out = {};
  for (const key in source) {
    // Cargo and salvage share their own section. Station news is projected
    // below. Aim, charge and the scanner's hail mirror are transient.
    if (key === 'cargo' || key === 'salvageBay' || key === 'stationLife'
        || key === 'telekinesis' || key === 'launchTotem' || key === 'aimLead' || key === 'hullMark' || key === 'hailTargetId'
        || isUnsafePlainKey(key)) continue;
    const value = source[key];
    const copy = pages && key === 'moduleInventory' && Array.isArray(value)
      ? Object.freeze(value.map(item => captureModulePage(item, pages)))
      : clonePlain(value);
    if (copy !== undefined) out[key] = copy;
  }
  if (Object.prototype.hasOwnProperty.call(out, 'loadoutPresets') && !Array.isArray(out.loadoutPresets)) {
    out.loadoutPresets = [];
  } else if (!Object.prototype.hasOwnProperty.call(out, 'loadoutPresets')
    && state && state.meta && state.meta.createdAt === 'schema-fixture') {
    out.loadoutPresets = [];
  }
  // stationContacts owns these durable station stories; the player envelope carries their
  // bounded projection, consumed back into the native stationLife owner on Continue.
  const stationNews = stationLifeSaveProjection(state && state.stationLife, state && state.simTime);
  if (Object.keys(stationNews.rescueNotices).length || Object.keys(stationNews.deeds).length) {
    out.stationLife = stationNews;
  }
  return out;
}

function captureModulePage(item, pages) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return clonePlain(item);
  const previous = pages.get(item);
  const keys = previous && Object.keys(previous);
  let page = previous ? null : {};
  let n = 0;
  function copyPrefix() {
    page = {};
    for (let i = 0; i < n; i++) page[keys[i]] = previous[keys[i]];
  }
  for (const key in item) {
    if (isUnsafePlainKey(key)) continue;
    const value = clonePlain(item[key]);
    if (value === undefined) continue;
    if (!page && (keys[n] !== key || !sameInventoryValue(previous[key], value))) copyPrefix();
    if (page) page[key] = value;
    n++;
  }
  if (!page && n === keys.length) return previous;
  if (!page) copyPrefix();
  pages.set(item, freezeInventoryPage(page));
  return page;
}

// The JSON cloner detaches provenance objects. Compare those bounded values
// in checksum order so a fresh copy alone doesn't dirty the module.
function sameInventoryValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b) || a.length !== b.length) return false;
  const keys = Object.keys(a);
  const prior = Object.keys(b);
  return keys.length === prior.length && keys.every((key, i) =>
    key === prior[i] && sameInventoryValue(a[key], b[key]));
}
