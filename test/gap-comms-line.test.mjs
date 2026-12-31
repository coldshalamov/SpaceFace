import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { audio } from '../src/audio/audioSystem.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { MISSION_TUNING } from '../src/data/missionsData.js';
import { updateAdventureEpisodes } from '../src/systems/adventureEpisodes.js';
import { sampleGamepadFrame } from '../src/systems/gamepad.js';
import { input } from '../src/systems/input.js';
import { missions } from '../src/systems/missions.js';
import { heldPower } from '../src/systems/powerVerbs.js';
import { scenarioRuntime } from '../src/systems/scenarioRuntime.js';
import { BINDINGS, refreshKeyboardPrompts, setPromptDevice } from '../src/ui/bindings.js';
import { createComms } from '../src/ui/comms.js';
import { createDiscoveryPlate } from '../src/ui/discoveryPlate.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { recordBeatStep } from '../src/story/campaign47a/index.js';
import { resolveHudAttention, resolveVoiceSeat } from '../src/ui/hudAttention.js';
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
  const stage = createStage({ document: doc });
  let screen = null;
  const screenManager = { top: () => screen, isOpen: () => screen !== null };
  const comms = createComms({ state, bus, registry, stage, screenManager });
  const missionHost = Object.create(missions);
  missionHost.init({ state, bus, registry, helpers: {} });
  const cues = [];
  bus.on('audio:cue', (cue) => cues.push(cue));
  t.after(() => {
    comms.destroy();
    missionHost.destroy();
    stage.destroy();
    audioHost.destroy();
    restore();
  });
  // Space skips a line in a dock only.
  const skip = () => {
    const was = [state.ui.docked, screen];
    [state.ui.docked, screen] = [true, 'station'];
    press('Space');
    [state.ui.docked, screen] = was;
  };
  return { doc, state, bus, comms, cues, missionHost, advanceTime, press, skip,
    setScreen: (name) => { screen = name; },
    line: () => doc.querySelector('.sf-speaker__line')?.textContent || null };
}

function dockWithPassengerContracts(h, count) {
  const stationId = 'station_helios';
  const contracts = Array.from({ length: count }, (_, i) => ({
    id: `passenger-${i + 1}`,
    title: `Passenger ${i + 1}`,
    type: 'passenger_transport',
    status: 'active',
    destStationId: stationId,
    reward_cr: 200 + i,
    params: {},
  }));
  h.state.missions.active.push(...contracts);
  h.state.ui.docked = true;
  h.setScreen('station');
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId }));
  assert.ok(contracts.every((contract) => contract.status === 'completed'));
  return contracts.reverse().map((contract) => `Mission complete: ${contract.title} +${contract.reward_cr} cr`);
}

test('the live episode clear puts Kiln, the payout and one hero stinger on the speaker strip', (t) => {
  const h = mount(t);
  const [row] = ADVENTURE_EPISODES;
  const site = ADVENTURE_ARENA_WORLD_SITES.find((entry) => entry.siteId === row.siteId);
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
  assert.equal(h.line(), row.kilnLine, 'in flight Space rolls the ship and leaves the radio alone');
  assert.equal(h.doc.querySelector('.sf-speaker__controls').querySelectorAll('kbd')[0].hidden, true,
    'so the card names no key for Skip');
  h.skip();
  assert.equal(h.line(), null);
  h.press('KeyR');
  assert.equal(h.line(), row.kilnLine);
  assert.deepEqual(h.cues.map(({ id }) => id), ['sfx_mission_complete', 'sfx_squelch_story'],
    'a replay keys the radio and does not play the completion stinger again');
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
  // The job's opening line speaks on the pilot's undock, not on its beat's clock (fair start).
  h.bus.emit('dock:undocked', {});
  assert.equal(h.line(), null);
  defeatBoss();
  h.doc.body.setAttribute('data-sf-voice-seat', 'deck');
  h.comms.tickLines();
  assert.equal(h.line(), null);
  assert.equal(h.cues.length, 0);
  h.doc.body.removeAttribute('data-sf-voice-seat');
  h.comms.tickLines();
  assert.equal(h.line(), opening.text);
  h.skip();
  assert.equal(h.line(), 'First.');
  h.skip();
  assert.equal(h.line(), 'Second.');
  h.skip();
  assert.equal(h.line(), null);

  spawnBoss();
  chatter('Stale.');
  h.advanceTime(8000);
  defeatBoss();
  h.comms.tickLines();
  assert.equal(h.line(), null);
});

test('all contracts that pay out on the same dock get a line and a stinger', (t) => {
  const h = mount(t);
  const payouts = dockWithPassengerContracts(h, MISSION_TUNING.maxActive);
  h.advanceTime(10000);
  for (const [i, text] of payouts.entries()) {
    h.comms.tickLines();
    assert.equal(h.line(), text);
    assert.equal(h.cues.length, i + 1);
    assert.equal(h.cues.at(-1).id, 'sfx_mission_complete');
    h.advanceTime(10000);
  }
  h.comms.tickLines();
  assert.equal(h.line(), null);
});

test('the active payout returns ahead of later payouts after the map and danger clear', (t) => {
  const h = mount(t);
  const [first, second] = dockWithPassengerContracts(h, 2);
  h.state.ui.docked = false;
  h.setScreen(null);
  h.comms.tickLines();
  assert.equal(h.line(), first);

  h.advanceTime(500);
  h.setScreen('map');
  h.comms.tickLines();
  assert.equal(h.line(), null);
  h.advanceTime(10000);
  h.setScreen(null);
  h.comms.tickLines();
  assert.equal(h.line(), first);

  h.advanceTime(500);
  const { seat } = resolveVoiceSeat({ danger: true, speaker: true });
  h.doc.body.setAttribute('data-sf-voice-seat', seat);
  h.comms.tickLines();
  assert.equal(h.line(), null);
  h.doc.body.removeAttribute('data-sf-voice-seat');
  h.comms.tickLines();
  assert.equal(h.line(), first);
  const heard = ['sfx_mission_complete', 'sfx_squelch_story', 'sfx_squelch_story'];
  assert.deepEqual(h.cues.map(({ id }) => id), heard);
  h.skip();
  assert.equal(h.line(), second);
  assert.deepEqual(h.cues.map(({ id }) => id), [...heard, 'sfx_mission_complete']);
  h.skip();
  assert.equal(h.line(), null);
});

test('a pad tap replays a mission failure in a lull and hands Bomb its edge when combat starts', (t) => {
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
  h.skip();

  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const oldGetGamepads = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [
    { id: 'test pad', connected: true, index: 0, mapping: 'standard', buttons, axes: [0, 0, 0, 0] },
  ] });
  t.after(() => {
    if (oldGetGamepads) Object.defineProperty(navigator, 'getGamepads', oldGetGamepads);
    else delete navigator.getGamepads;
  });
  h.state.settings.gameplay.powerFire = 'aim';
  const inputHost = Object.create(input);
  inputHost.init({ state: h.state, bus: h.bus, helpers: {} });
  t.after(() => inputHost.destroy());

  function pressY(held) {
    buttons[3] = { pressed: held, value: Number(held) };
    const frame = sampleGamepadFrame();
    inputHost.ingestLaneDomEvent({ type: 'gamepadFrame', frame, promptDevice: 'gamepad' });
    h.state.tick++;
    h.state.simTime += 1 / 60;
    inputHost.update(1 / 60, h.state);
    return frame.pads[0].buttons[3].pressed;
  }
  assert.equal(pressY(true), false);
  assert.equal(pressY(false), false);
  assert.equal(h.state.input.actions.dropBomb, false);
  assert.equal(h.line(), outcome);
  assert.deepEqual(h.cues.map(({ id }) => id), ['deny', 'sfx_squelch_story']);

  h.skip();
  assert.equal(pressY(true), false);
  h.doc.body.setAttribute('data-hud-attention', resolveHudAttention(h.state, {
    lastPlayerHullHitAt: h.state.simTime,
  }));
  assert.equal(pressY(true), true);
  assert.deepEqual(h.state.input.actions.bomb, { pressed: true, held: true });
  assert.equal(heldPower(h.state), 'bomb');
  assert.equal(h.state.input.actions.dropBomb, false, 'Aim first starts the preview before release');
  assert.equal(pressY(false), false);
  assert.equal(h.state.input.actions.dropBomb, true);
  assert.equal(h.state.input.actions.dropBombHoldTicks, 1);
  assert.equal(heldPower(h.state), null);
  assert.equal(h.line(), null);
  h.doc.body.removeAttribute('data-hud-attention');

  assert.equal(pressY(true), false);
  h.advanceTime(250);
  assert.equal(pressY(true), true, 'holding Y forwards the bomb press');
  assert.equal(pressY(false), false);
});

test('the radio log button renames its key when the browser reports the keyboard', async (t) => {
  t.after(() => refreshKeyboardPrompts(null));
  const h = mount(t);
  const button = h.doc.getElementById('sf-comm-backlog-btn');
  assert.equal(button.title, 'Radio log (L)');
  await refreshKeyboardPrompts({ getLayoutMap: async () => new Map([['KeyL', 'д']]) });
  assert.equal(button.title, 'Radio log (Д)');
});

test('the strip prompts and keys follow a rebound binding and a pad swap', (t) => {
  const h = mount(t);
  const saved = { skip: BINDINGS.commsSkip.code, replay: BINDINGS.commsReplay.code };
  t.after(() => {
    BINDINGS.commsSkip.code = saved.skip;
    BINDINGS.commsReplay.code = saved.replay;
    setPromptDevice('kbm');
  });
  const keycaps = () => h.doc.querySelector('.sf-speaker__controls')
    .querySelectorAll('kbd').map((kbd) => kbd.textContent);

  const [text] = dockWithPassengerContracts(h, 1);
  h.comms.tickLines();
  assert.equal(h.line(), text);
  assert.deepEqual(keycaps(), ['Space', 'R'], 'default strip prints the registry keys');

  // Rebind in the live registry every prompt and handler reads, then drive the strip.
  BINDINGS.commsSkip.code = 'KeyF';
  BINDINGS.commsReplay.code = 'KeyT';
  h.press('Space');
  assert.equal(h.line(), text, 'Space no longer skips once the binding moves');
  h.press('KeyF');
  assert.equal(h.line(), null, 'the rebound key skips');
  h.press('KeyR');
  assert.equal(h.line(), null, 'R no longer replays once the binding moves');
  h.press('KeyT');
  assert.equal(h.line(), text, 'the rebound key replays');
  assert.deepEqual(keycaps(), ['F', 'T'], 'the rebuilt strip prints the rebound keys');

  // Swap the active device to a pad through the arbiter setter the UI input tick pushes.
  BINDINGS.commsSkip.code = saved.skip;
  BINDINGS.commsReplay.code = saved.replay;
  setPromptDevice('gamepad');
  h.press('Space');
  assert.equal(h.line(), null);
  h.press('KeyR');
  assert.equal(h.line(), text);
  assert.deepEqual(keycaps(), ['', 'Y'], 'on a pad the replay cap is the Y seat it borrows, and Skip names no key');
});

test('a new-game boundary empties the radio log history', (t) => {
  const h = mount(t);
  const logText = () => h.doc.querySelector('.sf-comm-backlog__list')?.textContent || '';

  h.bus.emit('toast', { speaker: 'Kiln', text: 'Old run marker line.', commsOutcome: 'complete' });
  h.bus.emit('ui:toggleComms');
  assert.equal(h.state.ui.commsBacklogOpen, true);
  assert.match(logText(), /Old run marker line\./);

  h.bus.emit('game:started');
  assert.equal(h.state.ui.commsBacklogOpen, false, 'the boundary closes the log');
  h.bus.emit('ui:toggleComms');
  // The new run may speak its own first line straight away; what must be gone is the old run.
  assert.doesNotMatch(logText(), /Old run marker line\./);
  h.bus.emit('ui:toggleComms');

  h.bus.emit('toast', { speaker: 'Kiln', text: 'Restored run marker.', commsOutcome: 'complete' });
  h.bus.emit('save:restoreCommitted');
  h.bus.emit('ui:toggleComms');
  assert.doesNotMatch(logText(), /Restored run marker\./);
});

test('finishing Book 0 hands over a part behind a discovery plate', (t) => {
  const h = mount(t);
  const plate = createDiscoveryPlate({ state: h.state, bus: h.bus });
  t.after(() => plate.destroy());
  const grants = [];
  const partEvents = [];
  h.bus.on('ships:grantModule', (p) => grants.push(p));
  h.bus.on('story:partGranted', (p) => partEvents.push(p));
  h.state.story = { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 };
  h.missionHost._advanceStory(STORY_BEATS[0]);
  assert.deepEqual(grants.map((g) => g.defId), ['mod_swing_drive_s'], 'the named part goes through the ships grant seam');
  assert.equal(partEvents.length, 1);
  assert.equal(partEvents[0].giver, 'KESSLER');
  assert.equal(h.state.story.flags.story_part_kessler, 'mod_swing_drive_s');
  // the live route can never refire: repeat advance and repeat grant both stay spent
  h.missionHost._advanceStory(STORY_BEATS[0]);
  h.state.story.beatIndex = 0;
  assert.equal(h.missionHost._grantStoryPart('kessler', 'test'), false);
  assert.equal(grants.length, 1);
  const plateEl = h.doc.querySelector('.sf-discovery-plate');
  assert.ok(plateEl, 'the discovery plate is up');
  assert.match(plateEl.textContent, /Swing Drive S/, 'the plate names the part');
  assert.match(plateEl.textContent, /Hook something heavy, then boost/, "the plate carries Kessler's line");
});

test("Scale 4 puts Kessler's six frag charges in the hold before the furnace job", (t) => {
  const h = mount(t);
  const popups = [];
  const stockEvents = [];
  h.bus.on('comms:popup', (p) => popups.push(p));
  h.bus.on('bombs:stockChanged', (p) => stockEvents.push(p));
  h.state.story = { beatIndex: 1, branch: null, flags: {}, chainProgress: 0 };
  h.state.bombs = { stock: { bomb_frag: 2 } };
  // the sealed alloy leg landed first — the real step recorder owns the log
  const seeded = recordBeatStep(h.state, 'mission:completed',
    { missionId: 'alloy-1', storyTag: 'campaign47a:b1:alloy_run' }, h.state.simTime || 0);
  assert.equal(seeded.ok, true, 'alloy step recorded');
  assert.equal(h.missionHost._recordCampaignBookSignal('kesslerPod:weighed',
    { variance: true, plateRead: 11.5, trueRead: 12.4 }), true);
  assert.equal(h.state.bombs.stock.bomb_frag, 8, 'six frag charges handed over with the job');
  assert.deepEqual(stockEvents, [{ payloadId: 'bomb_frag', stock: 8, delta: 6 }]);
  assert.ok(popups.some((p) => p.id === 'b1_frag_charges' && p.sender === 'KESSLER'
    && /Six frag charges in ship stores/.test(p.text)), 'Kessler names where the charges are stored');
  h.missionHost._recordCampaignBookSignal('kesslerPod:weighed',
    { variance: true, plateRead: 11.5, trueRead: 12.4 });
  assert.equal(h.state.bombs.stock.bomb_frag, 8, 'never handed over twice');
});

test("the cinder board hands over Rook's gun at the step, once", (t) => {
  const h = mount(t);
  const grants = [];
  const partEvents = [];
  h.bus.on('ships:grantModule', (p) => grants.push(p));
  h.bus.on('story:partGranted', (p) => partEvents.push(p));
  h.state.story = { beatIndex: 2, branch: null, flags: {}, chainProgress: 0 };
  const board = {
    id: 'cinder-1', title: 'Hunt the lane — cinder marks', type: 'patrol_clear', status: 'completed',
    storyTag: 'campaign47a:b2:cinder',
    params: { bookScene: 'cinder_board', physicalVerb: 'hunt', completionMethods: ['clear_and_tow', 'tow_under_fire'] },
  };
  assert.equal(h.missionHost._advanceEmbodiedStoryMission(board), true);
  assert.deepEqual(grants.map((g) => g.defId), ['wpn_concussion_cannon_s'], 'the gun lands at cinder_board');
  assert.equal(partEvents[0].giver, 'ROOK');
  // the book's end must not hand it over a second time
  h.missionHost._advanceStory(STORY_BEATS[2]);
  assert.equal(grants.length, 1);
});

test('Book 5 pays its credits and hands over no part — no module is named for it', (t) => {
  // FND-CONTENT-STORY-PAYS residue, recorded by LAND-BELL: Books 0 and 2 hand over
  // named parts; Book 5's row names no module, so the advance pays and grants nothing.
  const h = mount(t);
  const grants = [];
  const partEvents = [];
  const creditEvents = [];
  h.bus.on('ships:grantModule', (p) => grants.push(p));
  h.bus.on('story:partGranted', (p) => partEvents.push(p));
  h.bus.on('economy:grantCredits', (p) => creditEvents.push(p));
  h.state.story = { beatIndex: 5, branch: null, flags: {}, chainProgress: 0 };
  assert.equal(STORY_BEATS[5].reward.part, undefined, 'Book 5 names no part to hand over');
  h.missionHost._advanceStory(STORY_BEATS[5]);
  assert.deepEqual(creditEvents.map((c) => c.amount), [2500], 'Book 5 still pays what its row says');
  assert.equal(grants.length, 0, 'no module is named for Book 5, so none is granted');
  assert.equal(partEvents.length, 0);
  assert.equal(h.state.story.beatIndex, 6);
  h.missionHost._advanceStory(STORY_BEATS[5]);
  assert.equal(creditEvents.length, 1, 'the beat pays once');
});

test('a part handed over at the dock waits for the undock before it shows', (t) => {
  const h = mount(t);
  const plate = createDiscoveryPlate({ state: h.state, bus: h.bus });
  t.after(() => plate.destroy());
  const shown = () => h.doc.querySelector('.sf-discovery-plate__title')?.textContent || '';
  h.state.story = { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 };
  // Book 0 ends at the Helios berth, where the station screen covers the banner.
  h.state.ui.docked = true;
  h.missionHost._advanceStory(STORY_BEATS[0]);
  plate.tick();
  assert.equal(shown(), '', 'nothing is spent under the station screen');
  h.state.ui.docked = false;
  plate.tick();
  assert.match(shown(), /Swing Drive S/, 'the reveal shows once the pilot is flying');
  // Covered again before its time is up, it comes back rather than running out unseen.
  h.state.ui.docked = true;
  plate.tick();
  assert.equal(shown(), '');
  h.state.ui.docked = false;
  plate.tick();
  assert.match(shown(), /Swing Drive S/);
  // A new run drops a reveal still waiting from the last one.
  h.state.ui.docked = true;
  plate.tick();
  h.bus.emit('game:newGame', {});
  h.state.ui.docked = false;
  plate.tick();
  assert.equal(shown(), '');
});

test('a save that had already weighed the crate gets the six charges with the furnace job', (t) => {
  const h = mount(t);
  h.state.story = { beatIndex: 1, branch: null, flags: {}, chainProgress: 0 };
  h.state.bombs = { stock: { bomb_frag: 2 } };
  // Both earlier steps are in the save; the charges were never handed over.
  recordBeatStep(h.state, 'mission:completed', { missionId: 'alloy-1', storyTag: 'campaign47a:b1:alloy_run' }, 0);
  recordBeatStep(h.state, 'kesslerPod:weighed', { variance: true, plateRead: 11.5, trueRead: 12.4 }, 0);
  const offer = h.missionHost.ensureBoard('station_tethys').slots
    .find((row) => row.storyTag === 'campaign47a:b1:infested');
  assert.ok(offer, 'the furnace job is on the Tethys board');
  assert.equal(h.missionHost.acceptMission(offer.id), true);
  assert.equal(h.state.bombs.stock.bomb_frag, 8, 'the brief says six charges ride in the hold');
  h.missionHost._onBookContractAccepted({ id: 'again', storyTag: offer.storyTag, params: offer.params });
  assert.equal(h.state.bombs.stock.bomb_frag, 8, 'never handed over twice');
});
