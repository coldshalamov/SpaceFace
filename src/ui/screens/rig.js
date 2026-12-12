import { buildSlotList } from '../../data/rigShelves.js';
import { SHIPS } from '../../data/ships.js';
import { SWARM_PILOT_LOOKS } from '../../data/swarmPilotLooks.js';
import { rememberedSwarmPilot } from '../../data/swarmDoorRound.js';
import { createRigPreview } from '../../render/rigPreview.js';
import { itemThumbElement } from '../icons/itemThumbnails.js';
import { injectRigLayouts } from '../orrery/rigLayouts.js';
import { createSlotJig } from '../orrery/slotJig.js';

// The same focus strip sits by the dock's projected hardpoints and the door's free socket.
// No prices are inferred here. Only the station's live quote or a physical refusal speaks.
export function createRigShelf({ host, fitted, preview, paint }) {
  const doc = host.ownerDocument;
  injectRigLayouts(doc);
  const el = doc.createElement('div');
  el.className = 'sf-rig__strip';
  el.setAttribute('role', 'status');
  host.appendChild(el);
  return createRigPreview({
    fitted, preview,
    paint(pose, stats, trying) {
      const text = paint(pose, trying);
      el.textContent = [text, stats].filter(Boolean).join(' · ');
    },
  });
}

/** The door grants one editable socket. All other sockets appear empty until the first draft. */
export function openSwarmRig({ host, rig, guns, value, choose, close }) {
  const doc = host.ownerDocument;
  const fit = guns.find(g => g.defId === value) || guns[0];
  const { hullId, sheetFor, setPilot } = rig;
  const hull = SHIPS.find(s => s.id === hullId);
  if (!fit || !hull) return null;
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
  const header = el('header', panel);
  el('h2', header, '', 'Rig  /  ' + hull.name);
  const done = el('button', header, '', 'Back to setup');
  done.addEventListener('click', close);

  const ship = el('div', panel, 'sf-rig__ship');
  const jig = createSlotJig({ host: ship });
  const mount = el('button', ship, 'sf-rig__mount');
  const onSocket = (x, y) => { mount.style.left = x + 'px'; mount.style.top = y + 'px'; };
  const shelf = el('div', panel, 'sf-rig__shelf');
  const title = el('strong', shelf);
  const buttons = [];
  const slots = buildSlotList(hull).map(slot => slot.type);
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
      mount.replaceChildren(thumb(gun));
      mount.setAttribute('aria-label', gun.name + ' · Choose starting gun');
      mount.dataset.preview = trial ? '1' : '0';
      jig.show({ hullId, slots, target: gun.slotIndex, filled: [], onSocket });
      return trial ? 'Preview' : 'Fitted';
    },
  });
  for (const gun of guns) {
    const button = el('button', shelf);
    button.dataset.rigPart = gun.defId;
    button.setAttribute('aria-pressed', String(gun === fit));
    button.setAttribute('aria-label', (gun === fit ? 'Fitted · ' : 'Fit ') + gun.name + '. ' + gun.line);
    button.appendChild(thumb(gun));
    const label = el('span', button, '', gun.name);
    el('small', label, '', gun.line);
    button.addEventListener('pointerenter', () => preview.focus(gun));
    button.addEventListener('focus', () => preview.focus(gun));
    button.addEventListener('click', () => {
      if (gun !== fit) choose(gun.defId);
      close();
    });
    buttons.push(button);
  }
  const current = buttons[guns.indexOf(fit)];
  mount.addEventListener('click', () => current.focus());
  shelf.addEventListener('pointerleave', preview.clear);
  shelf.addEventListener('focusout', e => { if (!shelf.contains(e.relatedTarget)) preview.clear(); });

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
    button.addEventListener('focus', () => hail(look));
    button.addEventListener('pointerenter', () => hail(look));
    button.addEventListener('click', () => { setPilot(look.id); select(look); });
    portraits.push(button);
  }
  faces.addEventListener('pointerleave', () => hail(selected));
  faces.addEventListener('focusout', e => { if (!faces.contains(e.relatedTarget)) hail(selected); });
  select(rememberedSwarmPilot());
  const stops = [done, mount, ...buttons, ...portraits];
  panel.addEventListener('keydown', event => {
    const index = stops.indexOf(doc.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); close(); return;
    }
    const step = event.key === 'Tab' ? (event.shiftKey ? -1 : 1)
      : event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault(); event.stopPropagation();
    stops[(index + step + stops.length) % stops.length].focus();
  });
  preview.focus(fit);
  current.focus({ preventScroll: true });
  return { dispose() { jig.dispose(); panel.remove(); } };
}
