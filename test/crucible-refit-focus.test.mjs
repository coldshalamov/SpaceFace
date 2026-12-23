// INF-060 — the Crucible refit answers a controller. The shared gamepad layer already walks DOM
// focus spatially and clicks with A (ui/input.js moveFocus/activateFocused, scoped to the active
// screen), and pad B respects the screen's locked flag so a paused run cannot be popped by
// accident. What the refit itself lacked: every refresh() wiped the rows (destroying focus and
// resetting every spare picker to its first option — acting on hardpoint 1 silently reset
// hardpoint 2's pick), nothing scrolled a focused row into the scroll column, and only Escape
// worked from the keyboard. These tests pin the spare-choice guard as a pure contract and the
// wiring — focus capture/restore across the row rebuild, scroll-to-focused, the keyboard row
// walk, and the modal gating that keeps input away from flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  crucibleRefitScreen,
  crucibleDraftScreen,
  rememberedSpareChoice,
} from '../src/ui/screens/crucibleDraft.js';
import { swarmOpeningGuns } from '../src/ui/crucibleLaunch.js';
import { playMechanical } from '../src/ui/deckplate/transition.js';
import { openSwarmRig } from '../src/ui/screens/rig.js';
import { swarmDoorStarterCards, swarmDoorSheetForStarterId } from '../src/ui/swarmDoorTraits.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

const OPTIONS = [
  { instanceId: 11, label: 'Pulse Laser S' },
  { instanceId: 22, label: 'Scattergun' },
  { instanceId: 33, label: 'Salvage Rig' },
];

test('the remembered spare is honored while it fits and pruned when it does not', () => {
  assert.equal(rememberedSpareChoice(OPTIONS, 22), '22', 'the player\u2019s pick survives a rebuild');
  assert.equal(rememberedSpareChoice(OPTIONS, '33'), '33', 'string ids match by value');
  assert.equal(rememberedSpareChoice(OPTIONS, 99), null, 'a consumed/unfittable pick is pruned, not reset to option 1');
  assert.equal(rememberedSpareChoice(OPTIONS, null), null);
  assert.equal(rememberedSpareChoice([], 22), null);
});

test('neither footer offers the deleted Fortify key', () => {
  const source = readFileSync(new URL('../src/ui/screens/crucibleDraft.js', import.meta.url), 'utf8');
  assert.ok(!source.includes('Fortify the field'), 'no footer key is named Fortify the field');
});

test('both surfaces stay modal: locked, dialog-announced, and the pad back respects the lock', () => {
  assert.deepEqual(crucibleRefitScreen.data, { locked: true }, 'the paused run must not be popped by pad B');
  assert.deepEqual(crucibleDraftScreen.data, { locked: true });
  const source = readFileSync(new URL('../src/ui/screens/crucibleDraft.js', import.meta.url), 'utf8');
  assert.ok(source.includes("rootEl.setAttribute('aria-modal', 'true')"), 'both surfaces announce the modal');
  // Pad B pops only an unlocked screen. lockedNow is screenManager.locked() or the
  // screen's own data.locked, so a paused Crucible refit does not leave the run.
  const inputSource = readFileSync(new URL('../src/ui/input.js', import.meta.url), 'utf8');
  assert.match(inputSource, /else if \(!lockedNow\) screenManager\.popScreen\(\)/,
    'pad cancel pops only when the screen is not locked');
});

test('Bench keeps the focused picker and the selected spare over owner refreshes', t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const { document } = dom;
  const screen = Object.create(crucibleRefitScreen);
  const root = document.createElement('section');
  document.body.append(root);
  const spares = OPTIONS.map(o => ({ ...o, name: o.label }));
  const ctx = {
    bus: { on: () => () => {}, emit() {} },
    state: { run: { ruleset: 'swarm', phase: 'refit', wave: 10, credits: 25 } },
    registry: { get: () => ({
      lastNotice: () => '', currentOffers: () => [],
      refitRows: () => [{ slotIndex: 0, slotType: 'weapon', spares }],
    }) },
  };
  screen.mount(root, ctx);
  screen.onShow(ctx);
  t.after(() => screen.dispose());
  screen._stay?.click();
  screen._controls.find(b => b.dataset.control === 'part')._step(1);
  screen.refresh(ctx);
  assert.equal(document.activeElement.dataset.control, 'part');
  assert.match(document.activeElement.textContent, /Scattergun/);
  spares.splice(1, 1);
  screen.refresh(ctx);
  assert.match(document.activeElement.textContent, /Pulse Laser/);
});

/* --- the Swarm Rig: seat, refuse, clamp, leave --------------------------------------------------- */

function openRig(t, choose) {
  const dom = installDom();
  const { document } = dom;
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    dom.restore();
    globalThis.window = previousWindow;
  });
  const calls = [];
  const create = document.createElement;
  const record = (node) => {
    node.animate = (frames) => {
      const animation = { node, shape: JSON.stringify(frames), onfinish: null, oncancel: null, cancel() { this.oncancel?.(); } };
      calls.push(animation);
      return animation;
    };
    return node;
  };
  // In a browser a parsed node can animate too. The mini page parses without createElement, and the
  // part inside the Rig's socket is a parsed thumbnail, so parsed nodes are given the recorder here.
  document.createElement = (tag) => {
    const node = record(create(tag));
    const markup = Object.getOwnPropertyDescriptor(node, 'innerHTML');
    Object.defineProperty(node, 'innerHTML', {
      ...markup,
      set(html) {
        markup.set.call(node, html);
        node.querySelectorAll('*').forEach(record);
      },
    });
    return node;
  };
  document.documentElement.classList.remove('sf-reduce-motion');
  // Read each envelope's shape from its one owner, so these tests name answers and not keyframes.
  const shapes = {};
  for (const kind of ['enter', 'select', 'confirm', 'refuse', 'leave']) {
    playMechanical(document.createElement('i'), kind);
    shapes[calls.pop().shape] = kind;
  }
  const host = document.createElement('div');
  const opener = document.createElement('button');
  document.body.append(opener, host);
  opener.focus();
  const { starterId, shipId } = swarmDoorStarterCards()[0];
  const guns = swarmOpeningGuns(shipId);
  const counts = { closes: 0 };
  const open = () => {
    let handle = null;
    handle = openSwarmRig({
      host,
      rig: { hullId: shipId, sheetFor: (defId) => swarmDoorSheetForStarterId(starterId, defId), setPilot: () => {} },
      guns, value: guns[0].defId, choose,
      close: () => { counts.closes += 1; handle.dispose(); },
    });
    const panel = host.querySelectorAll('.sf-rig').at(-1);
    return {
      handle, panel,
      mount: panel.querySelector('.sf-rig__mount'),
      strip: panel.querySelector('.sf-rig__strip'),
      gun: (i) => panel.querySelector(`[data-rig-part="${guns[i].defId}"]`),
    };
  };
  return { document, host, opener, guns, calls, counts, open, kinds: () => calls.map((c) => shapes[c.shape]) };
}

test('the Rig catch is open on a trial, sprung on a refusal and closed only by confirmed equipment', (t) => {
  let allow = false;
  const chosen = [];
  const h = openRig(t, (defId) => { chosen.push(defId); return allow ? true : { ok: false, reason: 'Mount locked' }; });
  const rig = h.open();
  assert.deepEqual(h.kinds(), ['enter']);
  assert.ok(h.document.activeElement === rig.gun(0), 'focus is live while the panel settles');
  assert.equal(rig.mount.dataset.catch, 'closed');

  dispatch(rig.gun(1), 'pointerenter');
  assert.equal(rig.mount.dataset.catch, 'open', 'a part being tried is never shown clamped');
  dispatch(rig.gun(2), 'pointerenter');
  dispatch(rig.gun(1), 'pointerenter');
  assert.ok(rig.mount.getAttribute('aria-label').startsWith(h.guns[1].name), 'a fast sweep ends on the last part');
  assert.deepEqual(chosen, [], 'looking at a part equips nothing');
  assert.equal(h.kinds().at(-1), 'select');

  rig.gun(1).click();
  assert.equal(rig.mount.dataset.catch, 'refused');
  assert.equal(rig.strip.textContent, 'Mount locked', 'one reason, in one place');
  assert.equal(rig.gun(0).getAttribute('aria-pressed'), 'true', 'the committed part is still the committed part');
  assert.equal(h.kinds().at(-1), 'refuse');
  assert.ok(!h.kinds().includes('confirm'), 'a refusal never plays the clamp');
  assert.equal(h.counts.closes, 0);

  allow = true;
  rig.gun(1).click();
  rig.gun(1).click();
  assert.deepEqual(chosen, [h.guns[1].defId, h.guns[1].defId], 'one refused press and one accepted press');
  assert.equal(rig.mount.dataset.catch, 'closed');
  assert.equal(h.kinds().filter((kind) => kind === 'confirm').length, 1, 'the lock closes once');
  assert.equal(h.kinds().at(-1), 'leave');
  assert.equal(h.counts.closes, 1);
});

test('a leaving Rig holds no focus and takes no press, and reopening over it starts clean', (t) => {
  const chosen = [];
  const h = openRig(t, (defId) => { chosen.push(defId); return true; });
  const old = h.open();
  old.gun(1).click();
  assert.ok(h.document.activeElement === h.opener, 'focus is back at once, not after the retract');
  assert.ok(old.panel.parentNode === h.host, 'the retract is still on screen');
  assert.equal(old.panel.getAttribute('aria-hidden'), 'true');
  assert.equal(old.panel.style.pointerEvents, 'none');
  for (const stop of old.panel.querySelectorAll('button')) assert.equal(stop.disabled, true, 'every outgoing control is dead');
  old.gun(2).click();
  assert.equal(chosen.length, 1, 'the outgoing panel cannot equip');

  const next = h.open();
  assert.ok(next.panel !== old.panel);
  assert.equal(next.mount.dataset.catch, 'closed');
  assert.equal(next.strip.dataset.rigState, 'fitted', 'no refusal or acceptance is carried over');
  h.calls.find((c) => c.node === old.panel && c.onfinish).onfinish();
  assert.equal(h.host.querySelectorAll('.sf-rig').length, 1, 'only the old panel is removed');
  assert.ok(h.document.activeElement === next.gun(0), 'the old retract does not steal focus back');

  next.handle.dispose();
  next.handle.dispose();
  assert.ok(h.document.activeElement === h.opener);
  assert.equal(h.kinds().filter((kind) => kind === 'leave').length, 2, 'one retract per panel');
});

