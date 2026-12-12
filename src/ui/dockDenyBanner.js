// The pilot sees one denial per approach, with a remedy derived from the same
// access rule as the docking command. Voice arbitration remains in the simulation.
import { resolveDockDeny } from '../core/dockAccess.js';
export { resolveDockDeny } from '../core/dockAccess.js';
import { mountDataState, settleDataState } from './uiPrimitives.js';
import { MAP_FOCUS, openGalaxyMap } from './mapAuthority.js';
import { FACTION_BY_ID } from '../data/factions.js';
import { stationGrudgeOwedCr } from '../economy/stationConditions.js';
import { dockApproachFor } from '../core/dockRange.js';
import { resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';

const DEBOUNCE_S = 2;        // same station inside this simTime window = one attempt
const BANNER_TTL_MS = 8000; // long enough to read the fault and take the verb, short enough to leave flight alone
const DENY_CODES = Object.freeze({
  abandoned: 'STATION_DARK',
  private: 'BERTH_RESTRICTED',
  military_only: 'CREDENTIAL_INSUFFICIENT',
  under_construction: 'BERTH_OFFLINE',
  quarantine: 'QUARANTINE_SEAL',
  hostile_rep: 'DOCKING_CLEARANCE_REVOKED',
  speed: 'APPROACH_SPEED',
});

// Only show terms the berth actually enforces.
export function dockDenyRemedyLine(state, deny) {
  if (!deny) return null;
  const field = typeof deny.remedy === 'string' ? deny.remedy.replace(/\s+/g, ' ').trim() : '';
  if (field) return field;
  switch (deny.reason) {
    case 'grudge': {
      const owed = stationGrudgeOwedCr(state, deny.stationId);
      return owed > 0 ? `Settle the remaining ${owed} cr on your slam note.` : null;
    }
    case 'hostile_rep': {
      const floor = deny.minRep;
      if (!Number.isFinite(floor)) return null;
      const meta = deny.factionId && FACTION_BY_ID.get(deny.factionId);
      const name = (meta && meta.name) || deny.factionId || 'their';
      const rep = deny.factionId && state && state.factions && state.factions[deny.factionId]
        ? state.factions[deny.factionId].rep : undefined;
      const at = Number.isFinite(rep) ? ` (you are at ${rep})` : '';
      return `Raise ${name} standing to ${floor}${at}.`;
    }
    case 'military_only': return 'Military clearance required.';
    case 'private': return 'Private berth. Choose a public station.';
    case 'quarantine': return 'Wait for the quarantine seal to lift.';
    case 'under_construction': return 'Wait for commissioning to finish.';
    case 'abandoned': return 'No dock crew. Plot another berth.';
    case 'speed': {
      // The gate is the berth manifest's own speedGate, carried on the deny (no second value here).
      const gate = Number(deny.speedGate);
      return Number.isFinite(gate) && gate > 0 ? `Slow to ${gate} WU/s or less at the berth.` : 'Brake before docking.';
    }
    default: return null;
  }
}

// SHIFT-41: excessive approach speed at the berth. dockDenyReason has no speed refusal, and this
// banner must not invent one: the gate is the berth manifest's own speedGate, read through the
// same owners the dock prompt uses (resolveCollisionProxyManifest + dockApproachFor, whose
// gate/radius/overGate are the manifest berth values at the hull's own dock anchor). Stations
// with no docking manifest resolve no approach and keep today's behaviour — no threshold here.
// Reachable on the attempt handler's own state: the same player/station entities the attempt
// caller (input doDock, via createDockIntent's actor) already reads, so no new plumbing.
export function dockApproachSpeedDeny(state, stationRef) {
  if (!state) return null;
  const refId = typeof stationRef === 'string'
    ? stationRef
    : (stationRef && (stationRef.stationId || (stationRef.data && stationRef.data.stationId))) || null;
  let station = null;
  if (refId) {
    const byStationId = state.entityIndex && state.entityIndex.byStationId;
    const indexed = byStationId && typeof byStationId.get === 'function' ? byStationId.get(refId) : null;
    if (indexed && indexed.alive !== false && indexed.type === 'station') station = indexed;
    if (!station) {
      const list = (state.entityIndex && state.entityIndex.stations) || state.entityList || [];
      if (Array.isArray(list)) {
        station = list.find((e) => e && e.alive !== false && e.type === 'station'
          && e.data && e.data.stationId === refId) || null;
      }
    }
  }
  if (!station && stationRef && typeof stationRef === 'object' && stationRef.pos) station = stationRef;
  if (!station) return null;
  const stationId = refId || (station.data && station.data.stationId) || null;

  let player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player && state.playerId != null && Array.isArray(state.entityList)) {
    player = state.entityList.find((e) => e && e.id === state.playerId) || null;
  }
  if (!player || !player.pos) return null;

  const manifest = resolveCollisionProxyManifest(station);
  const approach = manifest && manifest.docking ? dockApproachFor(manifest, station, player, {}) : null;
  if (!approach || !approach.overGate) return null;

  const data = station.data || {};
  const label = station.name || data.name
    || String(stationId || 'station').replace(/^station_/, '').replace(/_/g, ' ');
  return {
    stationId,
    label,
    reason: 'speed',
    text: 'Brake before docking.',
    factionId: station.factionId || data.factionId || null,
    speedGate: approach.gate,
    speed: approach.speed,
  };
}

// ── registry SYSTEMS-only entry (no update; event-driven) ──────────────────────────────────────

export const dockDenyBanner = {
  name: 'dockDenyBanner',

  init(ctx) {
    this._ctx = ctx;
    this._bus = ctx && ctx.bus;
    this._state = ctx && ctx.state;
    this._last = { stationId: null, t: -Infinity };
    this._onAttempt = (p) => this._handleAttempt(p);
    if (this._bus && this._bus.on) {
      this._bus.on('dock:attempt', this._onAttempt);
      this._bus.on('dock:docked', this._onAttempt);
    }
    this._bannerEl = null;
    this._stageHandle = null;
    this._hideTimer = null;
  },

  _handleAttempt(p) {
    const state = this._state;
    if (!state || !p) return;
    const ref = p.station || p.stationId;
    if (!ref) return;

    // Access refusals keep their own reasons: speed is only the call when the berth would
    // otherwise take the ship but the approach is over the manifest gate.
    const deny = resolveDockDeny(state, ref) || dockApproachSpeedDeny(state, ref);
    if (!deny) return; // dockable → surface NOTHING

    // Debounce: attempt+docked double-signal (or key mashing) inside the window is one attempt.
    const now = state.simTime || 0;
    if (deny.stationId && deny.stationId === this._last.stationId && (now - this._last.t) < DEBOUNCE_S) return;
    this._last = { stationId: deny.stationId, t: now };

    // Scan-result line: silent card text on additive UI state + the additive bus seam.
    // The remedy rides both so the banner and any listener read the same guidance; the voice
    // line below stays the bare refusal (one voice per attempt, never doubled).
    const remedy = dockDenyRemedyLine(state, deny);
    if (!state.ui || typeof state.ui !== 'object') state.ui = {};
    state.ui.dockDeny = { stationId: deny.stationId, label: deny.label, reason: deny.reason, text: deny.text, remedy, t: now,
      ...(deny.reason === 'speed' ? { speedGate: deny.speedGate } : {}) };
    if (this._bus && this._bus.emit) {
      this._bus.emit('dock:denied', { stationId: deny.stationId, reason: deny.reason, text: deny.text, remedy,
        ...(deny.reason === 'speed' ? { speedGate: deny.speedGate } : {}) });
    }

    // ONE comm-denial voice line per attempt — through the arbiter, never a raw toast.
    const helpers = (this._ctx && this._ctx.helpers) || {};
    const line = { channel: 'comms', text: deny.text, kind: 'dockDeny', factionId: deny.factionId };
    if (helpers.voice?.say) helpers.voice.say(line);
    else this._bus?.emit?.('voice:say', line);

    this._render(deny, remedy);
  },

  // ── DOM scan line (cosmetic; fully guarded; never blocks flight) ─────────────────────────────
  // G16-02: the banner goes through the Stage's banner slot — the shared .dp-glass frame and
  // the alerts lane replace this module's own mount point and z-index. A host with no live
  // Stage keeps the legacy #hud seat (styles/ui.css scopes its placement to `#hud >`).
  _render(deny, remedy = null) {
    if (typeof document === 'undefined') return;
    this._hide();

    const el = document.createElement('div');
    el.id = 'sf-dock-deny';
    el.className = 'sf-dock-deny';
    mountDataState(el, 'denied', {
      code: DENY_CODES[deny.reason] || 'CLEARANCE_DENIED',
      headline: 'You cannot dock at ' + deny.label + '.',
      fills: deny.text,
      // The shared frame's detail slot carries the remedy as its own line under the refusal;
      // omitted entirely when no condition can be named from live state.
      detail: remedy || undefined,
      compact: true,
      verb: {
        label: 'Plot another berth',
        onActivate: () => {
          this._hide();
          openGalaxyMap(this._ctx, {
            focus: MAP_FOCUS.SYSTEM,
            source: 'dock-deny',
            stationId: deny.stationId || undefined,
          });
        },
      },
    });

    const stage = this._ctx && this._ctx.stage;
    if (stage && typeof stage.show === 'function') {
      this._stageHandle = stage.show('banner', el, { id: 'sf-dock-deny', severity: 'warn' });
    } else {
      const host = document.getElementById('hud') || document.body;
      if (!host) return;
      host.appendChild(el);
    }
    this._bannerEl = el;
    if (typeof window !== 'undefined') this._hideTimer = window.setTimeout(() => this._hide(), BANNER_TTL_MS);
  },

  _hide() {
    if (this._hideTimer != null && typeof window !== 'undefined') window.clearTimeout(this._hideTimer);
    this._hideTimer = null;
    if (this._stageHandle) { this._stageHandle.clear(); this._stageHandle = null; }
    if (this._bannerEl) settleDataState(this._bannerEl);
    if (this._bannerEl && this._bannerEl.parentNode) this._bannerEl.parentNode.removeChild(this._bannerEl);
    this._bannerEl = null;
  },

  destroy() {
    if (this._bus && this._bus.off && this._onAttempt) {
      this._bus.off('dock:attempt', this._onAttempt);
      this._bus.off('dock:docked', this._onAttempt);
    }
    this._onAttempt = null;
    this._hide();
  },
};

export default dockDenyBanner;
