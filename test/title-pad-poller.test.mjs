import test from 'node:test';
import assert from 'node:assert/strict';
import { createTitlePadPoller } from '../src/ui/titlePadPoller.js';

function rig() {
  const log = [];
  class KeyboardEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }
  const button = (name) => ({
    name,
    matches: () => true,
    click: () => log.push(`click:${name}`),
    focus: () => { doc.activeElement = button.byName[name]; },
    dispatchEvent: (event) => { log.push(`${event.type}:${event.key}@${name}`); return true; },
  });
  button.byName = {};
  const doc = { activeElement: null, body: {}, defaultView: { KeyboardEvent }, querySelector: () => button.byName.swarm };
  for (const n of ['swarm', 'adventure']) button.byName[n] = button(n);
  let pads = [];
  const nav = { getGamepads: () => pads };
  const pad = (buttons = [], axes = [0, 0]) => ({ index: 0, connected: true, axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: buttons.includes(i) })) });
  return { log, doc, nav, setPads: (p) => { pads = p; }, pad, button: button.byName };
}

test('a fresh A or Start press clicks the focused title control, a held one does not', () => {
  const r = rig();
  const poller = createTitlePadPoller({ document: r.doc, navigator: r.nav });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad([0])]);
  poller.poll(0);                       // held when polling began: not a press
  poller.poll(16);
  assert.deepEqual(r.log, []);
  r.setPads([r.pad([])]); poller.poll(32);
  r.setPads([r.pad([0])]); poller.poll(48);
  assert.deepEqual(r.log, ['click:swarm']);
  poller.poll(64);                      // still held: no second click
  r.setPads([r.pad([])]); poller.poll(80);
  r.setPads([r.pad([9])]); poller.poll(96);
  assert.deepEqual(r.log, ['click:swarm', 'click:swarm']);
});

test('d-pad and left stick move focus on the edge, then repeat after 360 ms every 120 ms', () => {
  const r = rig();
  const poller = createTitlePadPoller({ document: r.doc, navigator: r.nav });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad()]); poller.poll(0);
  r.setPads([r.pad([13])]); poller.poll(100);
  assert.deepEqual(r.log, ['keydown:ArrowDown@swarm']);
  poller.poll(300); poller.poll(450);
  assert.equal(r.log.length, 1, 'no repeat inside the initial delay');
  poller.poll(470);
  assert.equal(r.log.length, 2);
  poller.poll(600);
  assert.equal(r.log.length, 3);
  r.setPads([r.pad([], [0, -0.9])]); poller.poll(700);
  assert.equal(r.log.at(-1), 'keydown:ArrowUp@swarm', 'the left stick is the same edge as the d-pad');
});

test('with nothing focused a press or a move focuses the first control; stop() ends it', () => {
  const r = rig();
  const poller = createTitlePadPoller({ document: r.doc, navigator: r.nav });
  r.setPads([r.pad()]); poller.poll(0);
  r.setPads([r.pad([12])]); poller.poll(16);
  assert.equal(r.doc.activeElement, r.button.swarm);
  poller.stop();
  r.setPads([r.pad([0])]); poller.poll(32); poller.poll(48);
  assert.deepEqual(r.log, []);
  assert.equal(poller.isStopped(), true);
});

test('no gamepad API or a throwing one is silent', () => {
  const r = rig();
  const a = createTitlePadPoller({ document: r.doc, navigator: {} });
  a.poll(0); a.poll(16);
  const b = createTitlePadPoller({ document: r.doc, navigator: { getGamepads() { throw new Error('blocked'); } } });
  b.poll(0);
  assert.deepEqual(r.log, []);
});
