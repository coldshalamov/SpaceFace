import { HudDocument } from './helpers/hud-fake-dom.mjs';
// The contacts strip used to rebuild its whole subtree (`innerHTML = ''` + per-row innerHTML +
// per-row addEventListener) on nearly every 5 Hz sample, because its signature guard embedded
// Math.round(dist) / Math.round(closingSpeed) — values that tick constantly while the player flies.
// These tests pin the retained, keyed-row replacement by BEHAVIOUR: the same DOM node objects must
// survive a distance tick, only the changed text may be written, and arrivals/departures/reorders
// must touch only the rows they concern.
import test from 'node:test';
import assert from 'node:assert/strict';

import * as hud from '../src/ui/hud.js';
import { glyphSvg } from '../src/ui/glyphs.js';
import { createBus } from '../src/core/eventBus.js';
import { POWER_SLOT } from '../src/ui/powerRail.js';
import { domKeyEvent } from '../src/systems/input.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { isUiCommandTarget } from '../src/data/inputCapturePredicates.js';
import { installSimCommandSink } from '../src/core/simLaneCommands.js';

test('destroying the HUD releases its event-bus subscriptions', () => {
  const fx = mountHudFixture();
  try {
    assert.ok(fx.activeBusSubscriptions.size > 0, 'fixture mounts HUD event subscriptions');
    fx.hud.destroy();
    assert.equal(fx.activeBusSubscriptions.size, 0,
      `a detached HUD must not retain callbacks on the shared event bus: ${[...fx.activeBusSubscriptions].map((off) => off.event).join(', ')}`);
  } finally {
    fx.restore();
  }
});

test('a distance tick rewrites text in place and never recreates a row', () => {
  const fx = mountHudFixture();
  try {
    fx.step(24);                      // settle: two 5 Hz roster samples
    const before = rows(fx);
    assert.equal(before.length, 5, 'fixture mounts the full five-row cap');
    const beforeDist = distances(fx);

    fx.spy.reset(fx.overview);
    // Five seconds, not one: the roster now reads the shared m/km scale, so a contact already at
    // 3 km only changes its text when it crosses a 0.1 km step. The invariant under test is the
    // retained row and a write only when the displayed text actually changes.
    fx.step(300);
    const after = rows(fx);

    assert.equal(after.length, before.length, 'row count is unchanged while the contact set is');
    for (let i = 0; i < before.length; i++) {
      // Node identity is asserted with assert.ok(a === b) rather than assert.equal throughout this
      // file. On failure node:assert deep-inspects both operands to build a diff, and these shim
      // elements are cyclic parent/child trees: a single failing assert.equal on two roster rows
      // hangs for ~2 minutes and then dies with "Array buffer allocation failed", which reads as CI
      // infrastructure flake instead of "row identity broke" — the one thing this file exists to say.
      assert.ok(after[i] === before[i],
        `row ${i} must be the SAME DOM node object — no teardown, no re-parse, no re-bind`);
    }
    assert.notDeepEqual(distances(fx), beforeDist, 'the moving contacts still report fresh distances');
    assert.equal(fx.overview.rebuildCount, 0, 'the roster subtree is never cleared');

    // A distance span is written only when its displayed text changes; a settled km reading writes
    // nothing. The bound is one write per row per 5 Hz sample, and no other span may be touched.
    assert.ok(fx.spy.count > 0, 'a moving contact still writes its distance');
    assert.ok(fx.spy.count <= 125, `five seconds of 5 Hz x 5 rows is at most 125 writes, got ${fx.spy.count}`);

    for (const row of after) {
      assert.equal(clickListeners(row), 1, 'the click handler is bound once, at row creation');
    }
  } finally {
    fx.restore();
  }
});

test('roster DOM writes stay frame-rate independent at 5 Hz', () => {
  const counts = [];
  for (const fps of [60, 144, 240]) {
    const fx = mountHudFixture();
    try {
      fx.step(fps, fps);              // one second of warm-up, then measure the steady state
      fx.spy.reset(fx.overview);
      fx.step(fps * 2, fps);
      counts.push(fx.spy.count);
      assert.ok(fx.spy.count > 0 && fx.spy.count <= 50,
        `${fps} FPS: 2s of 5 Hz x 5 rows is at most 50 distance writes, got ${fx.spy.count}`);
      assert.equal(fx.overview.rebuildCount, 0, `${fps} FPS: no subtree rebuilds`);
    } finally {
      fx.restore();
    }
  }
  // 2s at 240 FPS is 480 frames; ~50 writes at every rate is the frame-rate independence claim.
  // The residual spread is one 5 Hz sample of accumulator phase, not per-frame work.
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 5,
    `roster DOM work must not scale with frame rate (60/144/240 wrote ${counts.join('/')})`);
});

test('stable active Massline controls do not rewrite their accessible label at HUD cadence', () => {
  const fx = mountHudFixture();
  try {
    fx.state.player.tether = {
      active: true,
      targetId: 'selected',
      phase: 'hold',
      tension: 0.4,
      maxTension: 1,
    };
    fx.step(12); // settle the initial 10 Hz numeric/HUD sample

    // The Line socket is the active Massline accessibility surface. Its tip is derived from
    // the live rail state, so watch the label and tip writes after that state has settled.
    // The Line sits after the five powers (2026-10-22): its socket is POWER_SLOT.line.
    const controls = fx.document.querySelector(`[data-slot="${POWER_SLOT.line}"]`);
    assert.ok(controls, 'the active Cluster exposes its Massline socket');
    assert.equal(controls.getAttribute('tabindex'), '0', 'the socket stays keyboard reachable');
    const labelBefore = controls.getAttribute('aria-label');
    const tipBefore = controls.getAttribute('data-why');
    // Once attached the same key releases the load. Reeling has separate bindings.
    assert.match(labelBefore, /Active.*Let go.*\bF\b.*REEL IN.*PAY OUT/s,
      'the accessible name carries the live release and reel controls');
    assert.match(tipBefore, /Let go.*Release the line.*Press F again to let go/s,
      'the socket explains how to throw the load');

    let ariaLabelWrites = 0;
    let tipWrites = 0;
    const setAttribute = controls.setAttribute.bind(controls);
    controls.setAttribute = (name, value) => {
      if (name === 'aria-label') ariaLabelWrites++;
      if (name === 'data-why') tipWrites++;
      return setAttribute(name, value);
    };
    fx.step(60);

    assert.equal(ariaLabelWrites, 0,
      'an unchanged active Massline must not rewrite the same aria-label ten times per second');
    assert.equal(tipWrites, 0,
      'an unchanged active Massline must not rewrite its explanation at HUD cadence either');
    assert.equal(controls.getAttribute('aria-label'), labelBefore, 'the accessible name still reads the same');
    assert.equal(controls.getAttribute('data-why'), tipBefore, 'the tip still reads the same after sixty steps');
  } finally {
    fx.restore();
  }
});

test('a contact leaving removes only its row; the row that replaces it is the only new node', () => {
  const fx = mountHudFixture({ navigating: true });
  try {
    fx.step(24);
    const before = rowsByName(fx);
    assert.deepEqual(names(fx), ['Selected Wreck', 'Threat One', 'Threat Two', 'Wing Ally', 'Other Wreck'],
      'baseline ordering before the departure');

    fx.entity('threat-2').alive = false;
    fx.step(24);

    const after = rowsByName(fx);
    assert.equal(after.has('Threat Two'), false, 'the departed contact loses its row');
    assert.equal(after.size, 5, 'the cap refills from the overflow band');
    for (const name of ['Selected Wreck', 'Threat One', 'Wing Ally', 'Other Wreck']) {
      assert.ok(after.get(name) === before.get(name),
        `${name} keeps its exact DOM node while a neighbour leaves`);
    }
    assert.ok(after.has('Ambient One'), 'the promoted contact gains a row');
    assert.equal(before.has('Ambient One'), false, 'and it genuinely is a new node');
    assert.equal(fx.overview.querySelector('.sf-overview-footer').textContent, '+1 OTHER',
      'overflow receipt still counts the omitted contacts truthfully');
    assert.equal(fx.overview.rebuildCount, 0, 'a departure is a targeted removal, not a rebuild');
  } finally {
    fx.restore();
  }
});

test('a contact arriving adds one row and leaves the surviving rows untouched', () => {
  const fx = mountHudFixture();
  try {
    // The arrival is a hostile that hunts the player, which makes this a fight; 08 §4 keeps the
    // list off in a fight unless the player pinned it, so the pilot here has pinned it.
    fx.state.settings.ui.overviewOpen = true;
    fx.step(24);
    const before = rowsByName(fx);

    fx.add(ship('threat-3', 3, 120, 'Threat Three', { forcePlayerTarget: true }));
    fx.step(24);

    const after = rowsByName(fx);
    assert.ok(after.has('Threat Three'), 'the arriving contact is rendered');
    assert.equal(before.has('Threat Three'), false, 'and it is the only new node');
    for (const [name, node] of after) {
      if (name === 'Threat Three') continue;
      assert.ok(node === before.get(name), `${name} keeps its exact DOM node across an arrival`);
    }
    assert.equal(fx.overview.rebuildCount, 0, 'an arrival is a targeted insert, not a rebuild');
  } finally {
    fx.restore();
  }
});

test('in a fight a contact row shows range pips and no speed, then calm restores its distance text', () => {
  const fx = mountHudFixture();
  try {
    fx.state.settings.ui.overviewOpen = true;
    fx.step(24);
    const calmRow = rowsByName(fx).get('Threat One');
    assert.ok(calmRow, 'baseline calm row mounts');
    assert.match(distanceOf(calmRow), /^(?:\d+(?:\.\d+)?)\s*(?:m|km)$/, 'calm row carries its distance text');

    // A hostile closing inside weapons range makes the glass a fight: the row must swap
    // its metres and closing-speed numbers for three filled pips, red on the fast close.
    const threat = fx.entity('threat-1');
    threat.pos.x = 200;
    threat.pos.z = 0;
    threat.vel = { x: -80, z: 0 };
    fx.step(60);

    const fightRow = rowsByName(fx).get('Threat One');
    assert.ok(fightRow === calmRow, 'the retained row is repainted in place, not rebuilt');
    const right = fightRow.querySelector('.sf-overview-row__right');
    const distEl = right.children.find((child) => child.getAttribute('aria-label') === 'In gun range');
    assert.ok(distEl, 'fight row carries the pip aria-label instead of a metres aria-label');
    assert.equal(distEl.textContent, '', 'no distance text paints in a fight');
    assert.equal(distEl.childElementCount, 3, 'three pip circles paint');
    for (const pip of distEl.children) {
      assert.equal(pip.style.display, 'inline-block');
      assert.equal(pip.style.width, '6px');
      assert.equal(pip.style.height, '6px');
      assert.equal(pip.style.border, '1px solid currentColor');
      assert.equal(pip.style['border-radius'], '50%');
      assert.equal(pip.style.background, 'currentColor', 'inside gun range every pip is filled');
    }
    assert.match(String(distEl.style.color || ''), /--dp-danger/, 'a fast close turns the pips red');
    assert.equal(right.children.at(-1).textContent, '', 'no closing-speed number paints in a fight');

    // The fight ends: the same retained row rewrites its calm distance text.
    threat.pos.x = 3100;
    threat.pos.z = 0;
    threat.vel = { x: 20, z: 0 };
    fx.step(60);
    const calmAgain = rowsByName(fx).get('Threat One');
    assert.ok(calmAgain === calmRow, 'the row survives the fight round-trip');
    assert.match(distanceOf(calmAgain), /^(?:\d+(?:\.\d+)?)\s*(?:m|km)$/,
      'calm restores the live distance text after pips');
    assert.equal(distEl.style.color || '', '',
      'the calm row drops the fight danger colour instead of staying red');
  } finally {
    fx.restore();
  }
});

test('clicking a row reorders retained nodes and moves the selected class', () => {
  const fx = mountHudFixture({ navigating: true });
  try {
    fx.step(24);
    const before = rowsByName(fx);
    assert.equal(before.get('Selected Wreck').classList.contains('selected'), true);

    let toast = null;
    fx.bus.on('toast', (payload) => { toast = payload; });
    before.get('Threat Two').click();

    // The click handler selects and re-renders synchronously — no extra frame needed.
    assert.equal(fx.state.player.targetId, 'threat-2', 'the retained handler still selects its contact');
    assert.match(toast?.text || '', /Selected target: Threat Two/, 'and still emits the same toast');

    const after = rows(fx);
    assert.deepEqual(names(fx), ['Threat Two', 'Threat One', 'Wing Ally', 'Selected Wreck', 'Other Wreck'],
      'the selected contact is promoted to the top band');
    assert.ok(after[0] === before.get('Threat Two'), 'the promoted row is MOVED, not rebuilt');
    for (const [name, node] of rowsByName(fx)) {
      assert.ok(node === before.get(name), `${name} survives the reorder as the same node`);
    }
    assert.equal(after.filter((row) => row.classList.contains('selected')).length, 1,
      'exactly one row carries the selected class after the swap');
    assert.equal(after[0].classList.contains('selected'), true);
    assert.equal(fx.overview.querySelector('.sf-overview-footer').textContent, '+2 OTHERS',
      'the overflow footer stays last');
    assert.equal(fx.overview.children.at(-1).className, 'sf-overview-footer',
      'the footer is the final child even after rows move');
    assert.equal(fx.overview.rebuildCount, 0, 'a reorder is a set of moves, not a rebuild');
  } finally {
    fx.restore();
  }
});

test('tracked Cinder Contacts keeps the original recoverable hull and both living Wasps above ambient traffic', () => {
  const fx = mountHudFixture();
  try {
    const missionId = 'm_5', sector = 'sector_charon_expanse', markerId = 'aft_1lg7wde';
    const mark = { slot: 1, markerId };
    const active = { id: missionId, status: 'active', storyTag: 'campaign47a:b2:cinder',
      destSectorId: sector, completedTargetSlots: [1], targetEntityIds: [101, 102],
      params: { cinderRouteVersion: 1, cinderTargetOwnerId: missionId, cinderIssuedSlots: [0, 1, 2],
        cinderMarkedWrecks: [mark] } };
    fx.state.world.currentSectorId = sector;
    fx.state.settings.ui.overviewOpen = true;
    fx.state.player.targetId = 101;
    fx.state.ui.trackedMissionId = missionId;
    fx.state.missions.active = [active];
    for (const [id, name, slot] of [[101, 'Cinder One', 0], [102, 'Cinder Three', 2]]) {
      const body = fx.add(ship(id, 3, 3500 + slot * 10, `${name} · marked Wasp`, { forcePlayerTarget: true }));
      Object.assign(body.data, { missionId, missionTargetSlot: slot });
      body.occupantGeneration = id + 1000;
    }
    fx.add(ship('threat-3', 3, 3205, 'Ambient Raider', { forcePlayerTarget: true }));
    const label = 'Cinder Two · marked hull';
    const original = fx.add(wreck(103, 3600, label));
    Object.assign(original, { hull: 1, occupantGeneration: 420 });
    Object.assign(original.data, { markerId, persistenceOwner: 'aftermathWrecks', provenance: { markerId } });
    fx.add(wreck(104, 3570, 'Other marked-looking wreck')).occupantGeneration = 421;
    // Real main mirror has mission records and live incarnations, without the aftermath sector map.
    fx.step(24);
    const card = fx.document.querySelector('.sf-target');
    assert.notEqual(card.style.display, 'none');
    assert.match(card.querySelector('.sf-target__name').textContent, /^Cinder One · marked Wasp/);
    assert.ok(!names(fx).includes('Cinder One · marked Wasp'), 'the roster does not repeat the selected Wasp');
    assert.ok(names(fx).includes('Cinder Three · marked Wasp'));
    assert.equal(rows(fx).length, 5);
    const row = rowsByName(fx).get(label);
    assert.ok(row, 'a real original hull must remain reachable before 3/3');
    assert.ok(!names(fx).includes('Other marked-looking wreck'));
    row.click();
    assert.equal(fx.state.player.targetId, original.id);
    assert.equal(fx.state.ui.trackedMissionId, missionId);
    assert.deepEqual(active.completedTargetSlots, [1]);

    fx.state.player.targetId = 101;
    fx.state.entities.set(original.id, { ...original, occupantGeneration: 422 });
    row.click();
    assert.equal(fx.state.player.targetId, 101, 'a stale row must not select a recycled incarnation');
    fx.state.entities.set(original.id, original);
    mark.disposition = 'stripped';
    fx.step(24);
    assert.ok(!names(fx).includes(label), 'settled evidence loses its objective priority');
  } finally {
    fx.restore();
  }
});

test('pointer selection keeps flight keys live without taking the Contacts dock out of keyboard focus', () => {
  const fx = mountHudFixture();
  try {
    fx.step(24);
    const row = rowsByName(fx).get('Threat Two');
    const dock = fx.document.querySelector('.sf-rightdock');
    const key = (code) => flightKeyDownDescriptor(fx.state, { code, target: fx.document.activeElement, isTrusted: true });
    const host = { state: fx.state, _keys: Object.create(null) };
    assert.equal(dock.getAttribute('tabindex'), '0');
    assert.equal(isUiCommandTarget(row), true, 'pointing at Contacts still cannot control the canvas');

    dock.focus();
    assert.equal(key('KeyA').blocked, true, 'deliberate keyboard focus still belongs to the HUD');
    row.click({ detail: 0 });
    assert.ok(fx.document.activeElement === dock, 'a keyboard-style activation must not drop HUD focus');
    dock.blur();

    const down = row.dispatch('mousedown', { button: 0 });
    if (!down.defaultPrevented) dock.focus(); // Chromium focuses the nearest tabindex ancestor.
    assert.ok(fx.document.activeElement === fx.document.body, 'pointer down must not interrupt held flight keys');
    row.click({ detail: 1 });
    assert.equal(fx.state.player.targetId, 'threat-2');
    for (const code of ['KeyW', 'KeyA', 'KeyF']) domKeyEvent(host, key(code));
    assert.equal(host._keys.KeyW, true);
    assert.equal(host._keys.KeyA, true);
    assert.ok(host._keyEdgeQueue.some(edge => edge.action === 'tether' && edge.pressed === true));

    dock.focus(); // A touch/compatibility click can arrive with the dock already focused.
    row.click({ detail: 1, pointerType: 'touch' });
    assert.ok(fx.document.activeElement === fx.document.body);
    const button = dock.querySelector('button');
    assert.ok(button, 'the dock still has an ordinary selectable button');
    button.focus();
    assert.equal(key('KeyW').blocked, true);
    button.blur();
    fx.document.body.classList.add('ui-live-screen');
    assert.equal(key('KeyF').blocked, true, 'open overlays still capture flight controls');
  } finally {
    fx.restore();
  }
});

test('an explicit Contacts pin opens without a lock before the worker can echo the setting', () => {
  const fx = mountHudFixture();
  const commands = [];
  const uninstall = installSimCommandSink(command => commands.push(command));
  try {
    fx.state.player.targetId = null;
    fx.bus.emit('scan:completed', {});
    assert.equal(fx.overview, null, 'an automatic reveal cannot mount Contacts without a lock');
    fx.bus.emit('ui:toggleOverview');
    assert.equal(fx.state.settings.ui.overviewOpen, true, 'the local HUD sees its deliberate pin immediately');
    assert.ok(fx.overview && names(fx).includes('Other Wreck'));
    rowsByName(fx).get('Other Wreck').click({ detail: 1 });
    assert.ok(commands.some(command => command.kind === 'inputFold' && command.path === 'player.targetId'
      && command.value === 'wreck'), 'the newly visible row selects a real contact through the worker lane');
    fx.bus.emit('ui:toggleOverview');
    assert.equal(fx.overview, null, 'unpin detaches the roster when there is no lock');

    fx.state.entityList = [fx.entity(fx.state.playerId)];
    fx.bus.emit('ui:toggleOverview');
    assert.equal(fx.overview, null, 'a pinned empty neighborhood has no Contacts plate');
    assert.deepEqual(commands.filter(command => command.key === 'settings.ui.overviewOpen').map(command => command.value),
      [true, false, true]);
  } finally {
    uninstall();
    fx.restore();
  }
});

test('the strip renders correctly again after hiding and revealing', () => {
  const fx = mountHudFixture({ navigating: true });
  try {
    fx.step(24);
    const preHideDistance = distanceOf(rowsByName(fx).get('Selected Wreck'));
    for (const contact of fx.contacts) contact.alive = false;
    fx.clock.now += 20000;            // outlast every reveal window
    fx.step(24);
    assert.equal(fx.overview.style.display, 'none', 'an empty on-demand roster hides');

    for (const contact of fx.contacts) contact.alive = true;
    fx.step(24);
    assert.equal(fx.overview.style.display, 'flex', 'a returning contact reveals the roster');
    assert.deepEqual(names(fx), ['Selected Wreck', 'Threat One', 'Threat Two', 'Wing Ally', 'Other Wreck'],
      'the revealed roster is ordered exactly as before');
    for (const row of rows(fx)) {
      assert.equal(clickListeners(row), 1, 'a reveal never re-binds the click handler');
    }
    // Truthful distance on reveal: the text is the live shared m/km reading, within the display's
    // own rounding of the current position (no coarsened hidden value, no frozen text). The shared
    // scale rounds a 3 km gap to 0.1 km, so the string may legitimately equal the pre-hide sample
    // when the wreck only drifted a few metres; the live-reading assertion is the real contract.
    const wreck0 = fx.entity('selected');
    const revealed = distanceOf(rowsByName(fx).get('Selected Wreck'));
    assert.ok(Math.abs(metresOf(revealed) - Math.hypot(wreck0.pos.x, wreck0.pos.z)) <= 60,
      `the revealed row reports the live rounded distance (got ${revealed})`);
  } finally {
    fx.restore();
  }
});

test('a contact changing state replaces its sf-cs-- class instead of stacking one', () => {
  const fx = mountHudFixture();
  try {
    fx.step(24);
    const row = rowsByName(fx).get('Wing Ally');
    const stateEl = row.querySelector('.sf-overview-row__state');
    assert.equal(stateEl.className, 'sf-overview-row__state sf-cs--ally');
    assert.equal(row.querySelector('.sf-overview-row__tier').className, 'sf-overview-row__tier sf-cs--ally');

    const ally = fx.entity('ally');
    ally.team = 3;
    ally.factionId = 'faction_vael';
    ally.data.ai.forcePlayerTarget = true;   // same shape the fixture's threats use
    fx.step(24);

    assert.ok(rowsByName(fx).get('Wing Ally') === row, 'the defecting contact keeps its node');
    assert.equal(stateEl.className, 'sf-overview-row__state sf-cs--hostile',
      'the old state class is replaced, never left beside the new one');
    assert.equal(row.querySelector('.sf-overview-row__tier').className, 'sf-overview-row__tier sf-cs--hostile');
    assert.equal(stateEl.textContent, 'HOSTILE');
  } finally {
    fx.restore();
  }
});

test('a derelict resolving from unscanned to scanned rewrites only its detail line', () => {
  const fx = mountHudFixture({ navigating: true });
  try {
    fx.step(24);
    const before = rowsByName(fx);
    const row = before.get('Selected Wreck');
    assert.equal(row.classList.contains('unscanned'), true);
    assert.equal(row.querySelector('.sf-overview-row__detail').textContent, '??? UNSCANNED');

    const wreckEntity = fx.entity('selected');
    wreckEntity.data.scanned = true;
    wreckEntity.data.weakPoint = 'SPINE';
    wreckEntity.data.manifest = [{ id: 'ore_iron', qty: 4 }];
    fx.step(24);

    assert.ok(rowsByName(fx).get('Selected Wreck') === row, 'the resolving row is the same node');
    assert.equal(row.classList.contains('unscanned'), false, 'the ghost-outline class is removed');
    assert.match(row.querySelector('.sf-overview-row__detail').textContent, /WEAK SPINE/,
      'the manifest line resolves in place');
    assert.equal(fx.overview.rebuildCount, 0);
  } finally {
    fx.restore();
  }
});

test('a contact carrying a hull defId resolves its class glyph through the ship catalogue', () => {
  const fx = mountHudFixture();
  try {
    // Runtime-witness regression (oct18-final-tether-v2): getClassGlyph read SHIP_BY_ID, which
    // hud.js never defined, so every 5 Hz roster sample crashed on any defId-bearing contact —
    // i.e. any spawned NPC hull. The fixture ships deliberately carry no defId so this test is
    // the only row-mapping coverage of that branch.
    fx.entity('threat-1').data.defId = 'ship_wasp';      // visuals.family 'fighter'
    fx.entity('ally').data.defId = 'ship_kestrel';       // visuals.family 'scout'
    fx.step(24);                                         // pre-fix: ReferenceError inside frame()

    const byName = rowsByName(fx);
    assert.equal(classGlyphHtml(byName.get('Threat One')), glyphSvg('fighter', 13),
      'a fighter-family hull draws the fighter class glyph');
    assert.equal(classGlyphHtml(byName.get('Wing Ally')), glyphSvg('scout', 13),
      'a scout-family hull draws the scout class glyph');
    assert.equal(fx.overview.rebuildCount, 0, 'defId rows still sync through the retained path');
  } finally {
    fx.restore();
  }
});

test('the HUD fixture clones DOM state without sharing descendants or listeners', () => {
  const document = new HudDocument({ writeSpy: WRITE_SPY });
  const source = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  source.setAttribute('stroke', 'currentColor');
  source.setAttribute('class', 'original');
  source.classList.add('live');
  source.style.setProperty('--tone', 'cyan');
  source.dataset.kind = 'travel';
  source.id = 'travel';
  source.hidden = true;
  source.innerHTML = '<text>label</text>';
  source.append('tail');
  source.addEventListener('click', () => {});
  document.body.appendChild(source);

  const shallow = source.cloneNode();
  assert.ok(shallow !== source);
  assert.ok(shallow.ownerDocument === document);
  assert.equal(shallow.namespaceURI, source.namespaceURI);
  assert.equal(shallow.tagName, source.tagName);
  assert.equal(shallow.parentNode, null);
  assert.equal(shallow.children.length, 0, 'cloning is shallow by default');
  assert.equal(shallow.innerHTML, '');
  assert.equal(shallow.getAttribute('stroke'), 'currentColor');
  assert.equal(shallow.classList.contains('live'), true, 'copy the current class list');
  assert.equal(shallow.style['--tone'], 'cyan');
  assert.equal(shallow.dataset.kind, 'travel');
  assert.equal(shallow.id, 'travel');
  assert.equal(shallow.hidden, true);
  assert.equal(clickListeners(shallow), 0, 'addEventListener handlers are not cloned');
  shallow.setAttribute('stroke', 'red');
  shallow.classList.remove('live');
  shallow.style.setProperty('--tone', 'red');
  shallow.dataset.kind = 'other';
  assert.equal(source.getAttribute('stroke'), 'currentColor');
  assert.equal(source.classList.contains('live'), true);
  assert.equal(source.style['--tone'], 'cyan');
  assert.equal(source.dataset.kind, 'travel');

  const deep = source.cloneNode(true);
  assert.equal(deep.textContent, 'labeltail');
  assert.equal(deep.innerHTML, source.innerHTML);
  for (let i = 0; i < source.children.length; i++) {
    assert.ok(deep.children[i] !== source.children[i]);
    assert.ok(deep.children[i].parentNode === deep);
    assert.ok(source.children[i].parentNode === source);
  }
  assert.ok(deep.children[0].children[0] !== source.children[0].children[0]);
  deep.children[0].textContent = 'changed';
  deep.children[1].textContent = 'changed';
  assert.equal(source.textContent, 'labeltail', 'element and text descendants are independent');
});

test('the HUD fixture transfers fragment children once and counts element siblings', () => {
  const document = new HudDocument({ writeSpy: WRITE_SPY }), fragment = document.createDocumentFragment();
  const first = document.createElement('i'), second = document.createElement('i');
  fragment.append('lead', first, second);
  const parent = document.createElement('div');
  assert.equal(parent.appendChild(fragment), fragment);
  assert.equal(fragment.childNodes.length, 0);
  assert.equal(parent.childElementCount, 2);
  assert.equal(parent.firstElementChild, first);
  assert.equal(first.parentNode, parent);
  parent.appendChild(fragment);
  assert.equal(parent.childElementCount, 2, 'an emptied fragment cannot duplicate retained nodes');
  const replacement = document.createDocumentFragment();
  replacement.appendChild(second);
  parent.replaceChildren(replacement);
  assert.equal(parent.childElementCount, 1);
  assert.equal(parent.firstElementChild, second);
  assert.equal(first.parentNode, null);
});

// ---------------------------------------------------------------------------------------------
// fixture

function rows(fx) { return fx.overview.querySelectorAll('.sf-overview-row'); }
function names(fx) {
  return rows(fx).map((row) => row.querySelector('.sf-overview-row__name').textContent);
}
function rowsByName(fx) {
  return new Map(rows(fx).map((row) => [row.querySelector('.sf-overview-row__name').textContent, row]));
}
function distanceOf(row) {
  const distance = row.querySelector('.sf-overview-row__right').children
    .find(child => /^\d+(?:\.\d+)? (?:meters|kilometers)$/.test(child.getAttribute('aria-label') || ''));
  assert.ok(distance, 'the contact has a real accessible distance datum');
  return distance.textContent;
}
function metresOf(text) {
  const match = String(text).match(/^(\d+(?:\.\d+)?)\s*(m|km)$/);
  assert.ok(match, `not a player distance: ${JSON.stringify(text)}`);
  return Number(match[1]) * (match[2] === 'km' ? 1000 : 1);
}
function classGlyphHtml(row) { return row.querySelector('.sf-overview-row__left').children[2].innerHTML; }
function distances(fx) { return rows(fx).map(distanceOf); }
function clickListeners(row) { return (row._listeners.get('click') || []).length; }

const WRITE_SPY = {
  root: null,
  count: 0,
  reset(root) { this.root = root; this.count = 0; },
  off() { this.root = null; this.count = 0; },
};

// Navigation suppresses the separate target card for an ordinary wreck.
// In that state Contacts itself displays the selected wreck, including its scan detail.
function mountHudFixture({ navigating = false } = {}) {
  const globals = {
    document: globalThis.document,
    window: globalThis.window,
    performance: globalThis.performance,
    getComputedStyle: globalThis.getComputedStyle,
  };
  WRITE_SPY.off();
  const document = new HudDocument({ writeSpy: WRITE_SPY });
  const ui = document.createElement('div');
  ui.id = 'ui-root';
  const root = document.createElement('div');
  root.id = 'hud';
  ui.appendChild(root);
  document.body.appendChild(ui);
  globalThis.document = document;
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  const clock = { now: 1000 };
  globalThis.performance = { now: () => clock.now };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none'
      ? 'none'
      : (element?.classList?.contains('sf-overview') ? 'flex' : (element?.style?.display || 'block')),
    getPropertyValue: () => '',
  });

  const player = ship('player', 1, 0, 'Player');
  player.pos.x = 0;
  player.hull = player.hullMax = 140;
  player.shield = player.shieldMax = 55;
  player.armorHp = player.armorMax = 30;
  player.energy = player.energyMax = 80;
  player.fuel = player.fuelMax = 100;
  player.maxSpeed = 140;
  player.data.defId = 'hitch';
  player.data.weapons = [];
  const selected = wreck('selected', 3000, 'Selected Wreck');
  const threat1 = ship('threat-1', 3, 3100, 'Threat One', { forcePlayerTarget: true });
  const threat2 = ship('threat-2', 3, 3200, 'Threat Two', { forcePlayerTarget: true });
  const ally = ship('ally', 1, 3300, 'Wing Ally');
  const otherWreck = wreck('wreck', 3400, 'Other Wreck');
  const ambient1 = ship('ambient-1', 0, 3500, 'Ambient One');
  const ambient2 = ship('ambient-2', 0, 3600, 'Ambient Two');
  const contacts = [selected, threat1, threat2, ally, otherWreck, ambient1, ambient2];
  const entityList = [player, ...contacts];
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    player: {
      targetId: selected.id,
      credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900,
      heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, autoFire: false },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: navigating ? { waypoint: { kind: 'navigation', label: 'Helios Beacon', pos: { x: 900, z: 0 } } } : {},
    world: { currentSectorId: 'helios', scanPings: {} },
    simTime: 0, tick: 0,
  };
  const bus = createBus();
  const activeBusSubscriptions = new Set();
  const busOn = bus.on.bind(bus);
  bus.on = (event, listener, options) => {
    const rawOff = busOn(event, listener, options);
    const trackedOff = () => {
      activeBusSubscriptions.delete(trackedOff);
      return typeof rawOff === 'function' ? rawOff() : undefined;
    };
    trackedOff.event = event;
    activeBusSubscriptions.add(trackedOff);
    return trackedOff;
  };
  const mounted = hud.createHud({
    state,
    bus,
    helpers: { worldToScreen: () => ({ x: 960, y: 540, onScreen: true }) },
  }, null);

  const fx = {
    state, bus, hud: mounted, document, contacts, clock, spy: WRITE_SPY, activeBusSubscriptions,
    get overview() { return document.querySelector('.sf-overview'); },
    entity(id) { return state.entities.get(id); },
    add(entity) {
      state.entityList.push(entity);
      state.entities.set(entity.id, entity);
      contacts.push(entity);
      return entity;
    },
    step(frames, fps = 60) {
      for (let i = 0; i < frames; i++) {
        state.simTime += 1 / fps;
        state.tick += 1;
        for (const contact of contacts) contact.pos.x += contact.vel.x / fps;
        clock.now += 1000 / fps;
        mounted.frame(1 / fps);
      }
    },
    restore() {
      WRITE_SPY.off();
      globalThis.document = globals.document;
      globalThis.window = globals.window;
      globalThis.performance = globals.performance;
      globalThis.getComputedStyle = globals.getComputedStyle;
    },
  };
  return fx;
}

function ship(id, team, x, callsign, ai = {}) {
  return {
    id, type: 'ship', alive: true, team, factionId: team === 3 ? 'faction_vael' : null,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, shield: 30, shieldMax: 30, armorHp: 20, armorMax: 20,
    data: { callsign, ai: { lawful: false, ...ai }, weapons: [] },
  };
}

function wreck(id, x, callsign) {
  return {
    id, type: 'wreck', alive: true, team: 0,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 10,
    data: { callsign, scanned: false },
  };
}
