// fh2-x-hud-rope-and-radar-tidy — the rope ring warns where the rope does.
//
// The ring around the ship turns to its danger colour from masslineTetherStatus(tether).warn
// (hud.js updateTetherFeedback). This drives the producers the live game runs: a real player line
// latched through tetherGameplay onto a rock, stored load paid into it through the attachment
// authority (attachments.addStoredLoad — the Monofilament cut and the braced recoil both pay this
// way), the authority's one load envelope (updateTelemetryAndBreak), and tetherGameplay's mirror.
// The line is an ordinary manual-only line (automaticBreakAllowed false): stored load can still
// part it, so the ring must sing with the tether:nearBreak cue and the LINE pill, not stay calm.
//
// Run: node --test test/rope-ring-one-envelope.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { LINE_ENVELOPE } from '../src/core/constraints/masslineController.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { LINE_LOAD_WARN_ON } from '../src/ui/line/model.js';
import { masslineEnvelopeReading, masslineTetherStatus } from '../src/ui/hud.js';

const DT = 1 / 60;

function fakePhysics() {
  return {
    createAttachment() { return { id: 'joint_1' }; },
    cutAttachment() { return true; },
    getAttachmentTelemetry() { return { tension: 0, impulse: 0, yank: 0, phase: 'slack' }; },
    setAttachmentReel() { return true; },
  };
}

function harness() {
  const player = {
    id: 1, type: 'ship', alive: true, collides: true, team: 0, radius: 8, mass: 40,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, hull: 100, hullMax: 100,
    data: {}, physicsBody: { dynamic: true, mass: 40 },
  };
  const rock = {
    id: 2, type: 'asteroid', alive: true, collides: true, team: 0, radius: 10, mass: 60,
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, hull: 200, hullMax: 200,
    data: {}, physicsBody: { dynamic: true, mass: 60 },
  };
  const entities = new Map([[player.id, player], [rock.id, rock]]);
  const state = {
    mode: 'flight', tick: 100, simTime: 5, playerId: player.id, player: {},
    input: { aimWorld: { ...rock.pos }, aimAngle: 0, turnIntent: 0, moveX: 0, moveZ: 0, actions: {}, tetherMode: null },
    world: { currentSectorId: 'sector_test' },
    entities, entityList: [...entities.values()],
  };
  ensureCombatState(state);
  const catalog = createCombatCatalog();
  const physics = fakePhysics();
  const events = [];
  const listeners = new Map();
  const bus = {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    emit(type, payload) {
      events.push({ type, payload });
      for (const fn of listeners.get(type) || []) fn(payload);
    },
  };
  const attachments = createAttachmentService({ state, catalog, helpers: { combatPhysics: physics }, bus });
  const registry = { get(id) { return id === 'actions' ? { kernel: { attachments, catalog } } : null; } };
  const system = Object.create(tetherGameplay);
  system.init({ state, bus, helpers: { combatPhysics: physics }, registry });
  return { state, rock, events, bus, attachments, system };
}

// One fixed tick in the live order: the authority grades the line, then the tether system steps
// and mirrors it for the HUD.
function step(h, { latch = false } = {}) {
  h.state.tick += 1;
  h.state.simTime += DT;
  h.state.input.aimIntentActive = true;
  h.state.input.aimWorld.x = h.rock.pos.x;
  h.state.input.aimWorld.z = h.rock.pos.z;
  h.state.input.actions = {
    tetherFire: latch, tetherCut: false,
    massline: latch ? { latch, cut: false, lineControl: false, lineLength: 0 } : null,
  };
  h.attachments.updateTelemetryAndBreak(DT, h.bus);
  h.system.update(DT, h.state);
}

test('stored load on an ordinary line turns the rope ring at the envelope warn ratio, with the near-break cue', () => {
  const h = harness();
  step(h);
  step(h, { latch: true });
  for (let i = 0; i < 30; i += 1) step(h);
  const tether = h.state.player.tether;
  assert.ok(tether && tether.active, 'the player line latched onto the rock');
  assert.equal(tether.automaticBreakAllowed, false, 'an ordinary line: tension alone never parts it');
  assert.equal(masslineTetherStatus(tether).warn, false, 'a slack line keeps the ring calm');

  // Pay stored load into the live line through its owner, then let the envelope grade it.
  const attachmentId = tether.attachmentId;
  assert.ok(attachmentId != null, 'the mirror names its attachment');
  let warnedAt = null;
  let cueAt = null;
  for (let i = 0; i < 60 && warnedAt == null; i += 1) {
    h.attachments.addStoredLoad(attachmentId, 0.12);
    step(h);
    if (cueAt == null && h.events.some((e) => e.type === 'tether:nearBreak' && e.payload.attachmentId === attachmentId)) cueAt = i;
    if (masslineTetherStatus(h.state.player.tether).warn) warnedAt = i;
  }
  assert.ok(cueAt != null, 'the authority sang tether:nearBreak for the stored load');
  assert.ok(warnedAt != null, 'the ring warned on the same line');
  const reading = masslineEnvelopeReading(h.state.player.tether);
  assert.ok(reading >= LINE_ENVELOPE.warnRatio, `the ring trips at the envelope warn ratio (read ${reading.toFixed(3)})`);
  assert.equal(LINE_LOAD_WARN_ON, LINE_ENVELOPE.warnRatio, 'the LINE pill trips at the same ratio');
});

test('below the warn ratio the ring stays latched, whatever the break flag', () => {
  for (const automaticBreakAllowed of [true, false]) {
    const calm = masslineTetherStatus({
      active: true, phase: 'loaded', load: 0.55,
      tensionEstimate: LINE_ENVELOPE.warnRatio - 0.001, automaticBreakAllowed,
    });
    assert.equal(calm.warn, false);
    const singing = masslineTetherStatus({
      active: true, phase: 'loaded', load: 0.55,
      tensionEstimate: LINE_ENVELOPE.warnRatio, automaticBreakAllowed,
    });
    assert.equal(singing.warn, true);
    assert.doesNotMatch(singing.text, /STRAINED|CRITICAL/, 'the retired alarm words are gone');
  }
});
