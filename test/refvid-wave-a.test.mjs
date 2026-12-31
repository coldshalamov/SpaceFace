// fh2-refvid Wave A (A1-A5): short contextual telekinesis prompts, scrap value/credit from
// the confirmed award only, and the boost-stop sound through the live bus producer.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { TELEKINESIS_STAGE_PROMPTS, telekinesisStage, telekinesisStagePrompt } from '../src/ui/controlPrompts.js';
import { scrapAwardText, scrapChipValue } from '../src/ui/floatingText.js';
import { audio } from '../src/audio/audioSystem.js';
import { createFlightCluster } from '../src/ui/orrery/flightCluster.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

test('a denied tap leaves the power countdown readable for 800 ms, or until ready', t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const slot = {id:'1', name:'Pull', key:'1', icon:'pull', power:'pull'};
  const cluster = createFlightCluster({groups:[{...slot, slots:[slot]}], restSlot:'1', layout:'visor'});
  t.after(() => cluster.dispose());
  const show = state => cluster.update({
    hull:80, hullMax:100, shield:40, shieldMax:100, armor:30, armorMax:100, energy:60, energyMax:100,
    line:{classIndex:2, tonnageLoggedT:3000}, boost:.3, drift:5,
    ordnance:{1:{state, key:'1', label:'Pull', cooldownSec:2.3}},
  }, null, 1/60, true, true);
  show('cooldown');
  const key = cluster.el.querySelector('.orr-cluster__key');
  const tap = () => key._listeners.get('click')[0]();
  const visible = () => key.classList.contains('show-wait');
  t.mock.timers.enable({apis:['setTimeout']});
  assert.equal(visible(), false);
  tap();
  t.mock.timers.tick(799);
  assert.equal(visible(), true);
  assert.equal(key.querySelector('.orr-cluster__cdnum').textContent, '3s');
  t.mock.timers.tick(1);
  assert.equal(visible(), false);
  tap();
  show('ready');
  assert.equal(visible(), false);
});

test('A1: keyboard, pad and touch describe their actual cast controls', () => {
  assert.equal(TELEKINESIS_STAGE_PROMPTS.enemies, 'Right-drag around enemies');
  assert.equal(TELEKINESIS_STAGE_PROMPTS.drawing, 'Release to grab');
  assert.equal(TELEKINESIS_STAGE_PROMPTS.holding, 'Click where to throw');
  assert.equal(TELEKINESIS_STAGE_PROMPTS.aiming, 'Release to throw');
  assert.equal(telekinesisStagePrompt('drawing', 'kbm'), 'Release to grab');
  assert.match(telekinesisStagePrompt('drawing', 'gamepad'), /box targets/i);
  assert.equal(telekinesisStagePrompt('aiming', 'touch'), 'Lift to throw');
});

test('A1: stage reads the live telekinesis record the sim writes', () => {
  const at = (tk) => telekinesisStage({ player: { telekinesis: tk } });
  assert.equal(at(null), 'enemies');
  assert.equal(at({ phase: 'idle', boxes: [], vectorFrom: null }), 'enemies');
  assert.equal(at({ phase: 'aim', boxes: [], vectorFrom: null }), 'drawing');
  assert.equal(at({ phase: 'aim', boxes: [{ x: 1 }], vectorFrom: null }), 'holding');
  assert.equal(at({ phase: 'aim', boxes: [{ x: 1 }], vectorFrom: { x: 0, z: 0 } }), 'aiming');
});

test('A2: chip value comes only from an unsettled entitlement; collect text only from the confirmed award', () => {
  const state = { stunts: { rewards: { entitlements: { life1: { credits: 25, settled: false } } } } };
  const chip = { type: 'pickup', data: { kind: 'credit_chip', credits: 999, amount: 999, entitlementId: 'life1' } };
  // 999 on the body is never shown: the minted entitlement (25) is the value.
  assert.equal(scrapChipValue(state, chip), 25);
  state.stunts.rewards.entitlements.life1.settled = true;
  assert.equal(scrapChipValue(state, chip), 0, 'a settled chip floats no value');
  assert.equal(scrapChipValue(state, { type: 'pickup', data: { kind: 'ore', amount: 3 } }), 0);
  assert.equal(scrapAwardText({ reason: 'chip_scooped', credits: 25 }), '+25 Scrap');
  assert.equal(scrapAwardText({ reason: 'sweep:round_clear', credits: 25 }), null);
  assert.equal(scrapAwardText({ reason: 'chip_scooped', credits: 0 }), null);
});

test('A5: ship:boostStop plays the slowed boost sample for the player only, through the bus', () => {
  const state = { playerId: 7, entities: new Map(), settings: { audio: {} } };
  const bus = createBus();
  audio.init({ state, bus, helpers: {} });
  const played = [];
  const realPlay = audio.play;
  audio.play = (id, opts) => played.push([id, opts]);
  try {
    bus.emit('ship:boostStop', { shipId: 7 });
    bus.emit('ship:boostStop', { shipId: 99 });
    bus.emit('ship:boostStart', { shipId: 7 });
  } finally {
    audio.play = realPlay;
  }
  const stops = played.filter(([id]) => id === 'sfx_boost_whoosh');
  assert.equal(stops.length, 2, 'player boostStop + player boostStart, nothing for the NPC');
  const [stopId, stopOpts] = played.find(([id, o]) => id === 'sfx_boost_whoosh' && o && o.rate !== undefined);
  assert.equal(stopId, 'sfx_boost_whoosh');
  assert.ok(stopOpts.rate < 1, 'boost-stop is the falling (slowed) turbine, rate ' + stopOpts.rate);
  assert.ok(stopOpts.gain > 0 && stopOpts.gain <= 0.35);
});
