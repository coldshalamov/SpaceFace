import { CombatDoctrineId } from '../../src/ai/combatDoctrine.js';
import { ContactKind, ObjectiveKind } from '../../src/ai/contracts.js';
import { ActivityKind, RulesOfEngagement } from '../../src/ai/doctrine.js';
import { ENEMY_TYPES } from '../../src/data/enemies.js';

export const DART_DEF = ENEMY_TYPES.find((e) => e.id === 'detonator_dart');

export function dartPerception(targetX, selfX = 0, selfOverrides = {}) {
  return {
    self: {
      id: 2,
      team: 1,
      pos: { x: selfX, z: 0 },
      vel: { x: selfOverrides.vx ?? 0, z: selfOverrides.vz ?? 0 },
      rot: selfOverrides.rot ?? 0,
      hullFraction: selfOverrides.hullFraction ?? 1,
      heatFraction: 0,
      combatDoctrineId: CombatDoctrineId.DETONATOR_RUN,
      activity: {
        kind: ActivityKind.ATTACK_RUN,
        reason: 'detonator_test',
        anchor: { x: 0, z: 0 },
        leashRadius: 2600,
        preferredRange: 60,
        startedTick: 0,
      },
      roe: RulesOfEngagement.WEAPONS_FREE,
    },
    contacts: [{
      id: 1,
      kind: ContactKind.SHIP,
      alive: true, valid: true, visible: true,
      hostile: true, confidence: 1, threat: 1,
      pos: { x: targetX, z: 0 },
      vel: { x: 0, z: 0 },
      mobilityBand: 'medium', operationalMassBand: 'medium',
      cargoBand: 'empty', tetherabilityBand: 'good',
      tags: [],
    }],
    events: [],
  };
}

export function dartDirective() {
  return Object.freeze({
    tick: 0, squadId: 'fixture', memberId: 2, role: 'striker', tactic: 'standoff_focus',
    focusTargetId: 1,
    objective: Object.freeze({ kind: ObjectiveKind.FOCUS, targetId: 1, reason: 'fixture' }),
    formation: Object.freeze({
      kind: 'wedge', slot: Object.freeze({ x: 0, z: 0 }), velocity: Object.freeze({ x: 0, z: 0 }),
      bound: 170, breakFormation: false, breakReason: null,
    }),
  });
}
