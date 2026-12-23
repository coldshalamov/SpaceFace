// Compact sector-law + authority response presenter.
//
// Read-only over simulation state. The lawSecurity system remains the sole incident/AI authority;
// this module renders its public events and the shared sectorLawProfile contract using sim time.
import { ensureStyle } from './kit/style.js';
import { FACTION_BY_ID } from '../data/factions.js';
import { SECTORS } from '../data/sectors.js';
import { sectorLawProfile } from './securityReadout.js';
import { INK_SHADOW } from './hudBrackets.js';
import { openingInstructionSolo } from './hudAttention.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';
import { isPlayerWanted } from '../systems/heat.js';
import { classifyImpactResponsibility } from '../combat/killCausality.js';
import { targetDisplayName } from './targetPanel.js';
import { counted } from './numberFormat.js';
import { inSwarmRun } from './swarmGlass.js';
import { requestUiFrame, cancelUiFrame } from './uiFrameClock.js';
import { lawStandingFoldFor, STANDING_FOLD_WINDOW_S } from './lawStandingFold.js';


const STYLE_ID = 'sf-sector-law-style';
const RECEIPT_TTL_S = 4;
// G8: a law change is one line, then the badge. The paragraph stays off the flight card.
export const LAW_LINE_TTL_S = 4;

export function lawChangeLine(profile) {
  const name = String(profile && profile.sectorName || 'SECTOR').toUpperCase();
  const level = String(profile && profile.level || 'LAW');
  return `${name} · ${level}`;
}

export function visibleLawNodes(mode) {
  if (mode === 'line') return ['line'];
  if (mode === 'badge') return ['badge'];
  return [];
}

export function stepLawHud(active, input, now) {
  const t = Number(now) || 0;
  if (!input) {
    if (active && active.mode === 'line' && t >= active.hideAt) {
      return {
        mode: 'badge',
        profile: active.profile,
        badge: active.profile && active.profile.level || '',
        line: '',
      };
    }
    return active;
  }
  if (input.type === 'change') {
    return {
      mode: 'line',
      profile: input.profile,
      hideAt: t + LAW_LINE_TTL_S,
      badge: '',
      line: lawChangeLine(input.profile),
    };
  }
  return {
    mode: 'badge',
    profile: input.profile,
    hideAt: Infinity,
    badge: input.profile && input.profile.level || '',
    line: '',
  };
}

function entityById(state, id) {
  if (!state || id == null) return null;
  if (state.entities && typeof state.entities.get === 'function') return state.entities.get(id) || null;
  return null;
}

function entityName(entity) {
  const data = entity && entity.data || {};
  return String(data.callsign || data.displayName || data.name || entity && entity.name || '').trim();
}

function factionName(id) {
  const faction = FACTION_BY_ID.get(id);
  return String(faction && faction.name || id || 'Unknown authority').replace(/^faction_/, '');
}

/**
 * The authority that holds an authored station, from the same sector table `stationName` reads.
 * Null for a station that table does not know: an unknown dock is never given a borrowed faction,
 * and a receipt with no station never reaches here at all.
 */
export function stationAuthority(stationId) {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === stationId);
    if (!station) continue;
    const faction = station.factionId ? FACTION_BY_ID.get(station.factionId) : null;
    return faction && faction.name ? String(faction.name) : null;
  }
  return null;
}

/**
 * The faction of the patrol that took a customs submission, read off that patrol while it is still
 * in the world (the receipt paints the moment it is filed, before the patrol despawns). Null when
 * the receipt is not a customs scan, the patrol is gone, or its faction is not a known one.
 */
function patrolAuthority(state, receipt) {
  if (!receipt || receipt.cause !== 'customs_scan') return null;
  const patrol = entityById(state, receipt.patrolId);
  if (!patrol || patrol.alive === false || !patrol.factionId) return null;
  const faction = FACTION_BY_ID.get(patrol.factionId);
  return faction && faction.name ? String(faction.name) : null;
}

/** The spoken label with the holding authority first (the incident card's label names it too). */
function withAuthority(authority, label) {
  return 'Authority ' + authority + '. ' + label;
}

export function stationName(state, stationId) {
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === stationId);
    if (station) return station.name;
  }
  const byStationId = state && state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && byStationId.get && byStationId.get(stationId);
  if (indexed) return entityName(indexed) || String(stationId || 'protected station').replace(/^station_/, '').replace(/_/g, ' ');
  return String(stationId || 'protected station').replace(/^station_/, '').replace(/_/g, ' ');
}

function sameEntityId(a, b) {
  return a != null && b != null && String(a) === String(b);
}

function generationMatches(entity, expected) {
  if (expected == null) return false;
  return !!(entity && entity.occupantGeneration != null && entity.occupantGeneration === expected);
}

function isPlayerAggressor(payload, state) {
  if (!payload) return false;
  // The law's canonical player cause/stable id is authoritative even when the live entity is gone.
  if (/^player_(assault|piracy)$/.test(String(payload.cause || ''))) return true;
  if (payload.offenderStableId === 'player') return true;
  const attacker = entityById(state, payload.attackerId);
  if (!generationMatches(attacker, payload.attackerGeneration)) return false;
  if (state && sameEntityId(payload.attackerId, state.playerId)) return true;
  return !!(attacker && (attacker.isPlayer === true || attacker.data?.isPlayer === true));
}

function incidentVictimIsPlayer(payload, state) {
  if (!payload || !state || !sameEntityId(payload.victimId, state.playerId)) return false;
  return generationMatches(entityById(state, payload.victimId), payload.victimGeneration);
}

function incidentInvolvesPlayer(payload, state) {
  if (!payload || !state) return false;
  if (isPlayerAggressor(payload, state)) return true;
  return incidentVictimIsPlayer(payload, state);
}

export function authorityTargetText(payload, state) {
  if (!payload || payload.attackerId == null) {
    if (payload && /^player_(assault|piracy)$/.test(String(payload.cause || ''))) return 'YOU · AGGRESSOR';
    return 'UNKNOWN AGGRESSOR';
  }
  if (isPlayerAggressor(payload, state)) {
    return /^player_(assault|piracy)$/.test(String(payload.cause || '')) ? 'YOU · AGGRESSOR' : 'YOU · INCIDENT SUBJECT';
  }
  // The same display-name path as the roster/panel: readableIdentity rejects id-shaped names,
  // a def resolves to its catalog name, and an entity that is gone or recycled reads as a contact
  // — neither raw ids nor a wrong recycled hull name ever reach the law card.
  const attacker = entityById(state, payload.attackerId);
  if (payload.attackerGeneration != null && !generationMatches(attacker, payload.attackerGeneration)) {
    return 'CONTACT';
  }
  return attacker ? targetDisplayName(attacker) : 'CONTACT';
}

export function authorityAggressorText(target) {
  const value = String(target || '');
  return /AGGRESSOR|INCIDENT SUBJECT/.test(value) ? value : `AGGRESSOR ${value}`;
}

// Gun and station incidents only. A collision is told by the collision classifier
// (collisionResponsibilityLine) and never reaches this table, so a ram is never "an attack".
function causeText(cause) {
  switch (String(cause || '')) {
    case 'player_assault': return 'Patrol assault inside protected jurisdiction';
    case 'player_piracy': return 'Attack on a protected civilian';
    case 'npc_piracy': return 'Civilian distress inside protected jurisdiction';
    case 'hostile_fire': return 'Hostile fire inside protected jurisdiction';
    case 'self_defense': return 'Self-defense response';
    default: return 'Verified aggression inside protected jurisdiction';
  }
}

/** Options the pilot can still take before a player-caused distress escalates. */
export function firstLawOptionLine(payload, state) {
  if (!payload) return '';
  const cause = String(payload.cause || '');
  if (cause !== 'player_assault' && cause !== 'player_piracy') return '';
  const status = String(payload.status || 'distress');
  if (status !== 'distress') return '';
  if (isPlayerWanted(state)) {
    return ' You are already wanted. Leaving the ring does not stand this patrol down.';
  }
  return ' Leave the station ring and hold fire — patrol stands down. Keep firing and they arrive armed.';
}

/**
 * Why a collision kill is or is not the pilot's. Only collision causes — a gun kill
 * already has its own receipt. Returns null when this event is not that question.
 */
function collisionChargeLine(payload) {
  if (payload.playerCaused !== true) return 'Not your collision. You are not responsible.';
  if (payload.outcome === 'lawful') return 'Your collision killed a hostile. Law clears it.';
  if (payload.outcome === 'unwitnessed') {
    return payload.sustainedAssault === true
      ? 'You kept at them, but nobody saw the collision. No charge yet.'
      : 'Your collision. Nobody saw it, so there is no charge yet.';
  }
  if (payload.outcome === 'charged_unstable') {
    return 'Authorities witnessed your collision. No charge has been filed.';
  }
  if (payload.kind === 'lawful_kill') return 'Your collision killed a protected patrol. A charge has been filed.';
  if (payload.sustainedAssault === true || payload.kind === 'unlawful_kill') {
    return 'You kept hitting them. This collision is the attack, not an accident.';
  }
  if (payload.outcome === 'charged' || payload.kind === 'reckless_kill') {
    return 'Your collision killed a civilian. Charged reckless, not a continued attack.';
  }
  return null;
}

export function collisionResponsibilityLine(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const cause = payload.cause;
  if (cause !== 'terrain_collision' && cause !== 'ship_collision') return null;
  const classified = payload.impactLink ? classifyImpactResponsibility(payload.impactLink) : null;
  if (classified && classified.responsible === false) return classified.line;
  const charge = collisionChargeLine(payload);
  if (classified && classified.responsible && charge) return `${classified.line} ${charge}`;
  if (classified && classified.responsible) return classified.line;
  return charge;
}

export function collisionResponsibilityReceipt(payload) {
  const line = collisionResponsibilityLine(payload);
  if (!line) return null;
  const charged = payload.outcome === 'charged' || payload.outcome === 'discovered';
  return { outcome: 'collision_responsibility', text: line, cause: payload.cause,
    stationId: payload.stationId ?? null, danger: charged,
    statusText: charged ? 'CHARGE FILED' : payload.outcome === 'lawful' ? 'CLEARED' : 'NO CHARGE FILED' };
}

/**
 * The incident's cause line. A distress raised by a collision kill is told by the collision
 * classifier line — `collisionLine`, the receipt of the same victim the presenter joined it to, or
 * the payload's own collision cause/impactLink — and only gun incidents fall to `causeText`.
 */
export function incidentCauseLine(payload, collisionLine = null) {
  return collisionLine || collisionResponsibilityLine(payload) || causeText(payload && payload.cause);
}

/** Does this distress belong to the collision kill the law just adjudicated (same victim, same moment)? */
export function incidentJoinsCollision(payload, story) {
  if (!payload || !story || !sameEntityId(payload.victimId, story.victimId)) return false;
  const at = payload.startedAt == null ? story.at : Number(payload.startedAt);
  return Number.isFinite(at) && Math.abs(at - story.at) <= STANDING_FOLD_WINDOW_S;
}

export function authorityIncidentReadout(payload, state, simTime = state && state.simTime || 0, collisionLine = null) {
  if (!payload || !payload.id) return null;
  // A player may only be presented as an enforcement target when the incident's canonical cause
  // proves player aggression. Never turn a neutral-player payload into an invented police pursuit.
  if ((isPlayerAggressor(payload, state)
    || (state && sameEntityId(payload.attackerId, state.playerId)))
    && !/^player_(assault|piracy)$/.test(String(payload.cause || ''))) return null;
  const target = authorityTargetText(payload, state || {});
  const authority = factionName(payload.factionId);
  const station = stationName(state, payload.stationId);
  const status = String(payload.status || 'distress');
  const eta = payload.dispatchAt == null ? null : Math.max(0, Number(payload.dispatchAt) - Number(simTime || 0));
  const units = Array.isArray(payload.responderIds) ? payload.responderIds.length : 0;
  const causeLine = incidentCauseLine(payload, collisionLine);
  const option = firstLawOptionLine(payload, state);
  const distressDetail = option && causeLine && !/[.!?]$/.test(causeLine)
    ? causeLine + '.' + option : causeLine + option;
  // ONE LAW LADDER (2026-12-06): a player-attacker incident is presented by its heat tier alone.
  // The warning rung belongs to the amber alert-lane line — no authority card at all. Hail shows
  // the middle rung with no weapons authorized. Only the intercept tier may say INTERCEPT or
  // count a dispatch ETA, and the countdown reads in whole seconds.
  if (payload.playerLadder === true && status !== 'resolved' && status !== 'responding') {
    const tier = payload.responseTier || null;
    if (tier !== 'hail' && tier !== 'intercept') return null;
    if (tier === 'hail') {
      return Object.freeze({
        mode: 'incident', danger: false,
        flag: 'DISTRESS LOGGED', authority, station, target,
        headline: 'PATROL HAILING — STAND DOWN',
        detail: causeLine, statusText: 'WEAPONS HOLD', eta: null,
      });
    }
    return Object.freeze({
      mode: 'incident', danger: true,
      flag: 'DISTRESS LOGGED', authority, station, target,
      headline: 'PATROL DISPATCH PENDING',
      detail: distressDetail,
      statusText: eta == null ? '' : `ETA ${Math.max(0, Math.ceil(eta))} S`, eta,
    });
  }
  if (status === 'resolved') {
    const disengaged = payload.outcome === 'disengaged';
    return Object.freeze({
      mode: 'receipt', danger: false,
      flag: 'AUTHORITY RECEIPT', authority, station, target,
      headline: disengaged ? 'CONTACT BROKEN · PATROL STOOD DOWN' : 'THREAT CLEARED · APPROACH SECURE',
      detail: disengaged ? 'Aggressor cleared the station ring.' : 'Incident target is no longer active.',
      statusText: 'RESOLVED', eta: null,
    });
  }
  if (status === 'responding') {
    return Object.freeze({
      mode: 'incident', danger: true,
      flag: 'INTERCEPT ACTIVE', authority, station, target,
      headline: `${counted(units, 'PATROL UNIT', 'PATROL UNITS')} INTERCEPTING`,
      detail: causeLine, statusText: 'WEAPONS AUTHORIZED', eta: null,
    });
  }
  if (status === 'monitoring') {
    return Object.freeze({
      mode: 'incident', danger: true,
      flag: 'DISTRESS ACTIVE', authority, station, target,
      headline: 'NO PATROL IN RANGE',
      detail: `${causeLine} · distress remains active.`, statusText: 'NO ETA', eta: null,
    });
  }
  return Object.freeze({
    mode: 'incident', danger: true,
    flag: 'DISTRESS LOGGED', authority, station, target,
    headline: 'PATROL DISPATCH PENDING',
    detail: distressDetail, statusText: eta == null ? '' : `ETA ${Math.max(0, Math.ceil(eta))} S`, eta,
  });
}

export function directLawReceiptText(receipt) {
  if (!receipt || receipt.incidentId) return null;
  switch (receipt.outcome) {
    case 'protected_withdrawal': return 'CONTACT WITHDREW · station protection prevented return fire';
    case 'retaliation_authorized': return 'SELF-DEFENSE AUTHORIZED · you fired first; break contact to disengage';
    default: return receipt.text ? String(receipt.text).replace(/\s+/g, ' ').trim() : null;
  }
}

export function createSectorLawPresenter(ctx) {
  const { state, bus } = ctx;
  ensureStyle(globalThis.document, STYLE_ID, `
  /* The law card sits back on the HUD's standard translucent plate (same material as the contact
     roster below it): corner brackets over open vacuum lost the headline to the render — a lit
     gas giant fills this corner, and the band tuner chip used to anchor inside the block. */
  #sf-sector-law { position:relative; width:100%; z-index:1070;
    box-sizing:border-box; padding:9px 11px 10px; pointer-events:none; contain:layout paint style;
    /* Opaque enough to hold the headline over a lit planet without a backdrop blur (flight floor:
       no backdrop-filter over the live picture). */
    background:rgba(10,14,20,.92);
    border:1px solid var(--hud-line, rgba(148,178,205,.2));
    border-radius:4px; box-shadow:0 14px 30px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.05);
    color:#e7edf5; text-shadow:${INK_SHADOW};
    font-family:var(--hud-body,"IBM Plex Sans","Segoe UI",sans-serif); transition:opacity .16s ease-out, transform .16s ease-out; }
  #ui-root > #sf-sector-law { position:absolute; top:112px; right:20px; width:min(300px, calc(100vw - 40px)); }
  #sf-sector-law[hidden] { display:none !important; }
  #sf-sector-law.sf-law--badge { width:max-content; max-width:100%; padding:4px 10px; }
  #sf-sector-law.sf-law--badge .sf-law__headline,
  #sf-sector-law.sf-law--badge .sf-law__meta,
  #sf-sector-law.sf-law--badge .sf-law__detail,
  #sf-sector-law.sf-law--badge .sf-law__standing { display:none; }
  #sf-sector-law.sf-law--line .sf-law__head,
  #sf-sector-law.sf-law--line .sf-law__meta,
  #sf-sector-law.sf-law--line .sf-law__detail,
  #sf-sector-law.sf-law--line .sf-law__standing { display:none; }
  .sf-law__head { display:flex; justify-content:space-between; gap:12px;
    font:700 12px var(--hud-display,"IBM Plex Sans",sans-serif); letter-spacing:.06em;
    color:var(--accent,#4f8fdd); }
  .sf-law__headline { margin-top:5px; font:700 14px/1.2 var(--hud-display,"IBM Plex Sans",sans-serif); letter-spacing:.035em; }
  .sf-law__meta { margin-top:3px; font:500 12px/1.35 var(--hud-data,"IBM Plex Mono",monospace); letter-spacing:.05em; color:#718298; }
  .sf-law__detail { margin-top:5px; font-size:12px; line-height:1.4; color:#aebdce; }
  .sf-law__standing { margin-top:4px; font:500 12px/1.35 var(--hud-data,"IBM Plex Mono",monospace); letter-spacing:.04em; color:#aebdce; }
  .sf-law__standing[hidden] { display:none; }
  /* Level colour is the semantic set, by meaning: lawful/high reads as the Concord accent,
     medium/low as goal amber, lawless/incident as foe red. The plate edge carries the same tint. */
  #sf-sector-law.sf-law--medium, #sf-sector-law.sf-law--low { border-color:rgba(217,160,84,.4); border-top-color:var(--sf-goal,#d9a054); }
  #sf-sector-law.sf-law--medium .sf-law__head, #sf-sector-law.sf-law--low .sf-law__head { color:var(--sf-goal,#d9a054); }
  #sf-sector-law.sf-law--lawless, #sf-sector-law.sf-law--danger { border-color:rgba(217,95,106,.45); border-top-color:var(--sf-foe,#d95f6a); }
  #sf-sector-law.sf-law--lawless .sf-law__head, #sf-sector-law.sf-law--danger .sf-law__head { color:var(--sf-foe,#d95f6a); }
  #sf-sector-law.sf-law--receipt .sf-law__headline { color:#4f8fdd; font-size:12px; }
  @media (max-width:900px), (max-height:620px) {
    #ui-root > #sf-sector-law { top:78px; left:12px; right:12px; width:auto; padding:8px 10px; }
    .sf-law__headline { font-size:12px; }
    .sf-law__detail { font-size:12px; }
  }
   html.sf-reduce-motion #sf-sector-law { transition:none; } 
  html.sf-reduce-motion #sf-sector-law { transition:none; }`);
  const root = document.createElement('aside');
  root.id = 'sf-sector-law';
  root.hidden = true;
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-atomic', 'true');
  root.innerHTML = `
    <div class="sf-law__head"><span data-k="flag">SECTOR LAW</span><span data-k="status">—</span></div>
    <div class="sf-law__headline" data-k="headline">—</div>
    <div class="sf-law__meta" data-k="meta">—</div>
    <div class="sf-law__detail" data-k="detail">—</div>
    <div class="sf-law__standing" data-k="standing" hidden></div>`;
  const tacticalRail = document.querySelector('.sf-rightdock');
  if (tacticalRail) tacticalRail.prepend(root);
  else document.getElementById('ui-root').appendChild(root);
  const els = Object.fromEntries(['flag', 'status', 'headline', 'meta', 'detail', 'standing'].map((key) => [key, root.querySelector(`[data-k=${key}]`)]));
  const standingFold = lawStandingFoldFor(bus);
  // The collision kill the law last adjudicated: its cause line, and the card(s) that tell it.
  let story = null;
  let active = null;
  let lastEtaText = '';
  let destroyed = false;
  let registeredHud = null;
  let registeredCritical = false;
  let resizeFrame = 0;
  const unsubscribers = [];

  function syncFlightPlacement() {
    const mobile = document.documentElement?.dataset?.sfMobile === '1';
    const hud = ctx.registry?.get?.('ui')?.hud || ctx.ui?.hud || null;
    const critical = !!active && active.mode !== 'badge';
    if ((!mobile || root.hidden || registeredCritical !== critical) && registeredHud) {
      registeredHud.releaseExternalFlightCaption?.(root);
      registeredHud = null;
      registeredCritical = false;
    }
    if (mobile) {
      const host = document.getElementById('ui-root');
      if (host && root.parentNode !== host) host.appendChild(root);
      if (critical) root.dataset.flightCritical = 'true';
      else delete root.dataset.flightCritical;
      root.setAttribute('tabindex', '0');
      if (!root.hidden && hud?.registerExternalFlightCaption) {
        if (registeredHud !== hud) {
          registeredHud?.releaseExternalFlightCaption?.(root);
          hud.registerExternalFlightCaption(root);
          registeredHud = hud;
          registeredCritical = critical;
        } else hud.refreshExternalFlightCaption?.(root);
      }
    } else {
      delete root.dataset.flightCritical;
      root.removeAttribute('tabindex');
      const dock = document.querySelector('.sf-rightdock');
      if (dock && root.parentNode !== dock) dock.prepend(root);
    }
    // Mobile layout rules key off a visible critical notice at :root — the flag keeps them
    // off a document-wide :has() that re-scanned on every HUD mutation.
    const rootEl = document.documentElement;
    if (rootEl) rootEl.dataset.sfLawCritical = mobile && critical && !root.hidden ? '1' : '0';
  }
  const onResize = () => {
    if (resizeFrame) return;
    if (typeof requestAnimationFrame !== 'function') { syncFlightPlacement(); return; }
    resizeFrame = requestUiFrame(() => { resizeFrame = 0; if (!destroyed) syncFlightPlacement(); });
  };
  if (typeof window !== 'undefined') window.addEventListener?.('resize', onResize);

  function text(el, value) {
    const next = String(value == null ? '' : value);
    if (el.textContent !== next) el.textContent = next;
  }

  // The standing line of the one incident this card tells ("Standing: +6 Pitborn, +6 Vael"); other
  // cards (entry line, badge, a later unrelated incident) never carry it.
  function paintStanding() {
    if (!els.standing) return;
    const line = active && active.storyLinked ? standingFold.line(state) : '';
    text(els.standing, line);
    els.standing.hidden = !line || active.mode === 'line' || active.mode === 'badge';
    if (line && !els.standing.hidden) {
      const base = root.getAttribute('aria-label') || '';
      if (!base.includes(line)) root.setAttribute('aria-label', `${base} ${line}.`.trim());
    }
  }

  function hide() {
    root.hidden = true;
    syncFlightPlacement();
    root.className = '';
    active = null;
    lastEtaText = '';
  }

  function paintLaw(view) {
    if (!view || !view.profile) return;
    const profile = view.profile;
    active = view;
    const nodes = visibleLawNodes(view.mode);
    root.className = `sf-law--${view.mode} sf-law--${profile.levelKey || 'high'}`;
    root.dataset.lawMode = view.mode;
    root.dataset.lawNodes = String(nodes.length);
    text(els.flag, view.mode === 'badge' ? (view.badge || profile.level) : '');
    text(els.status, '');
    text(els.headline, view.mode === 'line' ? view.line : '');
    text(els.meta, '');
    text(els.detail, '');
    if (els.meta) els.meta.hidden = true;
    if (els.detail) els.detail.hidden = true;
    if (els.status) els.status.hidden = true;
    if (els.standing) { text(els.standing, ''); els.standing.hidden = true; }
    if (els.headline) els.headline.hidden = view.mode !== 'line';
    if (els.flag) els.flag.hidden = view.mode !== 'badge';
    root.setAttribute('aria-label', view.mode === 'line' ? view.line : (view.badge || profile.level));
    root.hidden = false;
    syncFlightPlacement();
  }

  function showSector(sectorId) {
    const id = sectorId || state.world && state.world.currentSectorId;
    if (!id || state.mode !== 'flight' || state.ui && state.ui.docked) return false;
    // A live Swarm round has no sector law to show: the arena is not a jurisdiction, and its
    // "SECTOR LAW · HIGH SECURITY" line is open-world chrome (SWARM-LEAK-01).
    if (inSwarmRun(state)) return false;
    // Opening one-instruction rule (hudAttention): the jurisdiction paragraph is flavor beside
    // the first objective — the entry card retires while it owns the screen. Live incidents and
    // authority receipts still surface; danger is not an instruction.
    if (openingInstructionSolo(state)) return false;
    const profile = sectorLawProfile(state, id);
    const previous = active && active.profile;
    const changed = !previous || previous.levelKey !== profile.levelKey || previous.sectorId !== id;
    const stamped = { ...profile, sectorId: id };
    const view = stepLawHud(null, { type: changed ? 'change' : 'steady', profile: stamped }, state.simTime);
    view.profile = stamped;
    paintLaw(view);
    return true;
  }

  function renderIncident(payload) {
    if (drillUiOpen() || inSwarmRun(state)) return false;
    // Until the first job is handed in, only a live warning about the pilot is worth the glass: no
    // skirmish between other ships, and a settled case clears its card without a receipt.
    const quiet = openingQuiet(state);
    if (quiet && !incidentInvolvesPlayer(payload, state)) return false;
    const joined = incidentJoinsCollision(payload, story);
    const collisionLine = joined ? story.line : null;
    let view = authorityIncidentReadout(payload, state, state.simTime, collisionLine);
    if (quiet && view?.mode === 'receipt') view = null;
    // A player-ladder incident that falls back to the warning rung (heat settled, cooled) has no
    // authority card at that tier — clear the card if it is the one on screen rather than leaving
    // a stale hail up.
    if (!view) {
      if (payload && active && active.incident && active.incident.id === payload.id) hide();
      return false;
    }
    active = { mode: view.mode, incident: { ...payload }, collisionLine, storyLinked: joined,
      hideAt: view.mode === 'receipt' ? Number(state.simTime || 0) + RECEIPT_TTL_S : Infinity };
    root.className = view.danger ? 'sf-law--incident sf-law--danger' : 'sf-law--receipt';
    for (const el of Object.values(els)) if (el) el.hidden = false;
    text(els.flag, view.flag);
    text(els.status, view.statusText);
    text(els.headline, view.headline.charAt(0) + view.headline.slice(1).toLowerCase());
    const aggressor = authorityAggressorText(view.target);
    const subject = aggressor === 'YOU · AGGRESSOR' ? 'Aggressor: you' : aggressor.replace(/^AGGRESSOR /, 'Aggressor: ');
    text(els.meta, `${view.authority} · ${view.station}\n${subject}`);
    text(els.detail, view.detail);
    root.setAttribute('aria-label', `${view.flag}. ${view.headline}. Authority ${view.authority}. ${aggressor}. ${view.detail}. ${view.statusText}.`);
    lastEtaText = view.statusText;
    paintStanding();
    root.hidden = false;
    syncFlightPlacement();
    return true;
  }

  function showDirectReceipt(receipt, storyLinked = false) {
    if (drillUiOpen() || inSwarmRun(state) || (openingQuiet(state) && !receipt?.danger)) return false;
    const receiptText = directLawReceiptText(receipt);
    if (!receiptText) return false;
    active = { mode: 'receipt', storyLinked, hideAt: Number(state.simTime || 0) + RECEIPT_TTL_S };
    root.className = receipt.outcome === 'retaliation_authorized' || receipt.danger ? 'sf-law--receipt sf-law--danger' : 'sf-law--receipt';
    for (const el of Object.values(els)) if (el) el.hidden = false;
    text(els.flag, 'AUTHORITY RECEIPT');
    text(els.status, receipt.statusText || (receipt.outcome === 'retaliation_authorized' ? 'SELF-DEFENSE'
      : receipt.outcome === 'customs_complied' ? 'COMPLIANCE LOGGED' : 'STAND DOWN'));
    text(els.headline, receiptText);
    // The authority is the one that holds the station this receipt names. A patrol scan happens out
    // in a lane and files no station, so its receipt names the faction of the live patrol that took
    // the submission. A receipt with neither (or an unauthored station) names none, so a neutral
    // sector never wears the last faction's name.
    const authority = receipt.stationId ? stationAuthority(receipt.stationId) : patrolAuthority(state, receipt);
    const stationLine = receipt.stationId ? stationName(state, receipt.stationId).toUpperCase() : null;
    const placeLine = stationLine || 'OUTSIDE PROTECTED JURISDICTION';
    text(els.meta, authority ? `${authority.toUpperCase()} · ${placeLine}` : placeLine);
    text(els.detail, receipt.cause === 'player_attack' ? 'Cause: player fired first.'
      : receipt.cause === 'customs_scan' ? 'Manifest read acknowledged.'
      : receipt.cause === 'terrain_collision' ? 'Cause: the body hit terrain.'
      : receipt.cause === 'ship_collision' ? 'Cause: hull on hull.'
      : 'Incident closed.');
    root.setAttribute('aria-label', `${receiptText}. ${els.detail.textContent}`);
    if (authority) root.setAttribute('aria-label', withAuthority(authority, root.getAttribute('aria-label')));
    paintStanding();
    root.hidden = false;
    syncFlightPlacement();
    return true;
  }

  function drillUiOpen() {
    // Deep-core extraction freezes flight but keeps mode:'flight'; the law card must not sit
    // over the drill feed while the sim is paused behind that screen.
    return !!(state && state.drill && state.drill.active);
  }

  function tick() {
    if (destroyed || !active) return;
    if (state.mode !== 'flight' || state.ui && state.ui.docked || drillUiOpen() || inSwarmRun(state)) { hide(); return; }
    const now = Number(state.simTime || 0);
    if (active.mode === 'line' && active.hideAt <= now) {
      paintLaw(stepLawHud(active, null, now));
      return;
    }
    if (active.mode !== 'badge' && active.hideAt <= now) { hide(); return; }
    if (active.mode === 'incident' && active.incident && active.incident.status === 'distress') {
      const view = authorityIncidentReadout(active.incident, state, now, active.collisionLine);
      if (view && view.statusText !== lastEtaText) {
        lastEtaText = view.statusText;
        text(els.status, view.statusText);
      }
    }
  }

  function subscribe(event, handler) {
    const unsubscribe = bus.on(event, handler);
    if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
    else if (bus && typeof bus.off === 'function') unsubscribers.push(() => bus.off(event, handler));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (resizeFrame) cancelUiFrame(resizeFrame);
    if (typeof window !== 'undefined') window.removeEventListener?.('resize', onResize);
    registeredHud?.releaseExternalFlightCaption?.(root);
    registeredHud = null;
    for (const unsubscribe of unsubscribers.splice(0)) {
      try { unsubscribe(); } catch (_) {}
    }
    root.remove();
  }

  subscribe('sector:enter', (payload = {}) => showSector(payload.sectorId));
  subscribe('game:started', () => showSector(state.world && state.world.currentSectorId));
  subscribe('law:distressRaised', renderIncident);
  subscribe('law:dispatchStarted', renderIncident);
  subscribe('law:incidentResolved', renderIncident);
  subscribe('law:incidentReceipt', showDirectReceipt);
  subscribe('law:killedAdjudicated', (payload) => {
    const receipt = collisionResponsibilityReceipt(payload);
    if (!receipt) return false;
    const now = Number(state.simTime || 0);
    story = { victimId: payload.victimEntityId, line: receipt.text, at: now };
    const shown = showDirectReceipt(receipt, true);
    // A filed charge owns the standing it moves in the next second: that reads on this card.
    if (shown && receipt.danger) standingFold.open(now);
    return shown;
  });
  const unsubscribeFold = standingFold.subscribe(() => { if (!destroyed) paintStanding(); });
  unsubscribers.push(unsubscribeFold);
  subscribe('drill:start', hide);
  subscribe('drill:end', hide);
  subscribe('pirateParley:demand', () => { if (active && active.mode === 'entry') hide(); });
  subscribe('signal:scanResults', () => { if (active && active.mode === 'entry') hide(); });
  subscribe('recovery:started', () => { if (active && active.mode === 'entry') hide(); });
  const forgetStory = () => { story = null; standingFold.reset(); hide(); };
  subscribe('game:new', forgetStory);
  subscribe('game:load', forgetStory);

  return { el: root, tick, hide, destroy, showSector, renderIncident, showDirectReceipt,
    // tick() early-returns on the same condition — hide() clears `active` together with
    // root.hidden, so a false flag can never strand a visible card.
    get isActive() { return !destroyed && active != null; } };
}



export default createSectorLawPresenter;
