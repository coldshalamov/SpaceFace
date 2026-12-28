// DEMO-SWARM-HUD-2 — focused verification of Swarm's arcade HUD layer (items 1-11).
// Swarm arcade HUD, owner 2026-11-23.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { rememberSwarmDoorPick } from '../src/ui/crucibleLaunch.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState, runXpForLevel } from '../src/core/runState.js';
import { runSession } from '../src/systems/runSession.js';
import { isSwarmHudActive } from '../src/ui/swarmGlass.js';
import { AWARD_JOIN_S, survivalHud, swarmChainBridge } from '../src/ui/survivalHud.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { flightWarningByState } from '../src/ui/hudAvoidRects.js';
import { ui } from '../src/ui/uiRoot.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { contactDisplayName } from '../src/ui/chart/chartMinimap.js';
import {
  SWARM_AWARD_NOTCH_S,
  SWARM_HUD_BODY_CLASS,
  SWARM_HUD_LAYER_CSS,
  SWARM_PICK_PULSE_S,
  SWARM_ROOM_KILL_FLASH_S,
  createSwarmRunHud,
  formatRoomMultiplier,
  formatSwarmPickLabel,
  formatSwarmRoundKicker,
  formatSwarmRoundName,
  isRoomKillCausePhrase,
} from '../src/ui/swarmHudLayer.js';

const DT = 1 / 60;

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.isConnected = true;
    this.className = '';
    this.id = '';
    this.hidden = false;
    this.dataset = {};
    this.attrs = {};
    this._text = '';
    this._html = '';
    this._classes = new Set();
    this.style = { transform: '', width: '', display: '' };
    this.classList = {
      add: (...names) => { for (const n of names) this._classes.add(n); },
      remove: (...names) => { for (const n of names) this._classes.delete(n); },
      toggle: (n, force) => {
        const on = force === undefined ? !this._classes.has(n) : !!force;
        if (on) this._classes.add(n); else this._classes.delete(n);
        return on;
      },
      contains: (n) => this._classes.has(n),
    };
  }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); }
  appendChild(c) { c.parentNode = this; c.isConnected = true; this.children.push(c); return c; }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    c.isConnected = false;
    return c;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
}

function withFakeDoc(fn) {
  const prev = globalThis.document;
  const html = new FakeEl('html');
  const head = new FakeEl('head');
  const body = new FakeEl('body');
  const hud = new FakeEl('div');
  hud.id = 'hud';
  body.appendChild(hud);
  globalThis.document = {
    documentElement: html,
    head,
    body,
    createElement: (t) => new FakeEl(t),
    getElementById: (id) => (id === 'hud' ? hud : head.children.find((c) => c.id === id) || null),
    querySelector: () => null,
  };
  try { return fn({ html, head, body, hud }); }
  finally {
    route?.swarmRunHud.destroy();
    route = null;
    survivalHud.destroy();
    swarmJuiceHud.destroy();
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

// The real shared owner on the real route: uiRoot.frame draws the plate, survivalHud supplies its view.
let route = null;
function boot(state, bus) {
  survivalHud.init({ state, bus });
  route = { state, swarmRunHud: createSwarmRunHud({ bus, readView: (st) => survivalHud.swarmRunView(st) }) };
}
function present(state) {
  survivalHud.update(DT, state);
  ui.frame.call(route, DT, state);
  assert.equal(route._fe, undefined, 'the UI frame ran clean');
}

/** Every node on the glass whose class list has `match`, with nothing hidden above it. */
function shownNodes(match) {
  const found = [];
  const walk = (node) => {
    if (node.hidden) return;
    if (match.test(node.className)) found.push(node);
    node.children.forEach(walk);
  };
  walk(globalThis.document.body);
  return found;
}
const bossBars = () => shownNodes(/(^|\s)\S*boss-?bar(\s|$)/);
const chains = () => shownNodes(/(^|\s)(sf-swhud__chain|sf-sj__hero|sf-crun__chain)(\s|$)/);
const plates = () => shownNodes(/(^|\s)sf-swhud(\s|$)/);

function makeSwarmState(overrides = {}) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.simTime = 10;
  state.ui = {};
  state.entities = new Map();
  state.entityList = [];
  state.run = {
    kind: 'survival',
    ruleset: 'swarm',
    phase: 'active',
    arenaId: 'helios_core',
    wave: 6,
    level: 4,
    xp: Math.round((runXpForLevel(4) + runXpForLevel(5)) / 2),
    credits: 420,
    score: 3850,
    threatBudget: 16,
    spawnedThreat: 16,
    resolvedThreat: 4,
    pilot: { nodes: [], points: {}, banked: 0, offer: null },
    ...overrides,
  };
  return state;
}

test('the pilot plate persists while the run-start quip expires and stays gone', () => {
  const prior = globalThis.localStorage;
  let pick;
  globalThis.localStorage = { getItem: key => key === 'sf.swarm.doorPick.v1' ? pick : null,
    setItem: (key, value) => { if (key === 'sf.swarm.doorPick.v1') pick = value; } };
  try {
    withFakeDoc(() => {
      const state = makeSwarmState({ wave: 1 });
      const bus = createBus();
      boot(state, bus);
      rememberSwarmDoorPick({ pilotId: 'rook' });
      bus.emit('run:started', {});
      present(state);
      const d = route.swarmRunHud.dom;
      assert.equal(d.pilotFace.alt, 'Rook');
      assert.match(d.pilotFace.src, /portrait_rook/);
      assert.equal(d.lvRide.textContent, 'Put it on my tab.');
      state.simTime += 4;
      present(state);
      assert.ok(d.lvRide.hidden);
      route.swarmRunHud.hide();
      present(state);
      assert.ok(d.lvRide.hidden);
      assert.ok(!d.pilotFace.hidden);
    });
  } finally {
    if (prior === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prior;
  }
});

test('Play Again retires the previous purse and XP before the first new picture', () => {
  withFakeDoc(() => {
    const state = makeSwarmState();
    const bus = createBus();
    const session = Object.create(runSession);
    session.init({ state, bus });
    boot(state, bus);
    try {
      present(state);
      const d = route.swarmRunHud.dom;
      assert.notEqual(d.scrapNum.textContent, '0');
      assert.notEqual(d.xpFill.style.transform, 'scaleX(0)');
      state.run = createRunState();
      bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 5 });
      assert.equal(d.root.hidden, true, 'stale readouts leave on run:started');
      present(state);
      assert.equal(d.root.hidden, false);
      assert.equal(d.scrapNum.textContent, '0');
      assert.equal(d.lvN.textContent, '1');
      assert.equal(d.xpFill.style.transform, 'scaleX(0)');
      assert.equal(d.xpTipRail.hidden, true);
    } finally {
      session.destroy();
    }
  });
});

test('Item 1: top-edge XP bar uses scaleX, LV N left, centre clear, +1 pick pulse -> quiet N picks', () => {
  withFakeDoc(() => {
    const state = makeSwarmState();
    const bus = createBus();
    boot(state, bus);
    present(state);
    const d = route.swarmRunHud.dom;

    assert.equal(d.lvN.textContent, '4');
    assert.match(d.xpFill.style.transform, /^scaleX\(0\.\d+\)$/, 'XP bar fills by transform scaleX, never width');
    assert.equal(d.xpFill.style.width, '', 'XP bar never sets style.width');
    assert.match(d.xpTipRail.style.transform, /^translateX\(\d+\.\d+%\)$/, 'white-hot leading tip tracks fill');
    assert.equal(d.lvRide.hidden, true);
    assert.equal(d.picks.hidden, true);
    assert.ok(d.root._sfObstacles.includes(d.notes),
      'the New contact / cast card is published as a swarm-callout obstacle so world callouts avoid it');

    // Level-up to 5 with 1 pick banked.
    state.run.level = 5;
    state.run.xp = runXpForLevel(5);
    state.run.pilot.banked = 1;
    bus.emit('run:levelUp', { level: 5, previousLevel: 4, xp: state.run.xp, banked: 1 });
    present(state);
    assert.equal(d.lvN.textContent, '5');
    assert.equal(d.lvRide.hidden, true);
    assert.equal(d.lvN.textContent, '5');
    assert.equal(d.picks.hidden, false);
    assert.equal(d.picks.textContent, '+1 pick');
    assert.equal(d.picks.dataset.fresh, '1');
    assert.ok(d.xpFlash.dataset.flash === 'a' || d.xpFlash.dataset.flash === 'b');

    // After ~1.2 s, banked picks settle to a small quiet count.
    state.run.pilot.banked = 2;
    state.simTime += SWARM_PICK_PULSE_S + 0.1;
    present(state);
    assert.equal(d.lvRide.hidden, true);
    assert.equal(d.picks.hidden, false);
    assert.equal(d.picks.textContent, '2 picks');
    assert.equal(d.picks.dataset.fresh, undefined);

    // Round 2 can bank three picks and deal two. Enter launches the next
    // round with the last pick saved, even directly after a level-up.
    state.run.wave = 2;
    state.run.phase = 'draft';
    state.run.pilot.banked = 1;
    state.run.pilot.offer = null;
    bus.emit('run:levelUp', { level: 6, previousLevel: 5, xp: state.run.xp, banked: 1 });
    present(state);
    assert.equal(d.picks.textContent, '1 pick saved');
    assert.equal(d.picks.dataset.fresh, undefined);
    state.run.phase = 'refit';
    state.run.pilot.banked = 2;
    present(state);
    assert.equal(d.picks.textContent, '2 picks saved');
    state.run.phase = 'active';
    state.simTime += SWARM_PICK_PULSE_S + 0.1;
    present(state);
    assert.equal(d.picks.textContent, '2 picks');
  });
});

test('Item 2: top-centre Round Plate, between-round countdown, Boss Machine-Plate, and Stage round banner coordination', () => {
  withFakeDoc(() => {
    const state = makeSwarmState({ wave: 6, threatBudget: 16, spawnedThreat: 16, resolvedThreat: 4 });
    const bus = createBus();
    boot(state, bus);
    swarmJuiceHud.init({ state, bus, helpers: {} });
    present(state);
    const d = route.swarmRunHud.dom;

    // Active combat round: ROUND 6 / The Charge | 12 left
    assert.equal(d.round.hidden, false);
    assert.equal(d.boss.hidden, true);
    assert.equal(d.roundKicker.textContent, 'ROUND 6');
    assert.equal(d.roundName.textContent, 'The Charge');
    assert.equal(d.roundNum.textContent, '12');
    assert.equal(d.roundUnit.textContent, 'left');
    assert.equal(d.quota.hidden, false);
    assert.equal(d.quotaFill.style.transform, 'scaleX(0.75)');
    assert.equal(d.quota.style.maskSize, '100% 100%', 'large cohorts get a continuous strip');
    state.camera = { viewMix: 1 };
    present(state);
    assert.equal(d.root.attrs['data-optic'], 'pilot');
    state.camera.viewMix = 0;
    bus.emit('run:waveProgress', { wave: 6, completionKind: 'cohort', remaining: 4, total: 10 });
    present(state);
    assert.equal(d.root.attrs['data-optic'], 'companion');
    assert.equal(d.quota.style.maskSize, '10% 100%');
    assert.equal(d.quotaFill.style.transform, 'scaleX(0.4)');

    // The wave owner's final cohort progress wins over a paced census facade: when the round
    // clear banner lands in the same beat as the last resolution, the plate must not keep
    // reading one hostile left.
    state.run.resolvedThreat = 15;
    bus.emit('run:waveProgress', { wave: 6, completionKind: 'cohort', remaining: 0, total: 16, durationTicks: 0 });
    present(state);
    assert.equal(d.roundNum.textContent, '0');
    assert.equal(d.quotaFill.style.transform, 'scaleX(0)');
    assert.equal(d.roundUnit.textContent, 'left');

    // Between rounds (cleanup): same plate shows NEXT ROUND countdown
    state.run.phase = 'cleanup';
    present(state);
    assert.equal(d.round.dataset.mode, 'between');
    assert.equal(d.roundKicker.textContent, 'NEXT ROUND');
    assert.equal(d.quota.hidden, true);
    assert.equal(d.roundName.textContent, 'Long Shots');
    assert.equal(d.roundNum.textContent, '0:03');
    // With the wave's plan known, the countdown is the plan's own cleanup (Swarm: 45 ticks), so it
    // never promises three seconds the run will not wait (demo batch review 2026-11-23).
    bus.emit('run:wavePlanned', { wave: 6, plan: { completionRules: { cleanupTicks: 45 } } });
    state.simTime += 0.001;
    present(state);
    assert.equal(d.roundNum.textContent, '0:01');

    // Boss round: Boss Machine-Plate takes the Round Plate's seat with heavy segmented scaleX bar
    state.run.phase = 'active';
    state.run.wave = 5;
    bus.emit('swarm:bossHp', { name: "Dreadnought 'Iron Maw'", frac: 0.65, alive: 1, total: 1 });
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(d.round.hidden, true, 'boss plate replaces round plate');
    assert.equal(d.boss.hidden, false);
    assert.equal(d.bossName.textContent, "Dreadnought 'Iron Maw'");
    assert.equal(d.bossPct.textContent, '65%');
    assert.equal(d.bossFill.style.transform, 'scaleX(0.65)');
    assert.equal(d.bossFill.style.width, '', 'boss bar fills by scaleX, never width');
    assert.equal(bossBars().length, 1, 'the run plate draws the only boss bar; the event layer has none');
    bus.emit('swarm:bossMove', { word: 'SOUNDING SHOT', instruction: 'Cross the bow.', ttl: 1 });
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(d.bossName.textContent, "Dreadnought 'Iron Maw'");
    assert.equal(d.bossInst.hidden, false);
    // The boss bar shows the move word once; the instruction rides the live region (307b3efede).
    assert.equal(d.bossInst.textContent, 'SOUNDING SHOT');

    // A round banner is an EVENT LINE below the header, never a replacement for it
    // (Swarm stranger pass, owner demo 2026-11-23: the header always keeps round + hostiles left).
    bus.emit('swarm:roundSlam', { wave: 5, boss: { name: 'Iron Maw' } });
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(swarmJuiceHud._dom.title.hidden, false);
    assert.equal(d.boss.hidden, false, 'the boss header keeps its seat under the card');
    assert.equal(d.round.hidden, true, 'the boss plate is the header for a boss round');
    state.simTime += 2.0;
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(swarmJuiceHud._dom.title.hidden, true, 'the card is cut after its hold');
    assert.equal(d.boss.hidden, false, 'boss plate still stands after the banner');
  });
});

test('Item 3: a round-clear summary owns the beat; the level stays in its corner', () => {
  withFakeDoc(() => {
    const state = makeSwarmState({ wave: 6 });
    const bus = createBus();
    boot(state, bus);
    swarmJuiceHud.init({ state, bus, helpers: {} });
    present(state);
    const d = route.swarmRunHud.dom;

    bus.emit('swarm:roundClear', { wave: 6, tally: [{ label: 'Kills', value: '40' }] });
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(swarmChainBridge.clearActive, true, 'the summary holds the sub-lane');

    // The level lands in the same beat. It is remembered, not drawn through the summary.
    state.run.level = 5;
    bus.emit('run:levelUp', { level: 5, previousLevel: 4, banked: 1 });
    present(state);
    assert.equal(d.lvRide.hidden, true, 'no LEVEL card over the round summary');

    state.simTime += 2.5;
    swarmJuiceHud.update(DT, state);
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(swarmChainBridge.clearActive, false);
    assert.equal(d.lvRide.hidden, true);
    assert.equal(d.lvN.textContent, '5');
  });
});

test('Item 1: the round-start plate keeps its time and never takes the header or hostiles-left', () => {
  withFakeDoc(() => {
    const state = makeSwarmState({ wave: 6, threatBudget: 16, spawnedThreat: 16, resolvedThreat: 4 });
    state.run.phase = 'wave_intro';
    const bus = createBus();
    boot(state, bus);
    swarmJuiceHud.init({ state, bus, helpers: {} });
    bus.emit('swarm:roundSlam', { wave: 6 });
    bus.emit('run:waveStarted', {});
    swarmJuiceHud.update(DT, state);
    present(state);
    const d = route.swarmRunHud.dom;
    assert.equal(swarmJuiceHud._dom.title.hidden, false, 'waveStarted does not wipe the card');
    assert.equal(d.round.hidden, false, 'the round header stays seated, only yielding its ink');
    assert.equal(d.roundKicker.textContent, 'ROUND 6');
    assert.equal(d.roundNum.textContent, '12');
    assert.equal(d.roundUnit.textContent, 'left');
  });
});

test('Item 3: Chain under round plate shows the multiplier only when live, never banned jargon', () => {
  withFakeDoc(() => {
    const state = makeSwarmState();
    const bus = createBus();
    boot(state, bus);
    present(state);
    const d = route.swarmRunHud.dom;

    assert.equal(d.chain.hidden, true, 'hidden when no chain is live');

    bus.emit('swarm:chain', { chain: 28, best: 28, cause: 'terrain', step: 2, at: state.simTime });
    present(state);
    assert.equal(d.chain.hidden, false);
    assert.equal(d.chainMult.textContent, '×3');
    assert.equal(d.chainPay.hidden, false, 'a paying chain says it pays Scrap');
    assert.equal(d.chainPay.textContent, '· Scrap');
    assert.match(d.chain.getAttribute('aria-label'), /×3 · Scrap/);
    assert.equal(d.chainLine.textContent, '', 'the cause is not read out: the hit showed it');
    assert.match(d.chainFill.style.transform, /^scaleX\(/);
    assert.doesNotMatch(`${d.chainMult.textContent} ${d.chainLine.textContent} ${d.chainPay.textContent}`,
      /\b(IGNITION|FLARE|NOVA|MIXED\s*\+\s*2)\b/i);

    bus.emit('swarm:chain', { chain: 3, best: 28, cause: 'direct', step: 1, at: state.simTime });
    present(state);
    assert.equal(d.chain.hidden, true, 'a 1-4 kill chain is still ×1 — no readout, no red ×1 flash');

    bus.emit('swarm:chainBroken', {});
    present(state);
    assert.equal(d.chain.hidden, true);
  });
});

test('Item 4: Top-right Scrap and room-kill ×2.5 multiplier flash', () => {
  withFakeDoc(() => {
    const state = makeSwarmState({ credits: 420, score: 3850 });
    const bus = createBus();
    boot(state, bus);
    present(state);
    const d = route.swarmRunHud.dom;

    assert.equal(d.scrapNum.textContent, '420');
    assert.equal(d.roomMult.hidden, true);

    assert.equal(isRoomKillCausePhrase('Thrown mass'), true);
    assert.equal(isRoomKillCausePhrase('Pulse Cannon'), false);
    assert.equal(formatRoomMultiplier(2.5), '×2.5');

    // Gun kill does not flash the room multiplier
    bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Pulse Cannon', credits: 10, score: 100, xp: 3 });
    present(state);
    assert.equal(d.roomMult.hidden, true);

    // Room kill flashes ×2.5 beside Scrap for a beat
    bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Thrown mass', credits: 25, score: 120, xp: 8 });
    present(state);
    assert.equal(d.roomMult.hidden, false);
    assert.equal(d.roomMult.textContent, '×2.5');

    state.simTime += SWARM_ROOM_KILL_FLASH_S + 0.1;
    present(state);
    assert.equal(d.roomMult.hidden, true, 'room-kill flash clears after its beat');

    // The payer's own verdict wins over the phrase: a room phrase paid at ×1 shows nothing.
    bus.emit('run:awarded', { reason: 'kill', causePhrase: 'The arena', roomPay: 1, credits: 10, score: 100, xp: 3 });
    present(state);
    assert.equal(d.roomMult.hidden, true, 'a kill the room did not pay never flashes the room badge');
    bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Hull Accretion', roomPay: 2.5, credits: 25, score: 100, xp: 8 });
    present(state);
    assert.equal(d.roomMult.hidden, false);
    assert.equal(d.roomMult.textContent, '×2.5');
  });
});

test('Item 6 & 7: sf-swarm-hud body class gates Swarm and clears on run end / quit / Run Over; no Traffic labels', () => {
  withFakeDoc(({ body }) => {
    const state = makeSwarmState();
    const bus = createBus();
    boot(state, bus);
    present(state);
    assert.equal(isSwarmHudActive(state), true);
    assert.equal(body.classList.contains(SWARM_HUD_BODY_CLASS), true);

    // Run end / Run Over clears the class immediately so Adventure never leaks
    state.run.phase = 'ended';
    bus.emit('run:ended', { outcome: 'defeat' });
    present(state);
    assert.equal(isSwarmHudActive(state), false);
    assert.equal(body.classList.contains(SWARM_HUD_BODY_CLASS), false);

    // Restarting re-sets it; exitToMenu clears it cleanly
    state.run.phase = 'active';
    present(state);
    assert.equal(body.classList.contains(SWARM_HUD_BODY_CLASS), true);
    bus.emit('game:exitToMenu', {});
    assert.equal(body.classList.contains(SWARM_HUD_BODY_CLASS), false);

    // Adventure flight never sets sf-swarm-hud
    state.run = { kind: 'adventure', phase: 'inactive' };
    present(state);
    assert.equal(isSwarmHudActive(state), false);
    assert.equal(body.classList.contains(SWARM_HUD_BODY_CLASS), false);
  });

  // Minimap contact display name suppresses Traffic in Swarm, keeps it in Adventure
  const ambient = { data: { role: 'civilian' } };
  assert.equal(contactDisplayName(ambient, 'civilian', { isSwarm: false }), 'Traffic');
  assert.equal(contactDisplayName(ambient, 'civilian', { isSwarm: true }), '');
  assert.equal(contactDisplayName({ data: { callsign: 'Ace' } }, 'reach', { isSwarm: true }), '');
  assert.equal(contactDisplayName({ data: { name: 'Traffic' } }, 'neutral', { isSwarm: true }), '');
});

test('Item 10 & 11: no per-frame layout reads / querySelector in swarmHudLayer; reduced motion suppresses flashes while words still update', () => {
  const src = readFileSync(new URL('../src/ui/swarmHudLayer.js', import.meta.url), 'utf8');
  const updateBody = src.slice(src.indexOf('function update('));
  assert.doesNotMatch(updateBody, /getBoundingClientRect|offsetWidth|offsetHeight|clientWidth|querySelector/,
    'update() performs zero layout reads and zero querySelector calls');
  assert.match(SWARM_HUD_LAYER_CSS, /html\.sf-reduce-motion \.sf-swhud__xp-flash/);
  assert.equal(formatSwarmRoundKicker({ wave: 6 }), 'ROUND 6');
  assert.equal(formatSwarmRoundKicker({ wave: 31, telemetry: { deepContinued: true } }), 'ROUND 31 · DEEP');
  assert.equal(formatSwarmRoundName({ wave: 6 }), 'The Charge');
  assert.equal(formatSwarmPickLabel(1, true, 1), '+1 pick');
  assert.equal(formatSwarmPickLabel(2, false, 1), '2 picks');

  withFakeDoc(({ html }) => {
    html.classList.add('sf-reduce-motion');
    const state = makeSwarmState();
    state.settings.video.motionReduce = true;
    const bus = createBus();
    boot(state, bus);
    present(state);
    const d = route.swarmRunHud.dom;

    state.run.level = 5;
    state.run.pilot.banked = 1;
    bus.emit('run:levelUp', { level: 5, previousLevel: 4, xp: runXpForLevel(5), banked: 1 });
    bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Thrown mass', credits: 25, score: 100, xp: 5 });
    present(state);

    assert.equal(d.root.dataset.reduced, '1');
    assert.equal(d.xpFlash.dataset.flash, undefined, 'no XP bar flash under reduced motion');
    assert.equal(d.picks.dataset.pulse, undefined, 'no pick chip pulse under reduced motion');
    assert.equal(d.roomMult.dataset.flash, undefined, 'no room-kill flash animation under reduced motion');
    // Words STILL change cleanly under reduced motion:
    assert.equal(d.lvN.textContent, '5');
    assert.equal(d.lvN.textContent, '5');
    assert.equal(d.picks.textContent, '+1 pick');
    assert.equal(d.roomMult.textContent, '×2.5');
  });
});

test('the boss plate reads live hull and parts before an older bridge receipt', () => {
  withFakeDoc(() => {
    const state = makeSwarmState({ wave: 5 });
    const bus = createBus();
    boot(state, bus);
    swarmJuiceHud.init({ state, bus, helpers: {} });
    bus.emit('run:wavePlanned', {
      wave: 5, plan: { swarm: { boss: true, bossLabel: 'Iron Maw' }, objective: { kind: 'boss' } },
    });
    bus.emit('swarm:bossIntro', { wave: 5, name: 'Iron Maw' });
    swarmJuiceHud.update(DT, state);
    present(state);
    const d = route.swarmRunHud.dom;
    assert.equal(d.bossPct.textContent, '100%', 'the intro can paint before its body arrives');

    state.entities.set(2, { id: 2, type: 'ship', alive: true, hull: 4800, hullMax: 6000,
      data: { boss: { kind: 'swarm', wave: 5 }, runWave: 5 } });
    present(state);
    assert.equal(d.bossPct.textContent, '80%');
    assert.equal(d.bossFill.style.transform, 'scaleX(0.8)');
    assert.equal(d.boss.getAttribute('aria-valuenow'), '80');

    bus.emit('swarm:bossHp', { wave: 4, name: 'Old Wing', frac: 0, alive: 0, total: 3 });
    swarmJuiceHud.update(DT, state);
    present(state);
    assert.equal(d.bossName.textContent, 'Iron Maw');
    assert.equal(d.bossPct.textContent, '80%', 'old names and census do not follow the new body');

    // One torn plate darkens a pip; it never halves the bar. The bar is the boss's hull (80%).
    state.capitalBossEncounters = {
      fights: { 'swarm:w3': { bossId: 2, encounterId: 'capital_boss_hulk',
        plates: [{ id: 'rudder_plate', attached: true }, { id: 'bow_plate', attached: false }] } },
    };
    present(state);
    assert.equal(d.bossPct.textContent, '80%', 'plates are pips, never the bar: hull is still 80%');
    assert.equal(d.boss.getAttribute('aria-label'), 'Iron Maw hull 80 percent, 1 of 2 plates attached');
    assert.deepEqual([...d.bossPips.children].map((pip) => pip.dataset.attached), ['1', '0']);
  });
});

// ── One run plate through the whole run (FX-20) ──────────────────────────────

function bootBossFight() {
  const state = makeSwarmState({ wave: 5 });
  const bus = createBus();
  boot(state, bus);
  swarmJuiceHud.init({ state, bus, helpers: {} });
  return { state, bus, hit: (frac) => bus.emit('swarm:bossHp', { name: 'Iron Maw', frac, alive: 1, total: 1 }),
    chain: (n) => bus.emit('swarm:chain', { chain: n, best: n, cause: 'direct', step: 1, at: state.simTime }),
    frame() { swarmJuiceHud.update(DT, state); present(state); } };
}

test('the Maw warns of the next act and the Wing marks the last ace', () => {
  withFakeDoc(() => {
    const h = bootBossFight();
    const boss = { id: 77, type: 'ship', hull: 72, hullMax: 100, data: { boss: { name: 'Iron Maw' } } };
    h.state.entities.set(77, boss);
    h.state.capitalBossEncounters = { fights: { maw: { encounterId: 'capital_boss_hulk', bossId: 77 } } };
    h.frame();
    const d = route.swarmRunHud.dom;
    assert.ok(d.round.hidden);
    assert.equal(survivalHud._swarmView.bossTickNear, .68);
    boss.hull = 80;
    h.frame();
    assert.equal(survivalHud._swarmView.bossTickNear, 0);
    h.state.entities.delete(77);
    h.frame();
    assert.ok(!d.round.hidden);
    h.state.run.wave = 10;
    h.bus.emit('run:wavePlanned', { wave: 10, plan: { swarm: { bossId: 'corsair_wing' } } });
    h.bus.emit('swarm:bossHp', { name: 'Corsair Wing', frac: .8, alive: 4, total: 5 });
    h.frame();
    assert.equal(survivalHud._swarmView.bossTicks, '0.2');
  });
});

test('one boss bar and one chain stay current in flight, paused, docked, at victory and on the results', () => {
  withFakeDoc(() => {
    const h = bootBossFight();
    const d = () => route.swarmRunHud.dom;
    const stages = [
      ['flight', () => {}],
      ['paused', () => { h.state.mode = 'paused'; }],
      ['docked', () => { h.state.mode = 'flight'; h.state.ui.docked = true; }],
      ['victory', () => { h.state.ui.docked = false; h.state.run.phase = 'victory'; }],
      ['results', () => { h.state.run.phase = 'ended'; h.bus.emit('run:ended', { outcome: 'defeat' }); }],
    ];
    stages.forEach(([name, enter], i) => {
      enter();
      const pct = 90 - i * 10;
      h.hit(pct / 100);
      h.chain(10 + i);
      h.state.run.score = 1000 + i;
      h.frame();
      assert.equal(plates().length, 1, `${name}: one run plate`);
      assert.equal(bossBars().length, 1, `${name}: one boss bar`);
      assert.equal(chains().length, 1, `${name}: one chain`);
      assert.equal(d().bossPct.textContent, `${pct}%`, `${name}: the bar shows the hit that just landed`);
      assert.equal(d().chainCount.textContent, `· ${10 + i}`, `${name}: the chain is current`);
    });
  });
});

test('transient banners still play over the one plate and never put up a second one', () => {
  withFakeDoc(() => {
    const h = bootBossFight();
    h.hit(0.6);
    h.frame();
    h.bus.emit('swarm:roundSlam', { wave: 5, boss: { name: 'Iron Maw' } });
    h.frame();
    assert.equal(swarmJuiceHud._dom.title.hidden, false, 'the round card plays');
    assert.equal(bossBars().length, 1);
    h.state.simTime += 4;
    h.frame();
    h.bus.emit('swarm:bossDown', { name: 'Iron Maw' });
    h.frame();
    assert.equal(swarmJuiceHud._dom.bossDown.hidden, false, 'the falling word plays');
    assert.equal(bossBars().length, 0, 'the bar leaves with the boss');
    assert.equal(plates().length, 1, 'the round header takes the seat back');
    h.state.run.phase = 'ended';
    h.bus.emit('run:ended', { outcome: 'defeat' });
    h.frame();
    h.state.simTime += .12;
    h.frame();
    assert.equal(swarmJuiceHud._dom.bossDown.hidden, true, 'no banner outlives the run');
  });
});

test('the next run inherits no boss, chain or reward: after Again, after an exit and after a kind change', () => {
  const leave = {
    again(h) {
      h.state.run = { ...makeSwarmState({ wave: 1, score: 0, credits: 0, resolvedThreat: 0 }).run };
      h.bus.emit('run:started', {});
      assert.equal(plates().length, 0, 'the old picture leaves at once');
    },
    exit(h) {
      h.bus.emit('game:exitToMenu', {});
      assert.equal(plates().length, 0, 'the old picture leaves at once');
      h.state.mode = 'menu';
      h.frame();
      assert.equal(plates().length, 0, 'no plate on the title');
      h.state.mode = 'flight';
      h.state.run = { ...makeSwarmState({ wave: 1 }).run };
    },
    adventure(h) {
      h.state.run = { kind: 'adventure', phase: 'inactive' };
      h.frame();
      assert.equal(plates().length, 0, 'Adventure never shows the Swarm plate');
      assert.equal(bossBars().length + chains().length, 0);
      h.state.run = { ...makeSwarmState({ wave: 1 }).run };
    },
  };
  for (const [name, go] of Object.entries(leave)) {
    for (const phase of ['victory', 'ended', 'active']) {
      withFakeDoc(() => {
        const h = bootBossFight();
        h.hit(0.3);
        h.chain(28);
        h.bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Thrown mass', credits: 25, score: 100, xp: 5 });
        h.frame();
        assert.equal(bossBars().length, 1);
        h.state.run.phase = phase;
        if (phase === 'ended') h.bus.emit('run:ended', { outcome: 'defeat' });
        h.frame();
        go(h);
        h.frame();
        const at = `${name} from ${phase}`;
        assert.equal(plates().length, 1, `${at}: the new run has its own plate`);
        assert.equal(bossBars().length, 0, `${at}: no old boss`);
        assert.equal(chains().length, 0, `${at}: no old chain`);
        assert.equal(route.swarmRunHud.dom.award.hidden, true, `${at}: no old reward`);
        assert.equal(route.swarmRunHud.dom.roomMult.hidden, true, `${at}: no old room badge`);
      });
    }
  }
});

test('an earned Scrap receipt seats one notch beside a total that is already final', () => {
  withFakeDoc(() => {
    const { state, bus, frame } = bootBossFight();
    const pay = (credits) => {
      state.run.credits += credits;
      bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Pulse Cannon', credits, score: 10, xp: 1 });
    };
    frame();
    const d = route.swarmRunHud.dom;
    assert.equal(d.award.hidden, true, 'nothing earned, nothing shown');

    pay(5);
    frame();
    assert.equal(d.scrapNum.textContent, '425', 'the total is final on the first frame');
    assert.equal(d.award.textContent, '+5');
    const notch = d.award.dataset.notch;
    assert.ok(notch, 'the notch is travelling');

    state.simTime += AWARD_JOIN_S / 2;
    pay(7);
    frame();
    assert.equal(d.award.textContent, '+12', 'a gain landing with it joins it');
    assert.equal(d.award.dataset.notch, notch, 'joining never restarts the travel');

    state.simTime += AWARD_JOIN_S;
    pay(3);
    frame();
    assert.equal(d.award.textContent, '+12', 'a later gain waits its turn');
    assert.equal(d.scrapNum.textContent, '435', 'the total never waits');

    state.simTime += SWARM_AWARD_NOTCH_S;
    frame();
    assert.equal(d.award.textContent, '+3');
    assert.notEqual(d.award.dataset.notch, notch, 'the next receipt plays its own notch');

    state.simTime += SWARM_AWARD_NOTCH_S + 0.01;
    frame();
    assert.equal(d.award.hidden, true, 'then the lane is quiet');
  });
});

test('a pause, a docking, a win, a death or a lethal warning stops the notch, and it never replays', () => {
  const interrupt = {
    upgrade: [(s) => { s.mode = 'paused'; }, (s) => { s.mode = 'flight'; }],
    dock: [(s) => { s.ui.docked = true; }, (s) => { s.ui.docked = false; }],
    victory: [(s) => { s.run.phase = 'victory'; }, () => {}],
    death: [(s) => { s.run.phase = 'ended'; }, () => {}],
    warning: [(s) => { flightWarningByState.set(s, { placement: { x: 0, y: 0, width: 1, height: 1 } }); },
      (s) => { flightWarningByState.delete(s); }],
  };
  for (const [name, [stop, resume]] of Object.entries(interrupt)) {
    withFakeDoc(() => {
      const { state, bus, frame } = bootBossFight();
      state.run.credits += 9;
      bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Pulse Cannon', credits: 9, score: 10, xp: 1 });
      frame();
      const d = route.swarmRunHud.dom;
      assert.equal(d.award.hidden, false);
      stop(state);
      frame();
      assert.equal(d.award.hidden, true, `${name} stops the notch`);
      assert.equal(d.scrapNum.textContent, '429', `${name} keeps the earned total`);
      resume(state);
      frame();
      assert.equal(d.award.hidden, true, `${name}: the old reward is not replayed`);
    });
  }
});

test('reduced motion keeps the earned words and drops the travel', () => {
  withFakeDoc(({ html }) => {
    html.classList.add('sf-reduce-motion');
    const { bus, frame } = bootBossFight();
    bus.emit('run:awarded', { reason: 'kill', causePhrase: 'Pulse Cannon', credits: 4, score: 10, xp: 1 });
    frame();
    const d = route.swarmRunHud.dom;
    assert.equal(d.award.textContent, '+4');
    assert.equal(d.award.dataset.notch, undefined);
    assert.match(SWARM_HUD_LAYER_CSS, /html\.sf-reduce-flash \.sf-swhud__award/);
  });
});

test('the one plate is built by the Swarm door; no other layer mounts one', () => {
  const read = (name) => readFileSync(new URL(`../src/ui/${name}`, import.meta.url), 'utf8');
  assert.match(read('uiDoors.js'), /piece\('swarmRunHud', .*, DOOR_SWARM\)/);
  for (const name of ['uiRoot.js', 'survivalHud.js', 'swarmJuiceHud.js']) {
    assert.doesNotMatch(read(name), /createSwarmHudLayer|createSwarmRunHud|swarmChainBridge\.owner/, name);
  }
});
