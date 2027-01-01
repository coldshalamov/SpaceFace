import { clamp, canFly, stickRadius, screenDirection } from './model.js';
import { captureDisplayedLineIdentity } from '../../core/inputCapture.js';
import { isChaseFlight } from '../../core/flight/chaseFlight.js';
import { telekinesisBox, telekinesisOwned } from '../../data/telekinesis.js';
import { isThrowArmPayload } from '../masslineThrow.js';
import { isPhoneLayout } from '../../ui/phoneLayout.js';
import { seatNote } from './noteSeat.js';
import { CAMERA_ZOOM_MAX, DEFAULT_ZOOM, resolvePhoneDefaultZoom } from '../../render/tabletopPolicy.js';
import { ALL_POWERS, POWER_PAGES, icon as utilityIcon } from './catalog.js';
import { arsenalIcon } from '../../ui/orrery/arsenalGlyphs.js';
import { MOBILE_CSS_PATH } from './styles.js';
import { deferCssVisibility, loadCssSidecar } from '../../ui/orrery/cssSidecar.js';
import { createStick, dialDeg } from './instrument.js';
import { createWheel } from './wheel.js';
import { injectOrrery } from '../../ui/orrery/tokens.js';
import { arcD } from '../../ui/orrery/svg.js';
import { nearestSwarmFloorPad } from '../../data/swarmFloor.js';
import { isSwarmControls } from '../../data/swarmControls.js';
import { hullIdFromEntity } from '../../data/flightFeelEnvelopes.js';
import { kicksInTank } from '../../data/hullFeel.js';

// Match the armory on the quick strip and the full panel. Only the
// presentation layer needs the SVG renderer, never the input reducer.
const powerGlyphs = Object.freeze({
  well: 'field_well_standard', repel: 'field_repulsor_standard',
  seed: 'field_seed_standard', cone: 'field_cone_standard',
  bomb: 'power_charge', gyre: 'power_gyre', tether: 'power_massline', boost: 'power_travel_burn',
  cloak: 'mod_cloak_mk1', pylon: 'mod_pylon_projector_s',
});
function icon(name) {
  return (powerGlyphs[name] && arsenalIcon(powerGlyphs[name])) || utilityIcon(name);
}

// A thumb starting on one of these is using the page, not flying. Everything else in the flight field,
// including HUD text and receipts that are not controls, starts the left stick or the right gun.
const UI_SELECTOR = 'button,a,input,textarea,select,label,[role="button"],[role="dialog"],[role="slider"],[contenteditable="true"],[data-sf-touch-ignore]';
const NO_FLY_SELECTOR = '.screen,[aria-modal="true"],.sf-radar-wrap,#sf-sector-law,.sf-mt-details';
/** The left thumb's share of the screen. Everything from this line right is the gun's. */
const LEFT_ZONE = 0.4;
export const inStickZone = (x, width, lefty) => lefty ? x > width * (1 - LEFT_ZONE) : x < width * LEFT_ZONE;
// Claim special gestures before the deck assigns a world touch to the gun or stick.
// Project both corners on release so a moving camera cannot stretch the box.
export function bindWorldGestures({ state, helpers }, win, doc, device, send) {
  if (!win?.addEventListener) return () => {};
  const contacts = new Map();
  const ready = () => device()?.active && canFly(state, doc)
    && doc?.documentElement?.dataset?.sfMobilePortraitGate !== '1'
    && !doc?.querySelector?.('.sf-mobile-guide[open]');
  const project = p => {
    const at = helpers?.raycastToPlane?.({ x: p.x / win.innerWidth * 2 - 1, y: 1 - p.y / win.innerHeight * 2 });
    return Number.isFinite(at?.x) && Number.isFinite(at?.z) ? { x: at.x, z: at.z } : null;
  };
  const down = e => {
    if (e.pointerType !== 'touch' || !ready()
      || e.target?.closest?.(UI_SELECTOR + ',' + NO_FLY_SELECTOR + ',[data-role],.mf-edge')) return;
    const pane = e.target?.closest?.('.sf-leftcontext,[id="alerts"]');
    if (pane && pane.clientHeight > 0 && pane.scrollHeight > pane.clientHeight + 1) return;
    const model = device().mobile?.model;
    for (const [id, other] of contacts) if (other.serial !== model?.cancelSerial) contacts.delete(id);
    const x = e.clientX, y = e.clientY;
    const p = { id: e.pointerId, x, y, ox: x, oy: y, time: e.timeStamp, serial: model?.cancelSerial };
    const stick = inStickZone(x, win.innerWidth, doc?.documentElement?.dataset?.sfMobileLefty === '1');
    if (contacts.size) {
      const first = contacts.values().next().value;
      first.moved = true;
      if (!model || stick || first.line || model.box || !telekinesisOwned(state)) return;
      const fire = model.pointers.get(first.id);
      if (fire) fire.suppressed = true; // Never fire on release of either corner.
      model.box = { a: first, b: p };
      e.stopImmediatePropagation?.();
    } else if (isThrowArmPayload(state)) {
      const line = captureDisplayedLineIdentity(state);
      const body = line && state.entities.get(line.targetId);
      const at = body?.pos && helpers?.worldToScreen?.(body.pos);
      if (at && Math.hypot(at.x - x, at.y - y) <= 28) {
        p.line = line;
        e.stopImmediatePropagation?.();
      }
    }
    if (!stick || p.line) contacts.set(p.id, p);
  };
  const move = e => {
    const p = contacts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.ox, p.y - p.oy) > 14) p.moved = true;
  };
  const end = e => {
    const p = contacts.get(e.pointerId);
    if (!p) return;
    move(e);
    contacts.delete(p.id);
    const model = device().mobile?.model;
    const elapsed = e.timeStamp - p.time;
    const valid = e.type === 'pointerup' && ready() && model?.cancelSerial === p.serial && elapsed >= 0;
    if (model?.box && (model.box.a === p || model.box.b === p)) {
      const { a, b } = model.box;
      contacts.delete(a.id); contacts.delete(b.id);
      model.box = null;
      if (!valid || !telekinesisOwned(state)) return;
      const box = telekinesisBox(project(a), project(b));
      if (box) send({ type: 'touchThrow', box });
      return;
    }
    if (!valid) return;
    if (p.line && p.moved) {
      const dx = p.x - p.ox, dy = p.y - p.oy;
      const distance = Math.hypot(dx, dy);
      if (distance < 24 || elapsed > 360 || distance / Math.max(1, elapsed) < .25) return;
      const body = state.entities.get(p.line.targetId);
      const direction = screenDirection(dx / distance, dy / distance, helpers, body, win.innerWidth, win.innerHeight);
      if (direction) send({ type: 'touchThrow', targetId: p.line.targetId, attachmentId: p.line.attachmentId,
        tetherAttachment: p.line, ...direction, strength: clamp(distance / Math.max(1, elapsed) / 1.2, .35, 1) });
      return;
    }
    if (p.moved || elapsed > 220) return;
    const point = project(p);
    if (point) send({ type: 'touchThrow', select: true, ...point });
  };
  const listeners = [['pointerdown', down], ['pointermove', move], ['pointerup', end], ['pointercancel', end]];
  for (const [type, handler] of listeners) win.addEventListener(type, handler, true);
  return () => {
    for (const [type, handler] of listeners) win.removeEventListener?.(type, handler, true);
    contacts.clear();
  };
}

const STATUS_MS = 100;
/** The lead power followed by the five ranked powers. */
export const ARC_POWER_IDS = Object.freeze(['telekinesis', 'pull', 'shove', 'pin', 'bomb', 'rig']);
const escapeHtml = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const arcPowers = ARC_POWER_IDS.map((id) => ALL_POWERS.find((power) => power.id === id)).filter(Boolean);
/** Boost's three chevrons turned to face astern: the Back key under the same thumb. */
const REVERSE_GLYPH = 'M21 8l-7 4 7 4 M14 8l-7 4 7 4 M7 8l-5 4 5 4';

const row = (key, label, short) => `<div class="mf-row" data-k="${key}" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100">
        <span class="mf-lab">${short || label}</span><span class="mf-scale"><i class="mf-fill" data-read="${key}"></i></span></div>`;

/** Pointer ownership and presentation. Physics is deliberately absent from this module. */
export function mountMobileView({ state, model, activate, onFlick, reset, config, saveConfig, doc = document, win = window }) {
  const cssReady = loadCssSidecar(doc, { id: 'sf-mobile-style', path: MOBILE_CSS_PATH,
    fallback: async () => (await import('./mobileCssSource.js')).MOBILE_CSS });
  injectOrrery(doc); // the --dp-void/-ice/-hand roots the deck's light is drawn in, even before the HUD mounts
  // Preserve browser zoom; safe areas are handled in CSS. Do not add maximum-scale/user-scalable=no.
  const viewport = doc.querySelector('meta[name="viewport"]');
  if (viewport && !viewport.content.includes('viewport-fit')) viewport.content += ', viewport-fit=cover';
  const root = doc.createElement('div'); root.id = 'sf-touch-overlay';
  const cssVisibilityReady = deferCssVisibility(root, cssReady);
  root.innerHTML = `<div class="mf-flight" hidden>
    <div aria-hidden="true" class="mf-box" hidden style="position:fixed;pointer-events:none;border:2px solid rgb(var(--mf-ice));background:rgb(var(--mf-ice) / .12)"></div>
    <div class="mf-top">
      <div class="mf-status" role="group" aria-label="Ship status">
        <div class="mf-speed"><b data-read="speed">0</b><i>speed</i></div>
        ${row('hull', 'Hull')}${row('shield', 'Shield', 'Shld')}${row('energy', 'Energy', 'Nrg')}${row('boost', 'Boost', 'Bst')}
      </div>
      <button class="mf-pause" data-ui="pause" aria-label="Pause game"><svg viewBox="0 0 56 56" aria-hidden="true" focusable="false"><circle class="mf-r-band" cx="28" cy="28" r="24"/><circle class="mf-r-edge" cx="28" cy="28" r="24"/><path class="mf-r-glyph" d="M23 11v10 M33 11v10"/></svg><span class="mf-pause-word">MENU</span></button>
    </div>
    <div class="mf-arc" role="group" aria-label="Powers">${arcPowers.map((power, i) => `<button class="mf-power" data-power="${power.id}" style="--i:${i}" aria-label="${escapeHtml(power.label)}. ${escapeHtml(power.description)}">${icon(power.symbol)}<span>${power.id === 'telekinesis' ? 'TK' : escapeHtml(power.label)}</span></button>`).join('')}<button class="mf-edge" aria-label="All powers: open the full control panel" aria-expanded="false"><span class="mf-edge-word">More</span></button><button class="mf-dock" hidden aria-label="Dock at the station"><span>Dock</span></button></div>
    <button class="mf-boost" aria-pressed="false" aria-label="Boost: tap to burn, tap again to stop"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8l7 4-7 4 M10 8l7 4-7 4 M17 8l5 4-5 4"/></svg><span>Boost</span></button>
    <button class="mf-reverse" data-role="reverse" tabindex="-1" aria-label="Back: reverse overhead or brake in 3D chase"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${REVERSE_GLYPH}"/></svg><span>Back</span></button>
    <div class="mf-buttons">
      <div class="mf-gun" data-role="fire" aria-hidden="true">
        <span class="mf-gun-field"></span><span class="mf-ping"></span>
        <svg class="mf-aimring" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="mf-a-edge" cx="60" cy="60" r="55"/><path class="mf-a-arc" d=""/></svg>
        ${icon('gun')}<span class="mf-key-word">Gun</span>
      </div>
      <button class="mf-key mf-mine" data-role="mine" tabindex="-1" hidden aria-label="Mine: hold to run the mining beam, slide to aim it">
        <svg class="mf-aimring" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="mf-a-edge" cx="60" cy="60" r="55"/><path class="mf-a-arc" d=""/></svg>
        ${icon('pick')}<span class="mf-key-word">Mine</span>
      </button>
      <button class="mf-key mf-tether sf-touch-tether" data-role="tether" aria-label="Rope: tap to latch, tap again to let go">
        <svg class="mf-ring-art" viewBox="0 0 80 80" aria-hidden="true" focusable="false"><circle class="mf-r-plate" cx="40" cy="40" r="37"/><circle class="mf-r-band" cx="40" cy="40" r="34"/><circle class="mf-r-edge" cx="40" cy="40" r="34"/><g class="mf-pulse"><circle class="mf-r-pulse" cx="40" cy="40" r="34"/></g></svg>
        ${icon('tether')}<span class="mf-key-word">Rope</span>
      </button>
    </div>
    <div class="mf-reel" hidden><i class="mf-reel-up">Reel in</i><i class="mf-reel-rail"><b class="mf-reel-bead"></b></i><i class="mf-reel-down">Pay out</i></div>
    <svg class="mf-beam" hidden aria-hidden="true" focusable="false"><line class="mf-beam-bloom"/><line class="mf-beam-core"/></svg>
    <div class="mf-ghost"><svg viewBox="-170 -170 340 340" aria-hidden="true" focusable="false"><circle class="mf-band" r="100"/><circle class="mf-edge-ring" r="100"/><circle class="mf-boost-dash" r="138" stroke-dasharray="10 9.7" transform="rotate(-90)"/><path class="mf-ghost-hand" d="M0 0 L58 -58"/><circle class="mf-pivot" r="8"/></svg><div class="mf-ghost-label">Drag here to fly</div></div>
    <div class="mf-toast" role="status" aria-live="polite" hidden></div>
    <div class="mf-caption" role="status" aria-live="polite" hidden></div>
  </div><button class="mf-guide-open" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 8a4 4 0 1 1 7 3l-3 2v3 M12 20v1"/></svg>Touch controls</button>
  <div class="mf-portrait" role="status" aria-label="Turn your phone sideways to fly">
    <div class="mf-portrait-card">
      <svg class="mf-portrait-ship" viewBox="0 0 200 174" aria-hidden="true" focusable="false">
        <g fill="none">
          <rect x="65" y="13" width="70" height="148" rx="11" stroke="#516876" stroke-width="1.25" stroke-dasharray="4 3"/>
          <path d="M149 22a82 82 0 0 1 25 24M51 152a82 82 0 0 1-25-24" stroke="#f5ba49" stroke-width="3"/>
          <path fill="#f5ba49" d="m178 51-2-14-10 7ZM22 123l2 14 10-7Z"/>
        </g>
        <g class="mf-landscape">
          <rect x="26" y="52" width="148" height="70" rx="10" fill="#0a151e" stroke="#eee7d5" stroke-width="2.5"/>
          <rect x="31" y="57" width="138" height="60" rx="6" fill="#10212c" stroke="#536c7b"/>
          <path d="M34 77H37V97H34ZM164 85H166V89H164Z" fill="#7793a1"/>
          <path d="M49 70V65H57M143 65H151V70M49 104V109H57M143 109H151V104" stroke="#83bccc" fill="none"/>
          <path d="M49 79H64V80H49ZM43 86H69V88H43ZM52 94H64V95H52Z" fill="#ffc15a"/>
          <path d="M71 69H85L113 79H122L140 85V89L122 95H113L85 105H71L79 96V78Z" fill="#6299aa"/>
          <path d="M71 72H91L102 77H87L82 80H71ZM71 102H91L102 97H87L82 94H71ZM76 82H91L98 79H120L135 85V89L120 95H98L91 92H76Z" fill="#e4e1d7"/>
          <path d="M68 74H79V79H68ZM68 95H79V100H68ZM71 82H82V92H71ZM88 82H92V92H88ZM110 82H120L130 87L120 92H110L115 87Z" fill="#132e40"/>
          <path d="M65 74H69V79H65ZM65 95H69V100H65ZM68 83H72V91H68ZM95 82H101L106 87L101 92H95L100 87Z" fill="#ffb635"/>
          <path d="M115 84H121L126 87H118ZM115 90H121L126 87H118Z" fill="#76d8eb"/>
        </g>
      </svg>
      <p class="mf-portrait-title">Turn your phone sideways to fly</p>
    </div>
  </div>`;
  doc.body.append(root);
  const q = s => root.querySelector(s);
  const box = q('.mf-box');
  const flight = q('.mf-flight'), edge = q('.mf-edge'), toast = q('.mf-toast'), caption = q('.mf-caption'), guideButton = q('.mf-guide-open');
  const gunKey = q('.mf-gun'), tetherKey = q('.mf-tether'), dockKey = q('.mf-dock'), pauseKey = q('.mf-pause');
  const arc = q('.mf-arc'), boostKey = q('.mf-boost'), reverseKey = q('.mf-reverse'), mineKey = q('.mf-mine');
  const powerKeys = Array.from(root.querySelectorAll('.mf-power'));
  const dockLabel = dockKey.querySelector('span');
  const reel = q('.mf-reel'), reelBead = q('.mf-reel-bead'), ghost = q('.mf-ghost');
  const beam = q('.mf-beam'), beamBloom = q('.mf-beam-bloom'), beamCore = q('.mf-beam-core');
  let beamShown = false;   // the markup ships the beam hidden

  const stickUI = createStick(doc);
  flight.insertBefore(stickUI.root, q('.mf-toast'));

  const guide = doc.createElement('dialog'); guide.className = 'sf-mobile-guide';
  guide.setAttribute('aria-label', 'Touch flight guide');
  guide.innerHTML = `<h2>Your thumbs. Your ship.</h2>
    <ul class="mg-list">
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 12l5-5"/></svg><div><b>Fly</b>Drag on the <span data-guide-stick>left</span> to fly. Overhead, push farther for more thrust. Hold the stick at its center to brake.</div></li>
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 14l10-6 10 6M12 8v10"/></svg><div><b>3D chase</b>Pinch two fingers together on the stick side past the closest zoom. Spread to return. Drag left or right to bank, up to dive and down to climb. Steering starts cruise. Lift to level out. Races keep throttle and steering.</div></li>
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h13l3 3-3 3h-5l-2 6H7l1-7H5z"/></svg><div><b>Gun</b>Hold the <span data-guide-gun>right</span> side to fire. Drag to aim. The beam shows where the shots go.</div></li>
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19l7-7 M8 8a5 5 0 1 1 8 8 M16 4l4 4"/></svg><div><b>Rope</b>The big Rope key sits above your gun thumb. Tap to latch, tap again to let go. Whatever you swung keeps flying.</div></li>
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 3a14 14 0 0 0 0 18 M16 8a6 6 0 0 0 0 8"/></svg><div><b>Powers</b>TK, Pull, Shove, Pin, Bomb and Plow sit in an arc above the Rope. Tap one to use it. TK is Telekinesis: tap it to box what you aim at, or drag two fingers apart on the gun side. Then drag Fire to throw.</div></li>
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l7 4-7 4 M10 8l7 4-7 4 M17 8l5 4-5 4"/></svg><div><b>Boost</b>Tap Boost above the stick to burn, and tap it again to stop. A fast straight flick of the stick also gives a boost tap.</div></li>
      <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${REVERSE_GLYPH}"/></svg><div><b>Back</b>Overhead, hold Back to brake and then reverse. In 3D chase, switch off Boost and hold Back for a full stop.</div></li>
      <li>${icon('pick')}<div><b>Mine</b>In Adventure, Mine sits beside the gun. Hold it to run the mining beam and slide your thumb on it to aim the beam at a rock.</div></li>
    </ul>
    <p class="mg-note">Equipment, cooldowns and the ship's turning limits still apply. Maps, pause and missions are in the More panel; docking has its own key when a station is in range.</p>
    <label>Buttons <select data-pref="layout"><option value="standard">Right hand</option><option value="lefty">Left hand</option><option value="compact">Compact</option></select></label>
    <label>Control size <input data-pref="scale" type="range" min="0.8" max="1.6" step="0.05"></label>
    <label class="mg-check"><input data-pref="haptics" type="checkbox"> Haptic taps, where the phone supports them</label>
    <button class="mg-ready" data-close>Ready</button>`;
  doc.body.append(guide);

  const CAPTIONS = {
    tether: 'Tap: latch / let go · hold + slide: reel',
    powers: 'Tap a power on the arc',
    boost: 'Tap: boost · tap again: stop',
    reverse: 'Hold: back away · nose holds',
    mine: 'Hold: mining beam · slide to aim',
    dock: 'Tap: dock',
  };
  const taughtControls = new Set();
  const rawTaught = config?.()?.taught;
  if (rawTaught && typeof rawTaught[Symbol.iterator] === 'function') {
    for (const item of rawTaught) taughtControls.add(item);
  } else if (rawTaught && typeof rawTaught === 'object') {
    for (const item of Object.keys(rawTaught)) taughtControls.add(item);
  }
  function syncTaught(s) {
    s.includes = item => s.has(item);
    s.toJSON = () => Array.from(s);
  }
  syncTaught(taughtControls);
  function persistTaught() {
    syncTaught(taughtControls);
    saveConfig?.('taught', taughtControls);
  }

  const cleanup = [], captures = new Map(); let raf = 0, visible = false, destroyed = false, taught = taughtControls.has('stick');
  let pinned = false, messageUntil = 0, captionUntil = 0, dockReady = false, lastFrame = null;
  let lastNumbers = -Infinity, lastMode = '', lastTick = -1, lastBoost = false, lastBoostLatch = null, aimDeg = NaN, aimRing = null;
  let pinchZoom = null, sessionDefaultZoom = NaN, zoomTouched = false;
  const listen = (el, event, fn, opts) => { el.addEventListener(event, fn, opts); cleanup.push(() => el.removeEventListener(event, fn, opts)); };
  const clock = () => win.performance?.now?.() ?? 0;
  const size = () => ({ w: win.innerWidth, h: Math.min(win.innerHeight, win.visualViewport?.scale === 1 ? win.visualViewport.height : win.innerHeight) });
  const portraitCovered = () => win.innerHeight >= win.innerWidth
    && doc.documentElement.dataset.sfMobile === '1' && doc.documentElement.dataset.sfPhone === '1';
  const eat = e => { if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); };
  const haptic = () => { if (config().haptics === true) win.navigator?.vibrate?.(12); };
  const schedule = () => { if (!raf && !destroyed) raf = win.requestAnimationFrame(() => { raf = 0; render(); }); };
  const setIf = (el, key, value) => { const v = String(value); if (el.dataset[key] !== v) el.dataset[key] = v; };
  const hand = () => (root.dataset.lefty === '1' ? 'left' : 'right');
  function releaseCaptures() {
    for (const [id, target] of captures) { try { if (target.hasPointerCapture?.(id)) target.releasePointerCapture(id); } catch {} }
    captures.clear();
  }

  // ---- the powers wheel ---------------------------------------------------------------------------------
  const wheel = createWheel(doc, {
    pages: POWER_PAGES, icon,
    onUse: power => use(power),
    onPage: i => { model.wheelPage = i; selected = -1; wheel.setPage(i); schedule(); },
    onClose: () => { closeWheel(); edge.focus?.({ preventScroll: true }); },
  });
  flight.insertBefore(wheel.root, q('.mf-toast'));
  let selected = -1;
  function markWheel(open) { doc.documentElement.dataset.sfMobileWheel = open ? '1' : '0'; }
  function cancelAll() {
    model.reset(); reset(); releaseCaptures(); pinned = false; selected = -1; pinchZoom = null;
    wheel.close(); markWheel(false); edge.setAttribute('aria-expanded', 'false');
    stickUI.release({ immediate: true }); schedule();
  }
  function blockPortraitTouch(event) {
    if (!portraitCovered()) return false;
    eat(event);
    if (model.pointers.size) cancelAll();
    return true;
  }
  function closeWheel() { pinned = false; selected = -1; model.wheel = null; wheel.close(); markWheel(false); edge.setAttribute('aria-expanded', 'false'); schedule(); }
  let captionTimer = 0;
  // MOB-03: a caption or toast never sits on the key cluster, the reel, the dock key or the powers handle,
  // in either hand and at any control scale. The stylesheet gives the natural seat; this measures it
  // against the live keys and moves the note only when they collide. Re-run when its inputs change.
  function seatNotes() {
    const vw = win.innerWidth, vh = win.innerHeight;
    const scale = root.style.getPropertyValue?.('--mf-scale') || '1';
    let blockers = null;
    for (const el of [toast, caption]) {
      if (el.hidden || !el.offsetWidth) continue;
      const key = [vw, vh, hand(), scale, doc.documentElement.dataset.sfMobileWheel || '', reel.hidden, dockKey.hidden, el.textContent].join('|');
      if (el._seatKey === key) continue;
      el._seatKey = key;
      for (const prop of ['left', 'right', 'top', 'bottom', 'marginInline', 'maxWidth']) el.style[prop] = '';
      blockers = blockers || [gunKey, tetherKey, mineKey, reel, dockKey, arc, boostKey, reverseKey].filter(item => item && !item.hidden && item.offsetWidth)
        .map(item => item.getBoundingClientRect());
      const natural = { left: el.offsetLeft, top: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      const seat = seatNote({ vw, vh, note: natural, blockers });
      if (!seat) continue;
      Object.assign(el.style, { left: `${seat.left}px`, right: 'auto', top: `${seat.top}px`, bottom: 'auto', marginInline: '0', maxWidth: `${seat.maxWidth + 2}px` }); // +2: offsetWidth rounds down, and a hairline short wraps the line
      // a narrowed seat can wrap the note onto a second line, and the seat was found for one line's height:
      // the Line caption ran 10px off the foot of a 667x375 phone. Seat it again at the height it now has.
      const h = el.offsetHeight;
      if (h > natural.h + 1 || seat.top + h > vh - 8) {
        const top = Math.max(8, Math.min(seat.top, vh - 8 - h));
        const again = seatNote({ vw, vh, note: { left: seat.left, top, w: el.offsetWidth, h }, blockers }) || { left: seat.left, top, maxWidth: el.offsetWidth };
        Object.assign(el.style, { left: `${again.left}px`, top: `${again.top}px`, maxWidth: `${again.maxWidth + 2}px` });
      }
    }
  }
  const setTimer = (fn, ms) => (win.setTimeout || globalThis.setTimeout)?.(fn, ms);
  const clearTimer = id => (win.clearTimeout || globalThis.clearTimeout)?.(id);
  function showCaption(id) {
    const text = id === 'reverse' && isChaseFlight(state) ? 'Hold Back for a full stop' : CAPTIONS[id];
    if (!text) return;
    caption.textContent = text;
    caption.dataset.control = id;
    caption.hidden = false;
    captionUntil = clock() + 2500;
    seatNotes();
    if (captionTimer) clearTimer(captionTimer);
    captionTimer = setTimer(() => {
      if (clock() >= captionUntil) {
        caption.hidden = true;
        schedule();
      }
    }, 2550);
    schedule();
  }
  function teach(id) {
    const key = (id === 'fire') ? 'gun' : (id === 'wheel') ? 'powers' : id;
    if (taughtControls.has(key)) return false;
    taughtControls.add(key);
    taughtControls.add(id);
    persistTaught();
    showCaption(key);
    return true;
  }
  function showMessage(text) {
    toast.textContent = text;
    toast.hidden = false;
    messageUntil = clock() + 1800;
    seatNotes();
    schedule();
  }
  function use(power) {
    if (!power || !canFly(state, doc)) { closeWheel(); return; }
    if (power.id === 'jettisonLot' && !win.confirm('Jettison one cargo lot?')) { closeWheel(); return; }
    if (power.id === 'fullscreen') {
      // Must remain directly inside a user gesture; failure never blocks playing. iPhone Safari has no element
      // fullscreen at all, and some browsers throw instead of rejecting: either way the pilot is told.
      const unavailable = () => showMessage('Fullscreen unavailable; play in this tab.');
      const page = doc.documentElement;
      if (typeof page.requestFullscreen !== 'function') unavailable();
      else { try { page.requestFullscreen()?.catch?.(unavailable); } catch { unavailable(); } }
    } else if (power.id === 'help') {
      activate({ id: 'pause', kind: 'ui' }); openGuide();
    } else activate(power);
    haptic(); closeWheel();
    if (power.kind !== 'ui') showMessage(`${power.label} requested`);
  }
  // "More" opens every power the arc does not carry (gear, flight, navigation) as one panel.
  function openWheel() {
    const { w, h } = size();
    selected = -1; pinned = true;
    wheel.open({ cx: w / 2, cy: h / 2, radius: 150, side: hand(), span: 360 }, model.wheelPage, true);
    markWheel(true); edge.setAttribute('aria-expanded', 'true'); schedule();
  }
  function openGuide() {
    cancelAll(); const cfg = config();
    const layout = cfg.layout === 'lefty' || cfg.layout === 'compact' ? cfg.layout : 'standard';
    guide.querySelector('[data-pref="layout"]').value = layout;
    guide.querySelector('[data-pref="scale"]').value = String(cfg.scale || 1);
    guide.querySelector('[data-pref="haptics"]').checked = cfg.haptics === true;
    if (!guide.open) guide.showModal();
  }
  listen(guideButton, 'click', openGuide);
  listen(guide.querySelector('[data-close]'), 'click', () => { guide.close(); guideButton.focus(); schedule(); });
  listen(guide, 'change', e => {
    const key = e.target.dataset.pref; if (!key) return;
    const value = key === 'haptics' ? e.target.checked : key === 'scale' ? Number(e.target.value) : e.target.value;
    saveConfig(key, value); applyConfig();
  });
  listen(pauseKey, 'click', () => { cancelAll(); activate({ id: 'pause', kind: 'ui' }); });
  listen(dockKey, 'pointerdown', () => { if (dockReady) teach('dock'); });
  listen(dockKey, 'click', () => {
    if (dockKey.disabled) return;
    if (dockReady) teach('dock');
    haptic(); activate({ id: 'dock', kind: 'ui' });
  });
  // The fighting powers are one tap each.
  for (const key of powerKeys) {
    listen(key, 'click', () => {
      if (!canFly(state, doc)) return;
      teach('powers'); haptic();
      use(ALL_POWERS.find((power) => power.id === key.dataset.power));
    });
  }
  listen(boostKey, 'click', () => {
    if (!canFly(state, doc)) return;
    teach('boost'); haptic(); model.toggleBoost(); schedule();
  });
  // A mouse or keyboard tap on the Line keeps the same latch grammar; touch is handled by the model.
  listen(tetherKey, 'click', (e) => {
    if (!(e.detail === 0 || e.pointerType === 'mouse') || !canFly(state, doc)) return;
    teach('tether'); haptic(); activate({ id: 'tether', kind: 'pulse' });
  });
  listen(edge, 'click', (e) => { if (e.detail === 0 || e.pointerType === 'mouse') { openWheel(); teach('powers'); } });
  function applyConfig() {
    const cfg = config();
    const layout = cfg.layout === 'lefty' || cfg.layout === 'compact' ? cfg.layout : 'standard';
    root.dataset.layout = layout;
    const lefty = layout === 'lefty';
    root.dataset.lefty = lefty ? '1' : '0';
    guide.querySelector('[data-guide-stick]').textContent = lefty ? 'right' : 'left';
    guide.querySelector('[data-guide-gun]').textContent = hand();
    CAPTIONS.gun = (lefty ? 'Left' : 'Right') + ' side: hold to fire · drag to aim';
    CAPTIONS.stick = (lefty ? 'Right' : 'Left') + ' side: drag to fly · hold still: brake';
    if (!caption.hidden && (caption.dataset.control === 'gun' || caption.dataset.control === 'stick')) {
      caption.textContent = CAPTIONS[caption.dataset.control];
    }
    const { w, h } = size();
    const scale = clamp(Number(cfg.scale) || 1, 0.8, h <= 500 ? Math.max(.8, (h - 164) / 220) : 1.6);
    root.style.setProperty('--mf-scale', scale);
    root.style.height = `${h}px`;
    // the page's own receipts line keeps clear of the key cluster: it needs the cluster's side and width
    const html = doc.documentElement;
    html.dataset.sfMobileLefty = layout === 'lefty' ? '1' : '0';
    html.style.setProperty('--mf-cluster-w', `${Math.round(160 * scale)}px`);
    // The portrait card owns every short-side-under-600 screen; tablets and desktops keep their frame.
    html.dataset.sfPhone = Math.min(w, h) <= 600 ? '1' : '0';
  }

  // ---- pointer ownership -------------------------------------------------------------------------------
  /** Fix the instrument to its contact: the stick stays where the thumb landed, whatever the thumb then does. */
  function placeStick(p) {
    const { w, h } = size();
    stickUI.root.style.transform = `translate3d(${p.ox}px,${p.oy}px,0)`;
    stickUI.root.style.setProperty('--mf-r', `${p.radius}px`);
    // keep the numeric readout on screen when the thumb lands near a side edge
    const half = 92, centre = clamp(p.ox, half + 6, w - half - 6);
    stickUI.root.style.setProperty('--mf-shift', `${centre - p.ox}px`);
    // The readout sits on whichever side of the ring collides less: under it by default, above when
    // the way down is blocked — scored against the key cluster and every HUD block it would print
    // through (the travel tape, the contextual stack, alerts, receipts, the cadence card), and
    // against the frame itself. Ties fall to 'below', the reading's resting place.
    const drop = p.radius * 1.62, readH = 60;
    // Beside the ring (MOB-02): a landscape phone has no room under the ring and the top band is HUD, so
    // the reading may sit to either side of the dashed rim instead of printing through the objective line.
    const sides = {
      below: { l: centre - half, r: centre + half, t: p.oy + drop + 6, b: p.oy + drop + 6 + readH },
      above: { l: centre - half, r: centre + half, b: p.oy - drop - 24, t: p.oy - drop - 24 - readH },
      right: { l: p.ox + drop + 8, r: p.ox + drop + 8 + 2 * half, t: p.oy - readH / 2, b: p.oy + readH / 2 },
      left: { l: p.ox - drop - 8 - 2 * half, r: p.ox - drop - 8, t: p.oy - readH / 2, b: p.oy + readH / 2 },
    };
    const obstacles = [q('.mf-buttons'), q('.mf-arc'), q('.mf-boost'), q('.mf-reverse'), q('.mf-mine'), q('.mf-dock')];
    for (const sel of ['#hud .sf-leftcontext', '#hud .sf-vtape', '#hud .sf-tells', '#alerts', '#toasts']) {
      // Optional call: a minimal document double (the lifecycle tests) has no querySelectorAll.
      for (const el of doc.querySelectorAll?.(sel) || []) obstacles.push(el);
    }
    const blocked = (rect, el) => {
      const b = el?.getBoundingClientRect?.();
      if (!b || ![b.left, b.top, b.right, b.bottom].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return 0;
      const w2 = Math.min(rect.r, b.right) - Math.max(rect.l, b.left);
      const h2 = Math.min(rect.b, b.bottom) - Math.max(rect.t, b.top);
      return w2 > 0 && h2 > 0 ? w2 * h2 : 0;
    };
    const cost = rect => (rect.t < 0 || rect.b > h || rect.l < 0 || rect.r > w ? 1e9
      : obstacles.reduce((sum, el) => sum + blocked(rect, el), 0));
    // Strictly cheaper wins, in preference order: under, over, then beside (thumb side last).
    let side = 'below', best = cost(sides.below);
    for (const name of ['above', hand() === 'left' ? 'left' : 'right', hand() === 'left' ? 'right' : 'left']) {
      const c = cost(sides[name]);
      if (c < best) { best = c; side = name; }
    }
    stickUI.root.dataset.side = side;
  }
  function pointerDown(e) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (!canFly(state, doc) || guide.open) return;
    if (blockPortraitTouch(e)) return;
    const target = e.target;
    // "More" is a panel door, never a flight contact.
    if (target.closest?.('.mf-edge')) { eat(e); openWheel(); teach('powers'); return; }
    let button = target.closest?.('[data-role]');
    let role = button?.dataset.role;
    let pointsAtWorld = false;
    if (!role) {
      // These bounded text panes are real scroll surfaces on a phone, not empty flight
      // space. Exempt only a pane that actually overflows; short text still flies through.
      // Do not capture/preventDefault: the pane's pan-y scrolling owns this gesture.
      const scrollPane = target.closest?.('.sf-leftcontext,[id="alerts"]');
      if (doc.documentElement.dataset.sfMobileWheel !== '1' && scrollPane
        && scrollPane.clientHeight > 0 && scrollPane.scrollHeight > scrollPane.clientHeight + 1) return;
      if (target.closest?.(UI_SELECTOR) || target.closest?.(NO_FLY_SELECTOR)) return;
      if (pinned) closeWheel(); // a tap in open space puts the wheel away and flies on, in one touch
      // The lead's grammar: the left 40% is the move stick, everything right of it aims and fires.
      const { w } = size();
      const inLeft = inStickZone(e.clientX, w, hand() === 'left');
      role = inLeft ? (model.stick ? 'pinch' : 'stick') : 'fire';
      pointsAtWorld = role === 'fire';
      button = pointsAtWorld ? gunKey : null;
    }
    if (role === 'stick' || role === 'pinch') taught = true;
    const { w, h } = size(), radius = stickRadius(w, h, Number(config().scale) || 1);
    if (!model.begin(e.pointerId, role, e.clientX, e.clientY, e.timeStamp, radius, pointsAtWorld)) { eat(e); return; }
    eat(e);
    const capture = button || doc.getElementById('gl-canvas') || root;
    try { capture.setPointerCapture(e.pointerId); captures.set(e.pointerId, capture); } catch {}
    if (role === 'stick') placeStick(model.stick);
    if (role === 'fire') teach('gun');
    if (role === 'tether') teach('tether');
    if (role === 'mine' || role === 'reverse') teach(role);
    schedule();
  }
  function pointerMove(e) {
    const p = model.pointers.get(e.pointerId); if (!p) return;
    if (blockPortraitTouch(e)) return;
    eat(e);
    for (const sample of (e.getCoalescedEvents?.() || [])) model.move(e.pointerId, sample.clientX, sample.clientY, sample.timeStamp);
    model.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    if (p.role === 'stick') teach('stick');
    // Incremental ratios let a reversal leave chase immediately, even if the
    // fingers kept closing after the stop. The camera owns both stops and the view.
    if (model.pinch && pinchZoom?.g !== model.pinch) {
      pinchZoom = { g: model.pinch, distance: model.pinch.d0 };
      stickUI.release({ immediate: true });
    }
    if (model.pinch && pinchZoom && state.render?.cameraCtrl) {
      const d = model.pinchDistance();
      if (d && d !== pinchZoom.distance) {
        const delta = state.camera.zoom * (d / Math.max(1, pinchZoom.distance) - 1);
        pinchZoom.distance = d;
        state.render.cameraCtrl.applyZoomCommand({ delta, pinchDefault: phoneDefaultZoom() || DEFAULT_ZOOM });
        zoomTouched = true;
      }
    }
    schedule();
  }
  function pointerEnd(e, cancelled = false) {
    const p = model.pointers.get(e.pointerId); if (!p) return;
    if (blockPortraitTouch(e)) return;
    eat(e);
    // The final pointerup can carry movement that never received a pointermove.
    model.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    const ended = model.end(e.pointerId, e.clientX, e.clientY, e.timeStamp, cancelled);
    const capture = captures.get(e.pointerId); captures.delete(e.pointerId);
    try { if (capture?.hasPointerCapture?.(e.pointerId)) capture.releasePointerCapture(e.pointerId); } catch {}
    if (p.role === 'stick') {
      // a flick can begin and end between two animation frames, before the instrument was ever drawn: draw it
      // once so the streak still shows
      const flick = ended?.flick;
      if (flick && onFlick?.(flick)) model.flickS = 0;
      if (flick && stickUI.root.hidden) { placeStick(p); stickUI.show(p, { heading: null }); }
      stickUI.release({ flick: !!flick, immediate: cancelled });
    }
    if (pinchZoom && !model.pinch) {
      pinchZoom = null;
      if (model.stick) placeStick(model.stick);
    }
    if (cancelled) reset(p.role);
    schedule();
  }
  // Registered before legacy input attaches: touch never also becomes a mouse fire/aim packet.
  listen(win, 'pointerdown', pointerDown, { capture:true, passive:false });
  listen(win, 'pointermove', pointerMove, { capture:true, passive:false });
  listen(win, 'pointerup', e => pointerEnd(e), { capture:true, passive:false });
  listen(win, 'pointercancel', e => pointerEnd(e, true), { capture:true, passive:false });
  listen(win, 'lostpointercapture', e => { if (model.pointers.has(e.pointerId)) pointerEnd(e, true); }, { capture:true });
  listen(win, 'blur', cancelAll); listen(win, 'pagehide', cancelAll);
  listen(doc, 'visibilitychange', () => { if (doc.hidden) cancelAll(); schedule(); });
  let viewportSize = size();
  let wasPortrait = portraitCovered();
  const resize = () => {
    const next = size();
    const rotated = Math.abs(next.w - viewportSize.w) > 48;
    viewportSize = next;
    applyConfig();
    const portrait = portraitCovered();
    if (rotated || (portrait && !wasPortrait)) cancelAll();
    else { if (!wheel.root.hidden && !pinned) closeWheel(); schedule(); }
    wasPortrait = portrait;
  };
  listen(win, 'resize', resize);
  if (win.visualViewport) listen(win.visualViewport, 'resize', resize);
  listen(win, 'keydown', e => { if (e.code === 'Escape' && !wheel.root.hidden) { closeWheel(); e.preventDefault(); } });
  const observer = new win.MutationObserver(schedule);
  observer.observe(doc.body, { attributes:true, attributeFilter:['class'], childList:true });
  cleanup.push(() => observer.disconnect());

  // ---- drawing -----------------------------------------------------------------------------------------
  /** The phone's aspect-aware default camera distance (design ruling 3), or NaN off-phone so
   *  non-phone decks fall back to DEFAULT_ZOOM for the pinch band. */
  function phoneDefaultZoom() {
    if (!isPhoneLayout(doc, win)) return NaN;
    return resolvePhoneDefaultZoom(
      Number.isFinite(state.settings?.video?.fov) ? state.settings.video.fov : 50,
      win.innerWidth / Math.max(1, win.innerHeight),
      Number.isFinite(state.camera?.tilt) ? state.camera.tilt : 60);
  }
  /**
   * The untouched camera adopts the phone's aspect-aware default while the pilot hasn't chosen a
   * distance (untouched schema default, a value this phone seeded — including the rotation re-fit —
   * or a rebuilt camera that re-clamped to the wheel ceiling). A pinch marks the session touched:
   * the chosen zoom then persists for the session, which is the ruling's own persistence clause.
   */
  function seedPhoneDefault() {
    const cam = state?.camera, d0 = phoneDefaultZoom();
    if (!cam || !(d0 > 0)) return;
    if (!zoomTouched
      && (cam.zoom === DEFAULT_ZOOM || cam.zoom === sessionDefaultZoom || cam.zoom === CAMERA_ZOOM_MAX)) {
      cam.zoom = d0;
    }
    sessionDefaultZoom = d0;
  }
  /** The title is where a phone player looks for help; no other screen gets the pill (Pause has its own Help verb). */
  function guideWanted() {
    const stack = state.ui?.screenStack;
    const top = Array.isArray(stack) ? stack[stack.length - 1] : null;
    return top === 'mainMenu';
  }
  let kicksShown = 0;
  function paintStatus(player) {
    const paint = (name, value, max) => {
      const el = q(`[data-read="${name}"]`);
      const ok = Number.isFinite(value) && Number.isFinite(max) && max > 0;
      const frac = ok ? clamp(value / max, 0, 1) : 0;
      el.style.transform = `scaleX(${frac.toFixed(3)})`;
      const meter = el.closest('.mf-row');
      meter.dataset.low = ok && frac < 0.28 ? '1' : '0';
      meter.setAttribute('aria-valuenow', ok ? String(Math.round(frac * 100)) : '0');
      meter.setAttribute('aria-valuetext', ok ? `${Math.round(frac * 100)}%` : 'unknown');
    };
    paint('hull', player?.hull, player?.hullMax);
    paint('shield', player?.shield, player?.shieldMax);
    paint('energy', player?.cap, player?.capMax);
    paint('boost', player?.boost?.energy, player?.boost?.max);
    const kicks = kicksInTank(hullIdFromEntity(player)) || 1;
    if (kicks !== kicksShown) q('.mf-row[data-k="boost"]').style.setProperty('--kicks', String(kicksShown = kicks));
    const speed = player?.vel ? Math.hypot(player.vel.x, player.vel.z) : NaN;
    const text = Number.isFinite(speed) ? String(Math.round(speed)) : '—';
    const out = q('[data-read="speed"]');
    if (out.textContent !== text) out.textContent = text;
  }
  function paintAim(frame) {
    let tether = null;
    for (const c of model.pointers.values()) if (c.role === 'tether') tether = c;
    // The aiming thumb is the model's own: a held Mine key steers the beam, else the gun does.
    const aimer = model.aimContact();
    const mining = aimer?.role === 'mine';
    const dx = aimer ? aimer.x - aimer.ox : 0, dy = aimer ? aimer.y - aimer.oy : 0;
    const aiming = !!aimer && Math.hypot(dx, dy) > 14;
    setIf(gunKey, 'aim', aiming && !mining ? '1' : '0');
    setIf(mineKey, 'aim', aiming && mining ? '1' : '0');
    if (aiming) {
      const deg = dialDeg(dx, dy);
      const ring = (mining ? mineKey : gunKey).querySelector('.mf-a-arc');
      if (ring !== aimRing || !(Math.abs(deg - aimDeg) < 1)) { aimRing = ring; aimDeg = deg; ring.setAttribute('d', arcD(60, 60, 55, deg - 26, deg + 26)); }
    }
    // The beam from the hull along the independent aim: where shots (or the mining beam) will go.
    const at = frame?.shipScreen;
    const showBeam = aiming && !!frame?.aim && !!at;
    // An <svg> has no `hidden` property (that is HTMLElement's): the attribute itself must move, or the
    // beam stays hidden for good.
    if (beamShown !== showBeam) {
      beamShown = showBeam;
      if (showBeam) beam.removeAttribute('hidden'); else beam.setAttribute('hidden', '');
    }
    setIf(beam, 'mode', mining ? 'mine' : 'gun');
    // With something on the Rope the only dashed line is where it will fly (data/powerPreview.js): this one goes solid.
    setIf(beam, 'rope', state.player?.tether?.active ? '1' : '0');
    if (showBeam) {
      const { w, h } = size(), len = Math.min(w, h) * 0.46;
      const x2 = at.x + frame.aim.x * len, y2 = at.y + frame.aim.y * len;
      for (const l of [beamBloom, beamCore]) { l.setAttribute('x1', at.x.toFixed(1)); l.setAttribute('y1', at.y.toFixed(1)); l.setAttribute('x2', x2.toFixed(1)); l.setAttribute('y2', y2.toFixed(1)); }
    }
    // tether reel ladder: visible while the thumb is on the key, its bead follows the slide
    const reeling = !!tether;
    if (reel.hidden === reeling) reel.hidden = !reeling;
    if (tether) reelBead.style.transform = `translateY(${clamp(tether.y - tether.oy, -64, 64).toFixed(1)}px)`;
  }
  function render(frame = null) {
    if (frame) lastFrame = frame;
    const f = lastFrame;
    const portrait = portraitCovered();
    const permitted = !portrait && canFly(state, doc) && !guide.open;
    const identity = `${state.mode}:${state.playerId}`;
    const player = state.entities?.get?.(state.playerId);
    if ((visible && !permitted) || (lastMode && identity !== lastMode) || (Number.isFinite(state.tick) && state.tick < lastTick)) cancelAll();
    lastMode = identity; lastTick = state.tick ?? lastTick; visible = permitted;
    flight.hidden = !visible; guideButton.hidden = portrait || visible || guide.open || !guideWanted();
    doc.documentElement.dataset.sfMobileFlight = visible ? '1' : '0';
    // The portrait gate is a FLIGHT gate: it covers the screen only when the player would otherwise
    // be flying (canFly, minus the portrait inversion itself). Menus, stations and screens stay
    // reachable upright — sideways is the only playable frame, not the only readable one.
    doc.documentElement.dataset.sfMobilePortraitGate = (portrait && canFly(state, doc)) ? '1' : '0';
    if (!visible) return;
    seedPhoneDefault();
    if (model.box) {
      const { a, b } = model.box;
      box.hidden = false;
      box.style.left = Math.min(a.x, b.x) + 'px';
      box.style.top = Math.min(a.y, b.y) + 'px';
      box.style.width = Math.abs(a.x - b.x) + 'px';
      box.style.height = Math.abs(a.y - b.y) + 'px';
    } else if (!box.hidden) box.hidden = true;
    const p = model.pinch ? null : model.stick;
    if (p) {
      stickUI.show(p, { brake: !!f?.flight?.brake, heading: f?.heading ?? null, labelSide: stickUI.root.dataset.side || 'below' });
      if (p.boost && !lastBoost) haptic();
      lastBoost = p.boost;
    } else { lastBoost = false; if (!stickUI.leaving) stickUI.hide(); }
    // the first-run ghost stands down for the stick, the wheel, and the tether reel (their
    // furniture shares the bottom-left lane); the model's live hold, not last frame's reel flag
    ghost.hidden = taught || !!p || !wheel.root.hidden || model.held('tether');
    setIf(gunKey, 'held', model.held('fire') ? '1' : '0');
    setIf(tetherKey, 'held', model.held('tether') ? '1' : '0');
    setIf(tetherKey, 'latched', state.player?.tether?.active ? '1' : '0');
    setIf(mineKey, 'held', model.held('mine') ? '1' : '0');
    setIf(reverseKey, 'held', model.held('reverse') ? '1' : '0');
    // Swarm's arcade set has no mining beam (the input merge refuses it there): no dead key.
    const canMine = !isSwarmControls(state);
    if (mineKey.hidden === canMine) mineKey.hidden = !canMine;
    const boosting = model.boostLatch === true;
    setIf(boostKey, 'on', boosting ? '1' : '0');
    if (boosting !== lastBoostLatch) { lastBoostLatch = boosting; boostKey.setAttribute('aria-pressed', boosting ? 'true' : 'false'); }
    paintAim(f);
    const armPad = !dockReady && nearestSwarmFloorPad(state);
    const showDock = dockReady || !!armPad;
    // Keep the key's footprint stable while the quote is seated around the touch controls.
    // The label owner exposes this marker only while the selected quote can be read.
    const selectDisabled = !!armPad && !doc.getElementById('sf-floorpads')
      ?.querySelector(`[data-floor-quote="${armPad.id}"]`);
    if (dockKey.disabled !== selectDisabled) dockKey.disabled = selectDisabled;
    const interactLabel = armPad ? 'Select' : 'Dock';
    if (dockLabel.textContent !== interactLabel) {
      dockLabel.textContent = interactLabel;
      dockKey.setAttribute('aria-label', armPad ? 'Select this floor offer' : 'Dock at the station');
    }
    if (dockKey.hidden === showDock) dockKey.hidden = !showDock;
    if (edge.hidden === showDock) edge.hidden = showDock;
    if (clock() >= messageUntil && !toast.hidden) toast.hidden = true;
    if (clock() >= captionUntil && !caption.hidden) caption.hidden = true;
    seatNotes();
    if (clock() - lastNumbers > STATUS_MS) { lastNumbers = clock(); paintStatus(player); }
  }
  applyConfig(); render();
  return { root, cssReady: cssVisibilityReady, render, applyConfig, cancelAll, showMessage, showCaption, teach, taught: taughtControls, openGuide,
    setDockReady(ready) { dockReady = !!ready; schedule(); },
    destroy() {
      destroyed = true; cancelAll(); delete doc.documentElement.dataset.sfMobileWheel; delete doc.documentElement.dataset.sfMobileLefty; delete doc.documentElement.dataset.sfPhone;
      if (captionTimer) clearTimer(captionTimer);
      doc.documentElement.style.removeProperty('--mf-cluster-w'); cleanup.forEach(fn => fn());
      if (raf) win.cancelAnimationFrame(raf); wheel.destroy(); root.remove(); guide.remove();
    } };
}
