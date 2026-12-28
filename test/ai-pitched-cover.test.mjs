import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectiveKind } from '../src/ai/contracts.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../src/ai/doctrine.js';
import { applyAIFiringIntent } from '../src/systems/aiFireIntent.js';
import { weapons } from '../src/systems/weapons.js';
import { WEAPON_BY_ID, npcWeaponDef } from '../src/data/weapons.js';
import { witnessLineOfSight } from '../src/combat/lineOfSight.js';
import { heightSweep } from '../src/core/physics/projectileSweep.js';
import { resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';

function encounter() {
  const target = { id: 1, occupantGeneration: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 220, y: 40, z: 0 }, vel: { x: 0, z: 0 }, _chaseFlight: true, data: {} };
  const def = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const mount = { ...npcWeaponDef(def), defId: def.id, slotIndex: 0, gimbalArc: 1.2 };
  const shooter = { id: 2, occupantGeneration: 1, type: 'ship', alive: true, team: 1, radius: 14,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { defId: 'ship_kestrel', intent: {}, combat: { targetId: 1 }, weapons: [mount],
      ai: { passive: false, lawful: false, forcePlayerTarget: true, hostileTeams: [0],
        motive: 'cargo_extortion', engagementTrigger: 'explicit_refusal', zoneId: 'zone_fixture',
        approachTelegraph: 'engine_flare', noFireResponseWindowS: 1, combatDoctrineId: 'ranged_disengager',
        activity: normalizeActivity({ kind: ActivityKind.ATTACK_RUN, reason: 'fixture',
          anchor: { x: 0, z: 0 }, leashRadius: 2200, startedTick: 0 }), roe: RulesOfEngagement.WEAPONS_FREE } } };
  const rock = { id: 9, type: 'asteroid', alive: true, collides: true, team: null,
    pos: { x: 110, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 7, data: {} };
  const entityList = [target, shooter, rock];
  const state = { tick: 60, simTime: 1, playerId: 1, player: { heat: 0 },
    world: { currentSectorId: 'sector_fixture' }, entities: new Map(entityList.map(e => [e.id, e])),
    entityList, combat: { trace: { events: [] } } };
  function decide() {
    applyAIFiringIntent({ entityId: 2,
      directive: { objective: { kind: ObjectiveKind.FOCUS, targetId: 1, targetObserved: true,
        reason: 'combat_doctrine:ranged_disengager:fire_window' } },
      action: { actionId: 'action_burst' },
      combatDoctrine: { doctrineId: 'ranged_disengager', phase: 'fire_window',
        fireWindow: true, cycle: 1, phaseStartedTick: 40 },
    }, state);
    return shooter.data.intent;
  }
  function shotHitsRock() {
    let shot;
    const guns = Object.assign(Object.create(weapons), { state, bus: { emit() {} },
      helpers: { getEntity: id => state.entities.get(id), spawnEntity: spec => { shot = spec; } },
      _attackSpecFor: () => null, _spread: () => 0 });
    guns._serviceProjectileWeapon(shooter, { ...mount }, def, false, 100, 1/60, state, 0, null);
    assert.ok(shot.pos.x > shooter.pos.x, 'fires from a real socket');
    const t = (target.pos.x - shot.pos.x) / shot.vel.x;
    const end = { x: target.pos.x, y: shot.pos.y + t * shot.vel.y, z: shot.pos.z + t * shot.vel.z };
    assert.ok(Math.abs(end.y - target.pos.y - t * (target.vel.y || 0)) < .001);
    return heightSweep({}, rock, resolveCollisionProxyManifest(rock), shot.pos, end,
      shot.radius, rock.radius + shot.radius, false);
  }
  return { state, shooter, target, rock, mount, decide, shotHitsRock };
}

test('a committed NPC bolt clears a low rock while the witness ray stays planar', () => {
  const { state, shooter, target, decide, shotHitsRock } = encounter();
  assert.equal(shotHitsRock(), false);
  assert.equal(witnessLineOfSight(state, shooter, target.pos, [target.id]), false);
  const intent = decide();
  assert.equal(intent.fire, true, intent.fireBlockReason);
});

test('the same rock in the pitched shot still stops the volley', () => {
  const { rock, decide, shotHitsRock } = encounter();
  rock.pos.y = 20;
  assert.equal(shotHitsRock(), true);
  assert.equal(decide().fireBlockReason, 'line_of_sight_blocked');
});

test('vertical lead and a raised muzzle are reflected in the cover check', () => {
  const { shooter, target, rock, decide, shotHitsRock } = encounter();
  shooter.pos.y = 25;
  target.vel.y = 45;
  rock.pos.y = 20;
  assert.equal(shotHitsRock(), false);
  assert.equal(decide().fire, true);
  rock.pos.y = 46;
  assert.equal(shotHitsRock(), true);
  assert.equal(decide().fireBlockReason, 'line_of_sight_blocked');
});

test('a radius graze counts even when the centre ray misses the rock', () => {
  const { rock, decide, shotHitsRock } = encounter();
  rock.pos.y = 19;
  rock.pos.z = 7.2;
  assert.equal(shotHitsRock(), true);
  assert.equal(decide().fireBlockReason, 'line_of_sight_blocked');
});

test('ordinary flat volleys, walls and mixed weapons retain their cover', () => {
  for (const configure of [
    ({ target }) => { target.pos.y = 0; target._chaseFlight = false; },
    ({ rock }) => { rock.type = 'station'; },
    ({ rock }) => { rock.data.sensorBlocking = true; },
    ({ rock }) => { rock.data.isLandmarkRock = true; },
    ({ rock }) => { rock.quat = { x: 0, y: 0, z: 0, w: 1 }; },
    ({ shooter, mount }) => { shooter.data.weapons.push({ ...mount, continuous: true }); },
  ]) {
    const h = encounter();
    configure(h);
    assert.equal(h.decide().fireBlockReason, 'line_of_sight_blocked', String(configure));
  }
});

test('clearing a low rock never bypasses an ally or another blocker', () => {
  const { state, shooter, rock, decide } = encounter();
  const next = { ...rock, id: 10, pos: { x: 165, y: 30, z: 0 } };
  state.entities.set(next.id, next);
  state.entityList.push(next);
  assert.equal(decide().fireBlockReason, 'line_of_sight_blocked');
  next.type = 'ship';
  next.team = shooter.team;
  next.pos.y = 0;
  shooter.data.ai.squadId = 'pair';
  next.data = { ai: { squadId: 'pair' } };
  assert.equal(decide().fireBlockReason, 'ally_in_lane');
});
