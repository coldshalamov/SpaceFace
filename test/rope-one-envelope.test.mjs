// The rope fails one physical way, read from one tension envelope [fh2:x-rope-one-envelope].
// Driven through the live producer: the attachment service's updateTelemetryAndBreak, with a
// physics port that reports the measured tension the solver would.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { LINE_ENVELOPE } from '../src/core/constraints/masslineController.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { LINE_CLASS_BUDGET_MULT } from '../src/data/lineProgression.js';
import { constraintLoadRatio } from '../src/systems/tetherGameplay.js';

const STANDARD = ATTACHMENT_DEFS.find((def) => def.id === 'tether_standard');
const RATING = STANDARD.break.maxTension;
const LINE_GRACE_TICKS = 66; // tether_standard authors massline.overloadGraceS 1.1 s

function harness({ targetData = {}, classIndex = 1 } = {}) {
  const player = body(1, 'ship', 0, 90, {});
  const rock = body(2, 'asteroid', -300, 4000, targetData);
  const entities = new Map([[player.id, player], [rock.id, rock]]);
  const state = {
    tick: 100,
    simTime: 100 / 60,
    playerId: player.id,
    entities,
    entityList: [...entities.values()],
    lineProgression: { classIndex },
    runtime: { features: { massline2: { enabled: true } } },
  };
  ensureCombatState(state);
  const load = { tension: 0 };
  const physics = {
    createAttachment() { return { id: 'joint' }; },
    cutAttachment() { return true; },
    getAttachmentTelemetry() {
      return { tension: load.tension, impulse: load.tension / 60, yank: 0, restLength: 300, distance: 300 };
    },
    setAttachmentReel() { return true; },
  };
  const events = [];
  const bus = { emit(type, payload) { events.push({ type, payload, tick: state.tick }); } };
  const service = createAttachmentService({ state, catalog: createCombatCatalog(), helpers: { combatPhysics: physics }, bus });
  const created = service.create({
    defId: 'tether_standard', ownerId: player.id, targetId: rock.id,
    sourceWorld: { x: 0, z: 0 }, targetWorld: { x: -300, z: 0 },
  });
  assert.equal(created.ok, true, created.reason);
  const attachment = service.get(created.attachment.id);
  const run = (ticks) => {
    for (let i = 0; i < ticks && attachment.state === 'active'; i += 1) {
      service.updateTelemetryAndBreak();
      state.tick += 1;
    }
  };
  return { state, service, attachment, events, load, run };
}

function body(id, type, x, mass, data) {
  return {
    id, type, alive: true, radius: 6, mass, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, data,
    physicsBody: { schemaVersion: 1, radius: 6, mass, inertiaY: 64, dynamic: true, ccd: false, revision: 0 },
  };
}

test('an ordinary heavy tow never snaps and never cries wolf, however hard it pulls', () => {
  const h = harness();
  h.load.tension = RATING * 3;
  h.run(600);
  assert.equal(h.attachment.state, 'active', 'R12: ordinary overload never parts the line');
  assert.equal(h.events.some((e) => e.type === 'tether:nearBreak'), false, 'no warning on a line that cannot break');
  assert.ok(Math.abs(h.attachment.loadRatio - 3) < 1e-9, 'the envelope still reads the honest load');
  assert.equal(constraintLoadRatio(h.attachment), 2, 'the HUD reads the same envelope (clamped for display)');
  assert.equal(h.attachment.overloadTicks, 0, 'no hidden break debt accrues');
  for (const gone of ['heat', 'integrity', 'overheatLatched', 'workJ']) {
    assert.equal(gone in h.attachment.masslineRuntime, false, `the rope carries no ${gone}`);
  }
});

test('an extreme endpoint sings, holds through the warning and its grace, then parts once with one reason', () => {
  const h = harness({ targetData: { masslineBreakPolicy: 'extreme_overload' } });
  h.load.tension = RATING * 1.2;
  h.run(400);
  const warn = h.events.filter((e) => e.type === 'tether:nearBreak');
  const broken = h.events.filter((e) => e.type === 'tether:broken');
  assert.equal(warn.length, 1, 'one warning');
  assert.equal(broken.length, 1, 'one break');
  assert.ok(warn[0].tick < broken[0].tick, 'the warning comes first');
  assert.equal(broken[0].tick - warn[0].tick, LINE_GRACE_TICKS - 1,
    'the line holds above its rating for exactly its authored grace');
  assert.ok(broken[0].tick - warn[0].tick >= LINE_ENVELOPE.warningTicks);
  assert.equal(broken[0].payload.reason, 'threshold', 'one physical failure, one reason');
  assert.notEqual(broken[0].payload.reason, 'tether_cut', 'a break is never a release, so it never awards a throw');
});

test('a catastrophic spike still waits for the warning window', () => {
  const h = harness({ targetData: { masslineBreakPolicy: 'extreme_overload' } });
  h.run(4); // the line's creation grace (graceTicks 4)
  h.load.tension = RATING * 2.5;
  h.run(60);
  const warn = h.events.find((e) => e.type === 'tether:nearBreak');
  const broken = h.events.find((e) => e.type === 'tether:broken');
  assert.ok(warn && broken);
  assert.equal(broken.tick - warn.tick, LINE_ENVELOPE.warningTicks);
});

test('a manual-only endpoint overrides the extreme opt-in', () => {
  const h = harness({ targetData: { masslineBreakPolicy: 'manual_cut_only', masslineExtremeLoad: true } });
  h.load.tension = RATING * 2.5;
  h.run(300);
  assert.equal(h.attachment.state, 'active');
});

test('Line Class widens the one rating the break and the reading share', () => {
  const h = harness({ targetData: { masslineBreakPolicy: 'extreme_overload' }, classIndex: 3 });
  h.load.tension = RATING * 1.5; // over Class I, under Class III (x1.8)
  h.run(300);
  assert.equal(LINE_CLASS_BUDGET_MULT[3], 1.8);
  assert.equal(h.attachment.state, 'active', 'a Class III line holds what would part a Class I line');
  assert.ok(Math.abs(h.attachment.loadRatio - 1.5 / 1.8) < 1e-9);
  assert.ok(h.events.some((e) => e.type === 'tether:nearBreak'), 'but it sings above three quarters');
});

test('a warned line that recovers re-arms, so a later overload is warned again before it parts', () => {
  const h = harness({ targetData: { masslineBreakPolicy: 'extreme_overload' } });
  h.load.tension = RATING * 0.9;
  h.run(30);
  h.load.tension = 0;
  h.run(30);
  assert.equal(h.attachment.nearBreakWarned, false, 'the warning re-armed once the load fell clear');
  h.load.tension = RATING * 2.5;
  h.run(60);
  const warns = h.events.filter((e) => e.type === 'tether:nearBreak');
  const broken = h.events.find((e) => e.type === 'tether:broken');
  assert.equal(warns.length, 2);
  assert.equal(broken.tick - warns[1].tick, LINE_ENVELOPE.warningTicks, 'the second overload gets its own window');
});

test('an old attached-line save with heat and integrity resumes on the one envelope', () => {
  const h = harness();
  h.attachment.masslineRuntime = {
    schemaVersion: 1, state: 'overheated', restLength: 300, targetLength: 300, reelVelocity: 0,
    heat: 140, integrity: 0, overloadS: 9, overheatLatched: true, workJ: 1e9, lastTension: 0,
    lastImpulse: 0, recentLoad: 5, cutReason: 'integrity-failure',
  };
  h.load.tension = RATING * 0.5;
  h.run(120);
  assert.equal(h.attachment.state, 'active', 'a spent-integrity save never snaps on load');
  assert.deepEqual(Object.keys(h.attachment.masslineRuntime).sort(),
    ['lastTension', 'reelVelocity', 'restLength', 'schemaVersion', 'state', 'targetLength']);
});
