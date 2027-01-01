// The flight helm (HUD-2 items 12-13): who is flying the ship, and the one-key berth run.
//
//   · ONE flight-mode chip above the speed dial names whatever is steering the ship that is not
//     the player — the berth autopilot, a plotted-course autopilot, a hero manoeuvre, the orbit
//     assist, the docking guide — in plain words, for exactly as long as it steers.
//   · "[E] Fly to berth" is offered on the station E actually flies to (berthOffer.js: the
//     selected or tracked station, else the nearest one when the pilot is not in a fight). The
//     tracker hosts a matching action. An independent berth keeps its world prompt.
//   · While the berth autopilot flies, the approach is drawn in the world: ship → corridor mouth
//     → berth, a dashed lane the same ink as the dock guide.
//
// Performance (HUD-2 item 15): the DOM is resolved once at mount; nothing here queries the
// document, measures layout or reads computed style on the frame path. The offer chip's width is
// read once per text change (it is the only box placement needs). Text and transforms are written
// only when they change. No backdrop-filter, no infinite animation.

import { ensureStyle } from './kit/style.js';
import { cancelHudSize, requestHudSize } from './hudAvoidRects.js';
import { clearAttr, setAttr, setHidden, setStyle, setText } from './kit/bind.js';
import { resolveAutopilotTarget } from '../core/flight/flightPresentationReads.js';
import { activeRaceMission } from '../systems/racingSteer.js';
import { berthAutopilotStation, berthOfferStation, projectFlightGuidance, stationDisplayName } from './berthOffer.js';
import { resolveFlightEdgePlacement } from './flightViewProjection.js';
import { openingHoldsBerthOffer } from '../onboarding/openingQuiet.js';
import { promptText } from './bindings.js';
import { inSwarmRun } from './swarmGlass.js';
import { numberOr } from '../core/math.js';

const STYLE_ID = 'sf-helm-css';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Cadence of the lane's corridor resolve (the projection itself runs every overlay frame). */
const LANE_RESOLVE_S = 0.2;
/** Mirrors styles/prompt-deck.css: the numbered-replies column on the right, plus its gap. */
const REPLY_COLUMN_INSET = 20;
const REPLY_COLUMN_GAP = 8;
function replyColumnLeft(w) {
  const width = Math.max(334, Math.min(405, w * 0.244));
  return w - REPLY_COLUMN_INSET - width - REPLY_COLUMN_GAP;
}


const undockBerthQuiet = new WeakMap();
const UNDOCK_BERTH_QUIET_S = 8;
const THROW_BERTH_QUIET_S = 3;
const lineHeldAt = new WeakMap();
export function noteUndockForBerthOffer(state) {
  if (state) undockBerthQuiet.set(state, Number(state.simTime) || 0);
}

const HERO_WORDS = Object.freeze({
  bank: { title: 'Boomerang run', detail: 'banking out for the bomb' },
  return: { title: 'Boomerang run', detail: 'swinging back' },
  pinball_dash: { title: 'Pinball rush', detail: 'dashing through' },
});

/**
 * Who is steering the ship that is not the player, in plain words, or null when the pilot has the
 * stick. Pure: reads state only. Highest authority first — one answer, never a list.
 * @returns {{ id: string, title: string, detail: string, takeover: string } | null}
 */
export function resolveFlightSteerer(state) {
  if (!state || state.mode !== 'flight' || (state.ui && state.ui.docked)) return null;
  const player = state.entities && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  if (!player || player.alive === false) return null;
  const ap = state.nav && state.nav.autopilot;
  const berth = berthAutopilotStation(state);
  if (berth) {
    return { id: 'berth', title: 'Autopilot', detail: `to the ${stationDisplayName(berth)} berth`, takeover: 'steer to take over' };
  }
  if (ap && ap.active === true) {
    const label = typeof ap.label === 'string' && ap.label.trim() ? ap.label.trim() : 'the marker';
    return { id: 'course', title: 'Autopilot', detail: `to ${label}`, takeover: 'steer to take over' };
  }
  const hero = state.heroManeuverReadModel;
  const heroWords = hero && HERO_WORDS[hero.phase];
  if (heroWords && (hero.mode === 'pinball') === (hero.phase === 'pinball_dash')) {
    return { id: 'hero', title: heroWords.title, detail: heroWords.detail, takeover: '' };
  }
  const frame = player._flightFrame;
  if (frame && frame.orbitAssist && frame.orbitAssist.active === true) {
    return { id: 'orbit', title: 'Orbit assist', detail: 'holding the swing', takeover: 'brake to take over' };
  }
  // The corridor's capture tug names itself only while it actually pushes (its applied impulse),
  // not merely because the hull sits in the capture volume.
  const dock = state.dockingCorridor;
  if (dock && dock.assist && (dock.assist.ax || dock.assist.az) && dock.berthed !== true) {
    return { id: 'dock', title: 'Docking guide', detail: 'easing you into the berth', takeover: '' };
  }
  return null;
}

/**
 * Whether the berth offer is on screen, and for which station. Pure.
 * @param {object} state
 * @param {{ fight?: boolean, dockInRange?: boolean }} ctx
 */
export function resolveBerthOffer(state, { fight = false, law = false, dockInRange = false, pick } = {}) {
  const corridor = state && state.dockingCorridor;
  const seated = !!(corridor && (corridor.phase === 'berthed' || corridor.berthed === true));
  if (!state || state.mode !== 'flight' || (state.ui && state.ui.docked) || seated || dockInRange || state.ui?.dockInRange) return null;
  if (inSwarmRun(state)) return null;
  const now = Number(state.simTime) || 0;
  if (state.player?.tether?.active) lineHeldAt.set(state, now);
  const heldAt = lineHeldAt.get(state);
  const justThrew = heldAt != null && now > heldAt && now - heldAt < THROW_BERTH_QUIET_S;
  if (state.nav && state.nav.autopilot && state.nav.autopilot.active === true) return null;
  const undockAt = undockBerthQuiet.get(state);
  if (undockAt != null && (Number(state.simTime) || 0) - undockAt < UNDOCK_BERTH_QUIET_S) return null;
  const offer = pick === undefined ? berthOfferStation(state) : pick;
  if (!offer) return null;
  if (justThrew && !offer.chosen) return null;
  // A fight hides an unchosen suggestion; a destination the pilot chose keeps its prompt.
  if (fight && !offer.chosen) return null;
  // Only an explicit selection can keep a berth prompt over an urgent notice.
  if (law && state.player?.targetId !== offer.station.id) return null;
  if (!offer.chosen && activeRaceMission(state)) return null;
  // The opening asks one thing at a time: the loose rock first, then the berth. Only a station the
  // pilot targeted themselves lifts the hold: the opening's 47-A contract also names Helios, and the
  // rock's own marker sits near enough to the berth to match it, so "chosen" alone showed the chip
  // from the first frame and the LATCHED banner printed over it.
  if (openingHoldsBerthOffer(state)
    && !(state.player && offer.station && state.player.targetId === offer.station.id)) return null;
  return offer;
}

const CSS = `
.sf-helm-mode { position:absolute; left:calc(22px + var(--sf-safe-inset-left, 0px)); bottom:290px; z-index:14;
  display:flex; align-items:center; gap:9px; max-width:min(420px, 46vw); padding:5px 12px 5px 9px;
  color:#fff1cf; font:600 13px/1.2 var(--visor-font, var(--dp-face-read, sans-serif)); letter-spacing:.02em;
  background:linear-gradient(90deg, rgb(10 22 30 / .9), rgb(10 22 30 / .74));
  border-left:2px solid #ecf07e; pointer-events:none; white-space:nowrap; }
.sf-helm-mode[hidden] { display:none; }
.sf-helm-mode__title { color:#ecf07e; font-weight:700; text-transform:uppercase; letter-spacing:.1em; font-size:12px; }
.sf-helm-mode__detail { overflow:hidden; text-overflow:clip; }
.sf-helm-mode__take { color:rgb(255 241 207 / .7); font-weight:500; }
.sf-helm-mode__take:empty { display:none; }
.sf-helm-offer { position:absolute; left:0; top:0; z-index:13; display:inline-flex; align-items:center; gap:9px;
  padding:6px 13px; isolation:isolate; border:0; background:none; pointer-events:auto; cursor:pointer; touch-action:manipulation; white-space:nowrap; will-change:transform;
  color:#fff2d2; font:600 14px/1.1 var(--visor-font, var(--dp-face-read, sans-serif)); }
.sf-helm-offer[hidden], .sf-helm-offer kbd[hidden], .sf-helm-offer__dist[hidden], .sf-helm-offer__name[hidden] { display:none; }
.sf-helm-offer:focus-visible { outline:2px solid #f2b950; outline-offset:2px; }
.sf-helm-offer:hover { color:#ffda86; }
.sf-mission-tracker .sf-helm-offer { position:relative; margin-top:6px; padding:4px 9px; min-height:30px;
  color:#ffda86; background:#101f28; border:1px solid #bd9555; border-radius:4px; will-change:auto; }
.sf-mission-tracker .sf-helm-offer::before, .sf-mission-tracker .sf-helm-offer::after { display:none; }
html[data-sf-mobile-flight="1"] .sf-helm-offer { min-height:44px; white-space:normal; max-width:calc(100vw - 48px); }
html[data-sf-mobile-flight="1"] .sf-mission-tracker .sf-helm-offer { max-width:100%; }
html[data-sf-mobile-flight="1"] #hud .sf-mission-tracker.sf-mt--port .sf-mt-compact-action {
  white-space:normal; overflow-wrap:anywhere; }
html[data-sf-mobile-flight="1"] #hud .sf-mission-tracker.sf-mt--port .sf-mt-compact-readings {
  display:block!important; color:#bfdae2; font-size:13px; line-height:1.35; }
#hud .sf-mission-tracker.sf-mt--port .sf-mt-compact-readings { font-variant-numeric:tabular-nums; }

.sf-helm-offer::before, .sf-helm-offer::after { content:""; position:absolute; inset:0; pointer-events:none;
  clip-path:var(--visor-chip-cut, none); }
.sf-helm-offer::before { background:#e8d3a4; z-index:-1; clip-path:var(--visor-chip-rim, none); }
.sf-helm-offer::after { background:linear-gradient(145deg,rgb(17 29 35 / .93),rgb(10 21 28 / .85)); z-index:-2; }
.sf-helm-offer kbd { display:inline-grid; place-items:center; min-width:24px; min-height:21px; padding:2px 6px;
  background:#faf0d0; color:#15202b; border-radius:3px; font:700 13px/1 var(--visor-font, sans-serif); }
.sf-helm-offer__name { color:rgb(255 242 210 / .78); font-weight:500; font-size:13px; margin-right:-5px; }
.sf-helm-offer__dist { display:inline-block; min-width:52px; color:rgb(255 242 210 / .78); font-weight:500; font-size:13px; font-variant-numeric:tabular-nums; }
.sf-helm-offer__arrow { display:inline-block; width:16px; height:9px; flex:0 0 auto; background:#ecf07e;
  clip-path:polygon(0 0, 100% 50%, 0 100%, 30% 50%); }
.sf-helm-offer__arrow[hidden] { display:none; }
.sf-helm-lane { position:absolute; inset:0; width:100%; height:100%; overflow:visible; pointer-events:none; z-index:2; }
.sf-helm-lane[hidden] { display:none; }
.sf-helm-lane__path { fill:none; stroke:#ecf07e; stroke-opacity:.78; stroke-width:2; stroke-dasharray:9 7; stroke-linecap:round; }
.sf-helm-lane__mouth { fill:#19262e; stroke:#ecf07e; stroke-width:1.5; }
.sf-helm-lane__berth { fill:#ecf07e; stroke:#19262e; stroke-width:1.2; }
html[data-sf-mobile-flight="1"] .sf-helm-mode { bottom:auto; top:calc(70px + var(--sf-safe-inset-top, 0px)); left:50%; transform:translateX(-50%); }
`;



/**
 * Mount the helm into the flight HUD root.
 * @param {HTMLElement} root  #hud
 * @param {object} state
 * @param {{ worldToScreen?: Function, dockInRange?: () => boolean, attention?: () => string, decisionRect?: Function,
 *   tracker?: HTMLElement, trackerVisible?: Function, interact?: Function, lawUrgent?: Function }} hooks
 */
export function createFlightHelm(root, state, hooks = {}) {
  const doc = root.ownerDocument || document;
  ensureStyle(doc, STYLE_ID, CSS);

  // --- the mode chip ---
  const mode = doc.createElement('div');
  mode.className = 'sf-helm-mode';
  mode.setAttribute('role', 'status');
  mode.setAttribute('aria-live', 'polite');
  mode.hidden = true;
  const modeTitle = doc.createElement('span'); modeTitle.className = 'sf-helm-mode__title';
  const modeDetail = doc.createElement('span'); modeDetail.className = 'sf-helm-mode__detail';
  const modeTake = doc.createElement('span'); modeTake.className = 'sf-helm-mode__take';
  mode.append(modeTitle, modeDetail, modeTake);
  root.appendChild(mode);

  // --- the berth offer ---
  const offer = doc.createElement('button');
  offer.type = 'button';
  offer.className = 'sf-helm-offer';
  offer.addEventListener('pointerdown', (event) => event.stopPropagation());
  offer.addEventListener('click', () => hooks.interact?.());
  offer.hidden = true;
  const offerKey = doc.createElement('kbd');
  const offerVerb = doc.createElement('span'); offerVerb.textContent = 'Fly to berth';
  const offerName = doc.createElement('span'); offerName.className = 'sf-helm-offer__name';
  // A pointer toward an off-screen station: a plain element rotated by transform.
  const arrow = doc.createElement('span');
  arrow.className = 'sf-helm-offer__arrow';
  arrow.setAttribute('aria-hidden', 'true');
  const offerDist = doc.createElement('span'); offerDist.className = 'sf-helm-offer__dist';
  offer.append(offerKey, offerVerb, offerName, offerDist, arrow);

  // --- the approach lane ---
  const lane = doc.createElementNS(SVG_NS, 'svg');
  lane.setAttribute('class', 'sf-helm-lane');
  lane.setAttribute('aria-hidden', 'true');
  const lanePath = doc.createElementNS(SVG_NS, 'path'); lanePath.setAttribute('class', 'sf-helm-lane__path');
  const laneMouth = doc.createElementNS(SVG_NS, 'circle'); laneMouth.setAttribute('class', 'sf-helm-lane__mouth'); laneMouth.setAttribute('r', '4');
  const laneBerth = doc.createElementNS(SVG_NS, 'circle'); laneBerth.setAttribute('class', 'sf-helm-lane__berth'); laneBerth.setAttribute('r', '4.5');
  lane.append(lanePath, laneMouth, laneBerth);
  lane.setAttribute('hidden', '');

  // Only the free-standing prompt needs a measured width.
  let offerWidthKey = '';
  let offerW = 0;
  let offerH = 0;
  let offerShown = false;
  let laneResolveIn = 0;
  let laneKey = null;
  let mouthWorld = null;
  const scratchWorld = { x: 0, y: 0, z: 0 };
  const sShip = { x: 0, y: 0, onScreen: false };
  const sMouth = { x: 0, y: 0, onScreen: false };
  const sBerth = { x: 0, y: 0, onScreen: false };
  const sOffer = { x: 0, y: 0, onScreen: false };
  const offerEdge = {};

  function updateMode(shared) {
    const who = resolveFlightSteerer(state);
    if (!who) { setHidden(mode, true); return who; }
    setText(modeTitle, who.title);
    setText(modeDetail, shared && who.id === 'berth' ? 'approaching berth' : who.detail);
    setText(modeTake, who.takeover ? `· ${who.takeover}` : '');
    setHidden(mode, false);
    return who;
  }

  function project(world, out) {
    const w2s = hooks.worldToScreen;
    if (typeof w2s !== 'function') return null;
    const at = w2s(world, out);
    return at && Number.isFinite(at.x) && Number.isFinite(at.y) ? at : null;
  }

  function hudHidden() {
    return root.hidden || root.style.display === 'none' || root.style.visibility === 'hidden'
      || root.getAttribute('aria-hidden') === 'true';
  }

  function hideOffer() {
    if (offerShown && !offerW) cancelHudSize(offer);
    offerShown = false;
    setHidden(offer, true);
  }

  function updateOffer(view, w, h, shared) {
    const pick = resolveBerthOffer(state, {
      fight: hooks.attention?.() === 'fight', law: hooks.lawUrgent?.(),
      dockInRange: hooks.dockInRange?.(), pick: view.offer,
    });
    if (!pick || !view.berth || !view.pilot || pick.station.alive === false) { hideOffer(); return; }
    const { station, pos, travel } = view.berth;
    const name = stationDisplayName(station);
    const key = promptText('dock');
    const touch = doc.documentElement?.getAttribute('data-sf-mobile-flight') === '1';
    // A hidden flight instrument must not hide the only touch target. The
    // UI root suspends this fallback during a modal, docking or pause.
    const host = shared ? hooks.tracker : hudHidden() ? root.parentNode || root : root;
    if (offer.parentNode !== host) {
      host.appendChild(offer);
      offerW = 0;
    }
    setText(offerKey, key);
    setHidden(offerKey, touch);
    setAttr(offer, 'aria-label', (touch ? '' : key + ' · ') + 'Fly to berth at ' + name + ', ' + travel.distanceText);
    setHidden(offerName, shared);
    setHidden(offerDist, shared);
    setText(offerName, shared ? '' : name + ' ·');
    setText(offerDist, shared ? '' : travel.distanceText);
    if (shared) {
      if (!offerW) cancelHudSize(offer);
      setStyle(offer, 'visibility', '');
      setAttr(arrow, 'hidden', '');
      setStyle(offer, 'transform', '');
      setHidden(offer, false);
      offerShown = true;
      return;
    }
    const text = key + '|' + name + '|' + touch;
    if (text !== offerWidthKey) { offerWidthKey = text; offerW = 0; }
    scratchWorld.x = pos.x; scratchWorld.y = station.pos.y || 0; scratchWorld.z = pos.z;
    const at = project(scratchWorld, sOffer);
    if (!at) { hideOffer(); return; }
    // Measure only on a new wording or host. Reserve the bearing arrow,
    // then place the chip from its untransformed size before the first paint.
    if (!offerW) {
      clearAttr(arrow, 'hidden');
      setStyle(offer, 'visibility', 'hidden');
      setHidden(offer, false);
      offerShown = true;
      // The lane may reuse the projector's output before delivery.
      const point = { x: at.x, y: at.y, onScreen: at.onScreen, behind: at.behind };
      if (requestHudSize(offer, (width, height) => {
        offerW = Math.round(width);
        offerH = Math.round(height);
        if (offerShown && berths) placeOffer(view, w, h, point);
      })) return;
      offerW = offer.offsetWidth || 200;
      offerH = offer.offsetHeight || 32;
    }
    placeOffer(view, w, h, at);
  }

  function placeOffer(view, w, h, at) {
    // The safe field for a world prompt: below the top chips and objective strip, above the
    // instrument band (power bar, cluster, minimap), inset from both sides.
    const top = 96;
    const bottom = h - 268;
    const left = 24;
    // The desktop contact stack occupies the same edge as the chart. Its rows
    // can reach the top of the safe field. Reserve it only while mounted,
    // without a layout read on every frame or changing the station bearing.
    const roster = w >= 960 && h >= 600 && hooks.rosterMounted?.()
      && doc.documentElement?.getAttribute('data-sf-mobile-flight') !== '1';
    const right = roster ? w - Math.min(480, Math.max(344, w * .32)) : w - 24;
    const onScreen = !at.behind && at.onScreen !== false && at.x >= left && at.x <= w - 24 && at.y >= top && at.y <= bottom;
    const column = Math.min(380, w * 0.3);
    const COLUMN_DEPTH = 320;
    const STATION_CLEARANCE = 34;
    const STATION_OVERLAP = 30; // slightly inside the seat offset so rounding a seat never reads as overlap
    // The reply column belongs to the deck only while a decision is actually open. Reserving it
    // on a calm flight refused the right-hand seat for any station right of ~x=555 and flipped
    // the berth hint left, across the station it points at.
    const deck = hooks.decisionRect?.();
    const reserveLeft = deck && w >= 1100 && h >= 580
      ? Math.min(replyColumnLeft(w), Number.isFinite(deck.left) ? deck.left - REPLY_COLUMN_GAP : replyColumnLeft(w))
      : -Infinity;
    const overlapsDeck = (cx, cy) => !!deck
      && cx < deck.right + 8 && cx + offerW > deck.left - 8
      && cy < deck.bottom + 8 && cy + offerH > deck.top - 8;
    const inColumn = (cx, cy) => cx < column && cy < COLUMN_DEPTH;
    const overlapsStation = (cx, cy) => cx < at.x + STATION_OVERLAP
      && cx + offerW > at.x - STATION_OVERLAP
      && cy < at.y + STATION_OVERLAP && cy + offerH > at.y - STATION_OVERLAP;
    const belowStationSeat = () => {
      const centered = Math.round(Math.max(left, Math.min(right - offerW, at.x - offerW / 2)));
      const belowY = Math.ceil(at.y + STATION_CLEARANCE);
      const aboveY = Math.floor(at.y - STATION_CLEARANCE - offerH);
      const tries = [];
      if (belowY >= top && belowY + offerH <= bottom) tries.push({ x: centered, y: belowY });
      if (aboveY >= top && aboveY + offerH <= bottom) tries.push({ x: centered, y: aboveY });
      for (const seat of tries) {
        let { x: sx, y: sy } = seat;
        if (inColumn(sx, sy)) sy = Math.min(bottom - offerH, COLUMN_DEPTH);
        if (sy < top || sy + offerH > bottom || inColumn(sx, sy)) continue;
        if (overlapsDeck(sx, sy) || overlapsStation(sx, sy)) continue;
        return { x: sx, y: sy };
      }
      const fallbackY = Math.round(Math.max(top, Math.min(bottom - offerH, at.y + STATION_CLEARANCE)));
      let fallbackX = centered;
      if (inColumn(fallbackX, fallbackY) && column + 8 + offerW <= right) fallbackX = column + 8;
      return { x: fallbackX, y: fallbackY };
    };
    let x; let y; let rot = null;
    if (onScreen) {
      // Beside the station, never on it. Prefer the right, except that an open decision's
      // numbered-replies column is kept clear when the left side can take the hint. The
      // top-left furniture column is checked per seat too, so that rule can never push the
      // hint back over the station it points at; if neither side seat fits, seat it below.
      const rightX = at.x + STATION_CLEARANCE;
      const leftX = at.x - STATION_CLEARANCE - offerW;
      let seatY = at.y - offerH - 14;
      if (seatY < top) seatY = at.y + 16;
      const fits = (cx) => cx >= left && cx + offerW <= right;
      const valid = (cx) => fits(cx) && !inColumn(cx, seatY);
      const clearsReplies = (cx) => cx + offerW <= reserveLeft;
      const seats = [rightX, leftX].filter(valid);
      const pick = seats.find(clearsReplies) ?? seats[0];
      if (pick != null) {
        x = pick;
        y = seatY;
      } else {
        const seat = belowStationSeat();
        x = seat.x;
        y = seat.y;
      }
    } else {
      // Edge of the safe field toward the station, the arrow pointing at it.
      const cx = w / 2;
      const cy = (top + bottom) / 2;
      // Behind the camera, undo the mirrored perspective divide about the viewport centre
      // before intersecting the bearing with the smaller, asymmetric prompt area.
      const rear = at.behind && resolveFlightEdgePlacement(w, h, at, 34, offerEdge);
      const dx = rear ? Math.cos(rear.angleRad) : at.x - cx;
      const dy = rear ? Math.sin(rear.angleRad) : at.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      const sx = dx === 0 ? Infinity : ((dx > 0 ? right - offerW / 2 : left + offerW / 2) - cx) / dx;
      const sy = dy === 0 ? Infinity : ((dy > 0 ? bottom - offerH / 2 : top + offerH / 2) - cy) / dy;
      const s = Math.max(0, Math.min(sx, sy));
      x = cx + dx * s - offerW / 2;
      y = cy + dy * s - offerH / 2;
      if (view.berth !== view.goal || !hooks.tracker || hudHidden()) rot = `rotate(${(Math.atan2(dy / len, dx / len) * 180 / Math.PI).toFixed(0)}deg)`;
    }
    x = Math.round(Math.max(left, Math.min(right - offerW, x)));
    y = Math.round(Math.max(top, Math.min(bottom - offerH, y)));
    // The objective card, the hold readout and the market wire own the top-left column. Its depth
    // varies with the wire, so no fixed line stays clear of it — a chip pushed to y 200 still
    // printed over the hold line's own wrap (the wire cards reach further). The column's width is
    // bounded though, and the space beside it is empty: an edge chip that lands in the column
    // steps right of it, dropping deep only when the screen is too narrow to step. A chip beside
    // an on-screen station already chose a seat clear of the column, so this never moves it across
    // its target.
    if (!onScreen && inColumn(x, y)) {
      if (column + 8 + offerW <= right) x = column + 8;
      else y = Math.min(bottom - offerH, COLUMN_DEPTH);
    }
    // Numbered replies own the right side of the glass. Use the HUD's cached
    // bounds so following a moving berth never forces another layout read.
    if (overlapsDeck(x, y)) {
      // Step around the reply stack on the same side of the station first: moving down or
      // up past it keeps the hint beside the station instead of flipping it ~380 px across.
      const belowY = Math.ceil(deck.bottom + 8);
      const aboveY = Math.floor(deck.top - 8 - offerH);
      const seats = [];
      if (belowY >= top && belowY + offerH <= bottom && !inColumn(x, belowY)) seats.push(belowY);
      if (aboveY >= top && aboveY + offerH <= bottom && !inColumn(x, aboveY)) seats.push(aboveY);
      if (seats.length > 0) {
        seats.sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
        y = seats[0];
      } else {
        const limit = Math.floor(deck.left - 8 - offerW);
        const beside = onScreen ? Math.round(at.x - STATION_CLEARANCE - offerW) : limit;
        const minX = y < COLUMN_DEPTH ? column + 8 : left;
        x = Math.max(left, Math.min(limit, Math.max(minX, beside)));
      }
    }
    // Last guard: the hint never paints across the station it points at. When furniture or the
    // reply stack leaves neither side seat beside it, seat it below the station instead.
    if (onScreen && overlapsStation(x, y)) {
      const seat = belowStationSeat();
      x = seat.x;
      y = seat.y;
    }
    // A nearby berth can put an otherwise valid side seat over the pilot.
    const ship = project(view.pilot.pos, sShip);
    if (ship && ship.x > x - 46 && ship.x < x + offerW + 46 && ship.y > y - 46 && ship.y < y + offerH + 46) {
      const above = Math.floor(ship.y - 50 - offerH);
      y = above >= top && !overlapsDeck(x, above) ? above : Math.ceil(ship.y + 50);
    }
    // A short display can leave no vertical gap between a conversation
    // and the centre flight cue. Use the clear shelf below the left readout.
    if (roster && w < 1100 && onScreen && x < w / 2 + 64 && x + offerW > w / 2 - 64
        && y < h / 2 + 60 && y + offerH > h / 2 - 60) {
      const shelfX = Math.floor(Math.min(w / 2 - 70, (ship?.x ?? w / 2) - 70) - offerW);
      const shelfY = Math.max(COLUMN_DEPTH, Math.min(y, bottom - offerH));
      if (shelfX >= left && shelfY + offerH <= bottom && !overlapsDeck(shelfX, shelfY) && !overlapsStation(shelfX, shelfY)) {
        x = shelfX;
        y = shelfY;
      }
    }
    setStyle(offer, 'transform', `translate3d(${x}px,${y}px,0)`);
    if (rot != null) {
      clearAttr(arrow, 'hidden');
      setStyle(arrow, 'transform', rot);
    } else {
      setAttr(arrow, 'hidden', '');
    }
    setStyle(offer, 'visibility', '');
    if (!offerShown) { setHidden(offer, false); offerShown = true; }
  }

  function hideLane() { setAttr(lane, 'hidden', ''); }

  function updateLane(view, dt, w, h) {
    const station = view.autopilot;
    if (!station || !view.berth || !view.pilot || state.ui?.dockInRange) {
      hideLane(); laneResolveIn = 0; return;
    }
    laneResolveIn -= dt;
    if (laneResolveIn <= 0 || laneKey !== view.key) {
      laneKey = view.key;
      laneResolveIn = LANE_RESOLVE_S;
      const target = resolveAutopilotTarget(state, state.nav.autopilot);
      mouthWorld = target && target.dockingStage !== 'berth' && target.approachPoint
        ? { x: target.approachPoint.x, y: 0, z: target.approachPoint.z } : null;
    }
    const ship = project(view.pilot.pos, sShip);
    scratchWorld.x = view.berth.pos.x; scratchWorld.y = station.pos.y || 0; scratchWorld.z = view.berth.pos.z;
    const berth = project(scratchWorld, sBerth);
    if (mouthWorld) mouthWorld.y = scratchWorld.y;
    const mouth = mouthWorld ? project(mouthWorld, sMouth) : null;
    if (!ship || !berth || ship.behind || berth.behind || mouth?.behind) { hideLane(); return; }
    setAttr(lane, 'viewBox', `0 0 ${w} ${h}`);
    // Start a little ahead of the ship so the lane never draws over the hull.
    const firstX = mouth ? mouth.x : berth.x;
    const firstY = mouth ? mouth.y : berth.y;
    const span = Math.hypot(firstX - ship.x, firstY - ship.y) || 1;
    const lead = Math.min(28, span * 0.4);
    const sx = ship.x + (firstX - ship.x) / span * lead;
    const sy = ship.y + (firstY - ship.y) / span * lead;
    const r = (n) => Math.round(n);
    const d = mouth
      ? `M${r(sx)} ${r(sy)}L${r(mouth.x)} ${r(mouth.y)}L${r(berth.x)} ${r(berth.y)}`
      : `M${r(sx)} ${r(sy)}L${r(berth.x)} ${r(berth.y)}`;
    setAttr(lanePath, 'd', d);
    setAttr(laneBerth, 'cx', r(berth.x)); setAttr(laneBerth, 'cy', r(berth.y));
    if (mouth) {
      setAttr(laneMouth, 'cx', r(mouth.x)); setAttr(laneMouth, 'cy', r(mouth.y));
      clearAttr(laneMouth, 'display');
    } else {
      setAttr(laneMouth, 'display', 'none');
    }
    clearAttr(lane, 'hidden');
  }

  // A Swarm run has no berths: the offer and its lane are off the glass and out of the frame.
  let berths = false;
  function seatBerths(on) {
    if (on === berths) return;
    berths = on;
    if (on) { root.appendChild(offer); root.appendChild(lane); return; }
    hideOffer(); hideLane(); offer.remove(); lane.remove();
  }
  seatBerths(true);

  return {
    seatBerths,
    /** Overlay cadence: dt in seconds, w/h the viewport (already known to the caller). */
    frame(dt, w, h, view = projectFlightGuidance(state)) {
      if (!state || state.mode !== 'flight') { setHidden(mode, true); hideOffer(); hideLane(); return; }
      const tracker = hooks.tracker;
      const shared = !!(view.berth && view.berth === view.goal && tracker && !tracker.hidden
        && tracker.style.display !== 'none' && tracker.style.visibility !== 'hidden' && !hudHidden()
        && hooks.trackerVisible?.() !== false);
      updateMode(shared);
      if (!berths) return;
      updateOffer(view, w, h, shared);
      updateLane(view, numberOr(dt, 1 / 30), w, h);
    },
    suspend: hideOffer,
    /** The viewport changed: re-measure the chip on its next show. */
    resize() { offerW = 0; },
    destroy() { cancelHudSize(offer); mode.remove(); offer.remove(); lane.remove(); },
  };
}
