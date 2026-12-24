// WSA Part 2: the quiet combat kill feed. Pure resolvers (no DOM, no sim writes) plus a small
// presenter — top-right, pointer-events none, at most four rows, gone after 4.5 s. Muted and
// deaf players get the same "that one is down, and why" beat the audio floor carries.

import { ensureStyle } from './kit/style.js';
import { boxOf, rightOf } from './hudSeat.js';
import { afterLayout, writeHudPlacement } from './hudAvoidRects.js';
import { ENEMY_KIND_WORD_BY_ID, ENEMY_NAME_BY_ID } from '../data/enemies.js';
import { SHIPS } from '../data/ships.js';
import { SWARM_PHYSICAL_CAUSE_WORDS } from '../data/swarmJuice.js';
import { WEAPONS } from '../data/weapons.js';
import { IRON_MAW } from '../data/encounters/capital-boss/iron-maw.js';
import { isIronMawEntity } from '../data/ironMawIdentity.js';
import { compactKillCausality, haulKillTag } from '../combat/killCausality.js';
import { heroCalloutVoiceLive } from './calloutVoice.js';
import { getMotionReduced } from './accessibility.js';
import { requestUiFrame } from './uiFrameClock.js';
import { isSwarmHudActive } from './swarmGlass.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';

const SHIP_NAME_BY_ID = new Map();
for (const row of (Array.isArray(SHIPS) ? SHIPS : [])) {
  if (row && row.id && row.name) SHIP_NAME_BY_ID.set(row.id, row.name);
}

// Bodies a kill feed never names: rocks, salvage, debris, munitions.
const NON_COMBAT_TYPES = new Set(['asteroid', 'pickup', 'debris', 'projectile', 'mine', 'rock', 'cargo', 'canister']);

function titleCaseWords(value) {
  return String(value || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

function readableName(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  // A raw snake_case id is never player-facing copy.
  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Plain-English victim name, or null for bodies the feed skips. The live entity's own name or
 * callsign first, then the enemy-type and ship-definition catalogs, then a title-cased type
 * word for genuine combat hulls. Never a raw snake_case id.
 */
export function resolveKillVictimName(payload, state) {
  if (!payload || typeof payload !== 'object') return null;
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(payload.id) : null;
  const type = (entity && entity.type) || payload.type || payload.victimType || null;
  if (type && NON_COMBAT_TYPES.has(type)) return null;
  // Combat carries the enemy catalogue id even after the worker retires the hull.
  // Swarm calls two different fighters Wasp and Lancer on the radar and edge tags.
  if (isSwarmHudActive(state)) {
    const kind = ENEMY_KIND_WORD_BY_ID.get(payload.lootTableId || entity?.data?.lootTableId);
    if (kind) return kind;
  }
  if (entity) {
    const d = entity.data || {};
    const ai = d.ai || {};
    const named = [d.name, ai.name, d.callsign, d.scanLabel].map(readableName).find(Boolean);
    if (named) return named;
    const enemyId = d.enemyId || d.enemyTypeId || payload.victimClass;
    if (enemyId && ENEMY_NAME_BY_ID.has(enemyId)) return ENEMY_NAME_BY_ID.get(enemyId);
    const shipId = d.shipId || d.defId;
    if (shipId && SHIP_NAME_BY_ID.has(shipId)) return SHIP_NAME_BY_ID.get(shipId);
  }
  const victimClass = payload.victimClass || (entity && entity.data && entity.data.enemyId) || null;
  if (victimClass && ENEMY_NAME_BY_ID.has(victimClass)) return ENEMY_NAME_BY_ID.get(victimClass);
  const shipClass = payload.shipId || (entity && entity.data && entity.data.defId) || null;
  if (shipClass && SHIP_NAME_BY_ID.has(shipClass)) return SHIP_NAME_BY_ID.get(shipClass);
  if (type && (type === 'ship' || type === 'boss' || type === 'base' || type === 'drone')) {
    const fallback = titleCaseWords(payload.victimClass || type);
    return fallback || null;
  }
  return null;
}

const CAUSE_LABELS = Object.freeze({
  thrown: 'Thrown',
  massline: 'Rope',
  massline_throw: 'Rope',
  massline_whip: 'Rope',
  terrain: 'Wall crush',
  terrain_collision: 'Wall crush',
  collision: 'Collision',
  ship_collision: 'Collision',
  field: 'Burn',
  hazard: 'Burn',
  corona: 'Burn',
  reentry: 'Burn',
  thermal: 'Burn',
  plasma: 'Plasma',
  furnace: 'Furnace',
  crusher: 'Pressed',
  sinkhole: 'Rock slam',
  explosive: 'Blast',
  shockwave: 'Blast',
  kinetic: 'Guns',
  beam: 'Beam',
  railgun: 'Railgun',
  ram: 'Ram',
});

const UNKNOWN_CAUSE = 'Unknown';

const WEAPON_IDS = new Set(WEAPONS.map((weapon) => weapon.id));

/**
 * The kill's origin names a weapon: the lethal damage packet was authored by a gun. A Swarm effect
 * (smart bomb, second sun, volatile hulls, tesla pair) also stamps kind 'weapon', but its id is the
 * effect's own and is not in the weapon table, so it is not a gun. An origin with no id at all is
 * still a weapon the kernel did not name.
 */
function weaponAuthored(payload) {
  const origin = payload.provenance;
  if (!origin || typeof origin !== 'object' || origin.kind !== 'weapon') return false;
  const id = origin.weaponId ?? origin.id;
  return id == null || WEAPON_IDS.has(id);
}

/**
 * Concise 1–2 word cause label covering every live cause: the canonical kill causality
 * vocabulary (kinetic/explosive/terrain_collision/ship_collision), the chain-cause words, and
 * the environmental causes — with the presentation surface refining a terrain kill.
 *
 * 'Guns' is a confirmed fact, never a default: a kinetic kill, or a kill whose origin is a weapon
 * (a beam or an ion bolt stamps `generic` because its damage class is neither kinetic nor
 * explosive). A kill with no cause, a burn or poison end, or a body collision is not a gun kill and
 * answers 'Unknown', which the sentence words without a weapon in it.
 *
 * With `playerId`, a kill the pilot made with the Rope or telekinesis says so ('Rope',
 * 'Telekinesis') ahead of the surface it ended on: the rock they swung is not a wall crash.
 * A ship broken by the pilot's own Swarm ball is named by it, on the Rope or let go.
 * The throw verdict is read from the compact causality record — the one reader of the
 * verified chain facts — never re-derived here from cause strings (FX-R-RECAP-VERBS).
 */
export function resolveKillCauseLabel(payload, playerId = null) {
  if (!payload || typeof payload !== 'object') return UNKNOWN_CAUSE;
  const ball = haulKillTag(payload);
  if (ball) return SWARM_PHYSICAL_CAUSE_WORDS[ball];
  const thrown = compactKillCausality(payload, playerId).throwKind;
  if (thrown === 'rope') return 'Rope';
  if (thrown === 'telekinesis') return 'Telekinesis';
  const presentation = payload.presentation || null;
  const cause = typeof payload.cause === 'string' ? payload.cause
    : (presentation && typeof presentation.cause === 'string' ? presentation.cause : 'generic');
  const surface = presentation && typeof presentation.surface === 'string' ? presentation.surface : null;
  if (cause === 'terrain_collision' || cause === 'terrain') {
    if (surface === 'craft') return 'Ram';
    return 'Wall crush';
  }
  if (cause === 'ship_collision') return surface === 'terrain' ? 'Wall crush' : 'Collision';
  if (CAUSE_LABELS[cause]) return CAUSE_LABELS[cause];
  return weaponAuthored(payload) ? 'Guns' : UNKNOWN_CAUSE;
}

function playerCausedKill(payload, state) {
  const presentation = payload.presentation;
  if (presentation?.playerCaused === true) return true;
  if (state.playerId == null) return false;
  if (payload.killerId != null) return payload.killerId === state.playerId;
  // The lethal contact can retain the player's throw even without a nominal killer ID.
  // The verdict comes from the compact record's verified chain facts, not a local re-read.
  return isSwarmHudActive(state) && compactKillCausality(payload, state.playerId).throwKind !== null;
}

function isOrdinaryWallCrash(payload, state) {
  if (resolveKillCauseLabel(payload, state.playerId) !== 'Wall crush') return false;
  const victim = state.entities?.get?.(payload.id);
  const type = victim?.type || payload.type || payload.victimType;
  const data = victim?.data;
  return type === 'ship' && payload.victimClass !== 'boss'
    && !data?.boss
    && !data?.missionTag;
}

/**
 * Player-caused kills earn a row. Ordinary accidental wall crashes stay in the Swarm world.
 * Outside a run, bystander kills earn a row within 900 WU. The feed excludes the player's own
 * death and non-combat bodies and respects the pilot's settings.
 */
export function shouldShowKillFeedEntry(payload, state) {
  if (!payload || typeof payload !== 'object' || !state) return false;
  if (state.settings && state.settings.gameplay && state.settings.gameplay.showKillFeed === false) return false;
  if (payload.id != null && payload.id === state.playerId) return false;
  if (!resolveKillVictimName(payload, state)) return false;
  if (playerCausedKill(payload, state)) return true;
  // The opening minute is a calm lesson: a bystander fight elsewhere in the harbour must not
  // introduce itself through the combat feed before the player has even undocked.
  if (openingQuiet(state)) return false;
  const run = state.run;
  if (run && (run.kind === 'survival' || run.kind === 'swarm') && run.phase !== 'inactive') {
    return !(isSwarmHudActive(state) && isOrdinaryWallCrash(payload, state));
  }
  const pos = payload.pos || (payload.x != null ? { x: payload.x, z: payload.z } : null);
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (pos && player && player.pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
    const dist = Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z);
    if (dist <= 900) return true;
  }
  return false;
}

/** CX-113 — the Iron Maw's authored kill-feed line from COPY.md, or null. */
function ironMawDeathLine(payload, state) {
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(payload && payload.id) : null;
  const data = entity && entity.data;
  if (!data) return null;
  return data.lootTableId === 'dreadnought_boss' || isIronMawEntity(entity)
    ? IRON_MAW.swarmMouth.death.killFeedLine : null;
}

/** One feed row's worth of copy, or null when the kill earns none. */
export function formatKillFeedEntry(payload, state) {
  if (!shouldShowKillFeedEntry(payload, state)) return null;
  const victim = resolveKillVictimName(payload, state);
  if (!victim) return null;
  const playerCaused = playerCausedKill(payload, state);
  const deathLine = ironMawDeathLine(payload, state);
  return {
    victim,
    cause: resolveKillCauseLabel(payload, state.playerId),
    // A station is not shot "down": only hulls that fly are.
    ...(payload.baseKind || payload.type === 'base' ? { grounded: true } : {}),
    playerCaused,
    killerLabel: playerCaused ? 'You' : null,
    ...(deathLine ? { deathLine } : {}),
  };
}

/** One plain sentence for the row. No compressed killer/victim/cause telegram and no numbers. */
export function killFeedSentence(entry) {
  if (!entry || !entry.victim) return '';
  if (typeof entry.deathLine === 'string' && entry.deathLine) return entry.deathLine;
  const victim = entry.victim === 'Ship' ? 'ship' : entry.victim;
  const you = entry.playerCaused === true;
  const cause = entry.cause;
  if (cause === 'Wall crush') return you ? `You smashed the ${victim} into the wall` : `The ${victim} smashed into the wall`;
  if (cause === 'Collision' || cause === 'Ram') return you ? `You rammed the ${victim}` : `The ${victim} was rammed`;
  if (cause === 'Guns') {
    if (entry.grounded === true) return you ? `You shot the ${victim}` : `The ${victim} was shot`;
    return you ? `You shot down the ${victim}` : `The ${victim} was shot down`;
  }
  if (cause === 'Blast') return you ? `You blew up the ${victim}` : `The ${victim} blew up`;
  if (cause === 'Rope') return you ? `You wrecked the ${victim} with the Rope` : `The ${victim} was wrecked by a Rope`;
  if (cause === 'Wrecking ball') return you ? `You wrecked the ${victim} with the wrecking ball` : `The ${victim} was wrecked by a wrecking ball`;
  if (cause === 'Thrown ball') return you ? `You wrecked the ${victim} with a thrown ball` : `The ${victim} was wrecked by a thrown ball`;
  if (cause === 'Thrown mass') return you ? `You wrecked the ${victim} with a thrown mass` : `The ${victim} was wrecked by a thrown mass`;
  if (cause === 'Telekinesis') return you ? `You wrecked the ${victim} with telekinesis` : `The ${victim} was wrecked by telekinesis`;
  if (cause === 'Thrown' || cause === 'Rock slam') return you ? `You threw the ${victim}` : `The ${victim} was thrown`;
  if (cause === 'Beam' || cause === 'Railgun') return you ? `You burned the ${victim} down` : `The ${victim} burned down`;
  if (victim === 'ship') return you ? 'Ship destroyed' : 'A ship was destroyed';
  return you ? `You killed the ${victim}` : `The ${victim} died`;
}

const FEED_CSS = `
.sf-killfeed { position:absolute; top:76px; right:18px; z-index:12; display:flex; flex-direction:column;
  align-items:flex-end; gap:4px; pointer-events:none; max-width:300px; }
/* A Swarm round seats the Scrap + Score purse in the top-right corner (swarmHudLayer.js, top 34px,
   about 52px tall): the feed starts under it instead of printing its top row over the score. */
body.sf-swarm-flight .sf-killfeed { top:calc(98px + var(--sf-safe-inset-top, 0px)); }
.sf-killfeed__row { display:flex; align-items:baseline; gap:7px; padding:3px 9px;
  background:linear-gradient(90deg,transparent,#060e19db 18%); padding-left:24px;
  font:520 var(--sf-hud-fs-label,14px)/1.3 var(--visor-font,"Archivo",sans-serif); text-shadow:0 1px 3px #020509;
  opacity:0; transform:translateX(10px); transition:opacity 180ms ease-out, transform 180ms ease-out; }
.sf-killfeed__row.is-live { opacity:0.92; transform:translateX(0); }
.sf-killfeed__row.is-fading { opacity:0; transform:translateX(6px); transition:opacity 320ms ease-in, transform 320ms ease-in; }
.sf-killfeed__row--still { transition:none !important; }
.sf-killfeed__killer { color:var(--dp-hand, #ffb84d); font-weight:600; }
.sf-killfeed__victim { color:var(--dp-phos, #cfe6ee); }
.sf-killfeed__cause { color:var(--dp-ink-dim, #8fa3b0); font-size:12px; opacity:0.82; }
.sf-killfeed__row.is-world .sf-killfeed__victim { color:color-mix(in srgb, var(--dp-phos, #cfe6ee) 55%, transparent); }
.sf-killfeed__row.is-world .sf-killfeed__cause { color:color-mix(in srgb, var(--dp-ink-dim, #8fa3b0) 70%, transparent); }
`;

const MAX_ROWS = 4;
const ROW_TTL = 4.5;

/**
 * The quiet kill feed presenter. Rows arrive on entity:killed, slide in unless motion is
 * reduced, hold, then fade and free themselves. `tick(dt)` is driven by the HUD frame so the
 * feed pauses with the sim and leaks no timers.
 */
export function createKillFeed({ bus, state, root, sink = null } = {}) {
  const doc = (root && root.ownerDocument) || (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('createKillFeed needs a document');
  // One receipt owner: a host that already has a receipt lane (Swarm's toast stack) passes a
  // `sink(entry)` and returns true when it took the line. The quiet feed's DOM is then built
  // lazily — only for entries the sink declined (Adventure keeps its own top-right feed).
  let el = null;
  function ensureHost() {
    if (el) return el;
    ensureStyle(doc, 'sf-killfeed-style', FEED_CSS);
    el = doc.createElement('div');
    el.className = 'sf-killfeed';
    el.setAttribute('aria-live', 'off');
    (root || doc.body).appendChild(el);
    return el;
  }

  const rows = [];
  // A host with no receipt sink is the quiet feed's only owner: mount at once as it always has.
  if (typeof sink !== 'function') ensureHost();

  // ── Seat clear of the top-right decision deck (DSK-B8) ──────────────────────────────────────
  // The prompt deck owns the top-right column; the feed's first rows printed underneath the
  // custody card. The test uses the feed's reserved top band (its authored top + its current row
  // height), not its own shifted box, so moving the feed cannot feed back into the decision.
  // Measured on a row change, a resize, or the deck opening/closing — never in a frame.
  let seatQueued = false;
  let seatWatched = false;
  let seatObserver = null;
  function seatFeed() {
    seatQueued = false;
    if (!el || el.isConnected === false) return;
    const view = doc.defaultView;
    const vw = Number(view && view.innerWidth) || 0;
    const deck = doc.getElementById('sf-prompt-deck');
    const blocker = deck && !deck.hidden ? boxOf(deck.getBoundingClientRect()) : null;
    const band = boxOf({ left: 0, top: el.offsetTop, width: vw, height: Math.max(28, el.offsetHeight || 0) });
    const next = rightOf(band, blocker, vw);
    const px = next == null ? '' : `${next}px`;
    if (el.style.right === px) return;
    const target = el;
    writeHudPlacement(doc, () => {
      if (target === el && target.isConnected !== false) target.style.right = px;
    });
  }
  function scheduleFeedSeat() {
    if (seatQueued) return;
    seatQueued = true;
    // Top of the next frame, while the page is still laid out (see alerts.js's lane seat).
    if (!afterLayout(doc, seatFeed)) setTimeout(seatFeed, 0);
  }
  function watchFeedSeat() {
    if (seatWatched || !doc.defaultView) return;
    if (typeof doc.defaultView.addEventListener !== 'function') return;
    seatWatched = true;
    doc.defaultView.addEventListener('resize', scheduleFeedSeat);
    if (typeof MutationObserver === 'function' && doc.body) {
      seatObserver = new MutationObserver(scheduleFeedSeat);
      seatObserver.observe(doc.body, { attributes: true, attributeFilter: ['data-sf-prompt-open'] });
    }
  }

  function removeRow(row) {
    if (row.node.parentNode) row.node.parentNode.removeChild(row.node);
    const at = rows.indexOf(row);
    if (at >= 0) rows.splice(at, 1);
    if (el) scheduleFeedSeat();
  }

  function push(entry) {
    if (!entry || !entry.victim) return null;
    // STRUCT-ONE-VOICE (FX-R-RECAP-VERBS): while the centre HERO beat holds the voice
    // (live priority >= BASE+3 — a first-beat word or a verified relay), this quiet
    // chatter is replaced, not layered under it — in EITHER lane. The check sits BEFORE
    // the sink so a hero beat already up also silences a Swarm toast, never just the
    // DOM rows. A pri-1 physics-narrator line never suppresses these rows: its 2.6 s
    // refreshed claim would starve Adventure kills for as long as physics keeps
    // chattering. The entity:killed subscription below additionally rides the bus
    // presentation tier, so in the live game this push runs on a later frame drain —
    // after the same batch's stunt claim has taken the centre — which is what stops a
    // kill that ARRIVES first from printing beside its own hero line.
    if (heroCalloutVoiceLive()) return null;
    if (typeof sink === 'function') {
      try {
        if (sink(entry) === true) return null;
      } catch (_) { /* a host lane that throws must not lose the kill */ }
    }
    ensureHost();
    watchFeedSeat();
    const still = getMotionReduced();
    const node = doc.createElement('div');
    node.className = 'sf-killfeed__row' + (entry.playerCaused ? ' is-player' : ' is-world') + (still ? ' sf-killfeed__row--still' : '');
    if (entry.killerLabel && !entry.playerCaused) {
      const killer = doc.createElement('span');
      killer.className = 'sf-killfeed__killer';
      killer.textContent = entry.killerLabel;
      node.appendChild(killer);
    }
    const victim = doc.createElement('span');
    victim.className = 'sf-killfeed__victim';
    victim.textContent = killFeedSentence(entry);
    node.appendChild(victim);
    el.appendChild(node);
    const row = { node, age: 0, live: false, fading: false };
    rows.push(row);
    // Reveal on the next frame so the transition runs (instant when motion is reduced).
    if (still) node.classList.add('is-live');
    else if (typeof requestAnimationFrame === 'function') requestUiFrame(() => node.classList.add('is-live'));
    else node.classList.add('is-live');
    while (rows.length > MAX_ROWS) removeRow(rows[0]);
    scheduleFeedSeat();
    return row;
  }

  function tick(dt) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.5) : 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      row.age += step;
      if (row.age >= ROW_TTL) {
        if (getMotionReduced()) { removeRow(row); continue; }
        if (!row.fading) {
          row.fading = true;
          row.node.classList.add('is-fading');
          row.node.classList.remove('is-live');
        }
        if (row.age >= ROW_TTL + 0.4) removeRow(row);
      }
    }
  }

  function clear() {
    for (let i = rows.length - 1; i >= 0; i--) removeRow(rows[i]);
  }

  // Snapshot-at-emit, defer only the presentation (D1): formatting reads the victim's
  // personal name/callsign and the Iron Maw line from the LIVE entity, but the lifetime
  // sweep deletes the corpse from state.entities in the same sim step the kill emits —
  // before a claimed presentation drain runs on the frame tail. Formatting at drain
  // time therefore degraded named aces to their class word, lost the Iron Maw line, and
  // could read a recycled id's new occupant. So the entry is formatted at emit time —
  // via the bus's payload-snapshot contract, which freezes the queued presentation
  // payload while the hull still exists — and only the push is deferred: hero
  // arbitration still happens in push() at drain time, after the same batch's stunt
  // claim has settled. The snapshot entry rides as a non-enumerable field, so sibling
  // presentation listeners see an ordinary payload copy. Without a claimed drain the
  // bus dispatches inline with the original payload and the handler formats live, as
  // before; a bus with no snapshot contract (headless fakes) does the same.
  if (bus && typeof bus.setPayloadSnapshot === 'function') {
    bus.setPayloadSnapshot('entity:killed', (payload) => {
      if (!payload || typeof payload !== 'object') return payload;
      const entry = formatKillFeedEntry(payload, state);
      if (!entry) return payload;
      const frozen = { ...payload };
      Object.defineProperty(frozen, 'killFeedEntry', { value: entry, enumerable: false });
      return frozen;
    });
  }
  const unsubscribe = bus && typeof bus.on === 'function'
    ? bus.on('entity:killed', (payload) => {
        const entry = (payload && payload.killFeedEntry) || formatKillFeedEntry(payload, state);
        if (entry) push(entry);
      }, { presentation: true })
    : null;

  function destroy() {
    if (bus && typeof bus.setPayloadSnapshot === 'function') {
      try { bus.setPayloadSnapshot('entity:killed', null); } catch (_) { /* bus teardown is best effort */ }
    }
    if (typeof unsubscribe === 'function') { try { unsubscribe(); } catch (_) { /* bus teardown is best effort */ } }
    clear();
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  return { get el() { return el; }, push, tick, clear, destroy };
}
