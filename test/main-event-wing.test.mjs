import assert from 'node:assert/strict';
import test from 'node:test';
import { corsairWingCue, corsairWingDecision } from '../src/ai/corsairWing.js';
import { ContactKind, ManeuverKind, ObjectiveKind } from '../src/ai/contracts.js';
import { CombatDoctrineRuntime } from '../src/ai/combatDoctrine.js';
import { applyMindAwareFiringIntent } from '../src/systems/tacticalAI.js';
import { committedAttackLaneReceipt } from '../src/render/vfx/actionEventRecipes.js';
import { CORSAIR_WING_BREAK_TICKS, CORSAIR_WING_LINEUP_TICKS, CORSAIR_WING_SPACING_WU,
  CORSAIR_WING_VOLLEY_TICKS } from '../src/data/swarmBossTricks.js';
import { corsairs } from './helpers/swarm-wing.mjs';

test('four Corsairs commit to five places and fire parallel past a pilot in the empty middle', t => {
  const { state, bus, pilot, wing, scatter, step } = corsairs(t);
  scatter();
  const middle = wing.find(e => e.data.swarmBossWingSlot === 2);
  middle.alive = false;
  bus.emit('entity:killed', { id: middle.id });
  const live = wing.filter(member => member.alive);
  step(CORSAIR_WING_BREAK_TICKS);
  const decisions = live.map(e => corsairWingDecision({ entityId: e.id,
    directive: { objective: { targetId: pilot.id, kind: ObjectiveKind.FOCUS, targetObserved: true } } }, state, e.id));
  const heading = decisions[0].maneuver.faceAngle;
  for (const [i, decision] of decisions.entries()) {
    const e = live[i];
    assert.equal(decision.maneuver.kind, ManeuverKind.FORMATION);
    assert.equal(decision.maneuver.faceAngle, heading);
    applyMindAwareFiringIntent(decision, state);
    assert.equal(e.data.intent.fire, false, 'a ship flying to its slot cannot spray through the gap');
    Object.assign(e.pos, decision.maneuver.formationSlot);
    e.rot = heading;
  }
  const a = live[1].pos, b = live[2].pos;
  assert.ok(Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - 2 * CORSAIR_WING_SPACING_WU) < 1e-5);
  pilot.pos.x = (a.x + b.x) / 2 + Math.cos(heading) * 75;
  pilot.pos.z = (a.z + b.z) / 2 + Math.sin(heading) * 75;
  step(CORSAIR_WING_LINEUP_TICKS);
  const runtime = new CombatDoctrineRuntime({ seed: 4242 });
  const shots = new Set();
  const cues = new Map();
  // Use each live hull's own tell and permitted fire window. A bare focus directive
  // is deliberately insufficient to open a Corsair's guns.
  for (let n = 0; n < 120 && !shots.size; n++) {
    step();
    for (const [i, decision] of decisions.entries()) {
      const e = live[i], { activity, roe, combatDoctrineId } = e.data.ai;
      const doctrine = runtime.update({ tick: state.tick, entityId: e.id, doctrineId: combatDoctrineId,
        directive: decision.directive, perception: {
          self: { id: e.id, team: e.team, pos: e.pos, vel: e.vel, rot: e.rot, activity, roe },
          contacts: [{ id: pilot.id, kind: ContactKind.SHIP, alive: true, valid: true, visible: true,
            ageTicks: 0, hostile: true, confidence: 1, threat: .7, pos: pilot.pos, vel: pilot.vel, tags: [] }],
          events: [],
        } });
      decision.directive.objective.reason = `combat_doctrine:${combatDoctrineId}:${doctrine.phase}`;
      if (doctrine.telegraphStarted) {
        const cue = corsairWingCue(doctrine, e, state.tick);
        assert.equal(cue.attackLine.heading, cue.aimCommit.bearing);
        const lane = committedAttackLaneReceipt('ai:telegraph', {
          kind: cue.telegraph.kind, phase: cue.phase, doctrineId: combatDoctrineId,
          entityId: e.id, targetId: pilot.id, tick: state.tick,
          sourceGeneration: e.occupantGeneration, targetGeneration: pilot.occupantGeneration,
          attackLine: cue.attackLine, aimCommit: cue.aimCommit,
        }, state);
        assert.equal(lane?.bearing, heading, 'the renderer accepts the parallel warning');
        cues.set(e.id, cue.attackLine.heading);
      }
      applyMindAwareFiringIntent({ ...decision, combatDoctrine: doctrine, action: { actionId: 'action_burst' } }, state);
      if (!e.data.intent.fire) continue;
      shots.add(e.id);
      assert.ok(doctrine.fireWindow);
      assert.equal(e.data.intent.aimAngle, heading);
      assert.equal(e.data.intent.aimAngle, cues.get(e.id));
    }
  }
  assert.equal(shots.size, live.length);
  step();
  step(CORSAIR_WING_VOLLEY_TICKS);
  assert.ok(live.every(e => !e.data.swarmWingPass));
});
