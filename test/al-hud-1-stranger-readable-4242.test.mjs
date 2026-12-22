// R429 Node layout-contract substitutes: these do not measure browser rectangles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as hud from '../src/ui/hud.js';
import { createToasts } from '../src/ui/toasts.js';
import { ui as uiRoot } from '../src/ui/uiRoot.js';
import { createBus } from '../src/core/eventBus.js';
import { mulberry32 } from '../src/core/rng.js';
import { createRunState } from '../src/core/runState.js';
import { targetDisplayName, wingLineFor, objectInfoLine, targetIntelReadout, createTargetPanel } from '../src/ui/targetPanel.js';
import { mountRacingHud } from '../src/ui/racingHud.js';
import { targetFrameHtml } from '../src/ui/views/targetFrame.js';
import { injectHudCss } from '../src/ui/views/hudStyles.js';
import { injectOrreryShipworks } from '../src/ui/orrery/shipworksLayouts.js';
import { shipworksHullName } from '../src/ui/station/screens/shipworks.js';
import { SHIPS } from '../src/data/ships.js';
import { createMarketNews } from '../src/ui/marketNews.js';

test('technical wing identities resolve names or stable unit codes without losing tactics', () => {
  const member = ship(2, 3, 100, 'CUTLASS', { squadId: 'zone_ceres_derelict', combatDoctrineId: 'mine_layer_wake' });
  member.data.combat = { targetId: 1 };
  const state = { meta: { seed: 4242 }, playerId: 1, world: { currentSectorId: 'sector_ceres' } };
  const line = wingLineFor(member, 1, state);
  for (const text of ['THE ABANDONED DRILLER', 'AREA DENIAL', 'TRACKING YOU']) assert.ok(line.includes(text), line);
  assert.doesNotMatch(line, /ZONE_CERES_DERELICT/);
  assert.ok(line.length <= 64);
  assert.equal(targetIntelReadout(member, null, state, 100).wing, line, 'live intel passes state');
  member.data.ai.squadId = 'wolfpack-3';
  assert.match(wingLineFor(member, 1), /WOLFPACK-3/);
  for (const id of ['sq-77f3c2a19b04d1e0', 'unknown_technical_squad', 'zone_missing', 'squad-429-3', '429003']) {
    member.data.ai.squadId = id;
    const result = wingLineFor(member, 1);
    assert.match(result, /^WING [0-9A-Z]{4} · AREA DENIAL · TRACKING YOU$/);
    assert.equal(wingLineFor(structuredClone(member), 1), result);
  }
  member.data.ai.squadId = 'A very long authored squadron designation '.repeat(5);
  assert.ok(wingLineFor(member, 1).length <= 64);
  assert.match(wingLineFor(member, 1), /AREA DENIAL · TRACKING YOU$/);
  delete member.data.ai.squadId;
  assert.equal(wingLineFor(member, 1), null);
});

test('a selected physical work-site remains named and ranged during its active waypoint', () => {
  const fx = mountHudFixture();
  try {
    const buoy = fx.add({ id: 'buoy44c', type: 'payload', alive: true, team: 2,
      pos: { x: 135, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
      data: { name: '44-C loose lane buoy', scanLabel: '44-C LOOSE LANE BUOY', worldSiteTargetable: true } });
    fx.state.nav.waypoint = { label: '44-C loose lane buoy', targetEntityId: buoy.id, pos: { ...buoy.pos } };
    fx.state.player.targetId = buoy.id;
    fx.step(60);
    const panel = fx.document.querySelector('.sf-target');
    assert.notEqual(panel.style.display, 'none');
    assert.match(panel.querySelector('.sf-target__name').textContent, /44-C LOOSE LANE BUOY/i);
    assert.equal(panel.querySelector('.sf-target__dist').textContent, '135 m');

    // A hull hit flips the glass to a fight (the real attention producer): the card
    // drops its metres, and calm brings them back when the window expires.
    fx.bus.emit('combat:damage', { targetId: fx.state.playerId, hullDamage: 1 });
    fx.step(60);
    assert.equal(panel.querySelector('.sf-target__dist').textContent, '', 'no metres on the target card in a fight');
    fx.step(600);
    assert.equal(panel.querySelector('.sf-target__dist').textContent, '135 m', 'calm restores the card distance');

    buoy.data.worldSiteTargetable = false;
    fx.step(60);
    assert.equal(panel.style.display, 'none', 'unrelated neutral payloads keep the quiet route policy');
  } finally { fx.hud.destroy(); fx.restore(); }
});

test('readable contact facts preserve authored names, quantities, legality and unresolved wreck privacy', () => {
  const fx = mountHudFixture();
  try {
    const snapshot = (state = fx.state) => {
      const stations = [
        { type: 'station', data: { stationId: 'station_helios', name: 'station_helios' } },
        { type: 'station', data: { stationId: 'station_old_missing' } },
        { type: 'station', data: { isGate: true, name: 'station_missing' } },
      ];
      assert.deepEqual(stations.map(targetDisplayName), ['Helios Station', 'Station', 'Jump Gate']);
      for (const name of ['CUTLASS', 'SCREEN-2', 'wolfpack-3', 'My_authored_name']) {
        assert.equal(targetDisplayName({ type: 'ship', data: { name, ai: { squadId: name } } }), name);
      }
      const contact = ship('threat-1', 3, 3100, null);
      contact.data = { name: 'ship_removed_hull', defId: SHIPS[0].id, role: 'unknown_role_429', ai: {} };
      assert.equal(targetDisplayName(contact), SHIPS[0].name);
      const pickup = { id: 99, type: 'pickup', data: { commodityId: 'cmdty_missing_429', amount: 7, legality: 'restricted' } };
      const facts = objectInfoLine(pickup, state, fx.entity('player'), 100);
      assert.match(facts, /Unidentified cargo ×7/);
      assert.match(facts, /Restricted cargo/);
      assert.doesNotMatch(facts, /cmdty_missing/);
      const pool = { ...pickup, type: 'wreck', data: { salvagePool: { cmdty_missing_429: 9 }, legality: 'contraband' } };
      assert.match(objectInfoLine(pool, fx.state, fx.entity('player'), 100), /Unidentified cargo ×9.*Contraband/);
      const manifest = hud.manifestSummary({ data: { manifest: [{ id: 'cmdty_missing_429', qty: 11 }] } });
      assert.match(manifest, /Unidentified cargo ×11/);
      return [...stations.map(targetDisplayName), targetDisplayName(contact), facts, manifest];
    };
    const first = snapshot();
    const equivalent = { ...fx.state, meta: { seed: 4242 }, rng: mulberry32(4242) };
    assert.deepEqual(snapshot(equivalent), first, 'equivalent seed-4242 presentation is deterministic');
    const hidden = fx.entity('wreck');
    delete hidden.data.callsign;
    hidden.data.name = 'Hidden manifest owner'; hidden.data.scanLabel = 'Secret cargo';
    fx.entity('threat-1').data.callsign = null;
    fx.entity('threat-1').data.role = 'internal_role_429';
    fx.entity('threat-1').data.defId = SHIPS[0].id;
    fx.step(24);
    const names = fx.overview.querySelectorAll('.sf-overview-row__name').map((node) => node.textContent);
    assert.ok(names.includes('Derelict'), 'unscanned wreck has no authored or scan identity leak');
    assert.ok(names.includes(SHIPS[0].name), 'roster uses the target presenter');
    assert.ok(!names.some((name) => /internal_role|Hidden manifest|Secret cargo/.test(name)));
    assert.equal(targetDisplayName({ type: 'wreck', data: { callsign: 'SCREEN-2', scanLabel: 'Secret cargo' } }, { concealWreck: true }), 'SCREEN-2', 'public callsign survives before scanning');
    const panel = createTargetPanel({ state: fx.state, bus: fx.bus, helpers: {} });
    fx.state.player.targetId = 'threat-1';
    panel.update({ slow: true });
    assert.doesNotMatch(panel.el.textContent, /internal_role_429/);
      assert.equal(panel.el.querySelector('.sf-target__triangle').style.display, 'flex');
  } finally { fx.hud.destroy(); fx.restore(); }
});

test('compact tape moves only on parent changes and retains actions, visibility and cleanup', () => {
  const fx = mountHudFixture();
  let tape;
  try {
    const root = fx.document.body;
    const dock = root.querySelector('.sf-rightdock');
    const children = [...dock.children];
    const pushed = [];
    let open = false;
    const beforeListeners = fx.activeBusSubscriptions.size;
    tape = mountRacingHud({ root, state: fx.state, bus: fx.bus,
      screens: { isOpen: () => open, pushScreen: (id) => pushed.push(id) } });
    tape.frame(fx.state);
    // Live rule (since the HUD-2 utility-row work): hud.js always builds #sf-visor-utility-row,
    // and racingHud.js syncParent docks the compact tape in that row in desktop visor mode.
    // .sf-rightdock is only the fallback host when no utility row exists.
    const utilityRow = root.querySelector('#sf-visor-utility-row');
    assert.ok(utilityRow, 'the real HUD builds the visor utility row');
    const host = utilityRow;
    const panel = fx.document.getElementById('race-tape');
    assert.ok(panel, 'the compact tape mounts');
    assert.equal(panel.parentNode, host, 'desktop visor mode docks the tape in the visor utility row');
    assert.deepEqual([...dock.children], children, 'the rightdock itself is untouched');
    let moves = 0;
    const insert = host.insertBefore.bind(host);
    host.insertBefore = (...args) => { moves++; return insert(...args); };
    tape.frame(fx.state); tape.frame(fx.state);
    assert.equal(moves, 0, 'unchanged frames never move the tape');
    assert.equal(root.querySelectorAll('#race-tape').length, 1);
    // Live rule (since the circuits move): Circuits lives in Pause and Title, not on the
    // flight HUD. The tape's named actions are the Camera view options trigger and the
    // View <steering mode> verb. Keyboard activation keeps focus; pointer activation blurs.
    const buttons = panel.querySelectorAll('button');
    const options = buttons.find((button) => button.textContent === 'Camera view');
    const view = buttons.find((button) => button.title === 'Toggle chase / overhead camera');
    assert.ok(options && view, 'the compact controls expose their named actions');
    assert.ok(!buttons.some((button) => button.textContent === 'Circuits'),
      'Circuits lives in Pause and Title, not on the flight HUD');
    options.click(0);assert.equal(options.getAttribute('aria-expanded'), 'true');
    const steeringBefore = fx.state.settings.gameplay.steeringView;
    view.focus(); view.click(0);
    assert.ok(fx.document.activeElement === options,
      'activating a verb inside the open sheet closes it and returns focus to the trigger');
    assert.notEqual(fx.state.settings.gameplay.steeringView, steeringBefore,
      'the view verb toggles the steering camera');
    view.click(1);
    assert.ok(view.blurred, 'pointer activation blurs');
    fx.state.missions.active = [{ id: 'race429', type: 'race', status: 'active', params: { racingContractId: '429' } }];
    tape.frame(fx.state); // Same simTime: ownership must reconcile ahead of telemetry throttle.
    assert.ok(panel.parentNode === root);
    assert.equal(panel.dataset.compact, 'false');
    fx.state.missions.active = [];
    tape.frame(fx.state);
    assert.equal(panel.parentNode, host, 'no active race re-docks the tape in the utility row');
    fx.clock.now += 300; // past the 250 ms utility-row re-lookup throttle in syncParent
    utilityRow.remove();
    dock.remove();
    tape.frame(fx.state);
    assert.ok(panel.parentNode === root, 'with neither row nor dock the tape falls back to the root');
    const replacement = fx.document.createElement('div'); replacement.className = 'sf-rightdock';
    root.appendChild(replacement); tape.frame(fx.state);
    assert.ok(replacement.firstChild === panel, 'reconstruction reacquires the new dock as the fallback host');
    fx.bus.emit('combat:fire', { ownerId: fx.state.playerId }); tape.frame(fx.state);
    assert.equal(panel.dataset.combatLock, 'true');
    assert.equal(panel.querySelector('.race-tape-actions').inert, true);
    open = true; tape.frame(fx.state); assert.equal(panel.hidden, true);
    open = false; fx.state.ui.docked = true; tape.frame(fx.state); assert.equal(panel.hidden, true);
    fx.state.ui.docked = false; fx.state.render = { photoMode: { active: true } };
    tape.frame(fx.state); assert.equal(panel.hidden, true);
    fx.state.render.photoMode.active = false;
    fx.state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }); fx.state.run.phase = 'active';
    tape.frame(fx.state); assert.equal(panel.hidden, true, 'sealed runs suppress controls');
    tape.dispose(); tape = null;
    assert.ok(panel.parentNode === null);
    assert.equal(fx.activeBusSubscriptions.size, beforeListeners, 'all tape listeners unsubscribe');
  } finally { tape?.dispose(); fx.hud.destroy(); fx.restore(); }
});

function rule(css, selector) {
  const blocks = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((match) => match[1].trim().split(',').map((s) => s.trim()).includes(selector));
  assert.ok(blocks.length, `production CSS rule exists: ${selector}`);
  return blocks.at(-1)[2];
}

for (const [width, height] of [[1280, 720], [1920, 1080]]) {
  test(`${width}x${height}: Node layout-contract substitute for bounded stack and full weapon labels`, () => {
    const fx = mountHudFixture(width, height);
    let tape;
    try {
      fx.entity('selected').data.scanLabel = 'A very long target and cargo contact label '.repeat(8);
      fx.entity('threat-1').data.ai.squadId = 'zone_ceres_derelict';
      fx.state.settings.ui.overviewOpen = true;
      fx.document.querySelector('.sf-radar').click();
      assert.equal(fx.document.querySelector('.sf-radar').getAttribute('aria-pressed'), 'true',
        'a click on the minimap switches it to survey range in place');
      fx.step(24);
      const at = fx.state.simTime;
      injectHudCss();
      tape = mountRacingHud({ root: fx.document.body, state: fx.state, bus: fx.bus }); tape.frame(fx.state);
      const dock = fx.document.querySelector('.sf-rightdock');
      assert.equal(dock.getAttribute('tabindex'), '0');
      assert.equal(dock.getAttribute('aria-label'), 'Contacts and flight controls');
      // Live rule: the tape docks in #sf-visor-utility-row when the HUD builds one
      // (desktop visor mode); .sf-rightdock is the fallback host only.
      const tapeHost = fx.document.getElementById('sf-visor-utility-row') || dock;
      assert.equal(fx.document.getElementById('race-tape').parentNode, tapeHost,
        'the tape docks in the visor utility row when the HUD builds one, else the rightdock');
      assert.ok(fx.overview.querySelectorAll('.sf-overview-row').length >= 3, 'populated roster within viewport cap');
      assert.equal(fx.state.simTime, at, 'presentation does not tick simulation');
      const css = fx.document.getElementById('sf-hud-style').textContent;
      // One-owner layout (mobileFlightLayouts.js owns mobile placement; the compact tape grid
      // moved to systems/mobile/styles.js) — the dock's anchor is DOM-asserted above, and the
      // readability contracts this subtest guards live in the panel's own rules.
      // The target-panel concision overrides (owner 2026-10-27: the readout was a wall of text)
      // live in styles/hud.css so the injected base keeps its single writer.
      const hudCss = readFileSync(new URL('../styles/hud.css', import.meta.url), 'utf8');
      for (const cls of ['sf-target__name', 'sf-target__idbits', 'sf-target__intent', 'sf-target__object', 'sf-overview-footer']) {
        assert.match(rule(hudCss, `.sf-hudpanel .${cls}`), /overflow-wrap:\s*anywhere/);
      }
      const html = targetFrameHtml();
      assert.match(html, /aria-label="Weapon effect"/);
      for (const [family, cls, letter] of [['Energy', 'e', 'E'], ['Kinetic', 'k', 'K'], ['Explosive', 'x', 'X']]) {
        assert.match(html, new RegExp(`sf-tri--${cls}" tabindex="0" role="img" aria-label="[^"]+" data-why="${family}"`));
        assert.match(html, new RegExp(`sf-tri--${cls}"[^>]*><span class="sf-tri__k">${letter}</span>`));
      }
      assert.match(html, /sf-tri__fill/);
      assert.match(rule(css, '.sf-target__triangle'), /display:flex/);
      assert.match(rule(hudCss, '.sf-hudpanel .sf-target__triangle'), /flex-wrap:\s*nowrap/);
      assert.doesNotMatch(rule(css, '.sf-tri__k'), /width:8px/);
    } finally { tape?.dispose(); fx.hud.destroy(); fx.restore(); }
  });
}

test('Shipworks roster uses separate automatic flow rows and safe saved-hull labels', () => {
  const fx = mountHudFixture();
  try {
    injectOrreryShipworks(fx.document);
    const css = fx.document.getElementById('sf-orrery-shipworks').textContent;
    const w = 'html body #screens > .sx-berth.orr-station .sx-sw';
    // Live rule (since b3726ec0a): fleet rail rows are a 30 px hull-thumbnail lane plus the
    // copy column — grid-template-columns:30px minmax(0,1fr) — so the body and price copy
    // live in column 2 while the thumbnail spans both rows in column 1.
    assert.match(rule(css, `${w} .sx-sw-row`), /grid-template-columns:30px minmax\(0,1fr\); column-gap:10px; row-gap:3px/);
    assert.match(rule(css, `${w} .sx-sw-row > .sx-sw-row__thumb`), /grid-column:1; grid-row:1 \/ span 2/);
    assert.match(rule(css, `${w} .sx-sw-row > .sx-sw-row__body`), /grid-column:2; grid-row:1; display:block; min-width:0/);
    assert.match(rule(css, `${w} .sx-sw-row > .k-row__num`), /grid-column:2; grid-row:2; justify-self:start; white-space:normal/);
    for (const cls of ['sx-sw-row__name', 'sx-sw-row__sub']) assert.match(rule(css, `${w} .sx-sw-row .${cls}`), /display:block; white-space:normal; overflow-wrap:anywhere/);
    assert.match(css, /min-height:0 !important; height:auto !important/);
    assert.doesNotMatch(css, /sx-sw-row > .k-row__num \{ grid-column:2; grid-row:1/);
    const row = fx.document.createElement('button');
    row.innerHTML = `<span class="sx-sw-row__body"><span class="sx-sw-row__name">${'Long hull '.repeat(12)}</span><span class="sx-sw-row__sub">${'Long role '.repeat(12)}</span></span><span class="k-row__num">123456789</span>`;
    assert.equal(row.querySelectorAll('.sx-sw-row__name').length, 1);
    assert.equal(row.querySelectorAll('.sx-sw-row__sub').length, 1);
    assert.equal(shipworksHullName(SHIPS[0].id), SHIPS[0].name);
    assert.equal(shipworksHullName('ship_unknown_saved_429'), 'Unidentified hull');
    const source = readFileSync(new URL('../src/ui/station/screens/shipworks.js', import.meta.url), 'utf8');
    const rail = source.slice(source.indexOf('  function renderRail()'), source.indexOf('  function selectRailButton'));
    assert.match(rail, /data-fleet=/); assert.match(rail, /data-buy=/);
    // Live rule (since b3726ec0a): rail rows name the ship's given name — hullNameForOwnedShip
    // falling back to shipworksHullName — with the model name in the accessible label.
    assert.match(rail, /hullNameForOwnedShip\(s, i/, 'rail rows resolve the given hull name');
    assert.match(rail, /shipworksHullName\(s\.defId\)/, 'the model name helper backs the fallback and the label');
    assert.match(rail, /escapeHtml\(shipGivenName\)/, 'visible and accessible names use the given-name helper');
    assert.match(rail, /syncScrollExtent\(railListEl\)/);
    assert.match(css, /sx-sw__list\[data-overflow="1"\]/);
    const stationCss = readFileSync(new URL('../styles/station.css', import.meta.url), 'utf8');
    assert.match(stationCss, /\.sx-sw__list \{ min-height: 0; overflow: hidden auto;/, 'retained station list scrolls vertically');
  } finally { fx.hud.destroy(); fx.restore(); }
});

test('tutorial retains three cited headlines silently, then rotates one child every 7000ms', () => {
  const fx = mountHudFixture();
  let news;
  try {
    const host = fx.document.createElement('div'); host.id = 'news-ticker'; fx.document.body.appendChild(host);
    // The flight HUD has a separate host; this fixture explicitly supplies a ticker surface.
    const oldHost = fx.document.querySelectorAll('#news-ticker').find((node) => node !== host);
    oldHost?.remove();
    const timers = new Map(); let id = 0;
    window.setTimeout = (fn, ms) => { timers.set(++id, { fn, ms }); return id; };
    window.clearTimeout = (key) => timers.delete(key);
    fx.state.onboarding = { active: true, finished: false };
    const voice = []; const toast = [];
    fx.bus.on('toast', (event) => toast.push(event));
    news = createMarketNews({ state: fx.state, bus: fx.bus, helpers: { voice: { say: (event) => { voice.push(event); return true; } } } });
    const at = fx.state.simTime;
    for (let i = 0; i < 3; i++) fx.bus.emit('news:publish', { text: `Cited news ${i}`, source: 'R429', sourceRef: `receipt:429:${i}`, eventId: `429:${i}` });
    assert.equal(news.getLog().length, 3);
    assert.ok(news.getLog().every((item) => item.sourceRef?.startsWith('receipt:429:')));
    assert.equal(voice.length, 0); assert.equal(toast.length, 0);
    assert.equal(host.hidden, true); assert.equal(timers.size, 0);
    const ticker = host.children[0]; assert.equal(ticker.children.length, 0);
    fx.state.onboarding = { active: false, finished: true }; fx.bus.emit('tutorial:finished', {});
    assert.equal(host.hidden, false); assert.equal(ticker.children.length, 1);
    const before = ticker.children[0];
    const [key, timer] = [...timers.entries()][0]; assert.equal(timer.ms, 7000);
    timers.delete(key); timer.fn();
    assert.equal(ticker.children.length, 1);
    assert.ok(ticker.children[0] !== before);
    assert.notEqual(ticker.textContent, before.textContent);
    assert.equal(fx.state.simTime, at);
  } finally { news?.destroy(); fx.hud.destroy(); fx.restore(); }
});

const WRITE_SPY = {
  root: null,
  count: 0,
  reset(root) { this.root = root; this.count = 0; },
  off() { this.root = null; this.count = 0; },
};

function mountHudFixture(width = 1920, height = 1080) {
  const globals = {
    document: globalThis.document,
    window: globalThis.window,
    performance: globalThis.performance,
    getComputedStyle: globalThis.getComputedStyle,
  };
  WRITE_SPY.off();
  const document = new HudDocument();
  const root = document.createElement('div');
  root.id = 'hud';
  document.body.appendChild(root);
  globalThis.document = document;
  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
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
  selected.data.scanned = true;
  const threat1 = ship('threat-1', 3, 3100, 'Threat One', { forcePlayerTarget: true });
  const threat2 = ship('threat-2', 3, 3200, 'Threat Two', { forcePlayerTarget: true });
  const ally = ship('ally', 1, 3300, 'Wing Ally');
  const otherWreck = wreck('wreck', 3400, 'Other Wreck');
  const ambient1 = ship('ambient-1', 0, 3500, 'Ambient One');
  const ambient2 = ship('ambient-2', 0, 3600, 'Ambient Two');
  const contacts = [selected, threat1, threat2, ally, otherWreck, ambient1, ambient2];
  const entityList = [player, ...contacts];
  const state = {
    meta: { seed: 4242 }, rng: mulberry32(4242), mode: 'flight', playerId: player.id, entities: new Map(entityList.map((e) => [e.id, e])), entityList,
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
    nav: {}, world: { currentSectorId: 'helios', scanPings: {} },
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

// --- minimal DOM shim (mirrors test/hud-contact-roster-visibility.test.mjs) --------------------
class HudClassList {
  constructor(owner) { this.owner = owner; this.values = new Set(); }
  reset(value) { this.values = new Set(String(value || '').split(/\s+/).filter(Boolean)); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const active = force === undefined ? !this.values.has(value) : !!force;
    if (active) this.values.add(value); else this.values.delete(value);
    return active;
  }
}

class HudStyle {
  setProperty(name, value) { this[name] = String(value); }
  removeProperty(name) { delete this[name]; }
}

class HudText {
  constructor(text) { this.nodeType = 3; this._text = text; this.parentNode = null; }
  get textContent() { return this._text; }
  set textContent(value) { this._text = String(value); }
}

class HudElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.style = new HudStyle();
    this.dataset = {};
    this.attributes = new Map();
    this.classList = new HudClassList(this);
    this._className = '';
    this._innerHTML = '';
    this._listeners = new Map();
    this.id = '';
    this.hidden = false;
    this.rebuildCount = 0;
    this.isConnected = true;
    this.offsetWidth = 1;
  }
  get className() { return this._className; }
  set className(value) { this._className = String(value || ''); this.classList.reset(this._className); }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this._innerHTML = String(value || '');
    if (this.classList.contains('sf-overview') && this._innerHTML === '') this.rebuildCount += 1;
    this.children.length = 0;
    parseMarkup(this, this._innerHTML);
  }
  get textContent() { return this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    // Instrumentation: count text writes inside the roster so cadence can be asserted without
    // depending on the teardown this rewrite removed.
    if (WRITE_SPY.root && WRITE_SPY.root.contains(this)) WRITE_SPY.count += 1;
    this._innerHTML = '';
    this.children.length = 0;
    if (value != null && String(value) !== '') this.appendChild(new HudText(String(value)));
  }
  // Real appendChild DETACHES first, so appending a live node MOVES it. Without this the shim
  // duplicates any node a reconciler reorders.
  appendChild(child) {
    if (child.nodeType === 11) {
      const kids = (child.children || []).slice();
      (child.children || []).length = 0;
      for (const kid of kids) this.appendChild(kid);
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this; this.children.push(child); return child;
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children.length = 0;
    children.forEach((child) => this.appendChild(child));
  }
  // Real append() stringifies non-node children into text nodes — the Speed Dial mixes
  // (element, 'wu/s') and the bare shim used to die on the string.
  append(...children) {
    children.forEach((child) => this.appendChild(
      typeof child === 'object' && child !== null ? child : new HudText(String(child))));
  }
  get firstChild() { return this.children[0] || null; }
  get firstElementChild() { return this.children.find((child) => child.nodeType === 1) || null; }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = before ? this.children.indexOf(before) : this.children.length;
    assert.ok(i >= 0, 'insertBefore reference belongs to parent');
    child.parentNode = this; this.children.splice(i, 0, child); return child;
  }
  prepend(child) { return this.insertBefore(child, this.firstChild); }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body; this.blurred = true; }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    if (child.parentNode === this) child.parentNode = null;
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
    this.isConnected = false;
  }
  setAttribute(name, value) {
    const text = String(value);
    this.attributes.set(name, text);
    if (name === 'id') this.id = text;
    if (name === 'class') this.className = text;
    if (name === 'style') parseStyle(this.style, text);
    if (name.startsWith('data-')) this.dataset[dataKey(name.slice(5))] = text;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  click(detail = 1) { if (this.disabled || this.closest('[inert]')) return; for (const fn of this._listeners.get('click') || []) fn({ type: 'click', detail, currentTarget: this, preventDefault() {} }); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const result = [];
    const token = String(selector).trim().split(/\s+/).at(-1);
    const visit = (node) => {
      for (const child of node.children || []) {
        if (child.nodeType === 1 && matchesSelector(child, token)) result.push(child);
        if (child.nodeType === 1) visit(child);
      }
    };
    visit(this);
    return result;
  }
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 220, bottom: 180, width: 220, height: 180 }; }
  getTotalLength() { return 2 * Math.PI * 44; }
  focus() { this.ownerDocument.activeElement = this; }
  contains(node) { for (let p = node; p; p = p.parentNode) if (p === this) return true; return false; }
  closest(selector) {
    for (let node = this; node && node.nodeType === 1; node = node.parentNode) {
      if (matchesSelector(node, selector)) return node;
    }
    return null;
  }
  getContext() { return canvasContext(); }
}

class HudDocument {
  constructor() {
    this.head = new HudElement(this, 'head');
    this.body = new HudElement(this, 'body');
    this.documentElement = this.body;
    this.activeElement = this.body;
  }
  createElement(tagName) { return new HudElement(this, tagName); }
  createTextNode(text) { return new HudText(String(text)); }
  createElementNS(_ns, tagName) { return this.createElement(tagName); }
  createDocumentFragment() {
    const fragment = this.createElement('#fragment');
    fragment.nodeType = 11;
    return fragment;
  }
  getElementById(id) { return findElement([this.head, this.body], (node) => node.id === id); }
  querySelector(selector) { return this.head.querySelector(selector) || this.body.querySelector(selector); }
  querySelectorAll(selector) { return [...this.head.querySelectorAll(selector), ...this.body.querySelectorAll(selector)]; }
  addEventListener() {}
  removeEventListener() {}
}

function parseMarkup(parent, markup) {
  if (!markup) return;
  const stack = [parent];
  for (const token of markup.match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (!token.startsWith('<')) {
      if (token) stack.at(-1).appendChild(new HudText(token.replace(/&times;/g, '×')));
      continue;
    }
    if (token.startsWith('<!--') || token.startsWith('<!')) continue;
    const match = token.match(/^<\s*([\w:-]+)/);
    if (!match) continue;
    const element = parent.ownerDocument.createElement(match[1]);
    const attrs = token.slice(match[0].length, token.length - (token.endsWith('/>') ? 2 : 1));
    for (const attr of attrs.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      element.setAttribute(attr[1], attr[2] ?? attr[3] ?? attr[4] ?? '');
    }
    stack.at(-1).appendChild(element);
    if (!token.endsWith('/>') && !['BR', 'HR', 'IMG', 'INPUT'].includes(element.tagName)) stack.push(element);
  }
}

function parseStyle(style, value) {
  for (const entry of String(value || '').split(';')) {
    const i = entry.indexOf(':');
    if (i > 0) style[entry.slice(0, i).trim()] = entry.slice(i + 1).trim();
  }
}

function dataKey(value) { return value.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()); }

function matchesSelector(element, selector) {
  if (!selector) return false;
  if (selector.startsWith('.')) return element.classList.contains(selector.slice(1));
  if (selector.startsWith('#')) return element.id === selector.slice(1);
  if (selector.startsWith('[')) {
    const match = selector.match(/^\[([^=\]]+)(?:=([^\]]+))?\]$/);
    if (!match) return false;
    const expected = match[2]?.replace(/^['"]|['"]$/g, '');
    const actual = element.getAttribute(match[1]);
    return expected === undefined ? actual != null : actual === expected;
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

function findElement(roots, predicate) {
  const stack = [...roots];
  while (stack.length) {
    const node = stack.shift();
    if (predicate(node)) return node;
    stack.unshift(...(node.children || []).filter((child) => child.nodeType === 1));
  }
  return null;
}

function canvasContext() {
  const gradient = () => ({ addColorStop() {} });
  const target = {
    measureText: (text) => ({ width: String(text).length * 5 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}


test('mobile objective details retain long urgent text and remain actionable with Ctrl held', () => {
  const fx = mountHudFixture(390, 664);
  try {
    const instruction = 'Recover the marked cargo and keep the pressure seal intact '.repeat(24).trim();
    fx.state.ui.trackedMissionId = 'long-objective';
    fx.state.missions.active = [{ id: 'long-objective', status: 'active', deadline_s: 90 }];
    fx.state.nav.waypoint = { kind: 'mission', missionId: 'long-objective', reason: instruction,
      label: 'Recovery site', pos: { x: 630, z: 0 } };
    fx.step(20);
    const tracker = fx.document.querySelector('.sf-mission-tracker');
    const trigger = tracker.querySelector('.sf-mt-details-button');
    const panel = tracker.querySelector('.sf-mt-details');
    const text = panel.querySelector('.sf-mt-details-text');
    const close = panel.querySelector('.sf-mt-details-close');
    assert.ok(text.textContent.includes(instruction), 'the complete long action reaches the details copy');
    assert.match(text.textContent, /1m 29s|1m 30s/, 'the urgent deadline remains in the full copy');
    assert.equal(panel.hidden, true);
    assert.equal(panel.children[0], close, 'Close precedes the scrollable copy');
    assert.equal(text.getAttribute('tabindex'), '0', 'keyboard users can scroll the full copy');
    const ctrlPress = (target) => {
      const ev = { button: 0, ctrlKey: true, clientX: 20, clientY: 20, pointerId: 3,
        stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} };
      for (const fn of target._listeners.get('pointerdown') || []) fn(ev);
      if (!ev.stopped) for (const fn of tracker._listeners.get('pointerdown') || []) fn(ev);
      return ev;
    };
    assert.equal(ctrlPress(trigger).stopped, true);
    assert.equal(fx.state.settings.ui?.hudLayout?.objective, undefined);
    trigger.click(0);
    assert.equal(panel.hidden, false);
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(fx.document.activeElement, close);
    assert.equal(ctrlPress(panel).stopped, true, 'modified presses in the scroll surface cannot start a tracker drag');
    let prevented = false;
    for (const fn of panel._listeners.get('keydown') || []) fn({ key:'Escape',
      preventDefault() { prevented = true; }, stopPropagation() {} });
    assert.equal(prevented, true);
    assert.equal(panel.hidden, true);
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(fx.document.activeElement, trigger);
    trigger.click(0); close.click(0);
    assert.equal(panel.hidden, true);
    assert.equal(fx.document.activeElement, trigger);
  } finally { fx.hud.destroy(); fx.restore(); }
});


test('real HUD coalesces accepted receipt bursts into one paint and ignores refused toasts', () => {
  const fx=mountHudFixture(1460,900), previousRaf=globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame=()=>1;
  const lane=fx.document.createElement('div');lane.id='toasts';
  const live=fx.document.createElement('div');live.id='toast-live';lane.appendChild(live);
  fx.document.getElementById('hud').appendChild(lane);
  const toasts=createToasts({state:fx.state,bus:fx.bus});
  let queries=0;
  const active=()=>lane.children.filter(el=>el.classList?.contains('sf-toast') && !el.classList.contains('sf-toast--out'));
  lane.querySelector=(selector)=>{ if(selector==='.sf-toast:not(.sf-toast--out)'){queries++;return active()[0]||null;}return null; };
  lane.querySelectorAll=(selector)=>{ if(selector==='.sf-toast:not(.sf-toast--out)'){queries++;return active();}return []; };
  try {
    fx.hud.frame(1/60,true);fx.hud.flushReceiptLane();queries=0;
    for(let i=0;i<50;i++) fx.bus.emit('toast',{text:'Radio chatter',_fromVoice:true});
    fx.hud.frame(1/60,true);fx.hud.flushReceiptLane();
    assert.equal(queries,0,'refused toasts never request a geometry walk');
    fx.document.body.dataset.sfHudJob='cruise';
    for(let i=0;i<8;i++) fx.bus.emit('toast',{text:'Cargo transferred',kind:'success',ttl:5});
    assert.equal(queries,0,'accepted burst performs no synchronous HUD measurement');
    assert.equal(active().length,1,'normal grouping is unchanged');
    assert.match(active()[0].getAttribute('aria-label'),/×8/);
    assert.match(live.textContent,/×8/);
    fx.hud.frame(1/60,true);
    assert.equal(queries,0,'the UI root may finish its other owners before placement');
    fx.clock.now += 250; // past the 100 ms flight-text obstacle floor (2c50e11639)
    fx.hud.flushReceiptLane();
    // Live rule (HUD binder 0cc7b88842f): receipt geometry is measured through the per-flush
    // rect cache, never through lane selector walks — the walk count stays zero even on the
    // first paint. Placement is proven by the lane position and the published obstacle.
    assert.equal(queries,0,'the first paint measures through the binder rect cache, not lane selector walks');
    assert.ok(Number.isFinite(Number.parseFloat(lane.style.top)),'the accepted card gets a real lane position');
    assert.ok(fx.hud.getFlightTextObstacles().some(entry=>entry.owner==='receipt'),'other overlays get the new receipt geometry');
    const placedTop=lane.style.top;
    fx.hud.flushReceiptLane();assert.equal(lane.style.top,placedTop,'one flush places the whole burst; a second flush moves nothing');
    active()[0].click();
    assert.equal(active().length,0,'the original dismiss control still works');
    fx.clock.now += 250; // past the 100 ms flight-text obstacle floor (2c50e11639)
    fx.hud.frame(1/60,true);fx.hud.flushReceiptLane();
    assert.ok(!fx.hud.getFlightTextObstacles().some(entry=>entry.owner==='receipt'),'dismiss removes the obstacle on the same paint');
    // The real UI root ticks other presentation owners after HUD.frame. A receipt emitted
    // by one of them still gets placed in that very paint, with no second rAF.
    queries=0;let lateEvents=0;
    fx.clock.now += 250; // past the 100 ms flight-text obstacle floor (2c50e11639)
    const owner={state:fx.state,hud:fx.hud,toasts,_hudVisibleLast:true,
      screenManager:{isOpen:()=>false,isLiveOverlay:()=>false},
      discoveryPlate:{tick(){lateEvents++;fx.bus.emit('toast',{text:'Late cargo receipt',kind:'success'});}}};
    uiRoot.frame.call(owner,1/60,fx.state);
    assert.equal(lateEvents,1);assert.equal(queries,0,'late owner mutations place through the rect cache, never lane walks');
    assert.ok(fx.hud.getFlightTextObstacles().some(entry=>entry.owner==='receipt'));
    const beforeDestroy=queries;fx.hud.destroy();
    fx.bus.emit('toast',{text:'Another receipt',kind:'success'});
    assert.equal(queries,beforeDestroy,'a destroyed HUD retains no placement listener');
  } finally {
    toasts.destroy();fx.hud.destroy();fx.restore();
    if(previousRaf===undefined)delete globalThis.requestAnimationFrame;else globalThis.requestAnimationFrame=previousRaf;
  }
});

test('a long menu does not spend a second HUD job past budget, but a visible stall still does', () => {
  const fx = mountHudFixture();
  const owner = { state: fx.state, hud: fx.hud };
  const frame = () => uiRoot.frame.call(owner, 1 / 60, fx.state);
  const tasks = fx.hud.frameTasks;
  const runs = name => tasks.stats().tasks.find(task => task.name === name).runs;
  const heavy = tasks.register('expensive-refresh', () => { fx.clock.now += 9; }, { priority: 10, hz: 1 });
  try {
    fx.state.mode = 'menu';
    frame();
    fx.clock.now += 30_000;
    fx.state.mode = 'flight';
    frame();
    assert.ok(!owner._fe);
    assert.equal(runs('expensive-refresh'), 1, 'the first visible frame still services requests');
    assert.equal(runs('target-card'), 0, 'time in the menu earns no starvation override');

    fx.clock.now += 16;
    frame();
    assert.equal(runs('target-card'), 1, 'the deferred refresh survives and runs before its usual interval');

    fx.clock.now += 1_000;
    heavy.request();
    tasks.request('target-card');
    frame();
    assert.equal(runs('expensive-refresh'), 2);
    assert.equal(runs('target-card'), 2, 'a genuine flight delay retains the overdue override');
  } finally {
    fx.hud.destroy();
    fx.restore();
  }
});
