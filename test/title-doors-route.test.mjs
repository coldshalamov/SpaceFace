// TITLE-02: the title is two doors; New Game stays reachable with and without a save, and the tooling
// helper presses it the same way in both states. Practice and test modes are off a player's title.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describeStop, pressNewGame, pressTitleAction, readBodiesNear, readTitleFlight } from '../scripts/lib/titleRoute.mjs';
import { readHeldFlight } from '../scripts/ci/title-evidence.mjs';

const MENU = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('../src/ui/orrery/titleDoorsLayouts.js', import.meta.url), 'utf8');

function fakePage({ labVisible = false, saved = false } = {}) {
  const log = [];
  const loc = (sel) => ({
    first: () => loc(sel),
    getByRole: (role, { name, exact }) => {
      assert.equal(role, 'button');
      assert.equal(exact, true);
      return loc(sel + ' ' + name);
    },
    isVisible: async () => sel.includes('[data-action="circuits"]') ? labVisible : saved,
    click: async () => { log.push(['click', sel]); },
    evaluate: async () => { log.push(['dom-click', sel]); },
  });
  return { log, locator: loc, waitForSelector: async (sel, opts) => { log.push(['wait', sel, opts.state]); } };
}

test('pressNewGame presses the New Game hook and waits for the New Game screen', async () => {
  const page = fakePage();
  await pressNewGame(page);
  assert.deepEqual(page.log[0], ['click', '[data-screen="mainMenu"] [data-action="newGame"]']);
  assert.equal(page.log.filter(([action]) => action === 'click').length, 1);
  assert.deepEqual(page.log.at(-1), ['wait', '.sf-ng-launch', 'visible']);
});

test('pressNewGame reaches the save confirmation even when a prewarmed New Game screen comes first in the DOM', async () => {
  const page = fakePage({ saved: true });
  const base = page.locator;
  page.locator = (sel) => (sel.includes('sf-confirm__ok')
    ? { first: () => ({ isVisible: async () => true, click: async () => { page.log.push(['click', sel]); } }) }
    : base(sel));
  const waitForSelector = page.waitForSelector;
  page.waitForSelector = async (selector, options) => {
    if (selector.includes('sf-confirm__ok')) {
      assert.ok(selector.startsWith('.sf-ng-launch:visible,'),
        'the hidden screen must be excluded before Playwright picks the first matching element');
    }
    await waitForSelector(selector, options);
  };
  await pressNewGame(page);
  assert.ok(page.log.some((e) => e[0] === 'click' && e[1].includes('sf-confirm__ok')));
});

test('pressTitleAction reaches a hidden lab verb through its own handler, and a shown one by a click', async () => {
  const hidden = fakePage();
  await pressTitleAction(hidden, 'circuits');
  assert.ok(hidden.log.some((e) => e[0] === 'dom-click' && e[1].includes('[data-action="circuits"]')));
  const shown = fakePage({ labVisible: true });
  await pressTitleAction(shown, 'circuits');
  assert.deepEqual(shown.log[0], ['click', '[data-screen="mainMenu"] [data-action="circuits"]']);
});

test('Adventure stays one door while the chooser offers Continue only for a known slot', () => {
  assert.match(MENU, /if \(ng\) ng.classList.add\('of-title-door', 'is-adventure'\)/);
  assert.match(MENU, /if \(cont\) cont.hidden = true/);
  assert.match(MENU, /if \(latest\) choices.push\(\{ label: 'Continue/);
  assert.match(MENU, /disabled: latest.meta.reason === 'newer_version'/);
  assert.match(MENU, /choices.push\(\{ label: 'New adventure', value: 'newGame' \}, \{ label: 'Load', value: 'load' \}/);
  assert.match(MENU, /Start a new game\?/);
});

test('the doors are the composition at every size, and the lab verbs are hidden unless the dev switch is on', () => {
  assert.match(MENU, /rootEl\.classList\.add\(phone \? 'orr-title--phone' : 'orr-title', 'orr-title--doors'\)/);
  assert.doesNotMatch(MENU, /createArcRail\(/, 'the dial is retired from the title');
  assert.match(MENU, /const labOpen = devSurfacesOpen\(\);/);
  assert.match(MENU, /for \(const li of aside\.children\) li\.hidden = !labOpen;/);
  assert.match(MENU, /import \{ SF_DEV, devSurfacesOpen \} from '\.\.\/\.\.\/core\/devMode\.js';/,
    'the one dev predicate lives in devMode.js; the title reads it from there');
  assert.match(MENU, /let aside = null;\s*if \(SF_DEV\) \{[\s\S]*?aside = words\(asideItems, [\s\S]*?stage\.appendChild\(aside\);\s*\}\s*injectOrreryScreens\(\);/,
    'the player build never builds the practice row; the dev switch only shows it');
  // The literals are split so the done-condition grep for the retired names prints nothing.
  assert.doesNotMatch(MENU, new RegExp('titleLab' + 'Open|TITLE_LAB' + '_ACTIONS'),
    'the predicate moved to devMode.js and left nothing behind');
});

test('the Swarm door opens the setup screen: ship and room first, the wager popup at Launch, never a title-side launch', () => {
  assert.match(MENU, /case 'swarm': this\._playSwarm\(ctx\); return;/);
  assert.match(MENU, /pushWhenReady\(ctx, 'crucible', 'Swarm'\)/, 'the door opens the Crucible setup screen where ship and room are picked');
  assert.doesNotMatch(MENU, /requestCrucibleRun\(|requestSwarmQuickStart\(/, 'the title never launches a run itself; the setup screen owns Launch');
  assert.match(MENU, /export function openSwarmRunCard\(threatRows, initialPicks = \[\], dares = \[\]\)/, 'the wager popup stays here for the setup screen Launch to show right before drop-in');
  assert.doesNotMatch(MENU, /'Ship and room'/, 'no cryptic jump button: the setup screen already showed');
  assert.match(CSS, /pointer-events:auto !important; touch-action:manipulation; user-select:none;/);
});


// The mini DOM supplies events and selectors. Add browser focus bubbling,
// reflected data attributes and removable listeners for the real menu lifecycle.
import { installDom, dispatch } from './helpers/mini-dom.mjs';
import { createBus } from '../src/core/eventBus.js';
import { uiFrameClockBusy, pumpUiFrame } from '../src/ui/uiFrameClock.js';

async function shownMenu(t, cards = {}, reduced = false) {
  const prior = globalThis.window;
  const fetch = globalThis.fetch;
  globalThis.fetch = undefined;
  const dom = installDom();
  const doc = dom.document;
  if (!reduced) doc.documentElement.classList.remove('sf-reduce-motion');
  const events = new EventTarget();
  doc.addEventListener = events.addEventListener.bind(events);
  doc.removeEventListener = events.removeEventListener.bind(events);
  globalThis.window = Object.assign(new EventTarget(), {
    innerWidth: 1600, innerHeight: 900, matchMedia: () => ({ matches: false }),
  });
  const create = doc.createElement;
  doc.createElement = tag => {
    const node = create(tag);
    node.dataset = new Proxy({}, {
      set(obj, key, value) {
        obj[key] = value;
        node.attributes['data-' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = String(value);
        return true;
      },
      deleteProperty(obj, key) {
        node.removeAttribute('data-' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()));
        return delete obj[key];
      },
    });
    node.style.removeProperty = key => { delete node.style[key]; };
    Object.defineProperty(node, 'isConnected', { get: () => doc.body.contains(node) });
    node.getClientRects = () => node.closest('[hidden]') ? [] : [{}];
    node.removeEventListener = (type, fn) => {
      node.listeners[type] = (node.listeners[type] || []).filter(f => f !== fn);
    };
    node.focus = () => {
      if (doc.activeElement === node) return;
      doc.activeElement = node;
      dispatch(node, 'focusin');
    };
    return node;
  };
  const { mainMenuScreen: menu } = await import('../src/ui/screens/mainMenu.js');
  const bus = createBus(), intents = [], pushes = [], prompts = [], loads = [];
  bus.on('ui:titleDoorIntent', value => intents.push(value));
  bus.on('game:load', value => loads.push(value));
  const ctx = {
    state: { mode: 'menu', settings: {} }, bus,
    registry: { get: name => name === 'save' ? { listSlots: () => cards } : null },
    screenManager: { top: () => 'mainMenu', hasScreen: () => true, pushScreen: id => pushes.push(id) },
  };
  const root = doc.body.appendChild(doc.createElement('div'));
  const original = menu._confirm;
  menu._confirm = async options => { prompts.push(options); return cards.quick ? 'continue' : null; };
  t.after(() => {
    menu.dispose();
    menu._confirm = original;
    dom.restore();
    globalThis.window = prior;
    globalThis.fetch = fetch;
  });
  menu.mount(root, ctx);
  menu.onShow(ctx);
  const tab = shiftKey => {
    for (const fn of root.listeners.keydown) fn({ key: 'Tab', shiftKey, preventDefault() {}, stopPropagation() {} });
  };
  const visibility = hidden => {
    doc.hidden = hidden;
    events.dispatchEvent(new Event('visibilitychange'));
  };
  return { root, menu, ctx, intents, pushes, prompts, loads, tab, visibility,
    swarm: root.querySelector('[data-action="swarm"]'), adventure: root.querySelector('[data-action="newGame"]') };
}


test('Tab, pointer and quick back light only the latest real door and the first press opens setup', async t => {
  const { menu, ctx, root, swarm, adventure, tab, intents, pushes, prompts, visibility } = await shownMenu(t);
  const stage = root.querySelector('.of-title-actions');
  function selected(button, door, source) {
    assert.equal(document.activeElement, button);
    assert.equal(root.querySelectorAll('button[data-awake]').length, 1);
    assert.equal(button.getAttribute('data-awake'), '1');
    assert.ok(button.querySelector('.of-door__art .of-door__air'));
    assert.deepEqual(intents.at(-1), { door, source });
  }
  selected(swarm, 'swarm', 'focus');
  tab(false);
  selected(adventure, 'adventure', 'focus');
  tab(true);
  selected(swarm, 'swarm', 'focus');
  dispatch(adventure, 'pointerover');
  selected(adventure, 'adventure', 'hover');
  dispatch(swarm, 'pointerover');
  selected(swarm, 'swarm', 'hover');
  assert.equal(intents.length, 5);
  let reads = 0;
  swarm.getBoundingClientRect = () => {
    reads++;
    return { left: 0, top: 0, width: 400, height: 240 };
  };
  dispatch(swarm, 'pointermove');
  dispatch(swarm, 'pointermove');
  assert.equal(reads, 1);
  window.dispatchEvent(new Event('resize'));
  dispatch(swarm, 'pointermove');
  assert.equal(reads, 2);
  swarm.click();
  assert.deepEqual(pushes, ['crucible']);
  assert.deepEqual(intents.at(-1), { door: 'swarm', source: 'setup' });
  function dark() {
    assert.equal(root.dataset.attract, undefined);
    assert.equal(root.dataset.titleLit, undefined);
    assert.equal(root.querySelector('[data-awake]'), null);
    assert.equal(root.querySelector('.k-in'), null);
    assert.equal(stage.listeners.pointermove.length, 0);
    assert.equal(root.listeners.focusin.length, 0);
    assert.equal(root.querySelector('header').listeners.transitionend.length, 0);
    assert.equal(uiFrameClockBusy(), false);
  }
  menu.onHide();
  dark();
  menu.onShow(ctx);
  selected(swarm, 'swarm', 'focus');
  assert.equal(root.dataset.attract, '1');
  assert.ok(root.querySelector('.k-in'));
  const handles = menu._arrivalHandles;
  menu.onShow(ctx);
  assert.equal(menu._arrivalHandles, handles);
  assert.equal(stage.listeners.pointerover.length, 1);
  dispatch(adventure, 'pointerover');
  adventure.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompts.length, 0);
  assert.equal(pushes.at(-1), 'newGame');
  pumpUiFrame(10);
  pumpUiFrame(26);
  visibility(true);
  dark();
  visibility(false);
  selected(adventure, 'adventure', 'focus');
  assert.equal(root.dataset.attract, undefined, 'resume does not replay the plate');
  menu.dispose();
  dark();
});

test('failed Continue lifts the veil and restores Adventure for an immediate retry', async t => {
  const { ctx, root, adventure, loads, prompts, intents } = await shownMenu(t, {
    quick: { savedAt: 100, sectorName: 'Helios Belt', playtimeS: 90 },
  });
  dispatch(adventure, 'pointerover');
  adventure.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(prompts[0].choices.map(c => c.value), ['continue', 'newGame', 'load']);
  assert.equal(loads[0].slot, 'quick');
  assert.equal(root.dataset.titleLit, undefined);
  assert.equal(root.querySelector('[data-awake]'), null);
  ctx.bus.emit('save:error', { reason: 'load_failed', slot: 'quick', error: 'damaged save' });
  assert.equal(document.querySelector('.sf-continue-fade').classList.contains('open'), false);
  assert.equal(root.querySelector('[data-role="title-status"]').getAttribute('role'), 'alert');
  assert.equal(document.activeElement, adventure);
  assert.equal(adventure.getAttribute('data-awake'), '1');
  assert.equal(intents.at(-1).door, 'adventure');
  adventure.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(loads.length, 2);
});

test('failed Continue leaves Retry focused until the menu returns to Adventure', async t => {
  const { menu, ctx, root, adventure, loads, prompts } = await shownMenu(t, {
    quick: { savedAt: 100, sectorName: 'Helios Belt', playtimeS: 90 },
  });
  dispatch(adventure, 'pointerover');
  adventure.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompts[0].choices[0].value, 'continue');
  assert.equal(loads[0].slot, 'quick');
  assert.equal(root.hasAttribute('data-title-lit'), false);
  assert.equal(root.querySelector('[data-awake]'), null);

  const pane = document.body.appendChild(document.createElement('div'));
  pane.setAttribute('data-startup-failure', 'true');
  const retry = pane.appendChild(document.createElement('button'));
  retry.textContent = 'Retry';
  retry.focus();
  ctx.bus.emit('save:error', { reason: 'load_failed', slot: 'quick', error: 'damaged save' });
  assert.equal(document.activeElement, retry);
  assert.equal(root.hasAttribute('data-title-lit'), false);
  assert.equal(root.querySelector('[data-awake]'), null);

  pane.remove();
  menu.onHide();
  menu.onShow(ctx);
  assert.equal(document.activeElement, adventure);
  assert.equal(adventure.getAttribute('data-awake'), '1');
});

test('reduced motion selects lit and unlit poses without scheduling the cascade', async t => {
  const { root, tab, swarm, adventure } = await shownMenu(t, {}, true);
  assert.equal(root.dataset.titleLit, 'still');
  assert.equal(root.dataset.attract, undefined);
  assert.equal(root.querySelector('.k-in'), null);
  assert.equal(swarm.getAttribute('data-awake'), '1');
  tab(false);
  assert.equal(swarm.hasAttribute('data-awake'), false);
  assert.equal(adventure.getAttribute('data-awake'), '1');
});

test('quick Swarm launches the visible round and takes the wager when present before reading the real seed', async () => {
  const { launchPlayerSwarm } = await import('../scripts/player-truth/routes.mjs');
  for (const wager of [true, false]) {
    const presses = [];
    const page = {
      locator(selector) {
        const door = selector.includes('[data-action="swarm"]');
        assert.ok(door || selector.includes('.sf-confirm__ok'));
        return {
          first() { return this; },
          isVisible: async () => wager && !door,
          click: async () => presses.push(door ? 'swarm' : 'fly'),
        };
      },
      getByRole(role, { name, exact }) {
        assert.deepEqual([role, name, exact], ['button', 'Launch round 1', true]);
        return { click: async () => presses.push('launch') };
      },
      async waitForFunction(_predicate, selector) {
        if (selector) assert.deepEqual(presses, ['swarm', 'launch']);
        else assert.deepEqual(presses, wager ? ['swarm', 'launch', 'fly'] : ['swarm', 'launch']);
      },
      async evaluate() { return { runSeed: 81, seed: 202 }; },
    };
    const result = await launchPlayerSwarm(page);
    assert.deepEqual(presses, wager ? ['swarm', 'launch', 'fly'] : ['swarm', 'launch']);
    assert.equal(result.runSeed, 81);
  }
});

function withSwarmFlight(check) {
  const prevWindow = globalThis.window, prevDocument = globalThis.document;
  const pos = { x: -2318.368408203125, z: -2194.946044921875 };
  const pilot = { alive: true, hull: 408, pos, rot: Math.PI, type: 'ship' };
  const state = {
    playerId: 1, simTime: 11.48, mode: 'flight', input: { moveZ: 1 },
    entities: new Map([[1, pilot], [2, { type: 'ship', alive: true }]]),
    run: { ruleset: 'swarm', phase: 'active', wave: 2 },
  };
  try {
    const keys = {}, frames = [];
    globalThis.window = {
      SF: { state },
      addEventListener: (name, fn) => { keys[name] = fn; },
      requestAnimationFrame: fn => frames.push(fn),
    };
    globalThis.document = {
      querySelector() { return null; },
      getElementById: (id) => id === 'screens' ? { getAttribute: () => 'true' } : null,
    };
    check({ state, pos, keys, frame: () => frames.splice(0).forEach(fn => fn()) });
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
  }
}

test('Adventure observes W at the key edge and keeps the commanded frame across slow driver polls', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    state.run = { phase: 'inactive', wave: 0 };
    state.input = { moveZ: 0 };
    readTitleFlight({ swarm: false, watchKeys: true });
    pos.z += 80;
    keys.keydown({ code: 'KeyW' });
    pos.z += 20;
    frame();
    state.input.moveZ = 1;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'neither earlier drift nor a key alone proves travel');
    pos.z += 3;
    frame();
    state.input.blocked = true;
    frame();
    assert.equal(window.__sfTitleKey.result, true, 'the driver may arrive after the command clears');
    keys.keyup({ code: 'KeyW' });
    keys.keydown({ code: 'KeyW' });
    assert.equal(window.__sfTitleKey.result, false, 'another press cannot reuse that evidence');
  });
});

test('Continue at the first rock must clear it under S and close on it again under W', () => {
  // Run 52984481063. Loading can finish against a rock at the end of the
  // original W leg. The drawing and two fresh worker poses must agree.
  withSwarmFlight(({ state, pos, keys, frame }) => {
    state.run = { phase: 'inactive', wave: 0 };
    const ship = state.entities.get(1);
    ship.rot = Math.PI / 2;
    ship.occupantGeneration = 1;
    Object.assign(pos, { x: 1399.628, z: -386.722 });
    let tick = 1020, life = 0;
    readTitleFlight({ swarm: false, watchKeys: true });
    keys.keydown({ code: 'KeyW' });
    state.simTime += 3;
    Object.assign(pos, { x: 1400.041, z: -385.937 });
    frame();
    assert.equal(readHeldFlight('KeyW'), false, 'no worker confirmation');
    window.SF.simLaneDiag = () => ({ poseTable: { active: true, mode: 'shared', tick, simTime: state.simTime,
      playerPose: { ...pos, vx: -0.9, vz: 0.06, occupantGeneration: life } } });
    frame();
    life = 1;
    tick++;
    frame();
    assert.equal(readHeldFlight('KeyW'), false, 'only one matching worker tick');
    tick++;
    state.simTime += 1 / 60;
    frame();
    assert.equal(readHeldFlight('KeyW').backAway, true);
    keys.keyup({ code: 'KeyW' });
    keys.keydown({ code: 'KeyS' });
    state.input.moveZ = -1;
    pos.z -= 30;
    frame();
    assert.equal(readHeldFlight('KeyS'), false);
    pos.z -= 10;
    frame();
    assert.equal(readHeldFlight('KeyS').stop.distance, 40);
    keys.keyup({ code: 'KeyS' });
    keys.keydown({ code: 'KeyW' });
    state.input.moveZ = 1;
    pos.z -= 8;
    frame();
    assert.equal(readHeldFlight('KeyW'), false, 'coasting backward is not a recovery');
    pos.z += 14;
    frame();
    const proof = readHeldFlight('KeyW');
    assert.equal(proof.key, 'KeyW');
    assert.equal(proof.backedAway, 40);
    assert.equal(proof.end.z - proof.z, 6);
  });
});

test('a stop under W names what the ship is against, fixed scenery included', () => {
  // Seed 146 as the old placement left it: a parts rack across the nose and the lesson rock beside it.
  withSwarmFlight(({ state }) => {
    const ship = state.entities.get(1);
    Object.assign(ship, { rot: Math.PI / 2, radius: 12, mass: 35, vel: { x: -1, z: 0.14 }, pos: { x: 1401.5, z: -375.5 } });
    const body = (id, x, z, more) => ({ id, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, ...more });
    state.entities.set(318, body(318, 1431, -360.3, { type: 'asteroid', radius: 18, mass: 1458, data: { rescueRole: 'rock' } }));
    state.entities.set(400, body(400, 1700, -375, { type: 'ship', radius: 10, mass: 20 }));
    state.world = { dressing: { rows: [body(194, 1400.1, -362.7, { type: 'fx', radius: 8, data: { placeId: 'place_parts_rack' } })] } };
    const stop = readBodiesNear();
    assert.deepEqual(stop.bodies.map((b) => [b.what, b.fixed]), [['place_parts_rack', true], ['rock', false]]);
    assert.equal(stop.bodies[0].distance, 12.9);
    assert.equal(stop.bodies[0].ahead, 12.8);
    assert.ok(stop.bodies[1].right < 0, 'a rock on the far side from Helios is to port');
    const line = describeStop(stop);
    assert.match(line, /place_parts_rack \(fixed\) 12\.9 WU away/);
    assert.match(line, /rock \(1458 t, 0 WU\/s\)/);
  });
});

test('Swarm retains actual W travel between driver polls in overhead and chase', () => {
  for (const chase of [false, true]) withSwarmFlight(({ state, pos, keys, frame }) => {
    readTitleFlight({ swarm: true, watchKeys: true });
    const held = () => window.__sfTitleKey.result;
    pos.x -= 80; // drift before the driver sends W
    keys.keydown({ code: 'KeyW' });
    state.input = chase ? { pitchIntent: -1, moveZ: 0 } : { moveZ: 1 };
    state.simTime += 0.5;
    pos.x -= 10;
    frame();
    assert.equal(held(), false, 'still requires a full simulation second');
    state.simTime += 1;
    pos.x += 15;
    pos.z += 20;
    frame();
    assert.equal(held(), false, 'motion before W and sideways or reverse drift cannot pass');
    pos.x -= 20;
    state.input = chase ? { pitchIntent: 0, throttle: 1 } : { moveZ: 1, autoFire: true };
    frame();
    assert.equal(held(), false, 'idle cruise or automatic steering cannot pass');
    state.input = chase ? { pitchIntent: -1, moveZ: 0 } : { moveZ: 1 };
    state.simTime += 1.5;
    frame();
    assert.equal(held(), false, 'a late command cannot claim the earlier assisted movement');
    pos.x -= 10;
    frame();
    state.run.phase = 'draft';
    frame();
    assert.equal(held(), true, 'the driver can read evidence after the live frame');
    keys.keyup({ code: 'KeyW' });
    assert.equal(window.__sfTitleKey.released, true);
  });
});

test('Swarm cannot reuse a released key or wait out a finished run', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyW' });
    keys.keyup({ code: 'KeyW' });
    state.simTime += 2;
    pos.x -= 40;
    frame();
    assert.equal(window.__sfTitleKey.result, false);
    keys.keydown({ code: 'KeyW' });
    state.run.phase = 'ended';
    frame();
    assert.match(window.__sfTitleKey.result.failed, /ended.*wave 2/);
  });
});

test('the browser keeps the gatehouse stop through real W, S and W edges', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    let tick = 870;
    let vx = -65;
    window.SF.simLaneDiag = () => ({ poseTable: {
      active: true, mode: 'shared', tick, simTime: state.simTime, playerPose: { ...pos, vx, vz: 0, occupantGeneration: 0 },
    } });
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyW' });
    state.simTime += 3;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'still moving on the worker');
    vx = 0;
    tick++;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'only one settled reading');
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'same worker frame twice');
    pos.z += 3;
    tick += 10;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'sliding along the wall');
    state.input.blocked = true;
    frame();
    state.input.blocked = false;
    state.simTime += 3;
    pos.z += 3;
    tick += 180;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'new stop after interrupted thrust');
    tick += 10;
    state.simTime += 1 / 6;
    frame();
    assert.equal(window.__sfTitleKey.result.backAway, true);
    keys.keyup({ code: 'KeyW' });
    keys.keydown({ code: 'KeyS' });
    state.input.moveZ = -1;
    state.simTime += 2;
    pos.x += 40;
    frame();
    assert.equal(window.__sfTitleKey.result.stop.distance, 40);
    keys.keyup({ code: 'KeyS' });
    pos.x += 1492; // the slow driver's first S release can be far from the wall
    keys.keydown({ code: 'KeyW' });
    state.input.moveZ = 1;
    state.simTime += 2;
    pos.x += 10;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'still coasting away from the stop');
    pos.x -= 20;
    frame();
    assert.equal(window.__sfTitleKey.result, true);
  });
});

test('a pilot sliding along the gate can back out but still has to drive back under W', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    let tick = 975;
    window.SF.simLaneDiag = () => ({ poseTable: {
      active: true, mode: 'shared', tick, simTime: state.simTime,
      playerPose: { ...pos, vx: 0, vz: 38, occupantGeneration: 0 },
    } });
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyW' });
    state.simTime += 3;
    pos.z += 25;
    frame();
    state.simTime += 1;
    pos.z += 38;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'two readings of the same worker tick');
    tick += 60;
    frame();
    assert.equal(window.__sfTitleKey.result.backAway, true, 'slide calls for reverse, never success');
    keys.keyup({ code: 'KeyW' });
    keys.keydown({ code: 'KeyS' });
    state.input.moveZ = -1;
    pos.x += 35; tick += 60; state.simTime += 1;
    frame();
    assert.ok(window.__sfTitleKey.result.stop);
    keys.keyup({ code: 'KeyS' });
    keys.keydown({ code: 'KeyW' });
    state.input.moveZ = 1;
    pos.z += 4; tick += 60; state.simTime += 1;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'sliding cannot finish the return');
    pos.x -= 15; tick += 60; state.simTime += 1;
    frame();
    assert.equal(window.__sfTitleKey.result, true);
  });
});

test('a page poll can see a real Swarm return leg between slow animation frames', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    // Boot 52960864884. S reversed 116 WU, then the pilot returned to the
    // same corner. The driver must read W travel while the pilot is alive.
    Object.assign(pos, { x: -2318.3684, z: -2272.959 });
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyS' });
    state.input.moveZ = -1;
    state.simTime = 48.88;
    Object.assign(pos, { x: -2202.4104, z: -2272.08 });
    frame();
    assert.ok(readHeldFlight('KeyS').stop.distance > 115);
    keys.keyup({ code: 'KeyS' });
    keys.keydown({ code: 'KeyW' });
    state.simTime = 49.4;
    assert.equal(readHeldFlight('KeyW'), false, 'S still applied');
    state.input.moveZ = 1;
    pos.x += 11;
    assert.equal(readHeldFlight('KeyW'), false, 'continued reverse drift');
    assert.equal(readHeldFlight('KeyS'), false, 'another key cannot claim travel');
    state.simTime = 52;
    Object.assign(pos, { x: -2318.36865, z: -2273.69 });
    const proof = readHeldFlight('KeyW');
    assert.equal(proof.key, 'KeyW');
    assert.equal(proof.simTime, 49.4);
    assert.equal(proof.end.wave, 2);
    assert.equal(proof.end.simTime, 52);
    assert.equal(proof.end.x, pos.x);
    state.run.phase = 'ended';
    frame();
    assert.deepEqual(readHeldFlight('KeyW'), proof, 'the last frame cannot rewrite the first valid pose');
    keys.keyup({ code: 'KeyW' });
    assert.equal(readHeldFlight('KeyW'), false);
  });
});

test('the worker clock cannot turn a stale Swarm spawn picture into a wall', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    // Boot 52447651919 ordered reverse at the untouched launch position.
    Object.assign(pos, { x: -1900, z: -2200 });
    state.simTime = 3.75;
    const player = state.entities.get(1);
    player.occupantGeneration = 7;
    const poseTable = { active: true, tick: 225, simTime: state.simTime,
      playerPose: { ...pos, occupantGeneration: 7 } };
    window.SF.simLaneDiag = () => ({ poseTable });
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyW' });
    state.simTime = 6.266;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'no new worker pose');
    Object.assign(poseTable, { tick: 376, simTime: state.simTime });
    poseTable.playerPose.occupantGeneration = 6;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'wrong life');
    poseTable.playerPose = { x: -2202.41, z: -2126.31, occupantGeneration: 7 };
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'neither reverse nor pass until the pose reaches the page');
    Object.assign(pos, { x: -2202.41, z: -2126.31 });
    frame();
    assert.equal(window.__sfTitleKey.result, true);
  });
});

test('Swarm reverse clearance cannot come from a forward slide or a sideways shove', () => {
  withSwarmFlight(({ state, pos, keys, frame }) => {
    // Gatehouse poses from boot 52422514997. At yaw PI, negative X is forward.
    Object.assign(pos, { x: -1900, z: -2200 });
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyS' });
    state.input.moveZ = -1;
    state.simTime += 2;
    Object.assign(pos, { x: -2013.421875, z: -2106.331298828125 });
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'the stop is behind this pilot');
    pos.x = -1900;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'lateral displacement only');
    pos.x += 40;
    frame();
    assert.ok(window.__sfTitleKey.result.stop);
    keys.keyup({ code: 'KeyS' });
    keys.keydown({ code: 'KeyW' });
    state.input.moveZ = 1;
    state.simTime += 2;
    pos.z -= 20;
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'sideways drift toward the wall is not forward');
    pos.x -= 5;
    frame();
    assert.equal(window.__sfTitleKey.result, true);
  });
});

test('a Swarm perk interrupts held motion and its stamped receipt cannot be picked again', t => {
  const oldStyle = globalThis.getComputedStyle;
  t.after(() => {
    if (oldStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = oldStyle;
  });
  globalThis.getComputedStyle = () => ({ visibility: 'visible' });
  withSwarmFlight(({ state, pos, keys, frame }) => {
    state.run.wave = 1;
    readTitleFlight({ swarm: true, watchKeys: true });
    keys.keydown({ code: 'KeyW' });
    state.run.phase = 'draft';
    const hand = { getClientRects: () => [{}], querySelector: () => null };
    document.querySelector = selector => selector.includes('pilotCards') ? hand : null;
    frame();
    assert.deepEqual(window.__sfTitleKey.result, { pick: true });
    keys.keyup({ code: 'KeyW' });
    hand.querySelector = () => ({});
    assert.equal(readTitleFlight({ swarm: true }), false, 'wait for the receipt to leave');
    state.run.phase = 'active';
    state.run.wave = 2;
    pos.x -= 100;
    state.simTime += 5;
    keys.keydown({ code: 'KeyW' });
    frame();
    assert.equal(window.__sfTitleKey.result, false, 'fresh edge after the perk');
    state.simTime += 2;
    pos.x -= 4;
    frame();
    assert.equal(window.__sfTitleKey.result, true);
  });
});

test('a held W against the gatehouse must back clear and drive toward it again', () => {
  withSwarmFlight(({ state, pos }) => {
    const start = readTitleFlight({ swarm: true });
    const fly = (from, backing = false) => readTitleFlight({ swarm: true, moving: true, from, backing });
    assert.equal(fly(start), false);
    state.simTime += 3;
    state.input.moveZ = 0;
    assert.equal(fly(start), false, 'no recovery if the key never arrived');
    state.input.moveZ = 1;
    const blocked = fly(start);
    assert.equal(blocked.backAway, true);
    assert.equal(readTitleFlight({ moving: true, from: start, swarm: false }), false);
    state.input.moveZ = -1;
    assert.equal(fly(blocked, true), false, 'holding S has to clear the wall');
    pos.x += 40;
    const away = fly(blocked, true);
    assert.equal(away.stop.distance, 40);
    assert.equal(fly(away), false, 'reverse does not pass the forward test');
    state.input.moveZ = 1;
    pos.x -= 4;
    assert.equal(fly({ ...away, x: pos.x }), false, 'drift before the new W cannot pass');
    pos.x += 4;
    pos.x += 5;
    assert.equal(fly(away), false, 'coasting backward with W held');
    pos.x -= 10;
    assert.equal(fly(away), true);
  });
});
