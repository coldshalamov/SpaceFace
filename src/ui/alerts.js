// Contextual alerts (ARCHITECTURE §5, spec "Contextual alerts") — the top-center #alerts slot.
//
// Two honest classes live here (spec2/06 three-anchor / SPEC3-F10 §40 one-voice):
//   1. PERSISTENT STATUS PILLS — condition- or affordance-bound readouts that must stay visible
//      while their condition holds: the dock/gate prompts (ttl:Infinity), the missile-lock warning,
//      and the HUD-driven low-shield/low-hull pills. Deduped by `key`, severity-sorted, ttl-expired.
//      These are NOT "voices"; they are status lights and are exempt from the one-voice queue.
//   2. THE ONE-VOICE FLOOR — a single transient attention line, owned by voiceArbiter.js. Every
//      transient one-shot alert we raise (Shield down — protect the hull, Taking fire, Hold full. Dock to sell., Out of fuel) and
//      every finite-ttl `alert` event from other systems is ROUTED through the arbiter (voice.say,
//      channel 'alert') instead of stacking its own pill, so nothing ever talks over anything else.
//      This module also PRESENTS that floor (voice:surface / voice:clear) as the top pill in #alerts
//      — the single top-center transient surface. Toasts.js suppresses the arbiter's _fromVoice
//      mirror AND any parallel short-status toast that matches VOICE_OWNED_ALERT_TEXTS, so the
//      voice is not duplicated bottom-right or via a second live region.
//
import { targetDisplayName } from './targetPanel.js';
import { SEV_RANK } from './stageSeverity.js';
import { getPromptDevice, onPromptControlsChanged, promptText } from './bindings.js';
import { boxOf, laneDrop } from './hudSeat.js';
import { afterLayout, writeHudPlacement } from './hudAvoidRects.js';
import { stationName } from './sectorLawPresenter.js';
import { commodityDisplayName } from './commodityNames.js';
import { inShipStores } from '../systems/shipStores.js';
import { slotFitFor } from '../systems/cargoHold.js';
import { SECTORS } from '../data/sectors.js';
import { hazardLanguageFor } from '../data/hazardLanguage.js';
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { swarmOpenerId } from './swarmGlass.js';
import { playerSubsystemNotice } from '../combat/subsystems.js';
import {
  WORLD_FEEL_SEAM_IDS,
  admitWorldFeelSeam,
  createWorldFeelBook,
  worldFeelRelevant,
  copySweptHullFeel,
  worldFeelTick,
  worldFeelVoice,
} from '../audio/worldFeelSeams.js';

// The dock prompt is special: `dock:range {stationId,inRange}` shows/clears a persistent
// binding-sourced dock alert (no ttl). The dock key handling lives in input.js.

// The shared severity ranking lives in stageSeverity.js (stage.js orders its slot queues by it too).
export const FOUNDRY_APPROACH_ALERT = 'foundry-plate-approach';
export const FOUNDRY_RETURN_ALERT = 'foundry-return';

export { VOICE_OWNED_ALERT_TEXTS, normalizeAlertToastText, isVoiceOwnedAlertToast } from '../data/alertVoice.js';

/** What a pill counts as when it asks for the one banner seat. A state that simply goes on (Wanted, hull
 *  critical) gives way to Dock, which is how you end it; a missile lock does not. */
function seatRank(rec) {
  if (rec._bar) return 'countdown';
  return rec.sev === 'danger' && rec.ttl === Infinity && rec.key !== 'lock' ? 'standing' : rec.sev;
}

const BLOCKED_OUTPUT_STATES = new Set(['starved', 'no-power', 'backlogged']);

// STORY-02 — short grant names for `research:pointsChanged`. The writer carries `scope`
// (first-grant kind) or a `source` slug; an unknown slug still reads as fieldwork.
function researchGrantIsFirst(p) {
  // A first carries its kind in `scope`; a repeatable faucet row also carries one (for its
  // dedupe ledger) but names itself through `source`, so its scope is never player text.
  return typeof p.scope === 'string' && p.scope.length > 0
    && !(typeof p.source === 'string' && p.source.startsWith('research:'));
}

function researchGrantKey(p) {
  if (researchGrantIsFirst(p)) return `first-${p.scope}`;
  const s = typeof p.source === 'string' && p.source ? p.source : 'unknown';
  return s.replace(/[^a-z0-9_-]/gi, '_');
}

function researchGrantLabel(p) {
  if (researchGrantIsFirst(p)) return `first ${p.scope}`;
  const s = typeof p.source === 'string' ? p.source : '';
  // SHIFT-18: the grant carries the settled writ's quarry when it has one; the lead
  // names that person instead of the jargon, and unnamed writs keep the old wording.
  if (s === 'research:bounty') {
    const quarry = typeof p.quarryName === 'string' && p.quarryName.trim() ? p.quarryName.trim() : null;
    return quarry ? `bounty on ${quarry}` : 'bounty fieldwork';
  }
  if (s === 'research:mining') return 'mining fieldwork';
  if (s === 'research:contract') return 'contract fieldwork';
  if (s === 'scan_rp_bonus') return 'scan bonus';
  if (s === 'clause_honor') return 'honored clause';
  if (s.startsWith('mission:')) {
    const t = s.slice(8);
    if (t === 'recon_scan') return 'recon contract';
    if (t === 'salvage_retrieval') return 'salvage contract';
    return 'contract';
  }
  if (s.startsWith('story:')) return 'story fieldwork';
  if (s.startsWith('first:')) return 'first fieldwork';
  return 'fieldwork';
}

/** Flight-HUD status line for a mill that cannot produce. Not a one-voice bark: it stays up
 *  while the machine is blocked so reduce-motion still has a word when shake/zoom are off. */
export function blockedOutputAlertText(payload) {
  if (!payload) return null;
  const s = String(payload.state || payload.status || '');
  return BLOCKED_OUTPUT_STATES.has(s) ? 'Output blocked' : null;
}

/** The authored language says what the field burns — the pill carried only the type name until
 *  now, so "radiation cooks cargo too" never reached the player. Suffix the damage tag. */
function hazardDamageSuffix(type) {
  const entry = hazardLanguageFor(type);
  const damages = entry && entry.damages;
  return Array.isArray(damages) && damages.length ? ' · ' + damages.join('+').toUpperCase() : '';
}

/** Per-machine blocked set so a running mill cannot hide a starved neighbour. */
export function applyBlockedOutputMachine(blocked, payload) {
  const next = blocked instanceof Set ? new Set(blocked) : new Set();
  if (!payload || payload.machineId == null) return next;
  const key = `${payload.siteId != null ? payload.siteId : '_'}::${payload.machineId}`;
  if (blockedOutputAlertText(payload)) next.add(key);
  else next.delete(key);
  return next;
}

const DOCK_PROMPT_NAME_MAX = 28;

/** "E dock at Helios Station": the prompt names the station in range; an unknown id keeps the old words. */
export function dockPromptText(state, stationId, keyLabel) {
  const known = stationId != null && (
    SECTORS.some((sector) => (sector.stations || []).some((row) => row.id === stationId))
    || !!(state && state.entityIndex && state.entityIndex.byStationId
      && typeof state.entityIndex.byStationId.get === 'function'
      && state.entityIndex.byStationId.get(stationId)));
  const raw = known ? String(stationName(state, stationId) || '').trim() : '';
  const name = raw.length > DOCK_PROMPT_NAME_MAX ? `${raw.slice(0, DOCK_PROMPT_NAME_MAX - 1)}…` : raw;
  return `${keyLabel} dock at ${name || 'station'}`;
}

export function createAlerts(ctx) {
  const { bus } = ctx;
  const root = document.getElementById('alerts');
  // G16-01 the Stage: the banner slot owns this host's mount point (index.html). When a stage
  // exists and #alerts landed outside it — a host page without the markup — move it inside its
  // named slot; nothing about the pills' styling or ids changes.
  const bannerHost = ctx.stage && typeof ctx.stage.slotEl === 'function' ? ctx.stage.slotEl('banner') : null;
  if (root && bannerHost && root.parentNode !== bannerHost) bannerHost.appendChild(root);
  // G16-03 the Stage enforces: every pill and the one-voice floor are banner items, so the
  // slot's one-visible queue (severity first, then FIFO) decides what the strip shows — two
  // information alerts can never draw on top of each other again. The pills carry their own
  // annunciator chrome, so they mount bare (no second glass frame).
  const stage = ctx.stage && typeof ctx.stage.show === 'function' ? ctx.stage : null;
  const map = new Map(); // key -> { key, sev, text, ttl(ms)|Infinity, born, expiresAt, el, wasShown, stageHandle }
  const expiredKeys = [];
  let nextExpiryAt = Infinity;
  let blockedMills = new Set();

  // Pill elements are pooled like floatingText/swarmJuiceHud nodes: a raised record's (el, lens,
  // text) trio is created once and recycled by class/text swap on clear/expiry instead of three
  // createElement calls per pill. The free list is bounded; record churn beyond it GCs as before.
  const alertNodeFree = [];
  const ALERT_NODE_POOL_MAX = 8;
  function acquireAlertNode() {
    const node = alertNodeFree.pop();
    if (node) return node;
    const el = document.createElement('div');
    // Persistent condition chips are discoverable status text, never a second automatic voice.
    // Transient/danger speech belongs to the single arbiter floor below.
    el.setAttribute('role', 'group');
    el.setAttribute('aria-live', 'off');
    el.setAttribute('aria-atomic', 'true');
    const lens = document.createElement('span');
    lens.setAttribute('aria-hidden', 'true');
    const txt = document.createElement('span');
    txt.className = 'sf-alert__text';
    el.append(lens, txt);
    return { el, lens, txt };
  }
  function releaseAlertNode(node) {
    if (!node) return;
    const { el } = node;
    // Per-record chrome the base shape does not carry (the dock key chip) and any state pinned
    // on the element — inline animation-name, [hidden], dock data attrs —
    // must not ride the next record's card.
    for (const child of Array.from(el.children)) {
      if (child !== node.lens && child !== node.txt) el.removeChild(child);
    }
    el.className = 'sf-alert';
    el.hidden = false;
    // The HUD seats a dock prompt with inline fixed position and size (placeFlightBox) and caches
    // them in el._sfStyle; a recycled node must not carry that seat to the next pill, or the next
    // warning draws at the old dock spot, boxed to the dock prompt's size.
    if (typeof el.removeAttribute === 'function') el.removeAttribute('style');
    else el.style.animationName = '';
    delete el._sfStyle;
    // Optional-call: Mini-DOM harnesses may not implement removeAttribute.
    if (typeof el.removeAttribute === 'function') {
      for (const name of Array.from(el.getAttributeNames?.() || [])) {
        if (name.startsWith('data-')) el.removeAttribute(name);
      }
      el.removeAttribute('data-dock-station');
      el.removeAttribute('data-dock-key');
      el.removeAttribute('data-visor-anchored');
    }
    if (alertNodeFree.length < ALERT_NODE_POOL_MAX) alertNodeFree.push(node);
  }

  // Standing condition lights (ttl Infinity) wear sf-alert--lamp so the one-voice seat
  // never treats them as a timed danger announcement and the yield CSS never hides them.
  function alertClass(sev, ttl) {
    return `sf-alert sf-alert--${sev} dp-annunc${ttl === Infinity ? ' sf-alert--lamp' : ''}`;
  }

  function ensureEl(rec) {
    if (rec.el) return rec.el;
    const node = acquireAlertNode();
    const el = node.el;
    // dp-annunc: the annunciator is a machined strip with a lamp lens (deckplate components).
    // Persistent condition chips (ttl Infinity) are lit controls — --status, never a blinker.
    el.className = alertClass(rec.sev, rec.ttl);
    node.lens.className = `dp-annunc__lens dp-lamp${rec.sev === 'danger' ? ' dp-lamp--danger' : ''}`;
    rec._node = node;
    rec._lens = node.lens;
    rec._txt = node.txt;
    rec._dockKey = null;
    rec.el = el;
    return el;
  }

  function clearBar(rec) {
    if (!rec._bar) return;
    rec._barAnimation?.cancel();
    rec.el.removeChild(rec._bar);
    rec._bar = rec._barAnimation = null;
  }

  function raise({ key, sev = 'info', text = '', ttl = 2, barS } = {}) {
    if (!key) key = 'a' + (raise._n = (raise._n || 0) + 1);
    let rec = map.get(key);
    if (!rec) { rec = { key }; map.set(key, rec); }
    rec.sev = sev; rec.text = text;
    rec.ttl = ttl == null || ttl === Infinity ? Infinity : ttl * 1000;
    clearBar(rec);
    if (Number.isFinite(barS) && barS > 0) {
      const el = ensureEl(rec);
      // releaseAlertNode strips the inline style, so a recycled pill does not keep this.
      el.style.position = 'relative';
      const bar = document.createElement('span');
      bar.className = 'sf-alert__bar';
      bar.setAttribute('aria-hidden', 'true');
      Object.assign(bar.style, {
        position: 'absolute', bottom: '0', left: '0', right: '0',
        height: '3px', backgroundColor: '#ffb45e', transformOrigin: 'left',
      });
      el.appendChild(bar);
      rec._bar = bar;
      if (document.documentElement?.classList?.contains('sf-reduce-motion') || !bar.animate) {
        rec.text += ` ${barS} seconds.`;
      } else {
        rec._barAnimation = bar.animate(
          [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
          { duration: barS * 1000, easing: 'linear', fill: 'forwards' },
        );
      }
    }
    rec.born = performance.now();
    rec.expiresAt = rec.ttl === Infinity ? Infinity : rec.born + rec.ttl;
    if (rec.el) rec.el.className = alertClass(sev, rec.ttl);
    // A danger word deserves a danger lens — the kit ships the variant but nothing wore it, so
    // every severity lit the same amber dot. Steady red (no blink): pills are lit controls.
    if (rec._lens) rec._lens.className = `dp-annunc__lens dp-lamp${sev === 'danger' ? ' dp-lamp--danger' : ''}`;
    recomputeNextExpiry();
    if (stage) {
      const el = ensureEl(rec);
      if (rec._txt.textContent !== rec.text) rec._txt.textContent = rec.text;
      rec.stageHandle = stage.show('banner', el, { id: `alert:${rec.key}`, severity: seatRank(rec),
        bare: true, persistent: rec.ttl === Infinity, takeSeat: !!rec._bar });
    } else {
      render();
    }
    scheduleLaneSeat();
    return rec;
  }

  function clear(key) {
    const rec = map.get(key);
    if (!rec) return;
    if (rec.stageHandle) { rec.stageHandle.clear(); rec.stageHandle = null; }
    if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    clearBar(rec);
    releaseAlertNode(rec._node);
    rec._node = null; rec.el = null; rec._lens = null; rec._txt = null; rec._dockKey = null;
    map.delete(key);
    recomputeNextExpiry();
    if (!stage) render();
    scheduleLaneSeat();
  }

  function render() {
    if (!root) return;
    // Hosts without Stage use the same priority and insertion order.
    let winner = null;
    let rank = SEV_RANK[floorHandleSev] || 0;
    for (const rec of map.values()) {
      const level = SEV_RANK[seatRank(rec)] ?? SEV_RANK.info;
      if (level > rank) { winner = rec; rank = level; }
    }
    if (floorEl) floorEl.hidden = !!winner || !floorHandleSev;
    for (const rec of map.values()) {
      const el = ensureEl(rec);
      if (rec._txt.textContent !== rec.text) rec._txt.textContent = rec.text;
      if (rec === winner) {
        // A pill that has been on screen before must not replay its entrance on re-show.
        if (rec.wasShown && el.hidden) el.style.animationName = 'none';
        if (el.hidden) el.hidden = false;
        rec.wasShown = true;
      } else if (!el.hidden) {
        el.hidden = true;
      }
      if (el.parentNode !== root) root.appendChild(el);
    }
  }

  function syncBlockedOutputPill() {
    if (blockedMills.size > 0) {
      raise({ key: 'mill-blocked', sev: 'warn', text: 'Output blocked', ttl: Infinity });
    } else {
      clear('mill-blocked');
    }
  }

  function refreshBlockedMillsFromSites() {
    const state = ctx && ctx.state;
    const sites = state && state.sites;
    const sys = ctx && ctx.registry && typeof ctx.registry.get === 'function'
      ? ctx.registry.get('asteroidSites')
      : null;
    const next = new Set();
    let scanned = false;
    if (sites && sys && typeof sys.projection === 'function') {
      scanned = true;
      const order = Array.isArray(sites.order) ? sites.order : [];
      for (const siteId of order) {
        const proj = sys.projection(siteId);
        const machines = proj && Array.isArray(proj.machines) ? proj.machines : [];
        for (const machine of machines) {
          const status = machine && machine.status;
          if (blockedOutputAlertText(status)) {
            next.add(`${siteId}::${machine.id}`);
          }
        }
      }
    }
    if (scanned) blockedMills = next;
    syncBlockedOutputPill();
  }

  // Expiry sweep — called from hud frame(), but wakes only when a finite alert can expire.
  function tick() {
    if (!map.size) return;
    const now = performance.now();
    if (now <= nextExpiryAt) return;
    let dirty = false;
    expiredKeys.length = 0;
    for (const rec of map.values()) {
      if (rec.expiresAt !== Infinity && now > rec.expiresAt) expiredKeys.push(rec.key);
    }
    for (let i = 0; i < expiredKeys.length; i++) {
      const rec = map.get(expiredKeys[i]);
      if (!rec) continue;
      if (rec.stageHandle) { rec.stageHandle.clear(); rec.stageHandle = null; }
      if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
      clearBar(rec);
      releaseAlertNode(rec._node);
      rec._node = null; rec.el = null; rec._lens = null; rec._txt = null; rec._dockKey = null;
      map.delete(rec.key);
      dirty = true;
    }
    expiredKeys.length = 0;
    if (dirty) recomputeNextExpiry();
    if (dirty && !stage) render();
    if (dirty) scheduleLaneSeat();
  }

  function recomputeNextExpiry() {
    nextExpiryAt = Infinity;
    for (const rec of map.values()) {
      if (rec.expiresAt < nextExpiryAt) nextExpiryAt = rec.expiresAt;
    }
  }

  // ── Top-centre lane seat (DSK-B8) ─────────────────────────────────────────────────────────────
  // The top-right utility row (Field Build · COMMS · HAIL · RADIO) is right-anchored and shifts
  // left to clear an open prompt deck; in a wide calm frame its left end reaches into the centre
  // line this lane owns, and a standing WANTED lamp printed over the Field Build chip. One measured
  // seat per change: when a visible banner item would share the row's band, the lane drops below
  // it. Measured only on raise/clear/expiry, a resize, or the deck opening/closing; never in a
  // frame, so the HUD keeps its clean-layout reads.
  let laneSeatQueued = false;
  let laneSeatDrop = 0;
  let laneWatched = false;
  let laneRowObserver = null;
  let laneAttrObserver = null;
  function visibleLaneBox() {
    if (!root) return null;
    let box = null;
    for (const el of root.querySelectorAll('.sf-alert, .sf-stage__item')) {
      if (el.hidden || hasHiddenAncestor(el)) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 1 && r.height > 1)) continue;
      box = box
        ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top),
          right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return box && boxOf({ left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top });
  }
  function hasHiddenAncestor(el) {
    for (let node = el.parentElement; node && node !== root; node = node.parentElement) {
      if (node.hidden) return true;
    }
    return false;
  }
  function watchLaneSeat() {
    if (laneWatched || !root || root.isConnected === false) return;
    laneWatched = true;
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', scheduleLaneSeat);
    if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.body) {
      laneAttrObserver = new MutationObserver(scheduleLaneSeat);
      laneAttrObserver.observe(document.body, { attributes: true, attributeFilter: ['data-sf-prompt-open'] });
    }
    watchLaneRow();
  }
  // The row mounts after this module (hud.js builds it), and its chips are adopted a beat later, so
  // its width is only final once a ResizeObserver says so.
  function watchLaneRow() {
    if (laneRowObserver || typeof ResizeObserver !== 'function' || typeof document === 'undefined') return;
    const row = document.getElementById('sf-visor-utility-row');
    if (!row) return;
    laneRowObserver = new ResizeObserver(scheduleLaneSeat);
    laneRowObserver.observe(row);
  }
  function seatLane() {
    laneSeatQueued = false;
    if (!root || root.isConnected === false) {
      // A rebuilt HUD replaces this whole module; drop the watchers with it.
      laneRowObserver?.disconnect(); laneAttrObserver?.disconnect();
      if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', scheduleLaneSeat);
      laneRowObserver = null; laneAttrObserver = null; laneWatched = false;
      return;
    }
    watchLaneRow();
    const row = typeof document !== 'undefined' ? document.getElementById('sf-visor-utility-row') : null;
    const blocker = row && row.childElementCount ? boxOf(row.getBoundingClientRect()) : null;
    const next = laneDrop(visibleLaneBox(), blocker, laneSeatDrop);
    if (next === laneSeatDrop) return;
    const target = root;
    writeHudPlacement(target.ownerDocument, () => {
      if (root !== target || target.isConnected === false) return;
      laneSeatDrop = next;
      root.style.transform = next > 0 ? `translateY(${next}px)` : '';
    });
  }
  function scheduleLaneSeat() {
    if (laneSeatQueued) return;
    laneSeatQueued = true;
    // Read at the top of the next frame. A frame callback of its own ran after that frame's HUD
    // writes, so each lamp and kill laid the page out a second time (5 ms a second in a fight).
    if (typeof document === 'undefined' || !afterLayout(document, seatLane)) setTimeout(seatLane, 0);
  }

  // Route a transient one-shot alert through the voiceArbiter so it takes the single top-center
  // one-voice floor rather than stacking a parallel pill. Danger is life-critical → explicit
  // priority 110 (above 'story'); warn = the 'alert' channel default (80); info = ambient (10).
  // A stable id ('alert:<key>') coalesces repeats so a per-frame condition (Taking fire fires on
  // every hit) refreshes the floor in place instead of spamming the queue.
  function announce({ key, sev = 'info', text = '', ttl = 2 } = {}) {
    if (!text) return;
    const priority = sev === 'danger' ? 110 : sev === 'warn' ? 80 : 10;
    bus.emit('voice:say', {
      channel: 'alert',
      priority,
      kind: sev,
      text,
      ttl,
      id: key ? 'alert:' + key : undefined,
    });
  }

  // ── One-voice floor presenter (voice:surface / voice:clear) ───────────────────────────────────
  // The arbiter serializes every transient attention line to one floor and hands it here. We render
  // it as a pill flagged `--floor` (CSS order:-1 keeps it atop the status pills). Exactly one floor
  // exists at a time — the arbiter clears the old id before surfacing the next.
  // Live-region policy: write textContent only when the spoken line changes so cargo-full /
  // shield-down (and any other floor line) never fire a second AT utterance for the same text.
  let floorEl = null;
  let floorId = null;
  let floorSpokenText = null;
  let floorHandle = null;
  let floorHandleSev = null;
  let floorEnterPhase = '';
  let politeLive = null;
  let dangerLive = null;

  function ensureFloorAnnouncers() {
    if (politeLive && dangerLive) return;
    politeLive = document.createElement('div');
    politeLive.className = 'sr-only';
    politeLive.setAttribute('role', 'status');
    politeLive.setAttribute('aria-live', 'polite');
    politeLive.setAttribute('aria-atomic', 'true');
    dangerLive = document.createElement('div');
    dangerLive.className = 'sr-only';
    dangerLive.setAttribute('role', 'alert');
    dangerLive.setAttribute('aria-live', 'assertive');
    dangerLive.setAttribute('aria-atomic', 'true');
    root.appendChild(politeLive);
    root.appendChild(dangerLive);
  }

  function floorSeverity(p) {
    if (p.kind === 'danger' || (p.channel === 'alert' && (p.priority | 0) >= 100)) return 'danger';
    if (p.kind === 'warn' || p.channel === 'alert') return 'warn';
    return 'info';
  }

  // The neutral Swarm announcer is deleted (advisor call 2): a Swarm round's opening line never
  // takes the floor; the round banner and Madame Kiln speak for the round instead. The Gauntlet
  // ('scored') still shows its mode card and needs its opener, so the filter is Swarm-only.
  function surfaceFloor(p) {
    if (!root || !p || !p.text) return;
    if (ctx.state?.run?.ruleset === SWARM_RULESET && swarmOpenerId(p.id)) return;
    const nextFloorId = p.id != null ? String(p.id) : '_floor';
    const sev = floorSeverity(p);
    if (!floorEl) {
      floorEl = document.createElement('div');
      floorEl.setAttribute('role', 'group');
      floorEl.setAttribute('aria-live', 'off');
      floorEl.setAttribute('aria-atomic', 'true');
      const lens = document.createElement('span');
      lens.className = 'dp-annunc__lens dp-lamp';
      lens.setAttribute('aria-hidden', 'true');
      const txt = document.createElement('span');
      txt.className = 'sf-alert__text';
      floorEl.append(lens, txt);
      floorEl._lens = lens;
      floorEl._txt = txt;
    }
    floorEl.className = `sf-alert sf-alert--floor sf-alert--${sev} dp-annunc dp-annunc--${sev}`;
    // The floor reuses ONE element across voices, so the lens must re-tint per severity — a
    // danger voice (Taking fire) wears the kit's red lamp, never the amber warning dot.
    floorEl._lens.className = `dp-annunc__lens dp-lamp${sev === 'danger' ? ' dp-lamp--danger' : ''}`;
    // Danger is announced assertively (mirrors the prior danger-pill a11y behavior); every other
    // voice is polite so it never interrupts a screen reader mid-sentence.
    // Identical line already on the floor (same-id coalesce / re-surface) — keep DOM, no re-speak.
    if (nextFloorId === floorId && floorSpokenText === p.text) return;
    const prevVisible = floorEl.style.visibility === 'visible' && floorSpokenText != null;
    floorEl._txt.textContent = p.text;
    floorSpokenText = p.text;
    if (floorEl.dataset) {
      const reduced = globalThis.document?.documentElement?.classList?.contains('sf-reduce-motion') === true;
      if (reduced) {
        delete floorEl.dataset.enter;
      } else if (prevVisible || floorEnterPhase) {
        floorEnterPhase = floorEnterPhase === 'a' ? 'b' : 'a';
        floorEl.dataset.enter = floorEnterPhase;
      }
    }
    // A new voice id replaces the old floor item outright — the arbiter clears before surfacing,
    // but a missed clear must not leave a stale banner record behind.
    if (floorHandle && floorId !== nextFloorId) { floorHandle.clear(); floorHandle = null; }
    floorId = nextFloorId;
    if (stage) {
      // The floor is one banner item like the pills: it mounts bare (own chrome) and obeys the
      // slot's queue — a danger voice preempts an info pill and the pill returns on clear.
      if (!floorHandle || floorHandleSev !== sev
        || (!floorHandle.visible && !floorHandle.queued)) {
        floorHandleSev = sev;
        floorHandle = stage.show('banner', floorEl, { id: `floor:${floorId}`, severity: sev, bare: true, takeSeat: true });
      }
    } else {
      floorHandleSev = sev;
      if (floorEl.parentNode !== root) root.appendChild(floorEl);
      render();
    }
    floorEl.style.visibility = 'visible';
    ensureFloorAnnouncers();
    if (sev === 'danger') {
      politeLive.textContent = '';
      dangerLive.textContent = p.text;
    } else {
      dangerLive.textContent = '';
      politeLive.textContent = p.text;
    }
  }

  function clearFloor(p) {
    if (!floorEl) return;
    // Ignore a stale clear for a floor already replaced by a newer surface.
    if (p && p.id != null && String(p.id) !== floorId) return;
    // Staged: the floor record leaves the banner slot (a queued line drops out, a visible one
    // frees the seat for the pill or floor behind it).
    if (floorHandle) { floorHandle.clear(); floorHandle = null; }
    floorHandleSev = null;
    floorEl.style.visibility = 'hidden';
    if (!stage) render();
    if (politeLive) politeLive.textContent = '';
    if (dangerLive) dangerLive.textContent = '';
    floorId = null;
    floorSpokenText = null;
  }

  // --- event wiring ---
  // External alert events: persistent affordances (ttl:Infinity — dock/gate/etc.) stay as status
  // pills; every transient one-shot routes through the one-voice arbiter.
  bus.on('alert', (p) => {
    const rec = p || {};
    // Live Foundry flight guidance occupies the run panel's existing instruction row.
    if (rec.key === FOUNDRY_APPROACH_ALERT || rec.key === FOUNDRY_RETURN_ALERT) return;
    if (rec.action === 'clear') {
      if (typeof rec.key === 'string' && rec.key) clear(rec.key);
      return;
    }
    if (rec.ttl === Infinity || rec.ttl == null) raise(rec);
    else announce(rec);
  });

  // A time bar counts the sim's seconds, so it holds while the chart or a menu freezes them.
  const holdBars = (held) => {
    for (const rec of map.values()) {
      const anim = rec._barAnimation;
      // Only a running or held bar moves: play() on a finished one would refill it.
      if (held && anim?.playState === 'running') anim.pause();
      else if (!held && anim?.playState === 'paused') anim.play();
    }
  };
  bus.on('sim:pause', () => holdBars(true));
  bus.on('sim:resume', () => holdBars(false));

  // Present the arbiter's single floor as the top-center one-voice line.
  bus.on('voice:surface', surfaceFloor);
  bus.on('voice:clear', clearFloor);
  // The score voices its closing line just before it emits ended. Keep the
  // victory beat, then retire this fight's voice when the next round takes over.
  // Cancel queued copies too. Both the presenter and the arbiter match by ID,
  // so a delayed expiry cannot silence a newer warning.
  const finishedBossVoices = new Set();
  const refusedAt = new Map();
  let lastRefusal = null;
  bus.on('capitalBoss:ended', (p) => {
    if (ctx.state?.run?.kind === 'survival' && p?.fightId != null) {
      finishedBossVoices.add(`capital:${p.fightId}`);
    }
  });
  bus.on('run:wavePlanned', () => {
    for (const id of finishedBossVoices) {
      clearFloor({ id });
      bus.emit('voice:cancel', { id });
    }
    finishedBossVoices.clear();
  });
  // Play Again keeps this presenter mounted. A bark from the last fight no longer owns the floor.
  bus.on('run:started', () => { finishedBossVoices.clear(); refusedAt.clear(); clearFloor(); });
  // Session boundary (same events as the receipt lane): the floor, condition pills and their live
  // regions belonged to the previous run. Clear them before any restored-session state re-reads.
  const clearSessionNotifications = () => {
    finishedBossVoices.clear();
    refusedAt.clear();
    clearFloor();
    for (const key of [...map.keys()]) clear(key);
    blockedMills = new Set();
  };
  for (const name of ['game:exitToMenu', 'save:loaded', 'game:new', 'game:newGame', 'run:ended', 'run:resultsReady']) {
    bus.on(name, clearSessionNotifications);
  }

  // dock prompt (persistent while in range) — large and unmissable, a status affordance not a voice.
  // The key label is sourced from the live binding registry (spec §15.4) so it can never drift.
  function nearestLiveStationId(state) {
    if (!state) return null;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const px = Number(player?.pos?.x);
    const pz = Number(player?.pos?.z);
    const hasPos = Number.isFinite(px) && Number.isFinite(pz);
    const list = state.entityIndex?.stations
      || (Array.isArray(state.entityList) ? state.entityList : []);
    let bestId = null;
    let bestD2 = Infinity;
    for (const e of list) {
      if (!e || e.alive === false || e.type !== 'station' || e.data?.isGate) continue;
      const sid = e.data?.stationId || e.id;
      if (sid == null) continue;
      if (!hasPos || !e.pos) { if (bestId == null) bestId = sid; continue; }
      const d2 = (e.pos.x - px) ** 2 + (e.pos.z - pz) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bestId = sid; }
    }
    return bestId;
  }

  bus.on('dock:range', ({ inRange, stationId }) => {
    if (!inRange) { clear('dock'); return; }
    const resolvedStationId = stationId != null ? stationId : nearestLiveStationId(ctx.state);
    const key = promptText('dock');
    const keyLabel = key && `[ ${key} ]`;
    const rec = raise({ key: 'dock', sev: 'dock', text: dockPromptText(ctx.state, resolvedStationId, keyLabel), ttl: Infinity });
    if (rec?.el) {
      if (resolvedStationId != null) rec.el.setAttribute('data-dock-station', String(resolvedStationId));
      else rec.el.removeAttribute('data-dock-station');
      rec.el.setAttribute('data-dock-key', key);
      if (!rec._dockKey) {
        const chip = document.createElement('span');
        chip.className = 'sf-alert__dock-chip';
        chip.setAttribute('aria-hidden', 'true');
        rec._dockKey = document.createElement('kbd');
        const verb = document.createElement('span');
        verb.className = 'sf-alert__dock-verb';
        verb.textContent = 'Dock';
        chip.append(rec._dockKey, verb);
        rec.el.appendChild(chip);
      }
      rec._dockKey.textContent = key;
    }
  });
  // A dock attempt can be stale or belong to another ship. Only the UI owner's accepted
  // transition is entitled to remove the player's still-live range affordance.
  bus.on('dock:committed', () => clear('dock'));

  const gateInvite = (name) => {
    const chart = promptText('starmap');
    const press = !chart ? 'Open the chart' : getPromptDevice() === 'touch' ? 'Tap More, then Star map' : `Press ${chart} to open the chart`;
    return `${name || 'Jump gate'} open. ${press}.`;
  };
  bus.on('gate:range', ({ inRange, name, gateTo }) => {
    if (!inRange) return clear('gate');
    const text = gateInvite(name);
    const rec = raise({ key: 'gate', text, ttl: Infinity });
    rec.gateTo = gateTo;
    rec.gateName = name;
    rec.invite = text;
  });
  // The invitation stays up for as long as the ship is at the gate, so it follows a change of hands.
  onPromptControlsChanged(() => {
    const gate = map.get('gate');
    if (!gate?.invite) return;
    const showing = gate.text === gate.invite;
    gate.invite = gateInvite(gate.gateName);
    if (showing) raise({ key: 'gate', text: gate.invite, ttl: Infinity });
  });
  bus.on('jump:chargeStart', ({ via, targetSectorId }) => {
    const gate = map.get('gate');
    if (via !== 'gate' || !gate || gate.gateTo !== targetSectorId) return;
    const destination = ctx.state?.world?.sectors?.[targetSectorId]?.name;
    raise({ key: 'gate', text: destination ? `Gate charging · ${destination}` : 'Gate charging', ttl: Infinity });
  });
  bus.on('jump:chargeAbort', () => {
    const gate = map.get('gate');
    if (gate?.invite && gate.text !== gate.invite) raise({ key: 'gate', text: gate.invite, ttl: Infinity });
  });
  bus.on('jump:start', () => clear('gate'));

  bus.on('site:machineStatus', (p) => {
    blockedMills = applyBlockedOutputMachine(blockedMills, p);
    syncBlockedOutputPill();
  });
  bus.on('site:machineInstalled', () => refreshBlockedMillsFromSites());
  bus.on('site:lost', (p) => {
    const prefix = `${p && p.siteId != null ? p.siteId : '_'}::`;
    const next = new Set();
    for (const key of blockedMills) {
      if (!key.startsWith(prefix)) next.add(key);
    }
    blockedMills = next;
    syncBlockedOutputPill();
  });
  bus.on('game:started', () => refreshBlockedMillsFromSites());
  bus.on('save:loaded', () => refreshBlockedMillsFromSites());

  // STORY-02 — a research grant names itself: missions is the sole RP writer and every emit
  // carries source+granted; one alert line per grant, keyed by source so same-event grants
  // (mission pay + honored clause) each get their line while a repeated source coalesces.
  bus.on('research:pointsChanged', (p) => {
    const granted = Number(p && p.granted);
    if (!(granted > 0)) return;
    announce({ key: `research:${researchGrantKey(p)}`, sev: 'info', text: `+${granted} research — ${researchGrantLabel(p)}`, ttl: 4 });
  });

  // ECON-04 — an NPC salvage lot the market absorbed posts one receipt line naming the yard and
  // the lot's nominal value. Keyed by intake id so a duplicate application refreshes in place.
  bus.on('economy:salvageIntakeApplied', (p) => {
    if (!p || p.ok !== true) return;
    const qty = Math.max(0, Math.round(Number(p.qty) || 0));
    const value = Math.max(0, Math.round(Number(p.valueCr) || 0));
    const yard = stationName(ctx.state, p.yardId);
    announce({
      key: `salvage-intake:${p.intakeId || p.lotId || 'x'}`,
      sev: 'info',
      text: `SALVAGE INTAKE — ${qty} units salvage taken in at ${yard} · ~${value} CR`,
      ttl: 4,
    });
  });

  // ECON-05 — a named sink charge posts one receipt line per ledger record, carrying its
  // SESSION_SINK_KINDS word and the charge. chargeCredits only emits when credits actually moved,
  // so zero-credit charges stay silent by construction; the record id keys the floor line.
  bus.on('economy:sinkCharged', (p) => {
    if (!p || p.id == null) return;
    const amount = Math.max(0, Math.round(Number(p.amount) || 0));
    const kind = String(p.kind || 'charge').toUpperCase();
    const causeWord = typeof p.causeWord === 'string' && p.causeWord ? p.causeWord : p.cause;
    const cause = typeof causeWord === 'string' && causeWord ? ` · ${causeWord}` : '';
    announce({ key: `sink:${p.id}`, sev: 'info', text: `${kind} −${amount} CR${cause}`, ttl: 4 });
  });

  // WORLD-25 / FX-HAZARD-PILL-ONE-OWNER — hazard-zone membership uses the persistent pill
  // the HUD already owns, owned by ONE path: the hazard:enter/hazard:exit presence edges.
  // world.js emits per-zone edges for sector zones (no zoneId); environmentalMachinery
  // emits per-zone edges with zoneId/siteId. Zones of one type overlap (a machine disc
  // inside a sector-wide authored field), so the pill clears only when the last same-type
  // hold lets go: machinery holds are counted by zone id here, sector holds are read from
  // the player's position against the live sector zones. The old hazard:changed listener
  // (radiation/nebula, its own wording) cleared the pill while another zone still held
  // the player — it is deleted; world.js still emits hazard:changed for its own readers.
  const HAZARD_SEV = { radiation: 'warn', nebula: 'info' };
  const hazardZoneHolds = new Map(); // type -> Set of `${siteId}::${zoneId}` (machinery zones)
  const raiseHazardPill = (type) => raise({
    key: `hazard:${type}`,
    sev: HAZARD_SEV[type] || 'info',
    text: `${type.replace(/_/g, ' ').toUpperCase()} FIELD${hazardDamageSuffix(type)}`,
    ttl: Infinity,
  });
  function sectorHoldsPlayer(type) {
    const state = ctx.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    const zones = state && state.world && state.world.activeSector && state.world.activeSector.hazards;
    if (!player || !player.pos || !Array.isArray(zones)) return false;
    for (const zone of zones) {
      if (!zone || zone.type !== type || !zone.center) continue;
      const r = Number(zone.radius);
      if (!Number.isFinite(r) || r <= 0) continue;
      const dx = player.pos.x - zone.center.x;
      const dz = player.pos.z - zone.center.z;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  }
  const hazardPlayerPayload = (p) => !!p && typeof p.zoneType === 'string' && p.zoneType !== ''
    && p.entityId === (ctx.state && ctx.state.playerId);
  const machineryHoldKey = (p) => `${p.siteId != null ? p.siteId : '_'}::${p.zoneId}`;
  bus.on('hazard:enter', (p) => {
    if (!hazardPlayerPayload(p)) return;
    if (p.zoneId != null) {
      let holds = hazardZoneHolds.get(p.zoneType);
      if (!holds) { holds = new Set(); hazardZoneHolds.set(p.zoneType, holds); }
      holds.add(machineryHoldKey(p));
    }
    raiseHazardPill(p.zoneType);
  });
  bus.on('hazard:exit', (p) => {
    if (!hazardPlayerPayload(p)) return;
    const type = p.zoneType;
    if (p.zoneId != null) hazardZoneHolds.get(type)?.delete(machineryHoldKey(p));
    // Disc-in-disc across both doors: another machinery zone of this type still holds the
    // player, or a sector zone of this type still contains them — either way the pill stays.
    if ((hazardZoneHolds.get(type)?.size || 0) > 0) { raiseHazardPill(type); return; }
    if (sectorHoldsPlayer(type)) { raiseHazardPill(type); return; }
    hazardZoneHolds.delete(type);
    clear(`hazard:${type}`);
  });

  // incoming fire on the player — transient one-shots → the one-voice floor ONLY (no parallel pill
  // or toast). shield-down is listed in VOICE_OWNED_ALERT_TEXTS so toasts.js drops any mirror.
  bus.on('combat:subsystemDisabled', (p) => {
    if (!p || p.targetId !== (ctx.state && ctx.state.playerId)) return;
    const text = playerSubsystemNotice('disabled', p.subsystemId);
    if (text) announce({ key: 'subsystem-' + p.subsystemId, sev: 'danger', text, ttl: 3 });
  });
  bus.on('combat:subsystemEnabled', (p) => {
    if (!p || p.targetId !== (ctx.state && ctx.state.playerId)) return;
    const text = playerSubsystemNotice('enabled', p.subsystemId);
    if (text) announce({ key: 'subsystem-' + p.subsystemId, sev: 'info', text, ttl: 2.5 });
  });
  // An ordinary hit is not a sentence (08 §1: the world shows it first): the hit arc on the rim
  // points at the shooter, the shield shell flashes and the bars drop. Only the shield breaking —
  // a change of state the pilot must act on — takes the danger floor.
  bus.on('combat:damage', (p) => {
    if (!p || !p.isPlayer) return;
    if (p.brokeShield) announce({ key: 'shield-down', sev: 'danger', text: 'Shield down — protect the hull', ttl: 3 });
  }, { presentation: true });
  bus.on('shieldRestored', (p) => {
    if (p?.combatantId == null || p.combatantId !== ctx.state?.playerId) return;
    // Both the damage warning and the presentation cue can still be queued when shields return.
    // Retract the visible line now, even if the worker pauses before acknowledging the cancel.
    for (const id of ['alert:shield-down', 'alert:presentation:shield:collapse']) {
      if (floorId === id) clearFloor({ id });
      bus.emit('voice:cancel', { id });
    }
  }, { presentation: true });
  // Missile lock is a condition-bound STATUS light (raised on lock, cleared on unlock) — it must
  // stay visible while the lock holds, so it stays a pill, not a one-shot voice. The emitter
  // fires only on lock CHANGE, so the pill carries ttl:Infinity; clear('lock') on unlock is
  // the only exit (a finite ttl let it expire mid-lock and blink on jittery re-acquire).
  function updateLock({ locked, shooterId }) {
    if (!locked) { clear('lock'); return; }
    const source = ctx.state?.entities?.get?.(shooterId);
    const name = source?.alive !== false && source?.type === 'ship' ? targetDisplayName(source) : null;
    const attacker = name && name !== 'Unidentified' && name !== '—' ? name : 'Unknown attacker';
    raise({ key: 'lock', sev: 'danger', text: 'Missile lock · ' + attacker, ttl: Infinity });
  }
  bus.on('combat:lockChanged', updateLock);
  bus.on('combat:lockSourceChanged', updateLock);
  // A scoop retries every 0.75 s. Refresh the quiet window, not the voice's lifetime,
  // including when two different ores keep trying to board in alternating order.
  const holdWarningSeconds = 2.5;
  bus.on('cargo:full', p => {
    const id = p?.commodityId || null;
    if (inShipStores(id)) return;
    const now = ctx.state?.simTime;
    if (Number.isFinite(now)) {
      const previous = refusedAt.get(id);
      refusedAt.set(id, now);
      if (previous !== undefined && now >= previous && now - previous < holdWarningSeconds) return;
    }
    lastRefusal = id;
    const text = id ? `No room for ${commodityDisplayName(id)}. Dock to sell.` : 'Hold full. Dock to sell.';
    announce({ key: 'cargo-full', sev: 'warn', text, ttl: holdWarningSeconds });
  });
  bus.on('cargo:changed', () => {
    if (!refusedAt.size) return;
    const now = ctx.state?.simTime;
    for (const [id, last] of refusedAt) {
      if (now - last >= holdWarningSeconds) {
        refusedAt.delete(id);
        continue;
      }
      if (id && slotFitFor(ctx.state, id) < 1) continue;
      refusedAt.delete(id);
      if (id === lastRefusal) bus.emit('voice:cancel', { id: 'alert:cargo-full' });
    }
  });
  bus.on('fuel:empty', () => announce({ key: 'fuel', sev: 'danger', text: 'Out of fuel', ttl: 4 }));

  // Worldfeel — developed rock, a hull skim, and a volatile stage. Each admits on sim tick
  // so a held beam does not refresh the floor every frame. Stable cargo is not a voice.
  const worldFeelVoiceBook = createWorldFeelBook(bus);
  for (const eventName of WORLD_FEEL_SEAM_IDS) {
    bus.on(eventName, (payload) => {
      const snap = eventName === 'flight:sweptHull' ? copySweptHullFeel(payload) : payload;
      if (!worldFeelRelevant(ctx.state, eventName, snap)) return;
      if (!admitWorldFeelSeam(worldFeelVoiceBook, eventName, snap, worldFeelTick(ctx.state))) return;
      const voice = worldFeelVoice(eventName, snap);
      if (voice) announce(voice);
    });
  }

  // ECON-04/ECON-05 receipt lines are announced ONCE, through the arbiter floor above
  // (economy:salvageIntakeApplied / economy:sinkCharged). Earlier parallel raise() bindings
  // here painted a second near-identical pill beside the floor line — removed; the module
  // header's routing rule stands: transient one-shots go through the arbiter only.

  // low-shield/hull driven from the HUD per-frame check via these helpers (status pills):
  watchLaneSeat();
  return { raise, clear, tick };
}

/** ECON-05: Flight-HUD formatting contract for session sink charges (pinned by
 *  test/economy-sink-charged-alert.test.mjs). The live wiring announces through the arbiter
 *  floor above; this pure formatter stays the tested word/amount contract for the HUD lane. */
export function sinkChargeAlertText(payload) {
  if (!payload) return null;
  const amount = Math.floor(Number(payload.amount) || 0);
  if (amount <= 0) return null;
  const kind = String(payload.kind || '').toLowerCase();
  const word = kind ? kind.toUpperCase() : 'CHARGE';
  return `${word} · ${amount} CR`;
}

/** ECON-04: Flight-HUD formatting contract for absorbed salvage intake (pinned by
 *  test/economy-sink-charged-alert.test.mjs). The live wiring announces through the arbiter
 *  floor above; this pure formatter stays the tested value/qty contract for the HUD lane. */
export function salvageIntakeAlertText(payload) {
  if (!payload) return null;
  const qty = Math.floor(Number(payload.qty) || 0);
  const val = payload.value != null ? `${payload.value} CR` : (qty > 0 ? `${qty} U` : null);
  if (!val) return null;
  return `SALVAGE INTAKE · ${val}`;
}
