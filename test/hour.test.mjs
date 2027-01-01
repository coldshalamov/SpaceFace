import test from 'node:test';
import assert from 'node:assert/strict';
import { adventure } from './helpers/adventureHaul.mjs';
import { getCombatKernel } from '../src/combat/kernel.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { FakeEventTarget, installFakeInputDom } from './helpers/inputDom.mjs';
import { resolveDockRange } from '../src/core/dockRange.js';
import { resolveCollisionProxyManifest, resolveDockAnchor } from '../src/data/collisionProxyManifests.js';
import { createUiInput } from '../src/ui/input.js';
import { commitDockedUiState } from '../src/ui/dockStateCommit.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { weapons } from '../src/systems/weapons.js';
import { fields } from '../src/systems/fields.js';
import { onboarding } from '../src/systems/onboarding.js';
import { createPointerBond } from '../src/systems/pointerBond.js';
import { runSession } from '../src/systems/runSession.js';
import { save } from '../src/save/saveSystem.js';
import { hourLean, migrateHour } from '../src/features/hour/thread.js';
import { SWARM_SHOVE_CARD_ID } from '../src/data/swarmRanks.js';
import { firstHaulProtectionActive } from '../src/systems/firstHaulProtection.js';

async function fly(t, seed, away = false) {
  const h = await adventure(t, { seed, credits: 5000, helm: [aiPorts, createTacticalAISystem({ seed }), flightV3, weapons, fields],
    after: [runSession, createPointerBond(), onboarding, { ...save, requestAutosave() { return false; } }] });
  const { state, bus, registry, step } = h;
  let pilot = h.pilot;
  let station = h.sim.spawn({ type: 'station', pos: { x: 100, z: -700 }, radius: 30,
    data: { stationId: 'station_helios', size: 'L', dockRadius: 90, stationType: 'trade_hub' } });
  registry.get('economy').newGame();
  bus.emit('game:newGame', { opening: 'hour' });
  bus.emit('game:started', {});
  const thread = () => state.onboarding.hour;
  const find = role => state.entityList.find(e => e.alive && e.data?.hourRole === role);
  const tug = () => getCombatKernel({ state }).attachments.listForEntity(find('load').id)
    .find(line => line.ownerId === find('thief')?.id);
  const resume = async beat => {
    assert.equal(thread().beat, beat);
    if (seed !== 4242) return;
    if (held.size) control([]);
    const facts = () => [thread(), state.player.credits, state.player.debt || 0,
      state.player.tether?.active ? state.entities.get(state.player.tether.targetId)?.data.hourRole : null,
      ...state.entityList.filter(e => e.alive && e.data?.hourRole)
        .map(e => [e.data.hourRole, e.pos.x, e.pos.z, e.hull]).sort()];
    const before = JSON.parse(JSON.stringify(facts()));
    const store = registry.get('save');
    const envelope = JSON.parse(JSON.stringify(store.serialize('hour')));
    assert.equal(await store.loadEnvelope(envelope, 'hour'), true, beat);
    state.mode = 'flight';
    pilot = state.entities.get(state.playerId);
    station = state.entityList.find(e => e.data?.stationId === 'station_helios');
    assert.deepEqual(JSON.parse(JSON.stringify(facts())), before, beat);
    assert.ok(await h.owner.prepareBackend(state, { reset: true }));
    held.clear();
  };
  const send = e => registry.get('input').ingestLaneDomEvent(e);
  let held = new Set(), firing = false, lastAction = 0;
  const control = (keys, pos, fire = false, pick = null) => {
    const point = pos && { x: pos.x, z: pos.z, active: true, screenX: 700, screenY: 340 };
    if (pick) Object.assign(point, { pickId: pick.id, pickGeneration: pick.occupantGeneration, pickDistance: range(pos) });
    if (point) send({ type: 'cursorProjection', ...point, tetherPointer: point });
    for (const code of held) if (!keys.includes(code)) send(flightKeyUpDescriptor({ code }));
    for (const code of keys) if (!held.has(code)) send(flightKeyDownDescriptor(state, { code }, () => point));
    held = new Set(keys);
    if (fire !== firing) send({ type: fire ? 'mousedown' : 'mouseup', button: 0, clientX: 700, clientY: 340, offCanvas: false });
    firing = fire;
    step();
    if (keys.length || fire || state.player.tether?.active) lastAction = state.simTime;
  };
  const row = event => {
    const s = state.simTime;
    const minute = (20 + Math.floor(s / 60)) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    console.log([seed, minute, event, state.player.credits, state.player.debt || 0, thread().meals,
      state.player.tether?.active ? 0 : Math.round(s - lastAction)].join(' | '));
  };
  const speed = () => Math.hypot(pilot.vel.x, pilot.vel.z);
  const range = p => Math.hypot(p.x - pilot.pos.x, p.z - pilot.pos.z);
  function go(target, near) {
    for (let i = 0; i < 3600; i++) {
      const p = target.pos, d = range(p);
      if (thread().beat === 'raid' || (d < near && speed() < 4)) return;
      const a = Math.atan2(p.z - pilot.pos.z, p.x - pilot.pos.x) - pilot.rot;
      const turn = Math.atan2(Math.sin(a), Math.cos(a));
      const keys = [];
      if (Math.abs(turn) > 0.08) keys.push(turn > 0 ? 'KeyD' : 'KeyA');
      if (d < near || speed() > Math.sqrt(Math.max(0, d - near * 0.6) * 100)) keys.push('KeyX');
      else if (Math.abs(turn) < 0.45) keys.push('KeyW');
      control(keys, p);
    }
    assert.fail('cannot reach ' + (target.data?.hourRole || JSON.stringify(target.pos)) +
      JSON.stringify([state.input.brake, pilot.flags, state.ui.docked, state.mode, pilot.hull]));
  }
  function dock() {
    const anchor = resolveDockAnchor(station, resolveCollisionProxyManifest(station), pilot);
    go({ pos: anchor || station.pos }, anchor?.dockRadius ? anchor.dockRadius * 0.8 : 60);
    const { stationId } = resolveDockRange(state);
    assert.equal(stationId, 'station_helios', JSON.stringify({ anchor, distance: range(station.pos),
      speed: speed(), alive: station.alive, dock: station.data.dockRadius, index: state.entityIndex?.stations?.length }));
    // Only the station screen is absent. E still goes through the page router.
    const dom = installFakeInputDom();
    const doc = Object.assign(new FakeEventTarget(), document, {
      body: { classList: { contains: () => false } }, documentElement: { classList: { add() {}, remove() {} } },
    });
    globalThis.document = doc;
    doc.activeElement = doc.body;
    const ui = createUiInput({ state, bus }, {
      isOpen: () => state.ui.docked, getActiveScreenDef: () => state.ui.docked ? { id: 'station' } : null,
    });
    const enter = bus.on('dock:docked', p => commitDockedUiState(state, p, bus));
    const leave = bus.on('dock:undocked', () => Object.assign(state.ui, { docked: false, dockedStationId: null }));
    const press = () => {
      doc.dispatch('keydown', { key: 'e', code: 'KeyE', target: doc.body });
      dom.windowTarget.dispatch('keyup', { key: 'e', code: 'KeyE', target: doc.body });
    };
    try {
      bus.emit('dock:range', { stationId, inRange: true });
      press();
      assert.equal(state.ui.docked, true);
      lastAction = state.simTime;
      row(thread().beat);
      press();
      assert.equal(state.ui.docked, false);
    } finally {
      enter();
      leave();
      ui.dispose();
      dom.restore();
    }
  }
  row('lean');
  control(['Digit2']);
  control([]);
  assert.equal(thread().delay, null);
  assert.equal(thread().shoves, 0);
  await resume('lean');
  assert.equal(state.player.pointerBond.awake, true);
  if (away) {
    control(['KeyW']);
    step(300);
    control(['KeyX']);
    step(17696);
    assert.equal(thread().beat, 'lean');
    row('back');
  }
  assert.equal(hourLean(state), find('engine').pos);
  go({ pos: hourLean(state) }, 60);
  row('eating');
  control([]);
  if (away) {
    step(2400);
    assert.equal(thread().pulls, 0);
  } else {
    const lid = find('casing');
    control(['KeyF'], lid.pos, false, lid);
    control([]);
    assert.equal(state.player.tether?.targetId, lid.id);
    for (let i = 1; i <= 3; i++) {
      control(['BracketLeft']);
      step(239);
      control([]);
      assert.equal(thread().pulls, i);
      if (i === 1) await resume('meal');
      step(45);
    }
    if (state.player.tether?.active) { control(['KeyF']); control([]); }
  }
  await resume('tin');
  const tin = find('tin');
  if (range(tin.pos) > 140) go(tin, 100);
  control(['KeyF'], tin.pos, false, tin);
  control([]);
  step(15);
  row(thread().beat);
  assert.equal(state.player.credits, 41);
  assert.equal(state.player.salvageBay.items.cmdty_ore_goldium, 1);
  await resume('berth');
  dock();
  assert.ok(state.player.debt > 0);
  await resume('job');
  assert.ok(find('courier') && find('shuttle'));
  const horns = [];
  bus.on('audio:cue', p => { if (p.id === 'sfx_hauler_foghorn') horns.push(p); });
  const load = find('load');
  go({ pos: { x: pilot.pos.x, z: station.pos.z - 220 } }, 44);
  go({ pos: { x: station.pos.x + 480, z: station.pos.z } }, 60);
  go(load, 100);
  control(['KeyF'], load.pos);
  control([], load.pos);
  assert.equal(state.player.tether?.targetId, load.id);
  row(thread().beat);
  await resume('tow');
  assert.equal(horns.length, 2);
  assert.ok(find('shuttle').data.waiting);
  assert.ok(firstHaulProtectionActive(state));
  go({ pos: { x: 520, z: -700 } }, 80);
  control(['KeyX']);
  step(45);
  assert.ok(find('courier').pos.z > station.pos.z);
  assert.equal(find('shuttle').data.waiting, false);
  row(thread().beat);
  assert.ok(tug()?.reelRevision > 0, JSON.stringify(tug()));
  assert.equal(state.player.tether.targetId, find('load').id);
  await resume('raid');
  assert.ok(tug());
  assert.equal(find('thief').data.ai.huntPlayer, false);
  for (let i = 0; i < 1800 && thread().beat === 'raid'; i++) {
    const foe = find('raider');
    control(['KeyX'], foe?.pos, true);
  }
  control([]);
  row(thread().beat);
  assert.equal(thread().beat, 'feed');
  assert.ok(!tug());
  step(15);
  await resume('feed');
  if (range(thread().core) > 290) go({ pos: thread().core }, 240);
  step(45);
  row('second meal');
  await resume('return');
  assert.equal(state.player.pilot.fitted[SWARM_SHOVE_CARD_ID], 1);
  const casts = [];
  bus.on('fields:deployed', p => {
    if (p.kind === 'repulsor') casts.push([state.simTime, state.fields.deployed[p.fieldId].baseStrength]);
  });
  for (let i = 1; i <= 3; i++) {
    const at = state.simTime;
    control(['Digit2']);
    control([]);
    if (i === 1) await resume('return');
    step(30);
    assert.equal(thread().shoves, i);
    assert.ok(Math.abs(casts[i - 1][0] - at - [0.35, 0.12, 0][i - 1]) < 0.05);
    row('shove ' + i);
    step(300);
  }
  assert.ok(casts[0][1] < casts[1][1] && casts[1][1] < casts[2][1]);
  go({ pos: { x: station.pos.x - 100, z: station.pos.z - 170 } }, 40);
  dock();
  assert.equal(state.player.debt, 0);
  assert.ok(state.player.credits > 41);
  await resume('wall');
  for (let i = 0; i < 3; i++) assert.ok(find('plate' + i));
  assert.ok(!firstHaulProtectionActive(state));
  assert.equal(thread().beat, 'wall');
  const part = find(seed === 73310 ? 'mod_hull_patch_kit_s' : seed === 4242 ? 'mod_veil_step' : 'mod_shield_liner_s');
  go(part, 32);
  send({ type: 'pointermove', clientX: 700, clientY: 340, overFlightCanvas: true });
  control([], part.pos, false, part);
  control(['KeyF'], part.pos, false, part);
  control([]);
  await resume('wall');
  control(['BracketLeft']);
  step(30);
  control([]);
  assert.equal(thread().beat, 'beyond');
  assert.equal(thread().part, part.data.hourRole);
  const fitted = () => registry.get('ships').ownedShip().fittings.includes(thread().part);
  assert.ok(fitted(), JSON.stringify(registry.get('ships').ownedShip().fittings));
  assert.ok(hourLean(state));
  row(thread().part);
  await resume('beyond');
  assert.ok(fitted());
  assert.equal(hourLean(state), find('next').pos);
  bus.emit('game:newGame', {});
  assert.equal(thread(), undefined);
}

test('legacy onboarding cannot opt a pilot into the hour', () => {
  for (const version of [1, 2]) assert.equal(migrateHour({ version, hour: { beat: 'wall' } }), null);
});

for (const seed of [4242, 8008, 73310, 613]) {
  test('hour ' + seed, t => fly(t, seed, seed === 613));
}
