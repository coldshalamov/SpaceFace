import test from 'node:test';
import assert from 'node:assert/strict';
import { handlineSenseLine } from '../src/ui/stuntCallout.js';

test('each first beat is one word, and the throw carries no speed beside it', () => {
  assert.equal(handlineSenseLine('tether:latched', { sourceId: 1, targetId: 2 }).name, 'ROPED');
  const thrown = handlineSenseLine('massline:throw', { payloadSpeed: 80, releaseId: 3 });
  assert.equal(thrown.name, 'THROWN');
  assert.equal(thrown.detail, '', 'the word stands alone; the speed belongs to the detail surfaces');
  assert.equal(handlineSenseLine('tether:latched', { sourceId: 1, targetId: 2 }).detail, '');
});

import { createStuntCallout, calloutTextFor } from '../src/ui/stuntCallout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { makeCalloutMount } from './helpers/calloutSeam.mjs';

// The shared seam harness (fake document + bus) mounts the real createStuntCallout wiring.
const mount = makeCalloutMount({ createStuntCallout, seed: 4242 });

function words(bus) { const heard = []; bus.on('callout:firstBeat', (p) => heard.push(p.text)); return heard; }

test('lane: the pilots first latch says LATCHED once; a flail or foreign latch says nothing', () => {
  const { bus, callout } = mount();
  try {
    const heard = words(bus);
    bus.emit('tether:latched', { sourceId: 99, targetId: 2 });
    bus.emit('tether:latched', { targetId: 2, flail: true, sourceId: 1 });
    assert.deepEqual(heard, [], 'not the player line, and a flail is not a first success');
    bus.emit('tether:latched', { sourceId: 1, targetId: 2 });
    assert.deepEqual(heard, ['ROPED']);
    bus.emit('tether:latched', { sourceId: 1, targetId: 3 });
    assert.deepEqual(heard, ['ROPED'], 'once per run');
    bus.emit('run:started', {});
    bus.emit('tether:latched', { sourceId: 1, targetId: 3 });
    assert.deepEqual(heard, ['ROPED', 'ROPED'], 'a new run earns the word again');
  } finally { callout.destroy(); }
});

test('lane: the first throw and the first physics kill speak once; a gun kill stays with DESTROYED', () => {
  const { bus, callout } = mount();
  try {
    const heard = words(bus);
    bus.emit('massline:throw', { releaseId: 'a', payloadSpeed: 100 });
    bus.emit('massline:throw', { releaseId: 'b', payloadSpeed: 120 });
    bus.emit('entity:killed', { id: 5, killerId: 1, cause: 'bullet' });
    bus.emit('entity:killed', { id: 6, killerId: 1, styleCause: 'collision' });
    bus.emit('entity:killed', { id: 7, killerId: 1, styleCause: 'collision' });
    assert.deepEqual(heard, ['THROWN', 'CRUSHED']);
  } finally { callout.destroy(); }
});

test('the centre word steps below overlapping helm guidance', async () => {
  const { firstBeatTopPx } = await import('../src/ui/firstBeatCentre.js');
  const base = { baseTopPx: 94, width: 180, height: 36, centreX: 640 };
  assert.equal(firstBeatTopPx({ ...base, obstacles: [] }), 94, 'clear channel keeps the authored seat');
  assert.equal(firstBeatTopPx({ ...base, obstacles: [{ left: 500, right: 780, top: 72, bottom: 112 }] }), 120,
    'the word seats below the overlapping berth offer');
  assert.equal(firstBeatTopPx({ ...base, obstacles: [{ left: 100, right: 300, top: 72, bottom: 112 }] }), 94,
    'guidance away from the centre word does not move it');
  assert.equal(firstBeatTopPx({ ...base, obstacles: [
    { left: 500, right: 780, top: 72, bottom: 112 },
    { left: 520, right: 760, top: 118, bottom: 148 },
  ] }), 156, 'a second instruction in the stepped-down seat cascades once');
});

test('the centre presenter shows a first-beat word, claims the one voice, and hands back', async () => {
  const { ensureFirstBeatCentre, releaseFirstBeatCentre } = await import('../src/ui/firstBeatCentre.js');
  const { bindCalloutVoice, resetCalloutVoice, claimCalloutVoice, unbindCalloutVoice } = await import('../src/ui/calloutVoice.js');
  const made = [];
  const el = () => ({ style: {}, hidden: true, className: '', textContent: '', offsetWidth: 0,
    setAttribute() {}, appendChild(c) { made.push(c); }, parentNode: null });
  const doc = { body: { appendChild(c) { c.parentNode = this; made.push(c); }, removeChild() {} },
    head: { appendChild() {} }, getElementById: () => null, createElement: () => el() };
  const handlers = {};
  const bus = { on(ev, cb) { handlers[ev] = cb; return () => {}; } };
  resetCalloutVoice();
  // Bound centre lane (STRUCT-ONE-VOICE-CENTRE): claims arbitrate on the sim clock, so the
  // presenter's priority-4 claim holds the voice against a lower kill word.
  bindCalloutVoice({ bus, state: { simTime: 0 } });
  const presenter = ensureFirstBeatCentre({ bus, doc });
  try {
    handlers['callout:firstBeat']({ text: 'ROPED' });
    assert.equal(presenter.node.hidden, false);
    assert.equal(presenter.node.textContent, 'ROPED');
    assert.equal(claimCalloutVoice('sj:collateral', 3, 1000), false, 'a kill word waits for the first beat');
  } finally { presenter.destroy(); unbindCalloutVoice(); resetCalloutVoice(); releaseFirstBeatCentre(); }
});

const mountSwarm = makeCalloutMount({ createStuntCallout, seed: 4242,
  run: { kind: 'survival', phase: 'wave', ruleset: SWARM_RULESET } });

test('Swarm: the latch, the throw and the hit speak for themselves; no word, no column', () => {
  const { bus, callout } = mountSwarm();
  try {
    const heard = [];
    bus.on('swarm:announce', (p) => heard.push(p));
    bus.emit('tether:latched', { sourceId: 1, targetId: 2 });
    bus.emit('massline:throw', { releaseId: 1 });
    bus.emit('tether:whipImpact', { rating: 'crushing', victimId: 3 });
    bus.emit('stunt:salvageRights', { trickId: 'wrecking_ball', salvageRights: 1, episodeId: 1 });
    callout.update(0);
    assert.deepEqual(heard, []);
    assert.equal(calloutTextFor(callout.root), '');
  } finally { callout.destroy(); }
});

test('letting go of a fixed anchor says nothing — the Line speaks one grammar, director 2026-11-23', () => {
  assert.equal(handlineSenseLine('anchor:released', {}), null);
});
