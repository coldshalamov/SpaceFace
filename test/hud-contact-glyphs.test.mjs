// The HUD contact roster (src/ui/hud.js overview rows) printed empty squares after the
// ALLY/HOSTILE state tags: hollow unlit tier-pip slots, the U+2060 word-joiner in names, and
// the target panel's ▰/▱ pip text are all outside the bundled HUD font subsets
// (styles/fonts/*.woff2 carry no ◆ ▲ ■ ▰ ▱ ➤ ◎ or arrow glyphs beyond ↑/↓). This pins every
// string the roster and its target card can emit to codepoints those fonts actually draw.
import test from 'node:test';
import assert from 'node:assert/strict';

import { updateAdventureSenses } from '../src/ai/adventureSenses.js';
import { makeEntity } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { contactStateWord } from '../src/systems/scanner.js';
import { contactOverflowSummary, createHud, manifestSummary } from '../src/ui/hud.js';
import { formatRosterCount } from '../src/ui/hudAttention.js';
import { formatDistance } from '../src/ui/units.js';
import { targetIntelReadout } from '../src/ui/targetPanel.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

// Union of the shipped subsets' cmaps (Instrument Sans, Archivo latin + latin-ext,
// Bricolage Grotesque) — extracted from styles/fonts/*.woff2. A roster character outside
// these ranges paints as a missing-glyph box wherever no fallback font carries it.
const FONT_RANGES = [
  [0x000D, 0x000D], [0x0020, 0x007E], [0x00A0, 0x017F], [0x018F, 0x018F], [0x0192, 0x0192],
  [0x019D, 0x019D], [0x01A0, 0x01A1], [0x01AF, 0x01B0], [0x01C4, 0x01DC], [0x01E6, 0x01E7],
  [0x01EA, 0x01EB], [0x01FA, 0x021B], [0x022A, 0x022D], [0x0230, 0x0233], [0x0237, 0x0237],
  [0x0259, 0x0259], [0x0272, 0x0272], [0x02B9, 0x02BA], [0x02BC, 0x02BC], [0x02C6, 0x02C7],
  [0x02C9, 0x02C9], [0x02DA, 0x02DA], [0x02DC, 0x02DD], [0x0300, 0x0301], [0x0303, 0x0304],
  [0x0308, 0x0309], [0x0323, 0x0323], [0x1E24, 0x1E25], [0x1E62, 0x1E63], [0x1E6C, 0x1E6D],
  [0x1E80, 0x1E85], [0x1E9E, 0x1E9E], [0x1EF2, 0x1EF9], [0x2002, 0x2002], [0x2009, 0x2009],
  [0x200B, 0x200B], [0x2013, 0x2014], [0x2018, 0x201A], [0x201C, 0x201E], [0x2020, 0x2020],
  [0x2022, 0x2022], [0x2026, 0x2026], [0x2032, 0x2033], [0x2039, 0x203A], [0x2044, 0x2044],
  [0x20A1, 0x20A1], [0x20A3, 0x20A4], [0x20A6, 0x20A7], [0x20A9, 0x20A9], [0x20AB, 0x20AD],
  [0x20B1, 0x20B2], [0x20B5, 0x20B5], [0x20B9, 0x20BA], [0x20BC, 0x20BD], [0x2113, 0x2113],
  [0x2122, 0x2122], [0x2191, 0x2191], [0x2193, 0x2193], [0x2212, 0x2212], [0x2215, 0x2215],
  [0xFEFF, 0xFEFF],
];
const inFont = (cp) => FONT_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);

function assertInFont(strings, label) {
  for (const s of strings) {
    assert.equal(typeof s, 'string', `${label} must be a string`);
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      assert.ok(inFont(cp),
        `${label} ${JSON.stringify(s)} carries U+${cp.toString(16).toUpperCase()} outside the HUD font subsets`);
    }
    assert.ok(!s.includes('\u2060'), `${label} ${JSON.stringify(s)} still carries the U+2060 word-joiner`);
  }
}

test('the flight HUD prints in-font contact rows and draws only lit threat bars', () => {
  const state = createGameState(1);
  state.mode = 'flight';
  state.playerId = 1;
  const contacts = [
    makeEntity({ id: 1, type: 'ship', team: 1, data: {} }),
    makeEntity({ id: 2, type: 'ship', team: 1, mass: 180, pos: { x: 152, z: 0 },
      data: { callsign: 'Relief-Freighter Choir-Tender' } }),
    makeEntity({ id: 3, type: 'ship', team: 3, mass: 1500, pos: { x: 238, z: 0 },
      data: { callsign: 'Raider Vee-Two', ai: { huntPlayer: true }, weapons: ['wpn_pulse_s'] } }),
  ];
  for (const contact of contacts) {
    state.entities.set(contact.id, contact);
    state.entityList.push(contact);
  }

  const dom = installDom();
  const bus = createBus();
  let hud;
  try {
    hud = createHud({ state, bus, helpers: {} }, null);
    bus.emit('ui:toggleOverview'); // The flight input's O command.
    const roster = dom.hudRoot.querySelector('.sf-overview');
    assert.ok(roster, 'pinning mounts the roster in the flight HUD');
    assertInFont([roster.textContent], 'mounted roster text');

    const rows = new Map(roster.querySelectorAll('.sf-overview-row').map(row => [
      row.querySelector('.sf-overview-row__state').textContent, row,
    ]));
    const ally = rows.get('ALLY');
    const hostile = rows.get('HOSTILE');
    assert.ok(ally && hostile, 'the census supplies both IFF states to the mounted roster');
    assert.equal(ally.querySelector('.sf-overview-row__name').textContent, 'Relief-Freighter Choir-Tender');
    assert.equal(ally.querySelector('.sf-overview-row__tier').querySelectorAll('i').length, 0);
    const hostileBars = hostile.querySelector('.sf-overview-row__tier').querySelectorAll('i');
    assert.equal(hostileBars.length, 2);
    assert.ok(hostileBars.every(bar => bar.classList.contains('is-lit')));
  } finally {
    hud?.destroy();
    dom.restore();
  }
});

test('mounted roster detail lines (scanned wreck, working hauler, wingman) stay in the HUD font', () => {
  const state = createGameState(1);
  state.mode = 'flight';
  state.playerId = 1;
  const contacts = [
    makeEntity({ id: 1, type: 'ship', team: 1, data: {} }),
    makeEntity({ id: 2, type: 'wreck', team: 0, mass: 800, pos: { x: 420, z: -140 },
      data: { callsign: 'Broken Freighter', scanned: true, weakPoint: { label: 'REACTOR VENT' },
        manifest: [
          { id: 'cmdty_ore_iron', qty: 4 },
          { id: 'cmdty_ore_copper', qty: 2 },
          { id: 'cmdty_silicate', qty: 1 },
        ] } }),
    makeEntity({ id: 3, type: 'ship', team: 2, mass: 400, pos: { x: 400, z: -60 },
      data: { callsign: 'Hauler One', ai: { passive: true }, trafficRole: 'hauler', jobPhase: 'loading' } }),
    makeEntity({ id: 4, type: 'ship', team: 0, mass: 120, pos: { x: 180, z: -80 },
      data: { callsign: 'Wing Pal', isWingman: true } }),
    makeEntity({ id: 5, type: 'wreck', team: 0, mass: 800, pos: { x: 350, z: 120 },
      data: { callsign: 'Derelict Hull' } }),
  ];
  for (const contact of contacts) {
    state.entities.set(contact.id, contact);
    state.entityList.push(contact);
  }

  const dom = installDom();
  const bus = createBus();
  let hud;
  try {
    hud = createHud({ state, bus, helpers: {} }, null);
    bus.emit('ui:toggleOverview'); // The flight input's O command.
    const roster = dom.hudRoot.querySelector('.sf-overview');
    assert.ok(roster, 'pinning mounts the roster in the flight HUD');
    const rows = [...roster.querySelectorAll('.sf-overview-row')];
    assert.equal(rows.length, 4, 'scanned wreck, working hauler, wingman and unscanned wreck all mount');
    assertInFont(rows.map(row => row.textContent), 'mounted roster row');
    const details = rows.map(row => row.querySelector('.sf-overview-row__detail')?.textContent || '');
    assert.ok(details.some(d => d.includes('Iron Ore') && d.includes('WEAK REACTOR VENT')),
      `scanned wreck prints its manifest and weak point: ${details.join(' / ')}`);
    assert.ok(details.some(d => d === '??? UNSCANNED'), 'unscanned wreck keeps the ghost detail line');
    assert.ok(details.some(d => d.includes('WORK')), 'a working hauler prints its job phase on the detail line');
    const wingman = rows.find(row => row.querySelector('.sf-overview-row__state').textContent === 'WINGMAN');
    assert.ok(wingman, 'the wingman row carries the WINGMAN tag');
    assert.equal(wingman.querySelector('.sf-overview-row__tier').querySelectorAll('i').length, 0,
      'a tier-0 wingman paints no threat bars behind its tag');
  } finally {
    hud?.destroy();
    dom.restore();
  }
});

test('every roster state word, count, overflow and manifest string is in the HUD font', () => {
  const state = { playerId: 'player', world: { currentSectorId: 'sector_helios_prime' } };
  // Entity shapes the live producers send (scanner.js branches): a hunting raider, a
  // team-0 wingman/ally, a passive trader, a lawful patrol and a wreck-like derelict.
  const entities = [
    { id: 'raider', type: 'ship', team: 3, data: { ai: { huntPlayer: true, fsm: 'attack' }, role: 'pirate' } },
    { id: 'wing', type: 'ship', team: 0, data: { isWingman: true } },
    { id: 'ally', type: 'ship', team: 0, data: {} },
    { id: 'trader', type: 'ship', team: 2, data: { ai: { passive: true }, trafficRole: 'hauler' } },
    { id: 'patrol', type: 'ship', team: 2, data: { ai: { lawful: true }, trafficRole: 'patrol' } },
    { id: 'wreck', type: 'wreck', team: 0, data: {} },
  ];
  const words = entities.map((e) => contactStateWord(e, 1, state));
  assert.ok(words.includes('HOSTILE') && words.includes('ALLY') && words.includes('WINGMAN'),
    `live state words covered: ${words.join(', ')}`);
  assertInFont(words, 'contact state word');

  // The roster's own producers, fed the row records updateOverview builds per sample.
  const contacts = [
    { hostile: true, ally: false, isWreck: false },
    { hostile: true, ally: false, isWreck: false },
    { hostile: false, ally: true, isWreck: false },
    { hostile: false, ally: false, isWreck: true },
    { hostile: false, ally: false, isWreck: false },
  ];
  assertInFont([
    formatRosterCount(contacts),
    formatRosterCount(contacts.slice(0, 1)),
    formatRosterCount([{ hostile: false, ally: false, isWreck: false }]),
    contactOverflowSummary(contacts, 2),
    contactOverflowSummary(contacts, 4),
    manifestSummary({ data: { manifest: [{ id: 'ore_iron', qty: 4 }, { id: 'ore_copper', qty: 2 }, { id: 'ore_zinc', qty: 1 }] } }),
    manifestSummary({ data: {} }),
    formatDistance(238),
    formatDistance(null),
    '??? UNSCANNED',
  ], 'roster string');
});

test('target card intent and threat pips are plain in-font text', () => {
  const player = { id: 'player', team: 1, pos: { x: 0, y: 0, z: 0 } };
  const state = { playerId: 'player', world: { currentSectorId: 'sector_helios_prime' } };
  const hostile = {
    id: 'raider', type: 'ship', alive: true, team: 3, mass: 1500,
    data: { ai: { huntPlayer: true }, weapons: ['wpn_pulse_s'], trafficRole: 'raider' },
  };
  const ally = {
    id: 'escort', type: 'ship', alive: true, team: 1, mass: 180,
    data: { ai: {}, role: 'escort' },
  };
  const strings = [];
  for (const target of [hostile, ally]) {
    const intel = targetIntelReadout(target, player, state, 800);
    strings.push(intel.intent, intel.motive, intel.threatPips, intel.workStatus || '');
  }
  assertInFont(strings, 'target intel string');
  assert.match(targetIntelReadout(hostile, player, state, 800).threatPips, /^#+-*$/,
    'threat pips use only ASCII the HUD font draws');
});

test('worker spot warnings follow the visible pirate, its fuse and its lifetime', () => {
  const state = createGameState(1);
  state.mode = 'flight';
  state.playerId = 1;
  state.world.currentSectorId = 'sector_helios_prime';
  const player = makeEntity({ id: 1, type: 'ship', team: 0 });
  const pirate = makeEntity({ id: 71, type: 'ship', team: 1, pos: { x: 1000, z: 0 },
    data: { ai: { perceptionRange: 900, archetype: 'pirate' } } });
  pirate.occupantGeneration = 71;
  for (const e of [player, pirate]) {
    state.entities.set(e.id, e);
    state.entityList.push(e);
  }
  const [p, enemy] = structuredClone(state.entityList);
  enemy.occupantGeneration = pirate.occupantGeneration;
  const worker = { playerId: p.id, world: { ...state.world }, entityList: [p, enemy],
    entities: new Map([[p.id, p], [enemy.id, enemy]]) };
  const dom = installDom({ advanceClock: true });
  const bus = createBus();
  const relay = { emit: (name, payload) => bus.emit(name, structuredClone(payload)) };
  let hud;
  try {
    hud = createHud({ state, bus, helpers: {
      worldToScreen: (pos, out = {}) => Object.assign(out, { x: 640 + pos.x / 10, y: 360, onScreen: true }),
    } }, null);
    const read = (time, transitions) => {
      state.simTime = worker.simTime = time;
      assert.equal(updateAdventureSenses(worker, relay), transitions);
      for (let i = 0; i < 3; i++) {
        dom.advanceTime(34);
        state.tick++;
        hud.frame(1 / 30);
      }
      const { source } = hud.getWorldMarkerState();
      return source.sensePipCount ? source.sensePips[0].text : null;
    };
    assert.equal(read(0, 1), '? 0%');
    assert.equal(read(1.25, 0), '? 50%');
    enemy.pos.x = pirate.pos.x = 800;
    assert.equal(read(1.5, 1), '!');
    pirate.occupantGeneration++;
    assert.equal(read(1.6, 0), null, 'the next occupant must not inherit the alert');
  } finally {
    hud?.destroy();
    dom.restore();
  }
});
