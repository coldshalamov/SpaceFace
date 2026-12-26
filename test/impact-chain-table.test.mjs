import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { trackPloughReleases, ploughKill } from '../src/combat/ploughFlight.js';
import { IMPACT_CHAIN } from '../src/data/killBeat.js';
import { registerTimeBeats } from '../src/render/timeBeats.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import { combat } from '../src/systems/combat.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';

function makeElement() {
  return {
    children: [], parentNode: null, className: '', hidden: false, dataset: {}, style: {},
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
    setAttribute() {}, remove() {},
  };
}

function flight(t, kind, { panels = [], view } = {}) {
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = kind === 'survival'
    ? { ...createRunState({ kind, ruleset: 'swarm' }), phase: 'active', arenaId: 'helios_core', wave: 1 }
    : createRunState({ kind });
  const player = { id: state.nextEntityId++, type: 'ship', alive: true, team: 0 };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  const bus = createBus();
  const ctx = {
    state, bus,
    registry: { get: key => key === 'ui' ? { hud: { getFlightTextObstacles: () => panels } } : null },
    helpers: { worldToScreen: ({ x, z }) => ({ x: 400 + x, y: 300 + z, onScreen: true }) },
  };
  const stopTicks = [];
  const dispose = registerTimeBeats({
    state, bus,
    timeEffects: { holdFor() { stopTicks.push(state.tick); }, clear() {} },
  });
  const combatSystem = Object.create(combat);
  const juice = Object.create(swarmJuice);
  const hero = Object.create(heroBeat);
  const hud = Object.create(swarmJuiceHud);
  const previousDocument = globalThis.document;
  globalThis.document = {
    defaultView: view,
    createElement: () => ({ ...makeElement(), ownerDocument: globalThis.document }),
    body: makeElement(), head: makeElement(), getElementById() { return null; },
  };
  combatSystem.init(ctx);
  juice.init(ctx);
  hero.init(ctx);
  hud.init(ctx);
  t.after(() => {
    hud.destroy();
    hero.destroy();
    juice.destroy();
    dispose();
    resetWorldFrame();
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });

  const step = (tick, presentedTick = tick) => {
    state.tick = tick;
    state.simTime = tick / 60;
    juice.update(1 / 60, state);
    beginWorldFrame({ presentedS: presentedTick / 60, wallDt: 1 / 60 });
    hud.update(1 / 60, state);
  };
  const kill = (tick, mass = 16, killerId = player.id, bountyCr = 0, z = -4) => {
    step(tick);
    const id = state.nextEntityId++;
    const victim = {
      id, mass, radius: 8, type: 'ship', alive: true, team: 1, pos: { x: id * 80, z },
      data: { runCohort: kind === 'survival' ? 'survival' : null, bountyCr, stuntThreat: { baseScore: 120 } },
    };
    state.entities.set(id, victim);
    combatSystem.kill(victim, killerId, { origin: { kind: 'weapon' } });
    assert.equal(victim.alive, false);
    return victim;
  };
  const visible = () => hud._popups.filter((row) => !row.node.hidden);
  return { state, bus, step, kill, visible, stopTicks };
}

test('impact offsets rise from contact through the flash, score, stencil and class delays', () => {
  const { contactS, flashEndS, scorePopS, wordS, fireball, wordEndS } = IMPACT_CHAIN;
  assert.deepEqual([contactS, flashEndS, scorePopS, wordS], [0, 2 / 60, 0.04, 0.06]);
  const classDelays = Object.values(fireball).map((beat) => beat.offsetS);
  assert.deepEqual(classDelays, [contactS, scorePopS, 0.08, 0.12]);
  assert.equal(wordEndS - wordS, 0.8);
});

test('Swarm paints score alone on a single kill and adds one stencil on the third kill within 1.5 s', (t) => {
  const { state, step, kill, visible } = flight(t, 'survival');
  kill(60, 240); // Size alone cannot name a hero beat.
  step(68, 62); // The worker can be ahead of the world shown on screen.
  assert.deepEqual(visible(), []);
  step(69, 63);
  assert.deepEqual(visible().map((p) => p.text), ['+120']);
  kill(100);
  const turret = { id: 900, type: 'turret', ownerId: state.playerId };
  state.entities.set(turret.id, turret);
  const third = kill(150, 16, turret.id);
  step(153);
  assert.deepEqual(visible().map((p) => p.text), ['+120']);
  step(154);
  const word = visible().find((p) => p.kind === 'multi');
  assert.equal(word?.text, 'TRIPLE');
  assert.deepEqual(word.pos, third.pos);
  assert.match(word.node.style.transform, new RegExp(`translate\\(${400 + third.pos.x}px,`));
  step(202);
  assert.deepEqual(visible(), []);
  state.settings.video.arcadeEffects = 'off';
  kill(203);
  step(207);
  assert.deepEqual(visible(), [], 'the Swarm setting still hides the score popup');
});

test('Adventure shows the bounty at the destroyed body with Swarm arcade effects off', (t) => {
  const { state, step, kill, visible } = flight(t, 'adventure');
  state.settings.video.arcadeEffects = 'off';
  state.settings.video.motionReduce = true;
  const victim = kill(60, 16, state.playerId, 25);
  step(62);
  assert.deepEqual(visible(), []);
  step(63);
  const [popup] = visible();
  assert.equal(popup?.text, '+25 CR');
  assert.deepEqual(popup.pos, victim.pos);
  const transform = popup.node.style.transform;
  step(75);
  assert.equal(popup.node.style.transform, transform, 'reduced motion keeps the popup anchored');
});

function ploughThrough(state, bus, victim, pos) {
  const body = { id: 900, vel: { x: 480, z: 0 } };
  state.entities.set(body.id, body);
  state.player.tether = { active: true, targetId: body.id };
  trackPloughReleases(state);
  state.player.tether.active = false;
  trackPloughReleases(state);
  ploughKill(state, body, { bus, pos, normal: { x: 1, z: 0 }, mass: victim.mass });
}

test('a Swarm impact at the near edge of a hull clears both nearby scores throughout the rise', t => {
  const { state, bus, step, kill, visible } = flight(t, 'survival');
  kill(60, 16, state.playerId, 0, 32);
  const victim = kill(60);
  ploughThrough(state, bus, victim, { x: victim.pos.x, z: victim.pos.z - 32 });
  for (const tick of [64, 80, 107]) {
    step(tick);
    const scores = visible().filter(p => p.kind === 'score');
    const word = visible().find(p => p.kind === 'hero');
    assert.deepEqual(scores.map(p => p.text), ['+120', '+120']);
    assert.ok(word?.text);
    const top = p => Number(/translate\(\d+px, (-?\d+)px/.exec(p.node.style.transform)[1]);
    assert.ok(Math.abs(top(scores[0]) - top(scores[1])) >= 26);
    // Score line height is 20px since 19a3831c89 (was 26); clearance gap is 8px.
    assert.ok(scores.every(score => top(score) + 20 + 8 <= top(word)), `scores clear the stencil on tick ${tick}`);
  }
});

test('a Swarm wipe and its rising scores clear the round, gauges, pilot and each other', t => {
  const view = { innerWidth: 1280, innerHeight: 720 };
  const panels = Object.freeze([
    { owner: 'swarm-callout', left: 104, top: 15, right: 1150, bottom: 24 },
    { owner: 'swarm-callout', left: 490, top: 28, right: 790, bottom: 118 },
    { owner: 'orrery', left: 20, top: 469, right: 685, bottom: 689 },
    { owner: 'radar', left: 948, top: 510, right: 1264, bottom: 696 },
  ]);
  const { state, bus, step, visible } = flight(t, 'survival', { panels, view });
  const pilot = state.entities.get(state.playerId);
  pilot.pos = { x: 88, z: 86 };
  pilot.radius = 22;
  step(60);
  // Screen positions from Round 2: two scores under the plate and one at the hotkeys.
  for (const [x, y, count] of [[516, 706, 1], [526, 61, 1], [572, 66, 3]]) {
    bus.emit('swarm:broodKills', { count, score: 100, cause: 'direct', pos: { x: x - 400, z: y - 300 } });
  }
  step(63);
  assert.deepEqual(visible().map(p => p.text), ['+100', '+100', '+100']);
  const previous = new Map();
  for (const tick of [64, 73, 89, 105]) {
    step(tick);
    const shown = visible();
    // Five kills in the window read '5 DOWN' since 19a3831c89 (was SWARM WIPE).
    assert.deepEqual(shown.map(p => p.text), ['+100', '+100', '+100', '5 DOWN']);
    const occupied = [...panels, { left: 466, top: 364, right: 510, bottom: 408 }];
    for (const p of shown) {
      const [, x, y] = /translate\((-?\d+)px, (-?\d+)px/.exec(p.node.style.transform).map(Number);
      const box = { left: x - p.halfWidth, right: x + p.halfWidth, top: y, bottom: y + (p.kind === 'score' ? 26 : 41) };
      assert.ok(box.left >= 0 && box.right <= view.innerWidth && box.top >= 0 && box.bottom <= view.innerHeight);
      for (const r of occupied) {
        assert.ok(box.left >= r.right || box.right <= r.left || box.top >= r.bottom || box.bottom <= r.top,
          `${p.text} clears the other flight surfaces at tick ${tick}`);
      }
      const last = previous.get(p);
      if (last) assert.ok(Math.hypot(x - last.x, y - last.y) <= 22, 'a steady impact does not jump between seats');
      previous.set(p, { x, y });
      occupied.push(box);
    }
  }
  step(113);
  assert.deepEqual(visible(), []);
});

test('the plough producer stops at contact and an Adventure hero gets one stencil after 60 ms', (t) => {
  const { state, bus, step, kill, visible, stopTicks } = flight(t, 'adventure');
  const victim = kill(60);
  ploughThrough(state, bus, victim, victim.pos);
  assert.deepEqual(stopTicks, [60]);
  step(63);
  assert.deepEqual(visible(), []);
  step(64);
  assert.deepEqual(visible().map((p) => [p.kind, p.pos]), [['hero', victim.pos]]);
});
