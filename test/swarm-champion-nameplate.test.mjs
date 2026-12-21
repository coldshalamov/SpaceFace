// fh2-feel-swarm-curve-17 — the champion wears its name in stencil for the whole
// round: the affixed hull carries its name + trick over its hull (the juice
// layer's hull plate), on the boss bar, and on its off-screen edge tag, for as
// long as it lives. The stamp is driven through the real swarmElites path; the
// plate is painted through the real swarmJuiceHud update on a fake DOM.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_AFFIX_BY_ID } from '../src/data/swarmThreats.js';
import { swarmElites } from '../src/systems/swarmElites.js';
import { championNameplateFor, liveChampionNameplate } from '../src/ui/hudBrackets.js';
import { haloTagWord } from '../src/ui/threatHalo.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { survivalHud, swarmChainBridge } from '../src/ui/survivalHud.js';
import { createSwarmRunHud } from '../src/ui/swarmHudLayer.js';

const DT = 1 / 60;

function harness({ seed = 73311, wave = 6 } = {}) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.run = {
    ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    phase: 'active',
    wave,
    arenaId: 'helios_core',
    telemetry: { threats: [] },
  };
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const ctx = {
    state, bus,
    helpers: {
      spawnBudget: { request: (n) => n, bindEntity: () => true, releaseSome: () => {} },
      spawnEntity: (spec) => ({ ...spec }),
      routeCombatDamage: () => {},
    },
    registry: { get: () => null },
  };
  swarmElites.init(ctx);
  return { state, bus, emitted };
}

function championBody(id, wave, data = {}) {
  return {
    id, alive: true, pos: { x: 120, z: -80 }, type: 'ship',
    hull: 100, hullMax: 100, armor: 0, armorMax: 0, shield: 0, shieldMax: 0,
    maxSpeed: 60, combatSpeed: 50, thrust: 40, radius: 16,
    data: {
      runCohort: 'survival', runWave: wave, runRole: 'elite',
      boss: { kind: 'swarm', name: 'Iron Maw', wave },
      enemyTypeId: 'bruiser_brawler',
      ...data,
    },
  };
}

test('the real stamp path gives the champion a plate: boss name + named trick', () => {
  const h = harness();
  const body = championBody(1001, 6);
  h.state.entities.set(body.id, body);
  swarmElites.update(DT, h.state);
  assert.ok(body.data.swarmAffix, 'swarmElites stamped the round trick');
  const trick = SWARM_AFFIX_BY_ID[body.data.swarmAffix].name;
  const plate = championNameplateFor(body);
  assert.ok(plate, 'the affixed champion wears a nameplate');
  assert.equal(plate.name, 'Iron Maw');
  assert.equal(plate.trick, trick);
  assert.equal(plate.label, `Iron Maw · ${trick}`);
  assert.equal(plate.isBoss, true);
  assert.equal(liveChampionNameplate(h.state)?.entity, body,
    'the live reader finds the one standing champion');
  assert.equal(haloTagWord(body, 'bruiser'), plate.shortLabel,
    'the off-screen edge tag carries the same short name');
});

test('an unaffixed elite and a dead champion wear no plate', () => {
  const h = harness({ wave: 5 });
  const early = championBody(1002, 5);
  h.state.entities.set(early.id, early);
  swarmElites.update(DT, h.state);
  assert.equal(championNameplateFor(early), null, 'round 5 stamps no trick and no plate');
  assert.equal(liveChampionNameplate(h.state), null);

  const h6 = harness({ wave: 6 });
  const body = championBody(1003, 6);
  h6.state.entities.set(body.id, body);
  swarmElites.update(DT, h6.state);
  assert.ok(championNameplateFor(body), 'affixed at round 6');
  body.alive = false;
  assert.equal(championNameplateFor(body), null, 'the plate dies with the champion');
  assert.equal(liveChampionNameplate(h6.state), null);
});

test('a veteran second trick joins the plate words', () => {
  const body = championBody(1004, 20, { swarmAffix: 'shielded', swarmAffix2: 'hasted' });
  const plate = championNameplateFor(body);
  assert.equal(plate.label, 'Iron Maw · Shielded + Hasted');
  assert.deepEqual([...plate.tricks], ['Shielded', 'Hasted']);
});

class FakeEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.className = ''; this.textContent = '';
    this.hidden = false; this.dataset = {}; this.style = {}; this.parentNode = null; this.id = '';
  }
  appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  setAttribute() {}
  getAttribute() { return null; }
  removeAttribute() {}
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  querySelector() { return null; }
  closest() { return null; }
  get isConnected() { return true; }
}

test('the hull plate paints over the champion, never fades, and leaves with it', (t) => {
  const h = harness();
  const body = championBody(1005, 6);
  h.state.entities.set(body.id, body);
  swarmElites.update(DT, h.state);
  const trick = SWARM_AFFIX_BY_ID[body.data.swarmAffix].name;

  const prevDoc = globalThis.document;
  globalThis.document = {
    head: new FakeEl('head'),
    body: new FakeEl('body'),
    createElement: (tag) => new FakeEl(tag),
    getElementById: () => null,
  };
  t.after(() => {
    swarmJuiceHud.destroy();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });

  let offscreen = false;
  swarmJuiceHud.init({
    state: h.state, bus: h.bus,
    helpers: {
      worldToScreen: (w, o = {}) => {
        o.x = 800 + (w?.x || 0) * 0.4;
        o.y = 400 + (w?.z || 0) * 0.4;
        o.onScreen = !offscreen;
        return o;
      },
    },
  });
  h.state.simTime = 10;
  swarmJuiceHud.update(DT, h.state);
  const dom = swarmJuiceHud._dom;
  assert.ok(dom?.championPlate, 'update built the champion plate');
  assert.equal(dom.championPlate.hidden, false, 'the plate is up over the living champion');
  assert.equal(dom.championPlate.textContent, `Iron Maw · ${trick}`);
  assert.equal(dom.championPlate.style.opacity, '1', 'the plate never fades');

  // Long after any popup would have died, the plate is still up at full strength.
  h.state.simTime = 120;
  swarmJuiceHud.update(DT, h.state);
  assert.equal(dom.championPlate.hidden, false, 'still wearing its name minutes later');
  assert.equal(dom.championPlate.style.opacity, '1');

  offscreen = true;
  swarmJuiceHud.update(DT, h.state);
  assert.equal(dom.championPlate.hidden, true, 'off-screen the hull plate yields to the edge arrow');

  offscreen = false;
  body.alive = false;
  swarmJuiceHud.update(DT, h.state);
  assert.equal(dom.championPlate.hidden, true, 'the plate leaves when the champion dies');
});

test('the live Swarm boss bar names the trick and keeps the wing census on the bare boss name', (t) => {
  const h = harness();
  const a = championBody(1006, 6);
  const b = championBody(1007, 6, { boss: { kind: 'swarm', name: 'Iron Maw', wave: 6 } });
  h.state.entities.set(a.id, a);
  h.state.entities.set(b.id, b);
  swarmElites.update(DT, h.state);
  const trick = SWARM_AFFIX_BY_ID[a.data.swarmAffix].name;

  const vitals = survivalHud._bossVitals(h.state);
  assert.equal(vitals.name, 'Iron Maw', 'the vitals keep the raw boss name the bridge census matches on');
  assert.equal(vitals.trick, trick, 'the trick rides as its own field');

  const prevDoc = globalThis.document;
  const node = () => ({
    children: [], parentNode: null, isConnected: true, style: {}, dataset: {},
    className: '', id: '', hidden: false, textContent: '',
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild() {}, setAttribute() {}, getAttribute() { return null; },
  });
  globalThis.document = {
    body: node(), head: node(),
    querySelector() { return null; }, getElementById() { return null; }, createElement() { return node(); },
  };
  const prevBossHp = swarmChainBridge.bossHp;
  t.after(() => {
    survivalHud.destroy();
    swarmChainBridge.bossHp = prevBossHp;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });
  survivalHud.init({ state: h.state, bus: h.bus });
  // swarmJuiceHud's swarm:bossHp census names the wing by its bare boss name.
  swarmChainBridge.bossHp = { name: 'Iron Maw', frac: 1, alive: 2, total: 2 };
  h.state.simTime = 10;
  const plate = createSwarmRunHud({ bus: h.bus, readView: (st) => survivalHud.swarmRunView(st) });
  survivalHud.update(DT, h.state);
  plate.update(h.state);
  const d = plate.dom;
  assert.equal(d.boss.hidden, false);
  assert.equal(d.bossName.textContent, `Iron Maw · ${trick}`, 'the boss bar wears the same words as the hull plate');
  assert.match(d.bossPct.textContent, /^2\/2 · /, 'the affixed wing still matches the census and keeps its alive/total tally');
  assert.ok(survivalHud._swarmView.bossAria.startsWith(`Iron Maw · ${trick} `), 'the spoken boss bar names the trick too');
  plate.destroy();
});
