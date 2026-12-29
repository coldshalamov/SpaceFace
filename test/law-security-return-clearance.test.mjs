import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { ActivityKind, normalizeActivity } from '../src/ai/doctrine.js';
// P5-E additions: settlement traced against this suite's clearance idiom.
import { COMMODITIES } from '../src/data/commodities.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { isPlayerWanted } from '../src/systems/heatReadModel.js';

function boot({ anchor, stationPresent = true, atCenter = false, holder = false } = {}) {
  const sim = createSimulation({ seed: 47, systems: [lawSecurity] });
  sim.state.mode = 'flight';
  const station = stationPresent ? sim.spawn({ type: 'station', pos: { x: 12038, z: 9792 },
    radius: 78, data: { stationId: 'visiting_carrier' } }) : null;
  const center = { x: 12038, z: 9792 };
  const patrol = sim.spawn({ type: 'ship', team: 2, radius: 18,
    pos: atCenter ? { ...center } : { x: center.x - 40, z: center.z + 20 },
    vel: { x: 0, z: 0 }, data: {
      ai: { lawful: true, zoneId: 'jurisdiction:visiting_carrier', securityTargetId: 900,
        witnessIncidentId: 'response', witnessRole: holder ? 'hold' : 'chase',
        activity: normalizeActivity({ kind: ActivityKind.ATTACK_RUN,
          anchor: anchor || center, leashRadius: 1500 }) },
      combat: { targetId: 900 }, intent: { fire: true, fireGroup: 'primary' },
    } });
  const law = sim.registry.get('lawSecurity');
  sim.state.lawSecurity.incidents.response = { id: 'response', stationId: 'visiting_carrier',
    stationEntityId: station?.id, ringPos: center };
  return { sim, law, station, patrol, center };
}

for (const holder of [false, true]) {
  test(`${holder ? 'witness holder' : 'patrol'} returns outside a station's occupied approach`, () => {
    const { sim, law, station, patrol, center } = boot({ holder });
    const beforePos = { ...patrol.pos };
    const beforeVel = { ...patrol.vel };
    law._clearResponder(patrol, 900, 'response');
    const ai = patrol.data.ai;
    assert.equal(ai.activity.kind, ActivityKind.RETURN_TO_ANCHOR);
    assert.ok(Math.hypot(ai.activity.anchor.x - center.x, ai.activity.anchor.z - center.z)
      >= station.radius + patrol.radius + 120 - 1e-8,
    'return destination must clear both hulls, the 30-WU approach volume, and steering arrival slack');
    assert.ok(ai.activity.anchor.x < center.x, 'return stays on the responder side of the station');
    assert.equal(ai.zoneId, 'jurisdiction:visiting_carrier');
    assert.equal(ai.activity.leashRadius, 1500);
    assert.deepEqual({ ...patrol.pos }, beforePos, 'law issues an activity, never teleports the ship');
    assert.deepEqual({ ...patrol.vel }, beforeVel, 'physics retains velocity ownership');
    assert.equal(patrol.data.combat.targetId, null);
    assert.equal(patrol.data.intent.fire, false);
    sim.dispose();
  });
}

test('a safe authored return anchor is preserved exactly', () => {
  const anchor = { x: 12500, z: 9900 };
  const { sim, law, patrol } = boot({ anchor });
  law._clearResponder(patrol, 900, 'response');
  assert.deepEqual(patrol.data.ai.activity.anchor, anchor);
  sim.dispose();
});

test('a broad authored docking envelope also stays clear after stand-down', () => {
  const { sim, law, station, patrol, center } = boot();
  station.data.dockRadius = 300;
  law._clearResponder(patrol, 900, 'response');
  const anchor = patrol.data.ai.activity.anchor;
  assert.ok(Math.hypot(anchor.x - center.x, anchor.z - center.z)
    >= station.data.dockRadius + patrol.radius + 120 - 1e-8);
  sim.dispose();
});

test('a nonstation ring anchor is preserved when no station remains', () => {
  const { sim, law, patrol, center } = boot({ stationPresent: false });
  law._clearResponder(patrol, 900, 'response');
  assert.deepEqual(patrol.data.ai.activity.anchor, center);
  sim.dispose();
});

test('coincident responder and station have a finite deterministic return direction', () => {
  const anchors = [];
  for (let i = 0; i < 2; i++) {
    const { sim, law, patrol, station, center } = boot({ atCenter: true });
    law._clearResponder(patrol, 900, 'response');
    anchors.push(patrol.data.ai.activity.anchor);
    assert.ok(Math.hypot(anchors[i].x - center.x, anchors[i].z - center.z)
      >= station.radius + patrol.radius + 120 - 1e-8);
    sim.dispose();
  }
  assert.deepEqual(anchors[0], anchors[1]);
});

test('jurisdiction lookup also clears an unsafe anchor without an incident record', () => {
  const { sim, law, patrol, station, center } = boot();
  law._clearResponder(patrol, 900);
  assert.ok(Math.hypot(patrol.data.ai.activity.anchor.x - center.x,
    patrol.data.ai.activity.anchor.z - center.z) >= station.radius + patrol.radius + 120 - 1e-8);
  sim.dispose();
});

test('an off-center anchor still inside the occupied approach is projected out', () => {
  const { sim, law, patrol, station, center } = boot({ anchor: { x: 12048, z: 9802 } });
  law._clearResponder(patrol, 900, 'response');
  const anchor = patrol.data.ai.activity.anchor;
  assert.ok(Math.hypot(anchor.x - center.x, anchor.z - center.z)
    >= station.radius + patrol.radius + 120 - 1e-8);
  sim.dispose();
});

test('a recycled incident id occupied by a ship does not become a station return obstacle', () => {
  const { sim, law, patrol, center } = boot({ stationPresent: false, holder: true });
  const unrelated = sim.spawn({ type: 'ship', pos: { x: 500, z: 600 }, radius: 900 });
  sim.state.lawSecurity.incidents.response.stationEntityId = unrelated.id;
  law._clearResponder(patrol, 900, 'response');
  assert.deepEqual(patrol.data.ai.activity.anchor, center);
  sim.dispose();
});

// P5-E — safe-return eligibility stays under its existing rules. The
// clearance idiom above is law._clearResponder: when the law itself
// resolves the incident it returns the responder to an anchor at least
// station.radius + patrol.radius + 120 from the station centre, on the
// responder's own side, without teleporting the hull. Restitution
// settlement (factions.js:1361) restores standing and moves cash, but the
// wanted gate that guards incident resolution (lawSecurity.js:2458,
// heatReadModel.js:3-5: heat >= 0.15) is heat-owned and payment does not
// move heat — pinned on both sides below. Seed 29420 kill numbers mirror
// sfq-b120-restitution-standing: rep -166, heat 0.27, bill 140cr.

test('P5-E: settlement restores standing but return clearance stays under the existing heat gate until law clears the responder', () => {
  const sim = createSimulation({ seed: 29420, systems: [lawSecurity, factions, economy, heat] });
  const { state, bus } = sim;
  try {
    state.mode = 'flight';
    state.world.currentSectorId = 'sector_tethys_junction';
    if (!state.world.sectors) state.world.sectors = {};
    state.world.sectors.sector_tethys_junction = { id: 'sector_tethys_junction', factionId: 'faction_scn', security: 0.9, tier: 0 };
    state.player.heat = 0;
    state.player.credits = 5000;
    const center = { x: 12038, z: 9792 };
    const station = sim.spawn({ type: 'station', pos: { ...center }, radius: 78, data: { stationId: 'visiting_carrier' } });
    const player = sim.spawn({
      type: 'ship', team: 0, pos: { x: center.x + 250, z: center.z + 10 }, hull: 200, hullMax: 200, radius: 8,
    });
    state.playerId = player.id;
    const patrol = sim.spawn({ type: 'ship', team: 2, radius: 18,
      pos: { x: center.x - 40, z: center.z + 20 }, vel: { x: 0, z: 0 }, data: {
        ai: { lawful: true, zoneId: 'jurisdiction:visiting_carrier', securityTargetId: player.id,
          witnessIncidentId: 'response', witnessRole: 'chase',
          activity: normalizeActivity({ kind: ActivityKind.ATTACK_RUN,
            anchor: center, leashRadius: 1500 }) },
        combat: { targetId: player.id }, intent: { fire: true, fireGroup: 'primary' },
      } });
    const law = sim.registry.get('lawSecurity');
    state.lawSecurity.incidents.response = { id: 'response', stationId: 'visiting_carrier',
      stationEntityId: station.id, ringPos: center, attackerId: player.id };

    const fac = sim.registry.get('factions');
    fac.applyRep('faction_free', 1, 'seed_record');
    const rec = state.factions.faction_free;
    rec.rep = -140;
    rec.aggro = true;
    fac.applyRep('faction_choir', 1, 'seed_record');
    sim.spawn({
      type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: center.x + 140, z: center.z }, hull: 80, hullMax: 80, radius: 8,
      data: { ai: { lawful: true } },
    });
    const victim = sim.spawn({
      type: 'ship', team: 2, factionId: 'faction_free', pos: { x: center.x + 80, z: center.z }, hull: 40, hullMax: 40, radius: 8,
      data: {
        name: 'Ivo Pell', shipClass: 'fighter', cargo: { cmdty_ore_iron: 10 },
        ai: { archetype: 'fleeing_trader' },
      },
    });
    bus.emit('entity:killed', {
      id: victim.id, killerId: player.id, type: 'ship',
      pos: { x: victim.pos.x, z: victim.pos.z }, victimClass: 'fighter',
      factionId: 'faction_free', factionLawful: false, targetHostileToPlayer: false,
      presentation: { cause: 'kinetic', surface: null, playerCaused: true },
    });
    const ironUnit = Math.max(1, Math.round(Number(COMMODITIES.find((row) => row.id === 'cmdty_ore_iron')?.basePrice) || 0));
    const owed = law.composedDisposition().find((row) => row.kind === 'restitution' && row.forPerson === 'Ivo Pell');
    assert.ok(owed, 'the witnessed kill records the obligation');
    assert.equal(owed.amountCr, ironUnit * 10);
    assert.equal(owed.amountCr, 140);
    assert.equal(owed.status, 'open');

    // Before settlement: standing held, cash held, heat gate closed, and
    // the responder has not been returned.
    const beforePos = { ...patrol.pos };
    const beforeVel = { ...patrol.vel };
    assert.equal(rec.rep, -166);
    assert.equal(rec.aggro, true);
    assert.equal(state.player.credits, 5000);
    assert.equal(state.player.heat, 0.27);
    assert.equal(isPlayerWanted(state), true, 'existing rule: heat >= 0.15 keeps the player wanted');
    assert.equal(patrol.data.ai.activity.kind, ActivityKind.ATTACK_RUN, 'before settlement the responder is not returned');
    assert.equal(patrol.data.combat.targetId, player.id);
    assert.equal(patrol.data.intent.fire, true);

    // Settlement: standing and cash ledgers move, heat gate does not.
    const paid = law.payComposedObligation({ kind: 'restitution', causeId: owed.causeId });
    assert.equal(paid.accepted, true);
    assert.equal(paid.appliedCr, 140);
    assert.equal(rec.rep, -141, 'standing restored by exactly +25');
    assert.equal(rec.aggro, false);
    assert.equal(state.player.credits, 4860);
    assert.equal(state.player.heat, 0.27, 'settlement does not clear heat');
    assert.equal(isPlayerWanted(state), true, 'wanted eligibility is unchanged by payment');
    assert.equal(patrol.data.ai.activity.kind, ActivityKind.ATTACK_RUN,
      'payment alone does not clear the responder — clearance is the law\'s decision, not the cashier\'s');
    assert.equal(patrol.data.combat.targetId, player.id);
    assert.equal(patrol.data.intent.fire, true);
    assert.deepEqual({ ...patrol.pos }, beforePos);
    assert.deepEqual({ ...patrol.vel }, beforeVel);

    // The clearance idiom, invoked as the law invokes it on resolution:
    // return behaves per the existing rule pinned by this suite above.
    law._clearResponder(patrol, player.id, 'response');
    const ai = patrol.data.ai;
    assert.equal(ai.activity.kind, ActivityKind.RETURN_TO_ANCHOR);
    assert.ok(Math.hypot(ai.activity.anchor.x - center.x, ai.activity.anchor.z - center.z)
      >= station.radius + patrol.radius + 120 - 1e-8,
    'return destination must clear both hulls, the 30-WU approach volume, and steering arrival slack');
    assert.ok(ai.activity.anchor.x < center.x, 'return stays on the responder side of the station');
    assert.equal(ai.zoneId, 'jurisdiction:visiting_carrier');
    assert.equal(ai.activity.leashRadius, 1500);
    assert.deepEqual({ ...patrol.pos }, beforePos, 'law issues an activity, never teleports the ship');
    assert.deepEqual({ ...patrol.vel }, beforeVel, 'physics retains velocity ownership');
    assert.equal(patrol.data.combat.targetId, null);
    assert.equal(patrol.data.intent.fire, false);
  } finally {
    sim.dispose();
  }
});
