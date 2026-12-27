import { SHIP_BY_ID } from '../../data/ships.js';
import { SWARM_PILOT_LOOKS } from '../../data/swarmPilotLooks.js';
import { rememberedSwarmPilot } from '../../data/swarmDoorRound.js';
import { createCarriedConfirmFence, installCarriedConfirmFence } from '../../core/inputCapture.js';
import { createRigPreview } from '../../render/rigPreview.js';
import { isConfirmOpen } from '../confirm.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { injectRigLayouts } from '../orrery/rigLayouts.js';
import { swarmHullPoster } from '../swarmHullPoster.js';
import { playMechanical, stopMechanical } from '../deckplate/transition.js';

function isNodeConnected(node) {
  if (!node) return false;
  return typeof node.isConnected === 'boolean' ? node.isConnected : !!node.parentNode;
}

function canRestoreFocus(node) {
  if (!isNodeConnected(node) || typeof node.focus !== 'function' || node.disabled || node.hidden) return false;
  for (let p = node; p; p = p.parentNode) {
    if (p.inert || p.hidden || (typeof p.getAttribute === 'function' && p.getAttribute('aria-hidden') === 'true')) return false;
  }
  return true;
}

function isRefusedOutcome(result) {
  return result === false || (!!result && typeof result === 'object' && (result.ok === false || result.refused === true));
}

// The same focus strip sits by the dock's projected hardpoints and the door's free socket.
// No prices are inferred here. Only the station's live quote or a physical refusal speaks.
export function createRigShelf({ host, fitted, preview, paint, columns = false }) {
  const doc = host.ownerDocument;
  injectRigLayouts(doc);
  const existing = typeof host.querySelector === 'function' ? host.querySelector('.sf-rig__strip') : null;
  const el = existing || doc.createElement('div');
  el.className = 'sf-rig__strip';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  el.dataset.rigState = 'fitted';
  if (!existing) host.appendChild(el);

  let baseline = fitted;
  let controller = null;
  let disposed = false;

  // A separator never starts a line: a word joiner after the space before each dot closes that break, and
  // leaves both spaces ordinary (a no-break space falls back to a wider glyph in this face). At 14px the
  // strip broke before a dot and a line opened with "· Handling".
  const paintLine = (pose, stats, trying) => {
    if (disposed) return;
    const text = paint(pose, trying);
    if (columns && stats) {
      // Group the already formatted readings. A refusal or price may contain
      // its own separators, so it always occupies a separate full-width line.
      const status = doc.createElement('span');
      status.className = 'sf-rig__status';
      status.textContent = (text || '').replace(/ · /g, ' \u2060· ') + ' ';
      const readings = stats.split(/\s+·\s+/).map(reading => {
        const cell = doc.createElement('span');
        cell.className = 'sf-rig__reading';
        const label = doc.createElement('span');
        const split = reading.indexOf(' ') + 1;
        label.textContent = reading.slice(0, split);
        const value = doc.createElement('strong');
        value.textContent = reading.slice(split) + ' ';
        cell.appendChild(label);
        cell.appendChild(value);
        return cell;
      });
      el.replaceChildren(status, ...readings);
    } else {
      el.textContent = [text, stats].filter(Boolean).join(' · ').replace(/ · /g, ' \u2060· ');
    }
    el.dataset.rigState = trying && pose !== baseline ? 'preview' : 'fitted';
  };

  const bind = (nextFitted) => {
    baseline = nextFitted;
    controller = createRigPreview({ fitted: baseline, preview, paint: paintLine });
  };
  bind(fitted);

  return {
    el,
    focus(part) {
      if (disposed) return;
      controller.focus(part);
    },
    clear() {
      if (disposed) return;
      controller.clear();
    },
    commit(nextFitted, note = '') {
      if (disposed) return;
      bind(nextFitted || baseline);
      controller.clear();
      if (note) el.textContent = note;
      el.dataset.rigState = 'accepted';
    },
    refuse(reason = 'Could not fit part') {
      if (disposed) return;
      // Refusal never mutates the committed baseline or plays a fitted state.
      controller.clear();
      el.dataset.rigState = 'refused';
      el.textContent = reason;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      el.textContent = '';
      delete el.dataset.rigState;
      if (el.parentNode) el.remove();
    },
  };
}

/** The door grants one editable socket. All other sockets appear empty until the first draft. */
export function openSwarmRig({ host, rig, guns, value, choose, close }) {
  const doc = host.ownerDocument;
  let fit = guns.find(g => g.defId === value) || guns[0];
  const { hullId, sheetFor, setPilot } = rig;
  const hull = SHIP_BY_ID.get(hullId);
  if (!fit || !hull) return null;
  const opener = doc.activeElement;
  const el = (tag, parent, cls, label) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (label != null) node.textContent = label;
    if (tag === 'button') node.type = 'button';
    parent.appendChild(node);
    return node;
  };
  const panel = el('section', host, 'sf-rig');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Swarm Rig');
  panel.setAttribute('aria-modal', 'true');
  panel.dataset.activeSurface = 'rig';

  let closed = false;
  let disposed = false;
  const finishClose = (outcome = 'dismissed') => {
    if (closed || disposed) return;
    closed = true;
    panel.dataset.acceptedOutcome = outcome;
    panel.inert = true;
    close();
  };

  const header = el('header', panel);
  el('h2', header, '', 'Rig  /  ' + hull.name);
  const done = el('button', header, '', 'Back to setup');
  done.addEventListener('click', () => finishClose('back'));

  const ship = el('div', panel, 'sf-rig__ship');
  const photo = el('img', ship, 'sf-rig__photo');
  photo.alt = '';
  photo.draggable = false;
  const mount = el('button', ship, 'sf-rig__mount');
  const gunCaption = el('span', ship, 'sf-rig__caption');
  // The catch reads by shape: closed on the committed part, open round a part being tried, one jaw
  // sprung on a refusal. Only the part inside the socket moves, never the socket or any words.
  let seated = null;
  const answerMount = kind => {
    const part = mount.firstElementChild;
    if (part) playMechanical(part, kind);
  };
  const shelf = el('div', panel, 'sf-rig__shelf');
  const title = el('strong', shelf);
  const buttons = [];
  const poses = new Map();
  const pose = gun => {
    if (!poses.has(gun)) poses.set(gun, { gun, sheet: sheetFor(gun.defId) });
    return poses.get(gun);
  };
  const thumb = gun => itemThumbElement({ defId: gun.defId }, { size: 'md' }, doc)
    || doc.createTextNode(gun.name.slice(0, 1));
  const preview = createRigShelf({
    host: shelf,
    fitted: pose(fit),
    preview: pose,
    paint({ gun }, trying) {
      const trial = trying && gun !== fit;
      title.textContent = 'Hardpoint ' + (gun.slotIndex + 1) + '  /  Free starting gun';
      mount.setAttribute('aria-label', gun.name + ' · Free · Choose starting gun');
      mount.dataset.preview = trial ? '1' : '0';
      mount.dataset.catch = trial ? 'open' : 'closed';
      gunCaption.textContent = gun.name;
      if (gun !== seated) {
        const first = !seated;
        seated = gun;
        photo.src = swarmHullPoster(hullId, gun.defId);
        photo.alt = hull.name + ' with ' + gun.name;
        stopMechanical(mount.firstElementChild);
        mount.replaceChildren(thumb(gun));
        if (!first) answerMount('select');
      }
      return trial ? 'Preview · Free' : 'Fitted · Free';
    },
  });
  const syncGunButtons = () => {
    for (let i = 0; i < guns.length; i++) {
      const g = guns[i];
      const b = buttons[i];
      if (!b) continue;
      const fittedNow = g === fit;
      b.setAttribute('aria-pressed', String(fittedNow));
      b.setAttribute('aria-label', (fittedNow ? 'Fitted · ' : 'Fit ') + g.name + ' · Free. ' + g.line);
    }
  };
  for (const gun of guns) {
    const button = el('button', shelf);
    button.dataset.rigPart = gun.defId;
    button.setAttribute('data-rig-part', gun.defId);
    button.appendChild(thumb(gun));
    const label = el('span', button, '', gun.name);
    el('small', label, '', gun.line);
    button.addEventListener('pointerenter', () => { if (!closed) preview.focus(gun); });
    button.addEventListener('focus', () => { if (!closed) preview.focus(gun); });
    button.addEventListener('click', () => {
      if (closed || disposed) return;
      if (gun !== fit) {
        const res = choose(gun.defId);
        if (isRefusedOutcome(res)) {
          const reason = (res && typeof res === 'object' && res.reason) || gun.name + ' did not fit. Choose another gun.';
          panel.dataset.acceptedOutcome = 'refused';
          preview.refuse(reason);
          mount.dataset.catch = 'refused';
          answerMount('refuse');
          syncGunButtons();
          return;
        }
        fit = gun;
        syncGunButtons();
        preview.commit(pose(fit));
        answerMount('confirm');
      }
      finishClose('fitted');
    });
    buttons.push(button);
  }
  syncGunButtons();
  const committedButton = () => buttons[Math.max(0, guns.indexOf(fit))] || buttons[0] || done;
  mount.addEventListener('click', () => { if (!closed) committedButton().focus(); });
  shelf.addEventListener('pointerleave', () => { if (!closed) preview.clear(); });
  shelf.addEventListener('focusout', e => { if (!closed && !shelf.contains(e.relatedTarget)) preview.clear(); });

  const pilots = el('div', panel, 'sf-rig__pilots');
  const radio = el('div', pilots, 'sf-rig__radio');
  const caption = el('strong', radio);
  const quote = el('span', radio);
  let selected;
  function hail(look) {
    quote.textContent = look ? look.name + '   “' + look.quip + '”' : 'Cosmetic choice · same flight stats';
  }
  const faces = el('div', pilots, 'sf-rig__faces');
  const portraits = [];
  function select(look) {
    selected = look;
    caption.textContent = look ? 'Pilot  /  ' + look.name : 'Choose pilot';
    hail(look);
    for (const button of portraits) button.setAttribute('aria-pressed', String(button.dataset.look === look?.id));
  }
  for (const look of SWARM_PILOT_LOOKS) {
    const button = el('button', faces);
    button.dataset.look = look.id;
    const face = el('img', button);
    face.alt = '';
    face.decoding = 'async';
    face.src = look.portrait;
    el('span', button, '', look.name);
    button.addEventListener('focus', () => { if (!closed) hail(look); });
    button.addEventListener('pointerenter', () => { if (!closed) hail(look); });
    button.addEventListener('click', () => {
      if (closed || disposed) return;
      const res = setPilot(look.id);
      if (isRefusedOutcome(res)) {
        panel.dataset.acceptedOutcome = 'refused';
        quote.textContent = (res && typeof res === 'object' && res.reason) || 'Could not change pilot';
        playMechanical(face, 'refuse');
        return;
      }
      panel.dataset.acceptedOutcome = 'pilot';
      const changed = selected !== look;
      select(look);
      if (changed) playMechanical(face, 'select');
    });
    portraits.push(button);
  }
  faces.addEventListener('pointerleave', () => { if (!closed) hail(selected); });
  faces.addEventListener('focusout', e => { if (!closed && !faces.contains(e.relatedTarget)) hail(selected); });
  select(rememberedSwarmPilot());

  const stops = [done, mount, ...buttons, ...portraits];
  const liveStops = () => stops.filter(node => node && !node.disabled && !node.hidden);

  // Fence carried keys across the opening boundary so holding Space/Enter/Escape on the
  // trigger button cannot immediately accept a gun or dismiss Rig without a fresh press.
  const fence = createCarriedConfirmFence(['Enter', 'NumpadEnter', 'Space', 'Escape']);
  const winTarget = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  const offWinFence = winTarget && typeof winTarget.addEventListener === 'function'
    ? installCarriedConfirmFence(winTarget, ['Enter', 'NumpadEnter', 'Space', 'Escape'])
    : null;

  const isDiscreteKey = key => key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'Escape';
  const onKeyDown = event => {
    if (closed || disposed || isConfirmOpen()) return;
    if (fence.swallowKeydown(event) || (event.repeat && isDiscreteKey(event.key))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finishClose('escape');
      return;
    }
    const list = liveStops();
    if (!list.length) return;
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      (event.key === 'Home' ? list[0] : list[list.length - 1]).focus();
      return;
    }
    const step = event.key === 'Tab' ? (event.shiftKey ? -1 : 1)
      : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const index = list.indexOf(doc.activeElement);
    const nextIndex = index < 0
      ? (step < 0 ? list.length - 1 : 0)
      : (index + step + list.length) % list.length;
    list[nextIndex].focus();
  };
  const onKeyUp = event => {
    if (closed || disposed) return;
    if (fence.swallowKeyup(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const onDocFocusIn = event => {
    if (closed || disposed || isConfirmOpen()) return;
    if (!panel.contains(event.target)) committedButton().focus({ preventScroll: true });
  };
  panel.addEventListener('keydown', onKeyDown);
  panel.addEventListener('keyup', onKeyUp);
  if (typeof doc.addEventListener === 'function') doc.addEventListener('focusin', onDocFocusIn);

  preview.focus(fit);
  committedButton().focus({ preventScroll: true });
  playMechanical(panel, 'enter');
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      closed = true;
      panel.removeEventListener('keydown', onKeyDown);
      panel.removeEventListener('keyup', onKeyUp);
      if (typeof doc.removeEventListener === 'function') doc.removeEventListener('focusin', onDocFocusIn);
      if (offWinFence) offWinFence();
      // The caller has the screen back now. What is left is a picture of the panel retracting: its
      // controls are dead rather than only inert, because the caller clears inert on its children.
      for (const stop of stops) stop.disabled = true;
      panel.setAttribute('aria-hidden', 'true');
      panel.style.pointerEvents = 'none';
      if (canRestoreFocus(opener)) {
        try { opener.focus({ preventScroll: true }); } catch (_) { try { opener.focus(); } catch (__) {} }
      }
      playMechanical(panel, 'leave', {
        onSettled() {
          preview.dispose();
          panel.remove();
        },
      });
    },
  };
}
