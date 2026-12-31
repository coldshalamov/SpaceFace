// The flight HUD and the settings preview share a single instrument.
// The ratchet owns progression and boost, ship condition owns the hull and shield,
// and the rail supplies the live action, binding and readiness of each power.
import { ensureStyle } from '../kit/style.js';
import { clearAttr, setAttr, setClass, setCssVar, setHidden, setStyle, setText } from '../kit/bind.js';
import { reducedMotion } from './motion.js';
import { createLineRatchet } from './lineRatchet.js';
import { createHudLeanSlice } from '../hudLeanInputs.js';
import { nextFlightDecision, NEXT_DECISION_CLASS } from './nextDecision.js';
import { ringLegendText } from './ringLegend.js';
import { arsenalIcon } from './arsenalGlyphs.js';
import { createVisorReadouts } from './visorInstruments.js';
import { ADVENTURE_SALVO_SECONDS } from '../../combat/adventureSalvo.js';
import { SHIP_BY_ID } from '../../data/ships.js';
import { formatBindingCode } from '../../data/inputBindingLabels.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

// Lean presentation (track D): each cluster publishes whether any socket is live (cooldown,
// held, firing, running, armed to detonate) so the HUD can skip the slow ordnance read while the
// rail is settled. Keyed by the cluster's element; a dropped cluster drops its entry.
const clusterLiveness = new WeakMap();

/** True while any power socket on the cluster at `el` is animating or engaged. */
export function flightClusterLive(el) {
  const entry = el ? clusterLiveness.get(el) : null;
  return entry ? entry.live === true : false;
}

// Adventure's borrowed ranks, under the vitals: one upright bolt each, draining on its own clock, then
// how many there are and when the next one goes. Pierce bolts are struck through a plate. Each reading
// exists only while its loan runs.
const salvoReads = new WeakMap(); // cluster -> { strip, shot, pierce }

// Ignore an old world's clock. A fresh 90 must never round up to 91.
function loanSeconds(left) {
  return left > 0 && left <= ADVENTURE_SALVO_SECONDS + 1e-6 ? Math.max(1, Math.ceil(left - 1e-6)) : 0;
}

function activeLoan(ends, now) {
  for (let i = 0; i < (ends?.length ?? 0); i++) {
    if (loanSeconds(ends[i] - now)) return true;
  }
  return false;
}

/** Both lists hold the simulation time each extra rank lapses, soonest first. */
export function paintFlightClusterSalvo(el, shotEnds, simTime, pierceEnds = null) {
  if (!el) return;
  let reads = salvoReads.get(el);
  if (!activeLoan(shotEnds, simTime) && !activeLoan(pierceEnds, simTime)) {
    if (reads) { reads.strip.remove(); salvoReads.delete(el); }
    return;
  }
  if (!reads) {
    const host = el.querySelector('.orr-visor__readouts');
    if (!host) return;
    reads = { strip: salvoPart('div', 'orr-cluster__loans'), shot: null, pierce: null };
    host.appendChild(reads.strip);
    salvoReads.set(el, reads);
  }
  const shots = reads.shot, pierces = reads.pierce;
  paintLoan(reads, 'shot', shotEnds, simTime);
  paintLoan(reads, 'pierce', pierceEnds, simTime);
  if (shots === reads.shot && pierces === reads.pierce) return;
  setClass(reads.strip, 'is-pair', !!reads.shot && !!reads.pierce);
}

const salvoPart = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });

function createLoan(reads, kind) {
  const pierce = kind === 'pierce';
  const read = { node: salvoPart('div', `orr-cluster__salvo${pierce ? ' is-pierce' : ''}`),
    bolts: salvoPart('span', 'orr-cluster__salvo-bolts'), seconds: [],
    count: salvoPart('b', 'orr-cluster__salvo-count'), time: salvoPart('span', 'orr-cluster__salvo-time') };
  setAttr(read.bolts, 'aria-hidden', 'true');
  read.node.append(read.bolts, read.count, read.time);
  reads.strip.insertBefore(read.node, pierce ? null : reads.strip.firstChild);
  return read;
}

// Compare the displayed seconds before touching the DOM. Ranks can expire
// independently, including one behind the first bolt with the same total count.
function paintLoan(reads, kind, ends, simTime) {
  let read = reads[kind];
  let count = 0, changed = false;
  for (let i = 0; i < (ends?.length ?? 0); i++) {
    const seconds = loanSeconds(ends[i] - simTime);
    if (!seconds) continue;
    if (!read) reads[kind] = read = createLoan(reads, kind);
    if (read.seconds[count] !== seconds) {
      read.seconds[count] = seconds;
      changed = true;
    }
    count++;
  }
  if (!count) {
    if (read) { read.node.remove(); reads[kind] = null; }
    return;
  }
  const { bolts, seconds } = read;
  if (!changed && seconds.length === count) return;
  seconds.length = count;
  while (bolts.children.length > count) bolts.children[0].remove();
  while (bolts.children.length < count) bolts.appendChild(document.createElement('i'));
  for (let i = 0; i < count; i++) {
    setCssVar(bolts.children[i], '--left', `${Math.round(seconds[i] / ADVENTURE_SALVO_SECONDS * 100)}%`);
  }
  setText(read.count, `+${count} ${kind === 'pierce' ? 'Pierce' : count > 1 ? 'Shots' : 'Shot'}`);
  setText(read.time, `${seconds[0]}s`);
  setClass(read.node, 'is-ending', seconds[0] <= 10);
}

const COOLDOWN_TEETH = 12; // drawn by the twelve-part ring mask in visorInstruments.js
const STYLE_ID = 'sf-orrery-cluster-style';
const ICON_ROOT = runtimeAssetUrl('assets/ui/kit/icons/48/', import.meta.url);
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

const paintSpits = new WeakMap();

// One cut path, including five detached drops. Both the touch button and
// desktop socket sample the same two edges on the simulation clock.
export function paintToolArrival(button, slot, now, motionReduced, flashReduced) {
  const at = slot?.arrivedAt;
  const arriving = at != null && now >= at && now < at + .2;
  const paint = arriving && !motionReduced;
  const contact = arriving && now < at + .05;
  const spit = paintSpits.get(button);
  if (!arriving && !spit && !button.classList.contains('is-arriving')) return;
  setClass(button, 'is-arriving', arriving);
  setClass(button, 'is-striking', contact && !motionReduced);
  setClass(button, 'is-inked', contact && !flashReduced);
  if (paint && !spit) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'orr-tool-spit');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 60 60');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M8 26L2 18 17 20 14 7 23 13 34 9 40 15 54 10 49 25 59 31 47 35 52 46 37 44 29 56 23 45 6 50 13 36 4 34Z M6 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M38 4a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M54 21a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M43 53a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M12 56a2 2 0 1 0 4 0a2 2 0 1 0-4 0');
    svg.appendChild(path);
    button.appendChild(svg);
    paintSpits.set(button, svg);
  } else if (!paint && spit) {
    spit.remove();
    paintSpits.delete(button);
  }
}

const CSS = `
:is(.orr-cluster__key, #sf-touch-overlay .mf-power).is-arriving {
  isolation:isolate; overflow:visible !important; transition:none !important; }
:is(.orr-cluster__key, #sf-touch-overlay .mf-power).is-striking { scale:1.25; }
:is(.orr-cluster__key, #sf-touch-overlay .mf-power).is-inked {
  background:#f7b83d !important; color:#090a0b !important; box-shadow:none !important; }
:is(.orr-cluster__key, #sf-touch-overlay .mf-power).is-inked :is(.orr-cluster__icon, .orr-cluster__icon *, svg:not(.orr-tool-spit)) {
  color:#090a0b !important; opacity:1 !important; filter:none !important; transition:none !important; }
:is(.orr-cluster__key, #sf-touch-overlay .mf-power).is-arriving > svg.orr-tool-spit {
  position:absolute; top:50%; left:50%; translate:-50% -50%; z-index:-1; pointer-events:none;
  width:60px !important; height:60px !important; opacity:.85; fill:#f7b83d !important;
  stroke:none !important; filter:none !important; }
.is-striking > .orr-tool-spit { scale:.8; }

.orr-cluster { position:relative; pointer-events:none; transform-origin:0 100%; }
.orr-cluster__next { margin:0; padding:3px 8px; border-left:3px solid var(--dp-danger,#ff644c);
  font:700 var(--sf-hud-fs-label,14px)/1.2 var(--dp-face-label,system-ui); color:#ffad98;
  background:#210f10; width:fit-content; max-width:100%; box-sizing:border-box; }
.orr-cluster__next[hidden], .orr-cluster__payload[hidden] { display:none; }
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
/* Laid over the free strip below the bars, so the plate keeps its size while a loan comes and goes. */
.orr-cluster__loans { position:absolute; bottom:0; left:calc(var(--visor-dial-size,105px) + var(--gap,6px) + 4px);
  display:flex; gap:8px; white-space:nowrap; pointer-events:none;
  font:600 var(--visor-type,14px)/1.15 var(--visor-font,system-ui); font-variant-numeric:tabular-nums;
  color:var(--flight-paper,#ecf3f3); }
.orr-cluster__salvo { --loan-ink:var(--visor-ice,#a9edf4); display:flex; align-items:center; gap:6px; }
.orr-cluster__loans.is-pair .orr-cluster__salvo { gap:3px; }
/* Preserve both names on the compact flight plate. On still narrower plates, keep both clocks. */
@container visor (max-width:21em) { .orr-cluster__loans.is-pair .orr-cluster__salvo-count { display:none; } }
.orr-cluster__salvo-bolts { display:flex; gap:3px; }
.orr-cluster__salvo-bolts i { display:block; width:4px; height:13px; transform:skewX(-22deg); box-shadow:0 0 0 1px #03080c;
  background:linear-gradient(to top,var(--loan-ink) var(--left,100%),#293b43 0); }
/* One mint round passes through the whole row. The separate diagonal fills keep their own clocks. */
.orr-cluster__salvo.is-pierce { --loan-ink:#78ffd1; }
.orr-cluster__salvo.is-pierce .orr-cluster__salvo-bolts { position:relative; padding-inline:2px 5px; }
.orr-cluster__salvo.is-pierce .orr-cluster__salvo-bolts::before,
.orr-cluster__salvo.is-pierce .orr-cluster__salvo-bolts::after { content:""; position:absolute; z-index:1; }
.orr-cluster__salvo.is-pierce .orr-cluster__salvo-bolts::before { left:0; right:2px; top:5px; height:2px;
  background:var(--loan-ink); box-shadow:0 0 0 1px #03080c; }
.orr-cluster__salvo.is-pierce .orr-cluster__salvo-bolts::after { right:0; top:2px;
  border:4px solid transparent; border-right:0; border-left-color:var(--loan-ink); }
.orr-cluster__salvo-count { font-weight:700; color:var(--loan-ink); }
.orr-cluster__salvo.is-ending .orr-cluster__salvo-time { color:var(--flight-gold,#ffcf75); font-weight:700; }
@media (forced-colors: active) {
  .orr-cluster__salvo-bolts i { forced-color-adjust:none; background:linear-gradient(to top,CanvasText var(--left,100%),Canvas 0);
    box-shadow:0 0 0 1px CanvasText; }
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

export function createFlightCluster({ shipId = 'ship_kestrel', name = null, classLine = null, groups = [],
  restSlot = '6', onActivateSocket = null, onOpenMore = null } = {}) {
  ensureStyle(globalThis.document, STYLE_ID, CSS);
  if (name == null) name = defaultShipName(shipId);
  if (classLine == null) classLine = defaultClassLine(shipId);
  const root = el('section', 'orr-cluster orr-cluster--visor');
  const liveness = { live: false };
  clusterLiveness.set(root, liveness);
  const ratchet = createLineRatchet({ visor: true });
  const readouts = createVisorReadouts(ratchet.el, shipId);
  const payload = el('div', 'orr-cluster__payload');
  const weightEl = el('span', 'orr-cluster__weight');
  const strainTrack = el('span', 'orr-cluster__strain');
  const strainFill = el('i', 'orr-cluster__pulse');
  const strainNotch = el('i', 'orr-cluster__notch');
  strainTrack.append(strainFill, strainNotch);
  payload.append(weightEl, strainTrack);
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
  const moreLabel = el('span');
  moreLabel.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M6 4Q12 0 18 4L14 9H10Z"/><path opacity=".68" d="M4 5L8 10L7 14L2 16Q0 10 4 5ZM20 5L16 10L17 14L22 16Q24 10 20 5ZM3 18L8 16L11 18V22Q6 22 3 18ZM21 18L16 16L13 18V22Q18 22 21 18Z"/><circle cx="12" cy="13" r="2.5"/></svg>';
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
    // Told to the HUD root: a #hud:has(...) rule would restyle the whole HUD at every pop-up in it.
    if (captionEl.hidden !== !textStr) root.closest?.('#hud')?.toggleAttribute?.('data-power-caption', !!textStr);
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
  function clearWait(sk) {
    if (sk.waitTimer == null) return;
    clearTimeout(sk.waitTimer);
    sk.waitTimer = null;
    setClass(sk.el, 'show-wait', false);
  }
  function revealWait(sk) {
    if (sk.state !== 'cooldown') return;
    clearWait(sk);
    setClass(sk.el, 'show-wait', true);
    sk.waitTimer = setTimeout(() => clearWait(sk), 800);
  }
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

    const ic = el('span', 'orr-cluster__icon');
    // Feedback acknowledges the press. Only the sim's reply can light the firing ring.
    k.addEventListener('click', () => {
      revealWait(socket);
      onActivateSocket?.({ id, power, slot });
      if (!reducedMotion()) {
        ic.animate?.([{ transform: 'scale(.88)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
      }
    });
    k.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        k.click();
      }
    });

    const ring = el('span', 'orr-cluster__ring');
    if (power === 'telekinesis') {
      setClass(ic, 'has-arsenal', true);
      ic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M1 15L3 8L4 14L10 19V22ZM23 15L21 8L20 14L14 19V22Z"/><path class="arsenal-core" d="M12 1L18 4L12 7L6 4ZM6 6L11 9V15L6 12ZM18 6L13 9V15L18 12Z"/></svg>';
    } else ic.style.setProperty('--orr-icon', `url("${ICON_ROOT}icon-${icon}.svg")`);
    const cdWipe = el('span', 'orr-cluster__cdwipe');
    cdWipe.append(el('i'), el('i'));
    const shine = el('span', 'orr-cluster__shine');
    const cdNum = el('span', 'orr-cluster__cdnum');
    const tag = el('span', 'orr-label orr-cluster__keytag');
    const labelNode = el('span', 'orr-cluster__keyword', label);
    const keyNode = el('b');
    const count = el('span', 'orr-cluster__count');
    tag.append(labelNode, keyNode);
    k.append(ring, ic, cdWipe, shine, cdNum, tag, count);
    const orbitPips = power === 'telekinesis' ? el('span', 'orr-cluster__orbitpips') : null;
    if (orbitPips) {
      orbitPips.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 6; i++) { const tick = el('i'); tick.style.display = 'none'; orbitPips.appendChild(tick); }
      k.appendChild(orbitPips);
    }
    const socket = { el: k, count, orbitPips, orbitSig: '', label, iconEl: ic, cdWipe, cdNum, shine,
      pressed: false, arsenalId: '', labelNode, keyNode, slot, power, seating: [], rebased: false, ranDry: false };
    return socket;
  };

  // A completed cooldown, or stock back in a dry power, drops the twelfth tooth home, once. Reduced
  // flash keeps the tooth and loses the bright sweep over it; spending the power again takes both
  // away at once.
  const clearSeating = (sk) => {
    for (const animation of sk.seating) animation?.cancel?.();
    sk.seating.length = 0;
  };
  const seatLastTooth = (sk, flashReduced) => {
    if (typeof sk.shine.animate !== 'function') return;
    clearSeating(sk);
    try {
      sk.seating.push(sk.shine.animate([
        { transform: 'rotate(-17deg) translateY(-6px)', opacity: 1 },
        { transform: 'rotate(-17deg)', opacity: 1, offset: .35 },
        { transform: 'rotate(-17deg)', opacity: 0 },
      ], { duration: 300, easing: 'ease-out', pseudoElement: '::after' }));
      if (!flashReduced) {
        sk.seating.push(sk.shine.animate([{ transform: 'translateX(-110%)', opacity: 1 }, { transform: 'translateX(110%)', opacity: 1 }],
          { duration: 300, easing: 'ease-out', pseudoElement: '::before' }));
      }
    } catch (_) { /* a host without pseudo-element animation keeps the plain state change */ }
  };
  // A restored save or a long gap off the glass is a new starting point, not a transition: the next
  // reading is taken as found and nothing celebrates it.
  function rebase() {
    for (const sk of sockets) { clearSeating(sk); sk.rebased = true; sk.ranDry = false; }
  }

  // ---- the press, shown on the glass -----------------------------------------------------------
  // The audience should see which key the pilot hit. The cluster listens to the same key and mouse
  // events the game does (passively: it never prevents or consumes one) and holds `is-pressed` on
  // the socket whose printed cap names that input, for as long as it is held. No timer plays it.
  const MOUSE_CAPS = ['LMB', 'MMB', 'RMB'];
  const capTokens = (text) => String(text || '').toUpperCase().split('/').map((t) => t.trim()).filter(Boolean);
  const inputToken = (e) => {
    if (!e) return '';
    if (e.type === 'mousedown' || e.type === 'mouseup') return MOUSE_CAPS[e.button] || '';
    // The caps print the physical key's own legend, so Shift held for boost never renames the press.
    const legend = formatBindingCode(e.code);
    const key = legend.length === 1 || !e.key ? legend : e.key;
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
      if (down) revealWait(sk);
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
  // The worker mirror mutates these records in place. Compare the readings
  // rather than the record identity, including the first real progression bag.
  const ratchetChanged = createHudLeanSlice((out, d) => {
    out[0] = !!d.line;
    out[1] = d.line?.classIndex;
    out[2] = d.line?.tonnageLoggedT;
    out[3] = d.boost;
    out[4] = d.boosting;
    out[5] = d.driveActive;
    out[6] = d.kicks;
    out[7] = d.burner;
    return 8;
  });
  const payloadChanged = createHudLeanSlice((out, d) => {
    const payload = d.tether;
    if (!payload || payload.state === 'Idle') return 0;
    out[0] = payload.strain;
    out[1] = payload.limit;
    out[2] = payload.nearLimit;
    out[3] = d.quietTelemetry ? '' : payload.weight;
    return 4;
  });
  const labelsChanged = createHudLeanSlice((out, d) => {
    out[0] = d.moreKey;
    out[1] = d.powerCaption?.name;
    out[2] = d.powerCaption?.text ?? d.powerCaption;
    out[3] = d.hull;
    out[4] = d.shield;
    out[5] = d.hullMax;
    out[6] = d.shieldMax;
    out[7] = d.swarm;
    out[8] = d.ordnance;
    return 9;
  });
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
        if (sk?.slot === slot) {
          clearWait(sk);
          clearSeating(sk);
          sockets.splice(index, 1)[0].el.remove();
        }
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
      // A dry power can pass through locked (docked) or cooldown before it is usable again, so the
      // empty reading is remembered until the socket next reads ready.
      const recovered = state === 'ready' && (sk.state === 'cooldown' || sk.ranDry);
      if (state === 'empty') sk.ranDry = true;
      else if (state === 'ready') sk.ranDry = false;
      if (!motionReduced && !sk.rebased && recovered) seatLastTooth(sk, flashReduced);
      else if (state !== 'ready' && sk.seating.length) clearSeating(sk);
      sk.rebased = false;
      if (sk.state === 'cooldown' && state !== 'cooldown') clearWait(sk);
      if (sk.state && sk.state !== state) setClass(sk.el, `is-${sk.state}`, false);
      sk.state = state;
      setClass(sk.el, `is-${state}`, true);
      setClass(sk.el, 'is-live', st.live === true);
      setClass(sk.el, 'is-active', active);
      setClass(sk.el, 'is-running', running);
      setClass(sk.el, 'is-detonate', detonate);
      setClass(sk.el, 'is-held', held);
      setClass(sk.el, 'is-firing', firing);
      setClass(sk.el, 'is-refused', st.refused === true);
      const engaged = state === 'armed' || active || running || detonate || firing || held;
      setAttr(sk.el, 'aria-pressed', engaged ? 'true' : 'false');
      if (engaged || state === 'cooldown' || st.live || st.refused || st.orbitPlates?.length) live = true;
      if (id === '5') plow = running;
      const rem = state === 'cooldown' ? Math.max(0, Math.min(1, 1 - (Number(st.cooldown) || 0))) : 0;
      setCssVar(sk.cdWipe, '--cd-rem', rem.toFixed(3));
      // fh2-refvid-07 §A7: the same remaining fraction drives the icon's colour return on the
      // socket itself (the wipe inherits it), so colour fills back as the cooldown recovers.
      setCssVar(sk.el, '--cd-rem', rem.toFixed(3));
      // The escapement: a tooth shows only once the real cooldown has earned it. Counted from the
      // rounded reading above, so a still cooldown never flips between two teeth.
      const seated = Math.floor((1 - Number(rem.toFixed(3))) * COOLDOWN_TEETH + 1e-6);
      setCssVar(sk.cdWipe, '--cd-tooth', (seated / COOLDOWN_TEETH).toFixed(4));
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

  let hadArrival = false;
  function update(d, entity, dt, motionReduced, flashReduced) {
    readouts.updateCondition(entity, dt, motionReduced, flashReduced, d?.speed, d?.struck || 0, d?.altitude);
    if (!d) return;
    if (ratchetChanged(d)) ratchet.update({ line: d.line, boost: d.boost, boosting: d.boosting === true, drive: d.driveActive === true, kicks: d.kicks, burner: d.burner });
    if (d.ordnance && d.ordnance !== lastOrdnance) paintOrdnance(d.ordnance, motionReduced || reducedMotion(), flashReduced);
    if (d.arrivalLive || hadArrival) {
      hadArrival = !!d.arrivalLive;
      for (const sk of sockets) paintToolArrival(sk.el, d.ordnance?.[sk.slot.id], d.simTime,
        motionReduced || reducedMotion(), flashReduced);
    }
    if (labelsChanged(d)) {
      if (moreKeyEl && typeof d.moreKey === 'string' && d.moreKey) {
        setText(moreKeyEl, d.moreKey);
        setAttr(moreBtn, 'aria-label', `More actions, key ${d.moreKey}`);
        setAttr(moreBtn, 'data-why', `More actions — open the context wheel (${d.moreKey})`);
        setAttr(moreBtn, 'data-why-brief', `More · ${d.moreKey}\nOpen the context wheel: countermeasures, bombs, cloak, cruise, travel burn, beacons and more`);
      }
      setPowerCaption(d.powerCaption);
      const decision = nextFlightDecision(d, { swarm: d.swarm === true });
      setText(nextEl, decision);
      setHidden(nextEl, decision === '');
    }

    if (!payloadChanged(d)) return;
    const tethered = !!d.tether && d.tether.state !== 'Idle';
    const load = tethered ? Math.max(0, Math.min(1, Number(d.tether.strain) || 0)) : 0;
    // `limit` is the line's share of its true rating (1 parts it); `strain` is only the working load.
    const limit = tethered && Number.isFinite(d.tether.limit) ? Math.max(0, Math.min(1, d.tether.limit)) : null;
    const nearLimit = tethered && d.tether.nearLimit === true;
    const strained = nearLimit || (limit === null && load >= .85);
    setHidden(payload, !tethered);
    setClass(payload, 'is-near-limit', nearLimit);
    setClass(payload, 'is-strained', strained);
    setClass(root, 'is-strained', strained);
    if (tethered) {
      const weight = d.quietTelemetry ? '' : d.tether.weight;
      setText(weightEl, strained ? 'Strain' : weightReadoutText(weight));
      setStyle(strainFill, 'transform', `scaleX(${load.toFixed(2)})`);
      setHidden(strainNotch, limit === null);
      const reach = Number((limit ?? 0).toFixed(2));
      setCssVar(strainFill, '--cable', (1 - .6 * reach).toFixed(2));
      if (limit !== null) setStyle(strainNotch, 'transform', `translateX(${Math.round(reach * 100)}%)`);
    }
  }

  function arrive() {
    ratchet.arrive();
  }

  // Keep the ship identity accessible without a second status dial.
  const legendChanged = createHudLeanSlice((out, next) => {
    out[0] = next.defName;
    out[1] = next.classLine;
    out[2] = next.customName;
    return 3;
  });
  let legend;
  function setRingLegend(next = {}) {
    if (!legendChanged(next)) return legend;
    const text = ringLegendText({
      defName: next.defName != null ? next.defName : name,
      classLine: next.classLine != null ? next.classLine : classLine,
      customName: next.customName,
    });
    setAttr(root, 'aria-label', `Ship status · ${text}`);
    legend = text;
    return legend;
  }
  setRingLegend();
  return {
    el: root,
    update,
    arrive,
    setRingLegend,
    setPowerCaption,
    rebase,
    dispose() {
      for (const sk of sockets) { clearWait(sk); clearSeating(sk); }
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
