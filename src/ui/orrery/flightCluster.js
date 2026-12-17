// The flight HUD and the settings preview share a single instrument.
// The ratchet owns progression and boost, ship condition owns the hull and shield,
// and the rail supplies the live action, binding and readiness of each power.
import { ensureStyle } from '../kit/style.js';
import { clearAttr, setAttr, setClass, setCssVar, setHidden, setStyle, setText } from '../kit/bind.js';
import { reducedMotion } from './motion.js';
import { createLineRatchet } from './lineRatchet.js';
import { nextFlightDecision, NEXT_DECISION_CLASS } from './nextDecision.js';
import { ringLegendText } from './ringLegend.js';
import { arsenalIcon } from './arsenalGlyphs.js';
import { createVisorReadouts } from './visorInstruments.js';
import { HEAT_AMBER_BAND as HEAT_HOT_FRAC } from '../weaponHeat.js';
import { SHIPS } from '../../data/ships.js';

// Lean presentation (track D): each cluster publishes whether any socket is live (cooldown,
// held, firing, running, armed to detonate) so the HUD can skip the slow ordnance read while the
// rail is settled. Keyed by the cluster's element; a dropped cluster drops its entry.
const clusterLiveness = new WeakMap();

/** True while any power socket on the cluster at `el` is animating or engaged. */
export function flightClusterLive(el) {
  const entry = el ? clusterLiveness.get(el) : null;
  return entry ? entry.live === true : false;
}

const STYLE_ID = 'sf-orrery-cluster-style';
const ICON_ROOT = new URL('../../../assets/ui/kit/icons/48/', import.meta.url).href;
const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));
// Hull identity defaults come from the ship catalog, matching how the HUD callers build them.
function defaultShipName(shipId) {
  const def = SHIP_BY_ID.get(shipId);
  return def && def.name ? def.name : 'Hull';
}
function defaultClassLine(shipId) {
  const def = SHIP_BY_ID.get(shipId);
  const role = def && def.role ? def.role : 'hull';
  const tier = def && Number.isFinite(def.tier) ? def.tier : 0;
  return `${role} · tier ${tier}`;
}

// On the ratchet the weight needs no second caption.
export function weightReadoutText(weight, visor = false) {
  const word = String(weight || '');
  return word && visor ? `Line · ${word}` : word;
}

const CSS = `
.orr-cluster { position:relative; pointer-events:none; transform-origin:0 100%; }
.orr-cluster__next { margin:0; padding:3px 8px; border-left:3px solid var(--dp-danger,#ff644c);
  font:700 var(--sf-hud-fs-label,14px)/1.2 var(--dp-face-label,system-ui); color:#ffad98;
  background:#210f10; width:fit-content; max-width:100%; box-sizing:border-box; }
.orr-cluster__next[hidden], .orr-cluster__payload[hidden] { display:none; }
.orr-cluster > .sf-heavy-stop { position:absolute; grid-row:2; z-index:3; left:calc(var(--visor-dial-size) / 2);
  top:calc(var(--visor-dial-size) / 2); transform:translate(-50%,-50%);
  padding:3px 8px; line-height:1.15; border:1px solid rgb(255 100 76 / .72); border-radius:9px; pointer-events:none;
  font-variation-settings:"wght" 650, "wdth" 72; letter-spacing:.01em;
  background:
    radial-gradient(circle at 6px 50%, rgb(255 138 112 / .75) 0 1.3px, transparent 1.8px),
    radial-gradient(circle at calc(100% - 6px) 50%, rgb(255 138 112 / .75) 0 1.3px, transparent 1.8px),
    linear-gradient(180deg, rgb(52 14 10 / .94), rgb(22 6 4 / .94));
  box-shadow:0 0 0 1px rgb(0 0 0 / .5), 0 0 10px rgb(255 80 60 / .32), 0 2px 8px rgb(0 0 0 / .45); }
.orr-cluster > .sf-heavy-stop[hidden] { display:none; }
.orr-cluster:has(> .sf-heavy-stop:not([hidden])) .orr-ratchet__read { visibility:hidden; }
.orr-visor__line .orr-label.is-naming-gun { color:var(--dp-hand-hot, #ffd98c); white-space:normal;
  min-width:0; overflow-wrap:anywhere; text-transform:none; letter-spacing:.02em; }
.orr-cluster__key { pointer-events:auto; }
.orr-cluster__keytag, .orr-cluster__count { pointer-events:none; }
.orr-cluster__icon { position:absolute; background:currentColor;
  -webkit-mask:var(--orr-icon) center / contain no-repeat; mask:var(--orr-icon) center / contain no-repeat; }
.orr-cluster__icon.has-arsenal { background:none; -webkit-mask:none; mask:none; }
.orr-cluster__icon.has-arsenal svg { display:block; width:100%; height:100%; overflow:visible; }
.orr-cluster__count { position:absolute; font-variant-numeric:tabular-nums; pointer-events:none; }
.orr-cluster__orbitpips { position:absolute; left:50%; top:0; transform:translate(-50%,-50%); display:flex; gap:3px; pointer-events:none; }
.orr-cluster__orbitpips i { display:block; width:5px; height:10px; border:1px solid #7df9ff;
  background:linear-gradient(to top,#7df9ff var(--pip-fill,100%),#122735 0); }
.orr-cluster__key[data-power="pull"] { --orr-power-col:var(--dp-pull,#7fe5ff); }
.orr-cluster__key[data-power="shove"] { --orr-power-col:var(--dp-shove,#ffd470); }
.orr-cluster__key[data-power="pin"] { --orr-power-col:var(--dp-pin,#b29eff); }
.orr-cluster__key[data-power="bomb"] { --orr-power-col:var(--dp-bomb,#ff7a6b); }
.orr-cluster__key[data-power="plow"] { --orr-power-col:var(--dp-rig,#5beba0); }
.orr-cluster__key[data-power="line"] { --orr-power-col:var(--dp-line,#8be9fd); }
.orr-cluster__key .orr-cluster__icon { color:var(--orr-power-col,#edf7ff); }
.orr-cluster__key.is-active .orr-cluster__icon, .orr-cluster__key.is-firing .orr-cluster__icon { color:#fff; }
@media (forced-colors: active) {
  .orr-cluster__key[aria-current="true"] { outline:2px solid SelectedItem; }
  .orr-cluster__key:focus-visible { outline:3px double Highlight; }
}
html.sf-reduce-motion .orr-cluster * { animation:none !important; }
`;

/**
 * A socket is a readout: it answers hover and focus, but a press on it is the pilot firing or mining.
 * The flight input listens for `mousedown` on the game canvas and the world-object gesture (RMB select /
 * mine) for `pointerdown`, so a press that lands on a socket would be swallowed — reading a tip must never
 * cost a shot. Re-dispatch the press on the canvas, unchanged and non-bubbling (the real one still
 * bubbles to whoever listens above the socket).
 */
export function passPressToFlight(e, doc = globalThis.document) {
  if (!e || e.__sfPassedToFlight === true) return false;
  const canvas = doc && typeof doc.getElementById === 'function' ? doc.getElementById('gl-canvas') : null;
  if (!canvas || typeof canvas.dispatchEvent !== 'function') return false;
  const type = e.type === 'pointerdown' ? 'pointerdown' : 'mousedown';
  const fields = ['clientX', 'clientY', 'screenX', 'screenY', 'button', 'buttons', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey'];
  if (type === 'pointerdown') fields.push('pointerId', 'pointerType', 'isPrimary', 'width', 'height', 'pressure');
  const Ctor = type === 'pointerdown' && typeof globalThis.PointerEvent === 'function' ? globalThis.PointerEvent
    : (typeof globalThis.MouseEvent === 'function' ? globalThis.MouseEvent : null);
  let forwarded;
  if (Ctor) {
    const init = { bubbles: false, cancelable: true, view: globalThis.window };
    for (const f of fields) if (e[f] !== undefined) init[f] = e[f];
    forwarded = new Ctor(type, init);
  } else if (typeof globalThis.Event === 'function') {
    forwarded = new globalThis.Event(type, { bubbles: false, cancelable: true });
    for (const f of fields) if (e[f] !== undefined) forwarded[f] = e[f];
  } else return false;
  forwarded.__sfPassedToFlight = true;
  canvas.dispatchEvent(forwarded);
  return true;
}

const el = (tag, cls, text) => {
  const node = globalThis.document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

// One Hand on the rail. The pilot's grip wins over an activation, then a
// running effect, then a ready socket. Background effects keep their own rings.
export function currentPowerSlot(slots, restSlot = '6') {
  let best = null;
  let rank = -1;
  for (const id in slots) {
    const st = slots[id];
    if (!st || st.hidden || id === '0' || id === '7' || id === '8') continue;
    const score = st.held ? 5 : st.firing ? 4 : st.detonate ? 3
      : st.running || st.active || st.state === 'armed' ? 2 : st.state === 'ready' ? 1 : 0;
    if (score > rank || (score === rank && id === restSlot)) {
      best = id;
      rank = score;
    }
  }
  return best;
}

/** Teeth on each power's escapement: a cooldown advances one tooth at a time. */
export const ESCAPEMENT_TEETH = 8;
/** The shaded share of the escapement still to run, rounded up to whole teeth (1 → all eight). */
export function escapementRemaining(progress) {
  const done = Math.max(0, Math.min(1, Number(progress) || 0));
  const teeth = Math.ceil((1 - done) * ESCAPEMENT_TEETH - 1e-6);
  return teeth > 0 ? teeth / ESCAPEMENT_TEETH : 0;
}
// The cable gauge narrows by this share at the limit; its peak falls this much per game second.
const STRAIN_NARROWING = .55;
const STRAIN_PEAK_FALL_PER_S = .9;

export function createFlightCluster({ shipId = 'ship_kestrel', name = null, classLine = null, groups = [],
  restSlot = '6', onActivateSocket = null, onOpenMore = null } = {}) {
  ensureStyle(globalThis.document, STYLE_ID, CSS);
  if (name == null) name = defaultShipName(shipId);
  if (classLine == null) classLine = defaultClassLine(shipId);
  const root = el('section', 'orr-cluster orr-cluster--visor');
  const liveness = { live: false };
  clusterLiveness.set(root, liveness);
  const ratchet = createLineRatchet({ visor: true });
  const heatLabel = el('span', 'orr-label', 'Heat');
  const heatVal = el('b', 'orr-value');
  const readouts = createVisorReadouts(ratchet.el, shipId, heatLabel, heatVal);
  const payload = el('div', 'orr-cluster__payload');
  const weightEl = el('span', 'orr-cluster__weight');
  // The cable gauge: a bed that narrows as the load climbs, a hatched peak that trails a falling
  // load, the load itself, a notch riding its leading edge and a fixed mark at the true limit.
  const strainTrack = el('span', 'orr-cluster__strain');
  const strainBed = el('i', 'orr-cluster__strain-bed');
  const strainPeak = el('i', 'orr-cluster__strain-peak');
  const strainFill = el('i', 'orr-cluster__pulse');
  const strainNotch = el('i', 'orr-cluster__strain-notch');
  const strainLimit = el('i', 'orr-cluster__strain-limit');
  strainTrack.append(strainBed, strainPeak, strainFill, strainNotch, strainLimit);
  strainTrack.setAttribute('aria-hidden', 'true');
  payload.append(weightEl, strainTrack);
  let strainPeakValue = 0;
  let strainShown = '';
  payload.hidden = true;
  readouts.el.appendChild(payload);

  const nextEl = el('p', NEXT_DECISION_CLASS);
  nextEl.setAttribute('data-why-reserve', '');
  nextEl.setAttribute('role', 'status');
  nextEl.setAttribute('aria-live', 'polite');
  nextEl.hidden = true;

  const keyLayer = el('div', 'orr-cluster__keys');
  keyLayer.setAttribute('role', 'group');
  keyLayer.setAttribute('aria-label', 'Ship powers');
  const moreBtn = el('button', 'orr-visor__more');
  moreBtn.type = 'button';
  moreBtn.setAttribute('aria-label', 'More actions, key Q');
  moreBtn.setAttribute('data-why', 'More actions — open the context wheel (Q)');
  moreBtn.setAttribute('data-why-brief', 'More · Q\nOpen the context wheel: countermeasures, bombs, cloak, cruise, travel burn, beacons and more');
  const moreKeyEl = el('b', null, 'Q');
  const moreLabel = el('span', null, 'More');
  moreBtn.append(moreKeyEl, moreLabel);
  moreBtn.addEventListener('click', (ev) => {
    if (typeof onOpenMore === 'function') onOpenMore();
    if (ev && ev.detail > 0) { try { moreBtn.blur(); } catch (_) {} }
  });
  const captionEl = el('div', 'orr-visor__caption');
  captionEl.setAttribute('role', 'status');
  captionEl.setAttribute('aria-live', 'polite');
  captionEl.hidden = true;
  const captionNameEl = el('b', 'orr-visor__caption-name');
  const captionTextEl = el('span', 'orr-visor__caption-text');
  captionEl.append(captionNameEl, captionTextEl);
  root.append(nextEl, captionEl, readouts.el, keyLayer);
  function setPowerCaption(cap) {
    const nameStr = cap && typeof cap === 'object' ? String(cap.name || '') : '';
    const textStr = typeof cap === 'string' ? cap : (cap && typeof cap === 'object' ? String(cap.text || '') : '');
    if (!textStr) {
      setHidden(captionEl, true);
      setText(captionNameEl, '');
      setText(captionTextEl, '');
      return;
    }
    setText(captionNameEl, nameStr);
    setHidden(captionNameEl, !nameStr);
    setText(captionTextEl, textStr);
    setHidden(captionEl, false);
  }

  const sockets = [];
  const createSocket = (slot) => {
    const { id, power, icon, name: label } = slot;
    const k = el('div', 'orr-cluster__key');
    k.setAttribute('data-slot', id);
    k.setAttribute('data-power', power);
    k.setAttribute('tabindex', '0');
    k.setAttribute('role', 'button');
    k.setAttribute('aria-pressed', 'false');
    k.addEventListener('pointerdown', (e) => passPressToFlight(e));
    k.addEventListener('mousedown', (e) => {
      passPressToFlight(e);
      // A readout must not take keyboard focus from flight: input drops flight keys while a focused element
      // sits inside #ui-root (isUiCommandTarget). Hover reveal and Tab focus are unaffected.
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
    });
    // no browser menu over a readout either: the right button is the mining beam
    k.addEventListener('contextmenu', (e) => { if (e && typeof e.preventDefault === 'function') e.preventDefault(); });

    const triggerActivation = () => onActivateSocket?.({ id, power, slot });
    k.addEventListener('click', () => { triggerActivation(); });
    k.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerActivation();
      }
    });

    const ring = el('span', 'orr-cluster__ring');
    const ic = el('span', 'orr-cluster__icon');
    ic.style.setProperty('--orr-icon', `url("${ICON_ROOT}icon-${icon}.svg")`);
    const cdWipe = el('span', 'orr-cluster__cdwipe');
    cdWipe.append(el('i'), el('i'));
    // The escapement's last tooth: seated once, at twelve, on the frame the power comes back.
    const seat = el('span', 'orr-cluster__seat');
    const shine = el('span', 'orr-cluster__shine');
    const cdNum = el('span', 'orr-cluster__cdnum');
    const tag = el('span', 'orr-label orr-cluster__keytag');
    const labelNode = el('span', 'orr-cluster__keyword', label);
    const keyNode = el('b');
    const count = el('span', 'orr-cluster__count');
    tag.append(labelNode, keyNode);
    k.append(ring, ic, cdWipe, seat, shine, cdNum, tag, count);
    const orbitPips = power === 'telekinesis' ? el('span', 'orr-cluster__orbitpips') : null;
    if (orbitPips) {
      orbitPips.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 6; i++) { const tick = el('i'); tick.style.display = 'none'; orbitPips.appendChild(tick); }
      k.appendChild(orbitPips);
    }
    return { el: k, count, orbitPips, orbitSig: '', label, iconEl: ic, cdWipe, cdNum, shine, seat, seatRun: null, shineRun: null,
      pressed: false, arsenalId: '', labelNode, keyNode, slot, power };
  };

  // The one readiness response: the escapement seats its last tooth at twelve and stops. Under
  // reduced flash the shine sweep (the bright peak) is dropped and the tooth still seats; under
  // reduced motion the socket simply is ready. Never repeats while the power sits ready.
  const readyBeat = (sk, motionReduced, flashReduced) => {
    if (motionReduced || reducedMotion() || !sk.seat || typeof sk.seat.animate !== 'function') return;
    try {
      sk.seatRun?.cancel();
      sk.seatRun = sk.seat.animate([
        { transform: `rotate(${-360 / ESCAPEMENT_TEETH}deg)`, opacity: 1 },
        { transform: 'rotate(0deg)', opacity: 1, offset: .55 },
        { transform: 'rotate(0deg)', opacity: 0 },
      ], { duration: 260, easing: 'cubic-bezier(.3, 1.4, .5, 1)' });
      if (!flashReduced && sk.shine && typeof sk.shine.animate === 'function') {
        sk.shineRun?.cancel();
        sk.shineRun = sk.shine.animate([{ transform: 'translateX(-110%)', opacity: 1 }, { transform: 'translateX(110%)', opacity: 1 }],
          { duration: 300, easing: 'ease-out', pseudoElement: '::before' });
      }
    } catch (_) { /* a host without pseudo-element animation keeps the plain state change */ }
  };

  // ---- the press, shown on the glass -----------------------------------------------------------
  // The audience should see which key the pilot hit. The cluster listens to the same key and mouse
  // events the game does (passively: it never prevents or consumes one) and holds `is-pressed` on
  // the socket whose printed cap names that input, for as long as it is held. No timer plays it.
  const MOUSE_CAPS = ['LMB', 'MMB', 'RMB'];
  const capTokens = (text) => String(text || '').toUpperCase().split('/').map((t) => t.trim()).filter(Boolean);
  const inputToken = (e) => {
    if (!e) return '';
    if (e.type === 'mousedown' || e.type === 'mouseup') return MOUSE_CAPS[e.button] || '';
    const key = typeof e.key === 'string' ? e.key : '';
    return key === ' ' ? 'SPACE' : key.toUpperCase();
  };
  // is-pressed has exactly one writer pair (here); paintSocket writes the state classes
  // through the binder and never touches this one, so the binder cache stays the sole record.
  const setPressed = (token, down) => {
    if (!token) return;
    for (const sk of sockets) {
      if (sk.pressed === down || !sk.keyNode) continue;
      if (!capTokens(sk.keyNode.textContent).includes(token)) continue;
      sk.pressed = down;
      setClass(sk.el, 'is-pressed', down);
    }
    if (moreBtn && moreKeyEl && capTokens(moreKeyEl.textContent).includes(token)) setClass(moreBtn, 'is-pressed', down);
  };
  const onPressDown = (e) => { if (!e.repeat) setPressed(inputToken(e), true); };
  const onPressUp = (e) => setPressed(inputToken(e), false);
  const onPressLost = () => {
    for (const sk of sockets) if (sk.pressed) { sk.pressed = false; setClass(sk.el, 'is-pressed', false); }
    if (moreBtn) setClass(moreBtn, 'is-pressed', false);
  };
  const pressHost = typeof globalThis.addEventListener === 'function' ? globalThis : null;
  if (pressHost) {
    const quiet = { passive: true, capture: true };
    pressHost.addEventListener('keydown', onPressDown, quiet);
    pressHost.addEventListener('keyup', onPressUp, quiet);
    pressHost.addEventListener('mousedown', onPressDown, quiet);
    pressHost.addEventListener('mouseup', onPressUp, quiet);
    pressHost.addEventListener('blur', onPressLost, quiet);
  }

  let rigMirror = false;
  let lastOrdnance = null;
  let lastCaption;
  const rail = groups.flatMap(group => group.slots).filter(slot => !['0', '7', '8'].includes(String(slot.id)));
  const keyText = key => key === '—' ? '' : String(key || '').replace(/^Tap\s+/i, '');

  function paintOrdnance(slots, motionReduced, flashReduced) {
    const current = currentPowerSlot(slots, String(restSlot));
    let live = false;
    let plow = false;
    let index = 0;
    for (const slot of rail) {
      const id = String(slot.id);
      const st = slots[id];
      let sk = sockets[index];
      if (!st || st.hidden) {
        if (sk?.slot === slot) sockets.splice(index, 1)[0].el.remove();
        continue;
      }
      if (sk?.slot !== slot) {
        // Only an inventory change moves a button. Rebinding keeps focus and progress.
        const before = sk?.el || moreBtn;
        sk = createSocket(slot);
        if (before.parentNode) keyLayer.insertBefore(sk.el, before);
        else keyLayer.appendChild(sk.el);
        sockets.splice(index, 0, sk);
      }
      index++;
      const key = keyText(st.key ?? slot.key);
      setText(sk.keyNode, key);
      setClass(sk.el, 'has-short-key', key.length <= 1);
      setClass(sk.el, 'is-current', id === current);
      if (id === current) setAttr(sk.el, 'aria-current', 'true');
      else clearAttr(sk.el, 'aria-current');
      const state = st.state || 'ready';
      const active = st.active === true;
      const running = st.running === true;
      const detonate = st.detonate === true;
      const firing = st.firing === true;
      const held = st.held === true;
      const arsenalId = st.arsenalId || '';
      if (sk.arsenalId !== arsenalId) {
        sk.arsenalId = arsenalId;
        const markup = arsenalIcon(arsenalId, 24, '', true);
        sk.iconEl.innerHTML = markup;
        const authored = markup.length > 0;
        setClass(sk.iconEl, 'has-arsenal', authored);
        setAttr(sk.iconEl, 'data-glyph-source', authored ? 'authored' : 'family');
      }
      if (sk.state === 'cooldown' && state === 'ready') readyBeat(sk, motionReduced, flashReduced);
      if (sk.state && sk.state !== state) setClass(sk.el, `is-${sk.state}`, false);
      sk.state = state;
      setClass(sk.el, `is-${state}`, true);
      setClass(sk.el, 'is-live', st.live === true);
      setClass(sk.el, 'is-active', active);
      setClass(sk.el, 'is-running', running);
      setClass(sk.el, 'is-detonate', detonate);
      setClass(sk.el, 'is-held', held);
      setClass(sk.el, 'is-firing', firing);
      // A refused press (immune target, nothing to take, busy) opens the socket's notch; the
      // caption above the rail already says why.
      setClass(sk.el, 'is-refused', st.refused === true);
      const engaged = state === 'armed' || active || running || detonate || firing || held;
      setAttr(sk.el, 'aria-pressed', engaged ? 'true' : 'false');
      if (engaged || state === 'cooldown' || st.live || st.orbitPlates?.length) live = true;
      if (id === '5') plow = running;
      // The escapement advances a whole tooth at a time from the real cooldown fraction, so the
      // sweep writes once per tooth instead of once per read.
      const rem = state === 'cooldown' ? escapementRemaining(st.cooldown) : 0;
      setCssVar(sk.cdWipe, '--cd-rem', rem.toFixed(3));
      const seconds = state === 'cooldown' && st.cooldownSec > 0 ? `${Math.ceil(st.cooldownSec)}s` : '';
      setText(sk.cdNum, seconds);
      const plowLoaded = Number.isFinite(st.plowCount) && st.plowCount > 0;
      const countText = plowLoaded ? String(st.plowCount) : (Number.isFinite(st.count) ? `×${st.count}` : '');
      setText(sk.count, countText);
      setClass(sk.count, 'is-plow-count', plowLoaded);
      // D7 orbit pips: repaint only when the held set or a hull fraction actually moves.
      if (sk.orbitPips) {
        const fr = Array.isArray(st.orbitPlates) ? st.orbitPlates : [];
        const sig = fr.map((v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 20)).join(',');
        if (sig !== sk.orbitSig) {
          sk.orbitSig = sig;
          const kids = sk.orbitPips.children;
          for (let i = 0; i < kids.length; i++) {
            const f = fr[i];
            setStyle(kids[i], 'display', f == null ? 'none' : '');
            if (f != null) setCssVar(kids[i], '--pip-fill', `${Math.round(Math.max(0, Math.min(1, Number(f) || 0)) * 100)}%`);
          }
        }
      }
      const label = st.label || slot.name;
      setText(sk.labelNode, label.split(' · ')[0].replace(/\s+×\d+.*$|\s+(?:ON|OFF)$/i, ''));
      const tip = st.tip || '';
      if (tip) setAttr(sk.el, 'data-why', tip);
      else clearAttr(sk.el, 'data-why');
      if (st.briefTip) setAttr(sk.el, 'data-why-brief', st.briefTip);
      else clearAttr(sk.el, 'data-why-brief');
      const status = held ? 'Held. ' : detonate ? 'Armed to detonate. ' : firing ? 'Activating. '
        : engaged ? 'Active. ' : seconds ? `Cooling, ${seconds}. ` : state === 'ready' ? 'Ready. ' : '';
      setAttr(sk.el, 'aria-label', status + (tip ? tip.replace(/\n/g, '. ') : `${label} ${key}`));
    }
    if (!moreBtn.parentNode) keyLayer.appendChild(moreBtn);
    if (plow !== rigMirror) {
      rigMirror = plow;
      if (plow) setAttr(document.body, 'data-sf-rig-active', '1');
      else clearAttr(document.body, 'data-sf-rig-active');
    }
    liveness.live = live;
    lastOrdnance = slots;
  }

  function update(d, entity, dt, motionReduced, flashReduced) {
    readouts.updateCondition(entity, dt, motionReduced, flashReduced);
    if (!d) return;
    const heatF = Math.max(0, Math.min(1, Number(d.heat) || 0));
    const heatLocked = d.heatLocked === true || d.heatOverheated === true;
    // The cooldown belongs to the longest lock in the whole battery.
    // Name a warm gun only while it can fire.
    const heatGun = heatLocked || heatF < HEAT_HOT_FRAC
      ? ''
      : (typeof d.heatWeaponName === 'string' ? d.heatWeaponName.trim() : '');
    const lockLabel = d.heatPartialLock ? 'Gun venting' : 'Overheated';
    setText(heatLabel, heatLocked ? lockLabel : heatGun || 'Heat');
    setClass(heatLabel, 'is-naming-gun', heatLocked || !!heatGun);
    // No percentage: the bar is the amount. The value slot carries only what the bar cannot say —
    // the lock's countdown and the one word AUTO while the combat stick owns fire.
    const heatLockWord = heatLocked && Number(d.heatLockRemainingS) > 0
      ? `${Math.max(0.1, Number(d.heatLockRemainingS)).toFixed(1)}s` : '';
    setText(heatVal, [heatLockWord, d.autoFire === true ? 'AUTO' : ''].filter(Boolean).join(' '));
    const quiet = motionReduced || flashReduced;
    readouts.setHeat(heatF, heatLocked, quiet);
    ratchet.update({ line: d.line, boost: d.boost, boosting: d.boosting === true, drive: d.driveActive === true });
    if (d.ordnance && d.ordnance !== lastOrdnance) paintOrdnance(d.ordnance, motionReduced, flashReduced);
    if (moreKeyEl && typeof d.moreKey === 'string' && d.moreKey) {
      setText(moreKeyEl, d.moreKey);
      setAttr(moreBtn, 'aria-label', `More actions, key ${d.moreKey}`);
      setAttr(moreBtn, 'data-why', `More actions — open the context wheel (${d.moreKey})`);
      setAttr(moreBtn, 'data-why-brief', `More · ${d.moreKey}\nOpen the context wheel: countermeasures, bombs, cloak, cruise, travel burn, beacons and more`);
    }
    if (lastCaption !== d.powerCaption) {
      lastCaption = d.powerCaption;
      setPowerCaption(lastCaption);
    }

    const tethered = !!d.tether && d.tether.state !== 'Idle';
    const load = tethered ? Math.max(0, Math.min(1, Number(d.tether.strain) || 0)) : 0;
    const strained = load >= .85;
    setHidden(payload, !tethered);
    setClass(payload, 'is-strained', strained);
    setClass(root, 'is-strained', strained);
    if (tethered) {
      const weight = d.quietTelemetry ? '' : d.tether.weight;
      setText(weightEl, strained ? 'Strain' : weightReadoutText(weight));
      // The peak holds a falling load for a moment on the game clock (dt is zero while paused) and
      // snaps under reduced motion. The load, its notch and the narrowing commit on this frame.
      const step = Number.isFinite(dt) && dt > 0 && dt <= .25 ? dt : 0;
      strainPeakValue = motionReduced || load >= strainPeakValue || dt > .25
        ? load : Math.max(load, strainPeakValue - step * STRAIN_PEAK_FALL_PER_S);
      const q = (n) => Math.round(n * 100) / 100;
      const sig = `${q(load)}|${q(strainPeakValue)}`;
      if (sig !== strainShown) {
        strainShown = sig;
        const narrow = (1 - STRAIN_NARROWING * load).toFixed(2);
        setStyle(strainBed, 'transform', `scaleY(${narrow})`);
        setStyle(strainPeak, 'transform', `translateX(${((q(strainPeakValue) - 1) * 100).toFixed(0)}%) scaleY(${narrow})`);
        setStyle(strainFill, 'transform', `scaleX(${load.toFixed(2)}) scaleY(${narrow})`);
        setStyle(strainNotch, 'transform', `translateX(${((q(load) - 1) * 100).toFixed(0)}%)`);
      }
    } else if (strainShown) {
      strainShown = '';
      strainPeakValue = 0;
    }
    const decision = nextFlightDecision(d, { swarm: d.swarm === true });
    setText(nextEl, decision);
    setHidden(nextEl, decision === '');
  }

  function arrive() {
    ratchet.arrive();
  }

  function strike(side, options) {
    return readouts.strike(side, options);
  }

  // Keep the ship identity accessible without a second status dial.
  function setRingLegend(next = {}) {
    const text = ringLegendText({
      defName: next.defName != null ? next.defName : name,
      classLine: next.classLine != null ? next.classLine : classLine,
      customName: next.customName,
    });
    setAttr(root, 'aria-label', `Ship status · ${text}`);
    return text;
  }
  setRingLegend();
  return {
    el: root,
    update,
    arrive,
    strike,
    setRingLegend,
    setPowerCaption,
    dispose() {
      if (rigMirror) clearAttr(document.body, 'data-sf-rig-active');
      ratchet.dispose();
      if (pressHost) {
        const quiet = { capture: true };
        pressHost.removeEventListener('keydown', onPressDown, quiet);
        pressHost.removeEventListener('keyup', onPressUp, quiet);
        pressHost.removeEventListener('mousedown', onPressDown, quiet);
        pressHost.removeEventListener('mouseup', onPressUp, quiet);
        pressHost.removeEventListener('blur', onPressLost, quiet);
      }
    },
  };
}
