import assert from 'node:assert/strict';
import test from 'node:test';

import { BINDINGS } from '../src/ui/bindings.js';
import { createUiInput } from '../src/ui/input.js';
import * as targetPanel from '../src/ui/targetPanel.js';

function entity(id, type, data = {}) {
  return {
    id,
    type,
    alive: true,
    data,
    pos: { x: 20, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 8,
  };
}

function installDomHarness() {
  const listeners = new Map();
  const body = { tagName: 'BODY', isContentEditable: false };
  globalThis.document = {
    activeElement: body,
    body,
    documentElement: { classList: { add() {}, remove() {} } },
    addEventListener(type, handler, options) {
      const capture = options === true || !!(options && options.capture);
      const list = listeners.get(type) || [];
      list.push({ handler, capture });
      listeners.set(type, list);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((entry) => entry.handler !== handler));
    },
    getElementById() { return null; },
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
  };
  return listeners;
}

function press(listeners, key, code) {
  const event = {
    key,
    code,
    target: globalThis.document.body,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() {},
  };
  const keydowns = listeners.get('keydown') || [];
  for (const { handler } of keydowns) handler(event);
  return event;
}

function inputHarness({
  selectedTarget = null,
  earlierTetherTarget = null,
  tetherTarget = null,
  tetherDefId = 'tether_standard',
} = {}) {
  const listeners = installDomHarness();
  const player = entity('player', 'ship');
  const entities = new Map([[player.id, player]]);
  if (selectedTarget) entities.set(selectedTarget.id, selectedTarget);
  if (earlierTetherTarget) entities.set(earlierTetherTarget.id, earlierTetherTarget);
  if (tetherTarget) entities.set(tetherTarget.id, tetherTarget);
  const attachments = {};
  if (earlierTetherTarget) {
    attachments.earlier = {
      id: 'earlier',
      state: 'active',
      ownerId: player.id,
      targetId: earlierTetherTarget.id,
      defId: 'tether_standard',
    };
  }
  if (tetherTarget) {
    attachments.tether = {
      id: 'tether',
      state: 'active',
      ownerId: player.id,
      targetId: tetherTarget.id,
      defId: tetherDefId,
    };
  }
  const state = {
    mode: 'flight',
    ui: {},
    playerId: player.id,
    player: { targetId: selectedTarget ? selectedTarget.id : null },
    entities,
    entityList: [...entities.values()],
    combat: { attachments: { byId: attachments } },
  };
  const events = [];
  const bus = {
    on() { return () => {}; },
    emit(name, payload) { events.push({ name, payload }); },
  };
  const screenManager = {
    isOpen() { return false; },
    getActiveScreenDef() { return null; },
    pushScreen() {},
    popScreen() {},
  };
  const input = createUiInput({ state, bus, registry: { get() { return null; } } }, screenManager);
  return { events, input, listeners };
}

function latestToast(events) {
  const item = events.findLast((event) => event.name === 'toast');
  return item && item.payload ? String(item.payload.text || '') : '';
}

test('target panel identifies a mineable asteroid by geological name and interaction class', () => {
  const rock = entity('rock', 'asteroid', { typeId: 'ast_metallic' });
  assert.equal(targetPanel.targetDisplayName(rock), 'Metallic Asteroid');
  assert.equal(typeof targetPanel.targetInteractionClass, 'function');
  // The class line reports what is INSIDE the body, not the verb restated next to a name that
  // already said "Metallic Asteroid". Derived from the type's own ore table, heaviest first,
  // then the type's rock trait: how the cut will behave.
  assert.equal(targetPanel.targetInteractionClass(rock),
    'Mineable · Iron Ore / Copper Ore / Titanium Ore · Dense Veins');
});

test('the class line is the yield mix for every rock type, and falls back when the type is unknown', () => {
  const yields = (typeId) => targetPanel.targetInteractionClass(
    entity('rock', 'asteroid', { typeId }),
  );
  assert.equal(yields('ast_common_rock'), 'Mineable · Silicate Rock / Iron Ore · Fractured Shell');
  assert.equal(yields('ast_icy'), 'Mineable · Water Ice / Ice Volatiles · Cryo Crust');
  assert.equal(yields('ast_gas_cloud'), 'Mineable · Hydrogen Gas / Helium-3 · Pressurized Plume');
  assert.equal(yields('ast_rare_exotic'),
    'Mineable · Platinoid Ore / Phosphor Crystal / Xenium · Exotic Core');
  // An untyped body keeps the honest generic rather than printing "Yields undefined".
  assert.equal(yields('ast_not_a_real_type'), 'Mineable');

  // The mix is ordered by what mining will actually release, not alphabetically: the heaviest
  // commodity leads on every type that has one.
  for (const typeId of ['ast_common_rock', 'ast_metallic', 'ast_icy', 'ast_crystalline',
    'ast_gas_cloud', 'ast_rare_exotic']) {
    const line = yields(typeId);
    assert.ok(line.startsWith('Mineable · '), `${typeId} keeps the affordance: ${line}`);
    assert.ok(line.split(' / ').length >= 2, `${typeId} names a mix, not one token: ${line}`);
  }
});

test('flight Tab and Backspace stay out of DOM focus; selection is a flight-input edge, not a UI intent', () => {
  const h = inputHarness();
  assert.equal(press(h.listeners, 'Tab', 'Tab').defaultPrevented, true);
  assert.equal(press(h.listeners, 'Backspace', 'Backspace').defaultPrevented, true);
  assert.equal(h.events.some((event) => event.name === 'ui:cycleTarget' || event.name === 'ui:clearTarget'), false);
  h.input.dispose();
});

test('selected ordinary wreck is labeled salvage and B explains the salvage verb', () => {
  const wreck = entity('wreck', 'wreck', { parentType: 'hull', scanned: true });
  assert.equal(targetPanel.targetDisplayName(wreck), 'Wreckage');
  assert.equal(typeof targetPanel.targetInteractionClass, 'function');
  assert.equal(targetPanel.targetInteractionClass(wreck), 'Salvage');

  const h = inputHarness({ selectedTarget: wreck });
  const event = press(h.listeners, BINDINGS.drill.label, BINDINGS.drill.code);
  const toast = latestToast(h.events);
  assert.equal(event.defaultPrevented, true);
  assert.match(toast, /B drills asteroids/i);
  assert.match(toast, /mining control.*salvage this wreck/i);
  h.input.dispose();
});

test('active unstable reactor wreck massline is labeled hazardous salvage and B warns it can explode', () => {
  const reactor = entity('reactor', 'wreck', {
    parentType: 'reactor',
    unstableReactor: { dueAt: 120, vented: false },
    scanned: true,
  });
  assert.equal(targetPanel.targetDisplayName(reactor), 'Unstable Reactor Wreck');
  assert.equal(typeof targetPanel.targetInteractionClass, 'function');
  assert.equal(targetPanel.targetInteractionClass(reactor), 'Hazardous Salvage');

  const h = inputHarness({
    tetherTarget: reactor,
  });
  press(h.listeners, BINDINGS.drill.label, BINDINGS.drill.code);
  const toast = latestToast(h.events);
  assert.match(toast, /hazardous reactor/i);
  assert.match(toast, /explode/i);
  assert.match(toast, /B drills asteroids/i);
  assert.match(toast, /mining control.*salvage/i);
  h.input.dispose();
});

test('an active asteroid massline keeps drill authority when a wreck is selected', () => {
  const asteroid = entity('latched-rock', 'asteroid', { typeId: 'ast_metallic' });
  const wreck = entity('selected-wreck', 'wreck', { parentType: 'hull' });
  const h = inputHarness({ selectedTarget: wreck, tetherTarget: asteroid });

  press(h.listeners, BINDINGS.drill.label, BINDINGS.drill.code);

  assert.deepEqual(
    h.events.filter((event) => event.name === 'drill:approachRequested').map((event) => event.payload),
    [{ asteroidId: asteroid.id, attachmentId: 'tether' }],
  );
  assert.equal(h.events.some((event) => event.name === 'toast'), false);
  h.input.dispose();
});

test('legacy asteroid Massline keeps accurate drill guidance but does not request an unavailable winch', () => {
  const asteroid = entity('legacy-rock', 'asteroid', { typeId: 'ast_metallic' });
  const h = inputHarness({ tetherTarget: asteroid, tetherDefId: 'attachment_massline' });

  press(h.listeners, BINDINGS.drill.label, BINDINGS.drill.code);

  assert.equal(h.events.some((event) => event.name === 'drill:approachRequested'), false);
  assert.match(latestToast(h.events), /legacy line has no drill winch/i);
  assert.match(latestToast(h.events), /relatch with the standard line/i);
  h.input.dispose();
});

test('B with no rock in reach says to fly up to one', () => {
  const h = inputHarness();
  press(h.listeners, BINDINGS.drill.label, BINDINGS.drill.code);
  assert.match(latestToast(h.events), /No rock in reach\. Fly up to an asteroid and press B to set the rover down\./i);
  h.input.dispose();
});

test('object readout advertises only finite whole cargo quantities and an honest mass', () => {
  const stateFor = (e) => ({ entities: new Map([[e.id, e]]), entityList: [e], player: {}, playerId: 'player' });
  const lineFor = (e, extra = {}) =>
    targetPanel.objectInfoLine(Object.assign(e, extra), stateFor(e), {}, 50);

  const wreck = entity('w1', 'wreck', {
    salvagePool: {
      cmdty_ore_iron: 4,
      cmdty_nan: NaN,
      cmdty_inf: Infinity,
      cmdty_str: '9',
      cmdty_zero: 0,
    },
  });
  const line = lineFor(wreck);
  assert.match(line, /Iron Ore ×4/, `whole finite pool entries advertise: ${line}`);
  assert.ok(!/Infinity|NaN/.test(line), `malformed quantities are never printed: ${line}`);

  const ghost = entity('w2', 'wreck', {
    salvagePool: { cmdty_inf: Infinity, cmdty_str: '9', cmdty_zero: 0 },
  });
  const ghostLine = lineFor(ghost);
  assert.ok(!/Holds/.test(ghostLine), `no Holds line when every quantity is malformed: ${ghostLine}`);
  assert.match(ghostLine, /Salvageable/, `the wreck still reports its honest class: ${ghostLine}`);

  const frac = entity('w3', 'payload', { salvagePool: { cmdty_ore_iron: 2.7 } });
  const fracLine = lineFor(frac);
  assert.match(fracLine, /Iron Ore ×2/,
    `a fractional pool advertises the actual whole units only: ${fracLine}`);

  const pod = entity('p1', 'pickup', { commodityId: 'cmdty_ore_iron', amount: Infinity });
  const podLine = lineFor(pod);
  assert.match(podLine, /Holds Iron Ore(?! ×)/,
    `a malformed amount shows the commodity without a count: ${podLine}`);
  assert.ok(!/Infinity/.test(podLine));

  const station = entity('s1', 'station', {});
  const stationLine = lineFor(station, { mass: 5000 });
  assert.match(stationLine, /Mass 5000/, `a finite actual mass prints plainly: ${stationLine}`);
  assert.ok(!/\d+t\b/.test(stationLine), `no invented tonnes unit: ${stationLine}`);

  const badMass = entity('s2', 'station', {});
  const badLine = lineFor(badMass, { mass: Infinity });
  assert.ok(!/Mass|Infinity/.test(badLine), `non-finite mass prints nothing: ${badLine}`);
});

test('a held throwable does not duplicate the world throw cue in its target readout', async () => {
  const wreck = { ...entity('held-wreck', 'wreck', { scanned: true }), mass: 400 };
  const other = { ...entity('other-rock', 'asteroid'), mass: 220 };
  const player = entity('player', 'ship');
  const entities = new Map([[player.id, player], [wreck.id, wreck], [other.id, other]]);
  const base = {
    mode: 'flight', entities, entityList: [player, wreck, other],
    player, playerId: player.id, ui: {}, settings: { input: { device: 'keyboard' } },
  };

  {
    // There is no throw (owner ruling 2026-12-13). F lets go of the held body only.
    player.tether = { active: true, targetId: other.id };
    const aimed = targetPanel.objectInfoLine(wreck, { ...base }, {}, 50);
    assert.doesNotMatch(aimed, /THROW|LET GO/, `another body never offers to release the held one: ${aimed}`);

    player.tether = { active: true, targetId: wreck.id };
    assert.equal(targetPanel.heldThrowCueOwnsTargetVerb(base, wreck), true);
    const line = targetPanel.objectInfoLine(wreck, { ...base }, {}, 50);
    assert.doesNotMatch(line, /THROW|LET GO/, `the held body's card leaves the verb to the world tag: ${line}`);

    // Outside Adventure the readout keeps the release press.
    const swarm = { ...base, run: { kind: 'survival', phase: 'wave', ruleset: 'swarm' } };
    assert.equal(targetPanel.heldThrowCueOwnsTargetVerb(swarm, wreck), false);
    assert.match(targetPanel.objectInfoLine(wreck, swarm, {}, 50), /LET GO/);
  }

  {
    // Roped to a big ore rock as an anchor: the world tag names F's release, and the
    // readout still tells the player the beam can mine the rock they are holding.
    const ore = { ...entity('held-ore', 'asteroid', { typeId: 'ast_metallic' }), mass: 9000 };
    entities.set(ore.id, ore);
    const mining = { ...base, entityList: [player, wreck, other, ore] };
    player.data = { miningBeam: { tierId: 'beam_mk1', range: 500 } };
    player.tether = null;
    const loose = targetPanel.objectInfoLine(ore, mining, player, 50);
    assert.match(loose, /· mine ·/, `an un-held ore rock in range names the beam: ${loose}`);
    player.tether = { active: true, targetId: ore.id };
    assert.equal(targetPanel.heldThrowCueOwnsTargetVerb(mining, ore), true);
    const held = targetPanel.objectInfoLine(ore, mining, player, 50);
    assert.match(held, /· mine ·/, `the held ore rock keeps its mine prompt: ${held}`);
    assert.doesNotMatch(held, /THROW|LET GO/, `the release press stays on the world tag: ${held}`);
    player.tether = null;
    player.data = {};
  }
});

test('the target panel keeps asset admission in diagnostics at every stage', () => {
  const stateFor = (e) => ({ entities: new Map([[e.id, e]]), entityList: [e], player: {}, playerId: 'player' });
  const ship = entity('npc', 'ship', { name: 'Inspection Tender' });
  for (const stage of ['pending', 'unavailable', 'ready']) {
    ship.presentationAdmission = stage;
    assert.equal(targetPanel.targetDisplayName(ship), 'Inspection Tender');
    assert.equal(targetPanel.objectInfoLine(ship, stateFor(ship), {}, 50), '');
  }
});
