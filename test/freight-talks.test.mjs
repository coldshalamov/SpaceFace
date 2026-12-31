// The pilots stuck to the haul, heard: the real swarmJuiceHud on a bus, fed only the haul, voice and
// run events the game emits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';

class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parentNode = null; this.className = '';
    this.hidden = false; this.dataset = {}; this.style = {}; this.textContent = ''; this.isConnected = true;
  }
  appendChild(c) { c.parentNode?.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
  remove() { this.parentNode?.removeChild(this); }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute() {}
}
globalThis.document = {
  body: new El('body'), head: new El('head'),
  createElement: (t) => new El(t), getElementById: () => null,
};

const { swarmJuiceHud } = await import('../src/ui/swarmJuiceHud.js');
const { FREIGHT_SAYINGS } = await import('../src/data/freightTalk.js');

function boot({ kind = 'survival' } = {}) {
  const bus = createBus();
  const core = { id: 9, pos: { x: 10, z: 10 }, data: {} };
  const state = {
    simTime: 100, mode: 'flight', settings: {}, ui: {}, entities: new Map([[9, core]]), entityList: [core],
    run: { kind, phase: 'active', ruleset: 'swarm', wave: 3, seed: 11 },
  };
  const helpers = { worldToScreen: (v) => ({ x: 400 + v.x, y: 300 + v.z, onScreen: true }) };
  swarmJuiceHud.init({ state, bus, helpers });
  const said = [];
  let lastLine;
  function readTape() {
    const [speaker, line] = shown() ? tape().children : [];
    const key = line && speaker.textContent + '|' + line.textContent;
    if (key && key !== lastLine) said.push({ name: speaker.textContent, text: line.textContent });
    lastLine = key;
  }
  const tick = (seconds = 0.1) => {
    for (let left = seconds; left > 1e-9; left -= 0.1) { state.simTime += 0.1; swarmJuiceHud.update(0.1, state); readTape(); }
  };
  const find = (node) => node && (node.className === 'sf-freight' ? node : node.children.map(find).find(Boolean));
  const tape = () => find(swarmJuiceHud._dom?.root);
  const shown = () => { const n = tape(); return !!n && !n.hidden; };
  const grew = (count) => bus.emit('haul:grew', { count, coreId: 9, lumpRadius: 20 });
  tick();
  return { bus, state, said, tick, tape, shown, grew };
}
const linesOf = (moment) => FREIGHT_SAYINGS[moment].flat();
const done = () => swarmJuiceHud.destroy();

test('freight dialogue clears the raised haul even looking straight along world X', (t) => {
  t.after(done);
  const h = boot();
  h.state.render = { camera: { matrixWorld: { elements: [0, 0, 1] } } };
  h.state.entities.get(9).pos.y = 35;
  swarmJuiceHud.helpers.worldToScreen = (v, out = {}) => {
    out.x = 400 + v.z * 2; out.y = 300 - v.y * 2; out.onScreen = true; return out;
  };
  h.grew(1);
  h.tick();
  assert.ok(h.shown());
  assert.equal(Number.parseFloat(h.tape().style.top), 300 - 70 + 40 + 16);
});

test('the strip never lies on the pilot\'s ship: it takes the other side of the lump, or waits', (t) => {
  t.after(done);
  const h = boot();
  h.state.playerId = 1;
  const pilot = { id: 1, pos: { x: 10, z: 70 }, radius: 20 };
  h.state.entities.set(1, pilot);
  h.grew(1);
  h.tick();
  assert.ok(h.shown());
  const top = Number.parseFloat(h.tape().style.top);
  assert.ok(top + 26 <= 300 + 10 - 20, `above the lump while the ship is below it (top ${top})`);
  pilot.pos.z = 10;
  pilot.radius = 80;
  h.tick();
  assert.equal(h.shown(), false);
});

test('the first wreck aboard speaks once, and the next waits out the quiet', (t) => {
  t.after(done);
  const h = boot();
  h.grew(1);
  h.tick();
  assert.equal(h.said.length, 1);
  assert.ok(h.said[0].name && linesOf('first').includes(h.said[0].text));
  assert.ok(h.shown());
  h.tick(1.7);
  assert.equal(h.shown(), false);
  h.grew(2);
  h.tick(1.5);
  assert.equal(h.said.length, 1, 'still inside the quiet');
});

test('a wall talks over small talk, and the last word outlives the haul', (t) => {
  t.after(done);
  const h = boot();
  h.grew(1);
  h.tick(1.2);
  h.bus.emit('haul:shed', { count: 1, cause: 'wall', lumpRadius: 12 });
  h.tick();
  assert.equal(h.said.length, 2, 'the only one aboard says goodbye');
  assert.ok(linesOf('shaken').includes(h.said[1].text));
  assert.equal(h.said[1].name, h.said[0].name);
  h.grew(1);
  h.bus.emit('haul:launched', { coreId: 9 });
  h.tick(1);
  h.bus.emit('haul:burst', { coreId: 9 });
  h.tick();
  assert.ok(linesOf('letGo').includes(h.said.at(-1).text));
  assert.ok(h.shown(), 'the burst does not cut it');
  h.tick(1.7);
  assert.equal(h.shown(), false);
});

test('a round opener that never shows does not hush them', (t) => {
  t.after(done);
  const h = boot();
  h.bus.emit('voice:surface', { id: 'survival:w3:open' });
  h.bus.emit('voice:surface', { id: 'combatOutcome:9', channel: 'info' }); // a kill receipt is nobody talking
  h.grew(1);
  h.tick();
  assert.equal(h.said.length, 1);
});

test('a warning or Kiln cuts the strip at once and it stays quiet until the floor clears', (t) => {
  t.after(done);
  const h = boot();
  h.grew(1);
  h.tick(0.8);
  h.bus.emit('voice:surface', { id: 'kiln:x' });
  h.tick();
  assert.equal(h.shown(), false);
  h.tick(8);
  h.grew(2);
  h.tick();
  assert.equal(h.said.length, 1);
  h.bus.emit('voice:clear', { id: 'kiln:x' });
  h.tick();
  assert.equal(h.said.length, 2);
  assert.ok(linesOf('joined').some((l) => h.said[1].text === l.replace('{them}', h.said[0].name)));
});

test('a pair is one saying: two names, one after the other, and letting go is heard', (t) => {
  t.after(done);
  const h = boot();
  h.grew(1); h.grew(2);
  h.tick(10);
  h.said.length = 0;
  h.bus.emit('haul:launched', { coreId: 9 });
  h.tick(3.5);
  assert.ok(h.said.length >= 1);
  assert.ok(FREIGHT_SAYINGS.letGo.flat().some((l) => h.said[0].text === l));
  if (h.said.length === 2) assert.notEqual(h.said[0].name, h.said[1].name);
});

test('the one knocked off speaks with the name that left', (t) => {
  t.after(done);
  const h = boot();
  h.grew(1);
  h.tick(9);
  h.grew(2);
  h.tick(9);
  const left = h.said[1].name;
  h.bus.emit('haul:shed', { count: 1, cause: 'wall', lumpRadius: 12 });
  h.tick();
  assert.equal(h.said.at(-1).name, left);
  assert.ok(linesOf('shaken').some((l) => l.replace('{them}', h.said[0].name) === h.said.at(-1).text));
});

test('the pilots on the Rope go on talking when the haul in the air ends, and stop when it is their own', (t) => {
  t.after(done);
  const h = boot();
  h.state.playerId = 1;
  // The pilot aboard the haul on the Rope answers a knock; with nobody aboard there is no answer.
  const heard = () => {
    h.tick(9);
    const before = h.said.length;
    h.bus.emit('haul:shed', { count: 1, cause: 'wall', lumpRadius: 12 });
    h.tick();
    return h.said.length > before;
  };
  const second = () => {
    h.grew(1);
    h.bus.emit('haul:launched', { coreId: 9 });
    h.bus.emit('haul:grew', { count: 1, coreId: 12, lumpRadius: 20 });
  };
  for (const end of ['haul:burst', 'haul:dropped']) {
    second();
    h.bus.emit(end, { count: 0, coreId: 9 });
    assert.equal(heard(), true, `${end} of the one in the air`);
    second();
    h.bus.emit(end, { count: 1, coreId: 12 });
    assert.equal(heard(), false, `${end} of their own`);
  }
  // What carried them broke and the Rope kept its wreck: that is still their haul.
  second();
  h.bus.emit('tether:rebound', { ownerId: 1, previousTargetId: 12, targetId: 20 });
  h.bus.emit('haul:dropped', { count: 1, coreId: 20 });
  assert.equal(heard(), false);
});

test('the tape changes sides when the haul\'s own word has to stand under the lump', (t) => {
  t.after(done);
  const h = boot();
  swarmJuiceHud._dom.root.ownerDocument = { defaultView: { innerWidth: 500, innerHeight: 600 } };
  h.state.entities.get(9).pos.z = -10;
  h.grew(1);
  h.tick();
  const tape = () => Number.parseFloat(h.tape().style.top);
  const under = tape();
  assert.ok(under > 290, 'under the lump');
  h.bus.emit('haul:grew', { count: 3, coreId: 9, lumpRadius: 20, word: 'LITTERING' });
  h.tick();
  const word = swarmJuiceHud._haul;
  assert.ok(word.y > 290, 'no room beside a lump this near the edge: the word is under it');
  assert.ok(h.shown());
  assert.ok(tape() + 26 <= word.y || tape() >= word.y + word.height, 'and the tape is not on it');
  assert.notEqual(tape(), under);
});

test('a round card keeps it empty, and Adventure never hears it', (t) => {
  t.after(done);
  const h = boot();
  h.bus.emit('swarm:roundSlam', { wave: 3 });
  h.grew(1);
  h.tick();
  assert.equal(h.said.length, 0);
  done();
  const a = boot({ kind: 'adventure' });
  a.grew(1);
  a.tick(1);
  assert.equal(a.said.length, 0);
});

test('a new pilot hears nothing in the first minute of the first run, then does', (t) => {
  t.after(done);
  const h = boot();
  h.state.run.telemetry = { newPilot: 1 };
  h.bus.emit('run:started', {});
  h.grew(1);
  h.tick(10);
  assert.equal(h.said.length, 0);
  h.tick(55);
  h.grew(1);
  h.tick();
  assert.equal(h.said.length, 1);
});
