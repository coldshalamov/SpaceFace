import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ADVENTURE_ARENA_SITES } from '../src/data/adventureArenaSites.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { sampleGamepadFrame } from '../src/systems/gamepad.js';
import { missions } from '../src/systems/missions.js';
import { scenarioRuntime } from '../src/systems/scenarioRuntime.js';
import { createComms } from '../src/ui/comms.js';
import { createStage } from '../src/ui/stage.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));

function mount(t) {
  const { doc, advanceTime, restore } = installDom();
  const createElement = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const node = createElement(tag);
    node.insertAdjacentHTML = (_, html) => { node.innerHTML += html; };
    return node;
  };
  const root = doc.createElement('div');
  root.id = 'ui-root';
  doc.body.appendChild(root);
  const keys = new Set();
  doc.addEventListener = (name, fn) => { if (name === 'keydown') keys.add(fn); };
  doc.removeEventListener = (name, fn) => { if (name === 'keydown') keys.delete(fn); };
  const press = (code) => {
    const event = { code, target: doc.body, preventDefault() {}, stopPropagation() {} };
    for (const fn of keys) fn(event);
  };

  const state = createGameState(312);
  state.mode = 'flight';
  state.simTime = 400;
  state.playerId = 1;
  state.world.currentSectorId = 'sector_vesta_forge';
  state.onboarding = { active: false, finished: true };
  state.settings.gameplay.tutorialHints = false;
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} });
  const bus = createBus();
  const audioHost = Object.create(audio);
  const registry = { get: name => name === 'audio' ? audioHost : null };
  audioHost.init({ state, bus, registry });
  const speeches = [];
  const speechDescriptors = ['speechSynthesis', 'SpeechSynthesisUtterance']
    .map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  Object.defineProperty(globalThis, 'speechSynthesis', {
    configurable: true,
    value: {
      getVoices: () => [{ localService: true, lang: 'en-US' }],
      speak: (line) => speeches.push(line),
      cancel() {},
    },
  });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: class { constructor(text) { this.text = text; } },
  });
  const stage = createStage({ document: doc });
  const comms = createComms({ state, bus, registry, stage });
  const missionHost = Object.create(missions);
  missionHost.init({ state, bus, registry, helpers: {} });
  const cues = [];
  bus.on('audio:cue', (cue) => cues.push(cue));
  t.after(() => {
    comms.destroy();
    stage.destroy();
    audioHost.destroy();
    for (const [name, descriptor] of speechDescriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    restore();
  });
  return { doc, state, bus, comms, cues, speeches, missionHost, advanceTime, press,
    line: () => doc.querySelector('.sf-speaker__line')?.textContent || null };
}

test('the live episode clear puts Kiln, the payout and one hero stinger on the speaker strip', (t) => {
  const h = mount(t);
  const [row] = ADVENTURE_EPISODES;
  const site = ADVENTURE_ARENA_SITES.find((entry) => entry.siteId === row.siteId);
  h.state.entities.get(1).pos = { ...site.center };
  const cast = [];
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: cast.length + 10, alive: true };
      h.state.entities.set(entity.id, entity);
      cast.push(entity);
      return entity;
    },
  };
  updateAdventureEpisodes(h.state, h.bus, 1 / 60, helpers);
  assert.ok(cast.length);
  assert.equal(h.line(), null);
  for (const hull of cast) hull.alive = false;
  updateAdventureEpisodes(h.state, h.bus, 1 / 60, helpers);
  h.comms.tickLines();

  assert.equal(h.doc.querySelector('.sf-speaker__name').textContent, 'Kiln');
  assert.ok(h.doc.querySelector('.sf-speaker__face'));
  assert.equal(h.line(), row.kilnLine);
  assert.match(h.doc.querySelector('.sf-speaker__note').textContent, /1,400 cr/);
  assert.deepEqual(h.cues.map(({ id, hero, duck }) => ({ id, hero, duck })), [
    { id: 'sfx_mission_complete', hero: true, duck: true },
  ]);

  h.press('Space');
  assert.equal(h.line(), null);
  h.press('KeyR');
  assert.equal(h.line(), row.kilnLine);
  assert.equal(h.cues.length, 1, 'replay does not play the completion stinger again');
  assert.deepEqual(h.speeches.map((line) => line.text), [row.kilnLine, row.kilnLine]);
  h.advanceTime(Math.max(2500, 45 * row.kilnLine.length) - 1);
  h.comms.tickLines();
  assert.equal(h.line(), row.kilnLine);
  h.advanceTime(1);
  h.comms.tickLines();
  assert.equal(h.line(), null);
});

test('the queue waits for a lull, puts authored dialogue first and drops chatter after eight seconds', (t) => {
  const h = mount(t);
  const boss = { id: 12, data: { boss: {} } };
  const spawnBoss = () => h.bus.emit('entity:spawned', { entity: boss });
  const defeatBoss = () => h.bus.emit('entity:destroyed', { id: boss.id });
  spawnBoss();
  function chatter(text) { h.bus.emit('comms:popup', { sender: 'ROOK', category: 'personal', text }); }
  chatter('First.');
  chatter('Second.');
  chatter('Third.');
  chatter('Overflow.');
  assert.equal(h.line(), null);

  const [opening] = scenarioContract.dialogue;
  const beat = scenarioContract.beats.find((entry) => entry.id === opening.beatId);
  h.state.simTime = beat.timeStartS + 1;
  const scenario = Object.create(scenarioRuntime);
  scenario.init({ state: h.state, bus: h.bus, helpers: { scenarioContract } });
  t.after(() => scenario.dispose());
  scenario.update();
  assert.equal(h.line(), null);
  defeatBoss();
  h.doc.body.setAttribute('data-sf-voice-seat', 'deck');
  h.comms.tickLines();
  assert.equal(h.line(), null);
  assert.equal(h.speeches.length, 0);
  h.doc.body.removeAttribute('data-sf-voice-seat');
  h.comms.tickLines();
  assert.equal(h.line(), opening.text);
  h.press('Space');
  assert.equal(h.line(), 'First.');
  h.press('Space');
  assert.equal(h.line(), 'Second.');
  h.press('Space');
  assert.equal(h.line(), null);

  spawnBoss();
  chatter('Stale.');
  h.advanceTime(8000);
  defeatBoss();
  h.comms.tickLines();
  assert.equal(h.line(), null);
});

test('mission failure uses the same strip and a pad tap replays its words without firing the bomb', (t) => {
  const h = mount(t);
  const mission = { id: 'lost-freight', title: 'Lost freight', type: 'delivery', status: 'active', params: {} };
  h.state.missions.active.push(mission);
  h.missionHost._failMission(mission, 0, 'cargo_lost');
  h.comms.tickLines();
  assert.match(h.line(), /^Mission FAILED: Lost freight/);
  assert.deepEqual(h.cues.map(({ id, hero, duck }) => ({ id, hero, duck })), [
    { id: 'deny', hero: true, duck: true },
  ]);
  const outcome = h.line();
  h.press('Space');

  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const oldGetGamepads = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [
    { id: 'test pad', connected: true, index: 0, mapping: 'standard', buttons, axes: [0, 0, 0, 0] },
  ] });
  t.after(() => {
    if (oldGetGamepads) Object.defineProperty(navigator, 'getGamepads', oldGetGamepads);
    else delete navigator.getGamepads;
  });
  function pressY(held) {
    buttons[3] = { pressed: held, value: Number(held) };
    return sampleGamepadFrame().pads[0].buttons[3].pressed;
  }
  assert.equal(pressY(true), false);
  assert.equal(pressY(false), false);
  assert.equal(h.line(), outcome);
  assert.equal(h.cues.length, 1);
  assert.deepEqual(h.speeches.map((line) => line.text), [outcome, outcome]);

  h.press('Space');
  assert.equal(pressY(true), false);
  h.doc.body.setAttribute('data-hud-attention', 'fight');
  assert.equal(pressY(true), false, 'entering a fight does not leak the replay tap to Bomb');
  assert.equal(pressY(false), false);
  assert.equal(h.line(), null);
  h.doc.body.removeAttribute('data-hud-attention');

  assert.equal(pressY(true), false);
  h.advanceTime(250);
  assert.equal(pressY(true), true, 'holding Y forwards the bomb press');
  assert.equal(pressY(false), false);
});
