// CX-061 — radio rules: the right mode, never twice, never over the action.
//
// The catalog test enumerates every authored bark line in the game and proves it carries a mode
// tag. The director tests drive the real emitters this build uses (`_speak`, `_speakStationPa`,
// `_speakOreFlood`, `_speakVictimDistress`, `_speakRichSeamHelp`) and the real event bus.

import test from 'node:test';
import assert from 'node:assert/strict';

import * as barksModule from '../src/data/barks.js';
import * as barkFillModule from '../src/data/barkSituationFill.js';
import * as directorModule from '../src/systems/barkDirector.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { createBus } from '../src/core/eventBus.js';
import {
  BARK_CATALOG_MODES,
  BARK_LINE_REPEAT_S,
  BARK_MODES,
  BARK_SPEAKER_GAP_S,
  BARK_TELEGRAPH_LULL_S,
  barkModeForSituation,
  isWarningSituation,
} from '../src/data/barkPolicy.js';
import { BARK_SPEAKERS, barkSpeakerFor } from '../src/data/barkSpeakers.js';
import { arenaGatesComms } from '../src/ui/comms.js';

const PLAYER_TEAM = 0;

function makeHarness(stateOverrides = {}) {
  const bus = createBus();
  const entities = new Map();
  const state = {
    mode: 'flight',
    tick: 0,
    simTime: 0,
    playerId: 1,
    entities,
    entityList: [],
    meta: { seed: 9173 },
    world: {},
    story: { titles: { byId: {} } },
    settings: { audio: {}, accessibility: {} },
    heat: { wanted: false, level: 0, fines: 0 },
    law: { fines: 0, citations: [] },
    ...stateOverrides,
  };
  const add = (spec) => {
    const entity = {
      id: spec.id,
      type: spec.type || 'ship',
      team: spec.team ?? 1,
      alive: spec.alive !== false,
      factionId: spec.factionId || 'faction_scn',
      pos: { x: spec.x ?? 0, z: spec.z ?? 0 },
      vel: { x: 0, z: 0 },
      hull: spec.hull ?? 100,
      hullMax: spec.hullMax ?? 100,
      data: spec.data || {},
      flags: spec.flags || {},
    };
    entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  add({ id: 1, team: PLAYER_TEAM, x: 0, z: 0 });
  const says = [];
  const receipts = [];
  bus.on('barkDirector:voice', (p) => receipts.push(p));
  const voice = { say: (req) => { says.push(req); return true; } };
  barkDirector.init({ state, bus, helpers: { voice } });
  return { bus, state, add, says, receipts };
}

function ledger(state) {
  return (state.barkDirectorRuntime && state.barkDirectorRuntime.voiceLedger) || [];
}

test.afterEach(() => { barkDirector.destroy(); });

function* stringsOf(value) {
  if (typeof value === 'string') { yield value; return; }
  if (Array.isArray(value)) { for (const entry of value) yield* stringsOf(entry); return; }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) yield* stringsOf(value[key]);
  }
}

test('every authored bark line in every catalog carries a live mode tag', () => {
  const modules = { barks: barksModule, barkSituationFill: barkFillModule, barkDirector: directorModule };
  const found = new Set();
  // The contact corpus is keyed by situation: the cell's tag is the runtime situation's tag
  // (the `distress` cell is Adventure even though scan/warn/taunt are contact chatter).
  for (const [moduleName, module] of Object.entries(modules)) {
    for (const [name, value] of Object.entries(module)) {
      if (!['BARKS', 'BARK_SITUATION_FILL'].includes(name)) continue;
      let lines = 0;
      for (const factionId of Object.keys(value)) {
        const pack = value[factionId];
        for (const situation of Object.keys(pack || {})) {
          const mode = barkModeForSituation(situation);
          assert.ok(mode, `${moduleName}.${name}.${factionId}.${situation} has no live mode tag`);
          for (const line of stringsOf(pack[situation])) {
            assert.equal(typeof line, 'string');
            assert.ok(line.trim().length > 0, `${moduleName}.${name}.${factionId}.${situation} holds an empty line`);
            lines += 1;
          }
        }
      }
      assert.ok(lines > 0, `${moduleName}.${name} holds no lines`);
    }
  }
  for (const [moduleName, module] of Object.entries(modules)) {
    for (const [exportName, value] of Object.entries(module)) {
      if (['BARKS', 'BARK_SITUATION_FILL'].includes(exportName)) continue;
      if (!Object.hasOwn(BARK_CATALOG_MODES, exportName)) continue;
      found.add(exportName);
      const mode = BARK_CATALOG_MODES[exportName];
      assert.ok(BARK_MODES.includes(mode), `${moduleName}.${exportName} is tagged '${mode}', not a live mode`);
      let lines = 0;
      for (const line of stringsOf(value)) {
        assert.equal(typeof line, 'string');
        assert.ok(line.trim().length > 0, `${moduleName}.${exportName} holds an empty line`);
        lines += 1;
      }
      assert.ok(lines > 0, `${moduleName}.${exportName} is tagged but holds no lines`);
    }
  }
  for (const name of Object.keys(BARK_CATALOG_MODES)) {
    if (['BARKS', 'BARK_SITUATION_FILL'].includes(name)) continue;
    assert.ok(found.has(name),
      `BARK_CATALOG_MODES tags '${name}' but no catalog module exports it — the tag guards nothing`);
  }
  // Reverse direction: a corpus that ships without a tag would be refused at runtime, so a new
  // catalog must decide its mode in the same change. Maera's flight lines are wingman chatter on
  // the story channel, not a bark catalog, so they are the one explicit exemption.
  const CATALOG_NAME = /(?:^BARKS$|_(?:BARKS|LINES|REGISTER|REGISTERS|HAILS|BEATS|THANKS|SCATTER|FILL)$)/;
  const EXEMPT = new Set(['MAERA_FLIGHT_LINES']);
  for (const [moduleName, module] of Object.entries(modules)) {
    for (const name of Object.keys(module)) {
      if (!CATALOG_NAME.test(name) || EXEMPT.has(name)) continue;
      assert.ok(Object.hasOwn(BARK_CATALOG_MODES, name),
        `${moduleName}.${name} is a bark catalog with no mode tag`);
    }
  }
});

test('every runtime situation the director can speak is tagged, and untagged is refused', () => {
  for (const situation of [...barksModule.BARK_SITUATIONS, ...barksModule.BARK_EVENT_SITUATIONS]) {
    assert.ok(barkModeForSituation(situation), `core situation '${situation}' has no mode tag`);
  }
  const eventSituations = [
    'body-near-miss', 'tumble-rake', 'thrown-wreck', 'adrift-confession', 'spill-notice',
    'lane-horn', 'lane-horn-dock', 'npc-counterplay', 'hull-recognition', 'stunt-recognition',
    'dock-deed', 'station-pa', 'ore-flood', 'hauler-rescue', 'hauler-regroup', 'empty-load',
    'rich-seam-help', 'miner-seam', 'law-pursuit', 'law-surrender', 'witness-crime',
    'law-intervention', 'law-step', 'freight-escape', 'rival-claim', 'rival-pressured',
    'rival-departed', 'vulture-claim', 'vulture-race', 'vulture-departed', 'gratitude-parcel',
    'memorial-scatter', 'cargo-spill', 'cargo_spill_restitution', 'cargo_spill_bounty',
    'cargo_spill_thanks',
  ];
  for (const situation of eventSituations) {
    assert.ok(barkModeForSituation(situation), `event situation '${situation}' has no mode tag`);
  }
  assert.equal(barkModeForSituation('hauler-hail'), 'adventure', 'the pass-by hail family is the open world\'s');
  assert.equal(barkModeForSituation('a-situation-nobody-tagged'), null);
  assert.equal(isWarningSituation('warn'), true);
  assert.equal(isWarningSituation('distress'), true);
  assert.equal(isWarningSituation('taunt'), false);
  assert.equal(isWarningSituation('law-surrender'), true);
  assert.equal(isWarningSituation('law-step'), false, 'a receipt is not a warning');
});

test('a Swarm run refuses every ship\'s radio', () => {
  const h = makeHarness({ run: { kind: 'survival', phase: 'round' } });
  const station = h.add({ id: 20, type: 'station', factionId: 'faction_scn', x: 120 });
  const enemy = h.add({
    id: 10, factionId: 'faction_reach', x: 220,
    data: { ai: { fsm: 'attack' }, combat: { targetId: 1 }, intent: { fire: true } },
  });

  for (const situation of ['attack', 'taunt', 'demand-cargo', 'hauler-hail']) {
    assert.equal(barkDirector._speak(enemy, situation, 'test'), false, `${situation} is not said in the Pit`);
  }
  const tags = [...barksModule.BARK_SITUATIONS, ...barksModule.BARK_EVENT_SITUATIONS]
    .map(barkModeForSituation).concat(Object.values(BARK_CATALOG_MODES));
  assert.ok(!tags.includes('both'), 'nothing is said in both doors');

  assert.equal(barkDirector._speakStationPa({ stationId: station.id, kind: 'hauler_dock', eventId: 'pa-1' }), null,
    'station desk radio is Adventure-only');
  assert.equal(barkDirector._speakOreFlood({
    byPlayer: true, yieldU: 20, bodyId: 99, x: 120, z: 0, commodityId: 'ore_iron', sectorId: 'sector_vesta',
  }), null, 'ore-flood radio is Adventure-only');
  assert.equal(barkDirector._speakVictimDistress({
    id: 40, entityId: 40, type: 'ship', factionId: 'faction_free', killerId: 1, targetHostileToPlayer: true,
  }, null), false, 'the dying hull mayday is Adventure-only');

  assert.equal(h.says.length, 0, 'nothing reached the voice');
  assert.ok(h.state.barkDirectorRuntime.radioRefusals.some((row) => row.reason === 'wrong-mode'),
    'the refuse ledger names wrong-mode, so a silent channel is explainable');
});

test('an Adventure run still speaks the station desk and the mayday', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const station = h.add({ id: 21, type: 'station', factionId: 'faction_scn', x: 120 });
  barkDirector._speakStationPa({ stationId: station.id, kind: 'hauler_dock', eventId: 'pa-2' });
  barkDirector._speakVictimDistress({
    id: 41, entityId: 41, type: 'ship', factionId: 'faction_free', killerId: 1, targetHostileToPlayer: true,
  }, null);
  assert.equal(h.says.length, 2, 'the open world keeps every line it shows today');
  assert.deepEqual(ledger(h.state).map((row) => row.mode), ['adventure', 'adventure']);
});

test('a line is never spoken twice inside ten minutes', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const minerA = h.add({ id: 50, factionId: 'faction_dmc', data: { ai: { role: 'miner' } } });
  const minerB = h.add({ id: 51, factionId: 'faction_dmc', data: { ai: { role: 'miner' } } });
  const request = (miner, reservationId) => ({
    helperId: 1,
    targetId: miner.id,
    reservationId,
  });
  assert.ok(barkDirector._speakRichSeamHelp(request(minerA, 'seam-1')), 'the first seam hail speaks');
  const firstText = ledger(h.state)[0].text;
  assert.equal(barkDirector._speakRichSeamHelp(request(minerB, 'seam-2')), null,
    'the same single-line hail from another miner is a repeat inside the window');
  h.state.simTime = BARK_LINE_REPEAT_S - 1;
  assert.equal(barkDirector._speakRichSeamHelp(request(minerB, 'seam-3')), null,
    'still inside ten minutes');
  h.state.simTime = BARK_LINE_REPEAT_S + 1;
  assert.ok(barkDirector._speakRichSeamHelp(request(minerB, 'seam-4')), 'after ten minutes it may speak again');
  const lines = ledger(h.state);
  assert.equal(lines[0].text, firstText);
  assert.equal(lines[1].text, firstText);
  assert.ok(lines[1].t - lines[0].t > BARK_LINE_REPEAT_S - 2, 'the repeat respects the window');
});

test('a speaker never holds the radio twice inside twenty seconds', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const hull = h.add({ id: 60, factionId: 'faction_reach', x: 200 });
  assert.equal(barkDirector._speak(hull, 'attack', 'test'), true);
  h.state.simTime = 5;
  assert.equal(barkDirector._speak(hull, 'taunt', 'test'), false,
    'the same hull may not key the mic again five seconds later');
  assert.equal(barkDirector._speak(hull, 'taunt', 'test'), false);
  h.state.simTime = BARK_SPEAKER_GAP_S + 1;
  assert.equal(barkDirector._speak(hull, 'taunt', 'test'), true,
    'after twenty seconds the hull has its voice back');
});

test('radio waits for a lull after a hostile attack telegraph, and a warning does not', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const teller = h.add({ id: 70, factionId: 'faction_reach', x: 200 });
  const talker = h.add({ id: 71, factionId: 'faction_free', x: 260 });
  const warner = h.add({ id: 72, factionId: 'faction_scn', x: 300, data: { ai: { fsm: 'warn' } } });
  h.bus.emit('ai:telegraph', { entityId: teller.id, kind: 'weapon_charge' });
  h.state.simTime = 1;
  assert.equal(barkDirector._speak(talker, 'taunt', 'test'), false,
    'a flavour line may not start inside the telegraph window');
  assert.equal(barkDirector._speak(warner, 'warn', 'test'), true,
    'a warning is the one class allowed inside the window');
  h.state.simTime = BARK_TELEGRAPH_LULL_S + 0.1;
  assert.equal(barkDirector._speak(talker, 'taunt', 'test'), true,
    'after the lull the radio speaks again');
  // A line queued during a lull can reach the arbiter's floor later; its `valid` must refuse a
  // surface that lands after a fresh telegraph, or radio starts over the tell anyway.
  const queued = h.says[h.says.length - 1];
  h.state.simTime += 0.5;
  h.bus.emit('ai:telegraph', { entityId: teller.id, kind: 'weapon_charge' });
  h.state.simTime += 0.2;
  assert.equal(typeof queued.valid, 'function');
  assert.equal(queued.valid(), false, 'a queued non-warning line yields the floor to a fresh telegraph');
});

test('one speaker per event: a kill gets one voice, not two', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const victim = h.add({
    id: 80, team: 2, factionId: 'faction_free', x: 200, alive: false,
    data: { displayName: 'Vesta Hauler', cargoManifest: { ownerId: 'owner-vesta', ownerName: 'Vesta Freight' } },
  });
  h.bus.emit('entity:killed', {
    id: victim.id, entityId: victim.id, type: 'ship',
    factionId: 'faction_free', killerId: 1, targetHostileToPlayer: true,
  });
  const killLines = ledger(h.state).filter((row) => row.t === 0);
  assert.equal(killLines.length, 1, 'the cargo citation and the distress transmission share one event slot');
  assert.ok(['cargo_spill_restitution', 'cargo_spill_bounty', 'cargo_spill_thanks', 'distress']
    .includes(killLines[0].situation));
});

test('the cast table names every faction and every working register', () => {
  for (const factionId of barksModule.BARK_FACTIONS) {
    const speaker = barkSpeakerFor({ factionId });
    assert.ok(speaker, `${factionId} has no speaker`);
    assert.ok(speaker.name && speaker.name.trim(), `${factionId} has no name`);
    assert.equal(speaker.register, factionId);
    assert.ok(speaker.voice && !speaker.voice.includes('!'), `${factionId} has no dry voice note`);
    assert.equal(speaker.deedAware, true, `${factionId} has no deed voice`);
  }
  const registers = [
    'dock_control', 'yardmaster', 'gate_control', 'control', 'cargo_recovery', 'hauler', 'miner',
    'working', 'spill-notice', 'lane-horn', 'tourist', 'grandee', 'courier', 'customs', 'salvor',
    'surveyor', 'tender', 'tug', 'rescue', 'pilot-cautious', 'pilot-cocky', 'pilot-panicky',
    'pilot-veteran',
  ];
  for (const register of registers) {
    const speaker = barkSpeakerFor({ register });
    assert.ok(speaker, `register ${register} has no speaker`);
    assert.equal(speaker.register, register);
    assert.ok(speaker.name && speaker.name.trim(), `register ${register} has no name`);
    assert.ok(speaker.voice && !speaker.voice.includes('!'), `register ${register} has no dry voice note`);
  }
  assert.equal(Object.keys(BARK_SPEAKERS).length, barksModule.BARK_FACTIONS.length + registers.length,
    'the cast table holds exactly the named factions and working registers');
  // Deed-aware lines cite a real deed: the dock corpus has a {deed} slot in every row.
  for (const tone of ['cold', 'warm']) {
    for (const line of barksModule.DOCK_DEED_BARKS[tone]) {
      assert.ok(line.includes('{deed}'), `dock deed line does not cite the deed: ${line}`);
    }
  }
});

test('the comms feed applies the same mode rule as the radio', () => {
  const swarm = { run: { kind: 'survival', phase: 'round' } };
  const adventure = { run: { kind: 'adventure', phase: 'active' } };
  assert.equal(arenaGatesComms(swarm, { mode: 'adventure', text: 'Yardmaster: loose ore' }), true,
    'an adventure line is gated in a live Swarm run');
  assert.equal(arenaGatesComms(swarm, { mode: 'both', text: 'contact chatter' }), false);
  assert.equal(arenaGatesComms(swarm, { mode: 'swarm', text: 'arena receipt' }), false);
  assert.equal(arenaGatesComms(swarm, { swarmAuthored: true, text: 'round call' }), false);
  assert.equal(arenaGatesComms(adventure, { mode: 'adventure', text: 'Dock control' }), false);
  assert.equal(arenaGatesComms(adventure, { mode: 'swarm', text: 'arena receipt' }), true,
    'a swarm-tagged line never draws in the open world feed');
  assert.equal(arenaGatesComms(adventure, { text: 'untagged legacy line' }), false,
    'untagged legacy payloads keep the old contract');
});

test('a law dispatch speaks once, from the responder nearest the player', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const far = h.add({ id: 90, team: 2, factionId: 'faction_scn', x: 900, data: { ai: { lawful: true, fsm: 'patrol' } } });
  const near = h.add({ id: 91, team: 2, factionId: 'faction_scn', x: 120, data: { ai: { lawful: true, fsm: 'patrol' } } });
  h.bus.emit('law:dispatchStarted', { responderIds: [far.id, near.id], incidentId: 'inc-1', t: 0 });
  const rows = ledger(h.state);
  assert.equal(rows.length, 1, 'one dispatch gets one voice');
  assert.equal(rows[0].speakerId, near.id, 'the hull nearest the player carries the call');
});

test('ten minutes of radio holds all three targets', () => {
  const h = makeHarness({ run: { kind: 'adventure', phase: 'active' } });
  const speakers = [];
  for (let i = 0; i < 48; i++) {
    speakers.push(h.add({ id: 1000 + i, factionId: barksModule.BARK_FACTIONS[i % barksModule.BARK_FACTIONS.length], x: 120 + i }));
  }
  const situations = ['attack', 'warn', 'taunt', 'flee', 'reinforce', 'scan', 'patrol-greeting', 'demand-cargo'];
  const texts = [];
  // 600 simulated seconds at 0.5 s steps, with a telegraph every 7 s and a line attempted at
  // most every 0.5 s. The corpus is deliberately over-driven: every rule must hold anyway.
  for (let step = 0; step <= 1200; step++) {
    h.state.simTime = step * 0.5;
    if (step % 14 === 0) {
      h.bus.emit('ai:telegraph', { entityId: speakers[step % speakers.length].id, kind: 'weapon_charge' });
      texts.push({ t: h.state.simTime, telegraph: true });
    }
    const speaker = speakers[(step * 7) % speakers.length];
    const situation = situations[step % situations.length];
    barkDirector._admitBark({
      channel: 'bark',
      text: `${situation} line ${step % 37}`,
      situation,
      speakerId: speaker.id,
      factionId: speaker.factionId,
      kind: 'barkDirector',
    }, { say: () => true });
  }
  const lines = ledger(h.state);
  assert.ok(lines.length > 100, `the soak must actually speak; got ${lines.length} lines`);
  for (let i = 0; i < lines.length; i++) {
    assert.equal(lines[i].mode, 'adventure');
    for (let j = i + 1; j < lines.length; j++) {
      assert.ok(lines[j].text !== lines[i].text || lines[j].t - lines[i].t >= BARK_LINE_REPEAT_S,
        `line repeated inside ten minutes: ${lines[i].text}`);
      if (lines[j].speakerKey && lines[j].speakerKey === lines[i].speakerKey) {
        assert.ok(lines[j].t - lines[i].t >= BARK_SPEAKER_GAP_S,
          `speaker ${lines[i].speakerKey} spoke twice inside twenty seconds`);
      }
    }
  }
  for (const row of lines) {
    if (row.warning) continue;
    for (const beat of texts) {
      if (!beat.telegraph) continue;
      const gap = row.t - beat.t;
      assert.ok(gap < 0 || gap >= BARK_TELEGRAPH_LULL_S,
        `non-warning line '${row.text}' started ${gap.toFixed(2)}s after a telegraph`);
    }
  }
});
