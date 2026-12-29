import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { createCombatKernel } from '../src/combat/kernel.js';
import { ensureCombatant } from '../src/combat/runtime.js';
import { createSimulation } from '../src/core/sim.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { readTumbleStatus } from '../src/combat/tumbleStatus.js';
import { HITSTUN_CHAIN_LAW } from '../src/combat/impulseKernel.js';
import { effectiveTetherPolicy } from '../src/combat/attachments.js';
import { serializeCombatState, restoreCombatState } from '../src/combat/persistence.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { TECH_NODES } from '../src/data/tech.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { lineSweepContact, masslineImpacts } from '../src/systems/masslineImpacts.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { buildSlotList, fittingsFromDefaultModules, fits, getDerivedStats } from '../src/systems/ships.js';
import { statSnippet } from '../src/ui/station/outfittingGuidance.js';

const DT = 1 / 60;
const STANDARD = ATTACHMENT_DEFS.find((def) => def.id === 'tether_standard');
const SWEEP = MODULES.find((def) => def.id === 'mod_monofilament_sweep_m');
const ELASTIC = MODULES.find((def) => def.id === 'mod_elastic_whip_m');
const DRIFTER = SHIPS.find((def) => def.id === 'ship_drifter');
const HITCH = SHIPS.find((def) => def.id === 'ship_kestrel');

test('Monofilament Sweep is reachable, exclusive, and leaves ordinary rope physics intact', () => {
  const fittings = fittingsFromDefaultModules(DRIFTER.id, [SWEEP.id]);
  const derived = getDerivedStats(DRIFTER.id, fittings, null);
  const production = effectiveTetherPolicy(STANDARD, { data: { derived } });
  const bare = effectiveTetherPolicy(STANDARD, { data: { derived: getDerivedStats('ship_drifter', [], null) } });
  const fireControl = TECH_NODES.find((node) => node.id === SWEEP.requiresTech);

  assert.ok(fittings.includes(SWEEP.id), 'the M utility head fits a production hull');
  assert.ok(fireControl.unlocks.modules.includes(SWEEP.id), 'Fire Control exposes the head to station stock');
  assert.equal(derived.masslineHeadId, 'monofilament_sweep');
  assert.equal(production.headId, 'monofilament_sweep');
  assert.deepEqual(production.spring, STANDARD.spring,
    'the head snapshots the standard spring without changing rope force');
  assert.equal(bare.headId, undefined, 'a bare ship has no specialist head');
  assert.equal(bare.spring, undefined, 'the standard spring stays unchanged without a head');
  assert.match(statSnippet(SWEEP), /hostile-cut sweep head/i);

  const forward = fittingsFromDefaultModules(DRIFTER.id, [ELASTIC.id, SWEEP.id]);
  const reversed = fittingsFromDefaultModules(DRIFTER.id, [SWEEP.id, ELASTIC.id]);
  assert.equal(getDerivedStats(DRIFTER.id, forward, null).masslineHeadId, 'monofilament_sweep');
  assert.equal(getDerivedStats(DRIFTER.id, reversed, null).masslineHeadId, 'monofilament_sweep',
    'defensive arbitration must not inherit fitting-slot order');
});

test('Hitch cannot fit the Monofilament Sweep M head', () => {
  assert.equal(HITCH.name, 'Hitch');
  const utility = buildSlotList(HITCH).find((slot) => slot.type === 'utility');
  assert.equal(utility.size, 'S');
  assert.equal(fits(utility, SWEEP), false, 'an S utility cannot take the M sweep');
  const fittings = fittingsFromDefaultModules(HITCH.id, [SWEEP.id]);
  assert.ok(!fittings.includes(SWEEP.id), 'the starter loadout must not receive the sweep');
  assert.equal(getDerivedStats(HITCH.id, fittings, null).masslineHeadId, null);
});

test('Filament publishes a taut standard Rope crossing to the hitstun law', () => {
  const h = createSweepHarness({ headId: 'standard' });
  const hits = [];
  h.bus.on('combat:hitstunImpulse', (payload) => hits.push(payload));
  h.system.update(DT, h.state);
  assert.equal(hits.length, 0);
  h.state.world = {alienEcology: {uniqueGrants: {mod_resonant_massline_m: 0}}};
  h.state.player.tether.phase = 'slack';
  h.system.update(DT, h.state);
  assert.equal(hits.length, 0);
  h.state.player.tether.phase = 'loaded';
  h.system.update(DT, h.state);
  assert.equal(hits.length, 1);
  const hit = hits[0];
  assert.equal(hit.source, 'filament');
  assert.equal(hit.victimId, h.victim.id);
  assert.equal(hit.attackerId, h.player.id);
  assert.equal(hit.deltaV, 60);
  assert.equal(hit.stunS, 0.8);
  assert.equal(hit.attackerMass, 80);
  assert.equal(hit.victimMass, 45);
  assert.equal(h.sweeps.length, 0);
});

test('the Filament stun takes the helm on the next step, even after a quiet stretch', t => {
  const sim = createSimulation({ systems: [] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  const bus = createImmediateBus();
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, mass: 80, radius: 6, pos: { x: 0, z: 0 }, vel: { x: 0, z: 60 }, data: {} });
  state.playerId = player.id;
  // A slow line: the wire stuns whatever crosses it, however gently.
  player.vel.z = 5;
  const rock = sim.spawn({ type: 'asteroid', team: 2, mass: 240, radius: 8, pos: { x: 100, z: 0 }, vel: { x: 0, z: 5 } });
  const victim = sim.spawn({ type: 'ship', team: 1, mass: 45, radius: 4, pos: { x: 50, z: 400 }, vel: { x: 0, z: 0 },
    data: { ai: { forcePlayerTarget: true } } });
  const kernel = createCombatKernel({ state, bus, helpers });
  const registry = { get: id => id === 'combat' ? { kernel } : null };
  const impacts = Object.create(masslineImpacts);
  impacts.init({ state, bus, registry });
  const tumble = Object.create(tumbleStates);
  tumble.init({ state, bus, helpers, registry });
  t.after(() => tumble.destroy());
  state.player.tether = { active: true, targetId: rock.id, attachmentId: 'att_sweep', phase: 'loaded' };
  state.combat.attachments.byId.att_sweep = { id: 'att_sweep', state: 'active', targetId: rock.id, tetherPolicy: {} };
  state.world.alienEcology = { uniqueGrants: { mod_resonant_massline_m: 0 } };
  // The combat system runs ahead of tumble states, and the rope's observer after both.
  const step = () => {
    state.tick += 1;
    state.simTime += DT;
    victim.data.intent = { fire: true, moveX: 1, moveZ: 0 };
    kernel.statuses.advance(victim, ensureCombatant(state, victim, kernel.catalog));
    tumble.update(DT, state);
    impacts.update(DT, state);
  };

  for (let i = 0; i < 5; i++) step();
  assert.equal(state.tumbleStatesRuntime.quietLatched, true, 'nobody is tumbling yet');
  victim.pos.z = 0;
  step();
  assert.ok(readTumbleStatus(state, victim), 'the line stunned it');
  step();
  assert.equal(victim.data.intent.fire, false, 'guns silent on the next step');
  assert.equal(victim.data.intent.moveX, 0, 'helm dead on the next step');
  assert.ok(!('pitch' in victim) || Number.isFinite(victim.pitch), 'a stun with no tumble pose leaves the hull angles alone');
  assert.equal(state.combat.tumble?.[String(victim.id)]?.mode, 'tumbling', 'the screen is still told it is stunned');
});

test('Filament stun obeys weight: a boss crossing loses far less helm than a light hull', t => {
  const w = createFilamentWorld([{ mass: 45 }, { mass: 4500, radius: 12 }]);
  t.after(() => w.dispose());
  for (let i = 0; i < 5; i++) w.step();
  for (const victim of w.victims) victim.pos.z = 0;
  w.step();
  const durationOf = (victim) => {
    const status = readTumbleStatus(w.state, victim);
    return status ? status.data.until - status.data.startedAt : 0;
  };
  const [light, boss] = w.victims;
  assert.ok(Math.abs(durationOf(light) - 0.8) < 1e-9, `a light hull loses the full 0.8 s (${durationOf(light)})`);
  assert.ok(Math.abs(durationOf(boss) - 0.4) < 1e-9, `a boss shakes it off in half the time (${durationOf(boss)})`);
});

test('Filament stun chains under the hitstun law instead of refreshing in full', t => {
  const w = createFilamentWorld([{ mass: 45 }]);
  t.after(() => w.dispose());
  for (let i = 0; i < 5; i++) w.step();
  const victim = w.victims[0];
  victim.pos.z = 0;
  w.step();
  const first = readTumbleStatus(w.state, victim);
  assert.ok(first, 'the first crossing stuns');
  assert.equal(first.data.chainCount, 0);
  const startedAt = first.data.startedAt;
  const firstUntil = first.data.until;
  const firstDuration = firstUntil - startedAt;

  // Half the stun runs out with no new crossing, then the hull crosses again.
  const jumpTicks = Math.max(1, Math.round(firstDuration * 30));
  w.state.tick += jumpTicks;
  w.state.simTime += jumpTicks * DT;
  w.step();
  w.promote();
  const second = readTumbleStatus(w.state, victim);
  assert.ok(second, 'the second crossing still lands');
  assert.equal(second.data.chainCount, 1,
    `firstDuration=${firstDuration} second=${JSON.stringify(second.data)}`);
  assert.equal(second.data.startedAt, startedAt);
  assert.ok(second.data.until > firstUntil, 'the second hit extends the helm loss');
  assert.ok(second.data.until < w.state.simTime + firstDuration,
    'the extension is chain-decayed, not a fresh full stun');
  assert.ok(second.data.until <= startedAt + HITSTUN_CHAIN_LAW.maxChainDurationS,
    'continuous helm loss stays under the chain cap');
});

test('a banked line misses underpasses and hits at the true height of the crossing', () => {
  const h = createSweepHarness();
  h.player.pos.y = 40;
  h.system.update(DT, h.state);
  assert.equal(h.sweeps.length, 0);
  h.victim.pos.y = 20;
  h.system.update(DT, h.state);
  assert.equal(h.sweeps.length, 1);
  assert.equal(h.sweeps[0].pos.y, 20);
});

test('vertical and horizontal sweep overlap must happen at the same time', () => {
  const { player, target, victim } = createSweepHarness({ ownerVel: { z: 0 }, targetVel: { z: 0 } });
  // Cross the line at mid-step in both axes, well clear at either endpoint.
  victim.vel.z = 1200;
  victim.vel.y = 1200;
  victim.pos.z = 10;
  victim.pos.y = 10;
  const contact = lineSweepContact(player, target, victim, DT, true);
  assert.ok(contact?.crossed);
  // Descent reaches the line's height only after the hull is well past it.
  victim.pos.y = 0;
  assert.equal(lineSweepContact(player, target, victim, DT, true), null);
});

test('a loaded Monofilament line cuts each crossed hostile once per latch without steering bodies', () => {
  const h = createSweepHarness();
  const before = bodyMotionSnapshot(h.state);
  h.system.update(DT, h.state);

  assert.equal(h.sweeps.length, 1, 'a loaded moving line crossing a hostile must emit one cut');
  const cut = h.sweeps[0];
  assert.equal(cut.headId, 'monofilament_sweep');
  assert.equal(cut.targetId, h.target.id);
  assert.equal(cut.victimId, h.victim.id);
  assert.equal(cut.transverseSpeed, 60);
  assert.equal(cut.reducedMass, 60);
  assert.equal(cut.momentum, 3600);
  assert.equal(cut.rating, 'solid');
  assert.deepEqual(bodyMotionSnapshot(h.state), before,
    'the observer must never write position, velocity, facing, thrust, or braking');
  assert.deepEqual(h.state.player.masslineImpacts.latestSweep, cut);

  h.state.tick += 1;
  h.state.simTime += DT;
  h.system.update(DT, h.state);
  assert.equal(h.sweeps.length, 1, 'sustained contact must not deal damage every tick');

  const nextTarget = {
    ...h.target,
    id: 4,
    pos: { ...h.target.pos },
    vel: { ...h.target.vel },
  };
  h.state.entities.set(nextTarget.id, nextTarget);
  h.state.player.tether.targetId = nextTarget.id;
  h.state.combat.attachments.byId.att_sweep.targetId = nextTarget.id;
  h.state.tick += 1;
  h.state.simTime += DT;
  h.system.update(DT, h.state);
  assert.equal(h.sweeps.length, 2, 'a genuinely new latch re-arms the same hostile');
  assert.equal(h.sweeps[1].targetId, nextTarget.id);
});

test('sweep admission is taut, transverse, hostile-only, and swept between fixed-step samples', () => {
  const denied = [
    createSweepHarness({ phase: 'slack' }),
    createSweepHarness({ headId: 'elastic_whip' }),
    createSweepHarness({ ownerVel: { x: 60, z: 0 }, targetVel: { x: 60, z: 0 } }),
    createSweepHarness({ victim: { team: 0 } }),
    createSweepHarness({ victim: { team: 2 } }),
    createSweepHarness({ victim: { type: 'station' } }),
  ];
  for (const h of denied) {
    h.system.update(DT, h.state);
    assert.equal(h.sweeps.length, 0, 'slack, wrong-head, along-line, friendly, neutral, and station cases stay safe');
  }

  const tunneled = createSweepHarness({
    ownerVel: { x: 0, z: 0 },
    targetVel: { x: 0, z: 0 },
    victim: { radius: 0.5, pos: { x: 50, z: 2.5 }, vel: { x: 0, z: 300 } },
  });
  tunneled.system.update(DT, tunneled.state);
  assert.equal(tunneled.sweeps.length, 1,
    'a fast hostile crossing from one side of the line to the other must not tunnel between ticks');
});

test('contact with either endpoint belongs to its hull, even outside the fractional margin', () => {
  for (const x of [11, 88]) {
    const h = createSweepHarness({ victim: { radius: 6, pos: { x } } });
    h.system.update(DT, h.state);
    assert.equal(h.sweeps.length, 0, 'a hull collision is not also a cut');
  }
  const clear = createSweepHarness({ victim: { radius: 6, pos: { x: 86.5, z: 6 } } });
  clear.system.update(DT, clear.state);
  assert.equal(clear.sweeps.length, 1, 'a glancing cut that clears the hull still counts');
});

test('a resolved whip strike keeps credit when separation leaves the victim inside the cutting span', () => {
  const h = createSweepHarness({ victim: { radius: 6, pos: { x: 84 } } });
  let strikes = 0;
  h.bus.on('tether:whipImpact', () => strikes++);
  h.bus.on('massline:sweepImpact', () => { h.victim.alive = false; });
  h.system._solved.push({ tick: h.state.tick, mass: h.target, victim: h.victim, closing: 55, speed: 60, slung: false });
  h.system.update(DT, h.state);
  assert.equal(strikes, 1);
  assert.equal(h.sweeps.length, 0);
});

test('an active Monofilament line queries a bounded corridor instead of scanning the world', () => {
  const h = createSweepHarness({
    ownerVel: { x: 0, z: 60 },
    targetVel: { x: 0, z: 0 },
  });
  const decoys = [];
  for (let i = 0; i < 4096; i++) {
    decoys.push({
      id: 1000 + i,
      type: 'asteroid',
      alive: true,
      collides: true,
      radius: 8,
      pos: { x: 5000 + i * 20, z: 5000 },
      vel: { x: 0, z: 0 },
    });
  }
  h.state.entityList.push(...decoys);
  for (const decoy of decoys) h.state.entities.set(decoy.id, decoy);
  assert.equal(h.state.entities.size, 4099, 'the regression world is intentionally dense');
  h.state.entityIndex = {
    __spacefaceEntityIndexV1: true,
    ready: true,
    shipLike: [h.player, h.victim],
  };

  const grid = buildStepSpatialQuery(h.state);
  Object.defineProperty(h.state.entities, 'values', {
    value() { throw new Error('Monofilament performed an all-entity scan'); },
  });

  h.system.update(DT, h.state);

  assert.equal(h.sweeps.length, 1, 'the same crossing still produces its cut');
  assert.equal(grid.counts.queries, 1, 'one spatial query owns candidate admission');
  assert.ok(grid.counts.candidates <= 3, 'the local query admitted no far decoys');
  assert.ok(grid.request.radius > 50 && grid.request.radius < 96,
    `the 100-wu line stays inside a local corridor query, got radius ${grid.request.radius}`);
});

test('a fast Massline payload queries local impact candidates instead of scanning the world', () => {
  const h = createSweepHarness({
    headId: 'elastic_whip',
    targetVel: { x: 0, z: 60 },
    victim: { pos: { x: 100, z: 0 } },
  });
  const decoys = [];
  for (let i = 0; i < 4096; i++) {
    decoys.push({
      id: 6000 + i,
      type: 'asteroid',
      alive: true,
      collides: true,
      radius: 8,
      pos: { x: 8000 + i * 20, z: 8000 },
      vel: { x: 0, z: 0 },
    });
  }
  h.state.entityList.push(...decoys);
  for (const decoy of decoys) h.state.entities.set(decoy.id, decoy);
  assert.equal(h.state.entities.size, 4099, 'the regression world is intentionally dense');
  h.state.entityIndex = {
    __spacefaceEntityIndexV1: true,
    ready: true,
    collidables: h.state.entityList,
    spatialDynamics: [h.player, h.target, h.victim],
    shipLike: [h.player, h.victim],
  };

  const grid = buildStepSpatialQuery(h.state);
  Object.defineProperty(h.state.entities, 'values', {
    value() { throw new Error('Massline impact detection performed an all-entity scan'); },
  });
  const impacts = [];
  h.bus.on('tether:whipImpact', (payload) => impacts.push(payload));

  h.system.update(DT, h.state);

  assert.equal(impacts.length, 1, 'the same physical contact still produces its whip impact');
  assert.equal(impacts[0].victimId, h.victim.id);
  assert.equal(grid.counts.queries, 1, 'one spatial query owns impact candidate admission');
  assert.ok(grid.counts.candidates <= 3, 'the local query admitted no far decoys');
  assert.ok(grid.request.radius > 40 && grid.request.radius < 48,
    `the moving payload stays inside a local impact query, got radius ${grid.request.radius}`);
});

test('Monofilament damage is hostile-only, momentum-bounded, player-attributed, and kernel-routed', () => {
  const h = createSweepHarness();
  const routed = [];
  const damage = Object.create(masslineImpactDamage);
  damage.init({
    state: h.state,
    bus: h.bus,
    registry: {
      get(name) {
        return name === 'combat'
          ? { kernel: { routeDamage(input) { routed.push(structuredClone(input)); return { ok: true }; } } }
          : null;
      },
    },
  });
  try {
    h.bus.emit('massline:sweepImpact', sweepPayload(h, { momentum: 16000 }));
    assert.equal(routed.length, 1);
    assert.equal(routed[0].attackerId, h.player.id);
    assert.equal(routed[0].targetId, h.victim.id);
    assert.equal(routed[0].packet.channels.kinetic, 10);
    assert.equal(routed[0].origin.kind, 'massline_monofilament_sweep');
    assert.deepEqual(routed[0].packet.flags, { ignoreFriendlyFire: true, allowAnyTarget: true });

    h.bus.emit('massline:sweepImpact', sweepPayload(h, { momentum: 1e9 }));
    assert.equal(routed.length, 1, 'duplicate receipts cannot damage the same pair twice in a tick');
    h.state.tick++;
    h.bus.emit('massline:sweepImpact', sweepPayload(h, { momentum: 1e9 }));
    assert.equal(routed.length, 2, 'a new contact on the next tick can damage the same hull');
    assert.equal(routed.at(-1).packet.channels.kinetic, 35, 'the cut has a hard damage ceiling');

    // Use an unclaimed tick so duplicate suppression cannot mask a failed safety guard.
    h.state.tick++;
    const routedBeforeSafety = routed.length;
    h.bus.emit('massline:sweepImpact', sweepPayload(h, {
      transverseSpeed: 40,
      momentum: 2400,
      rating: 'glance',
    }));
    h.victim.team = h.player.team;
    h.bus.emit('massline:sweepImpact', sweepPayload(h));
    h.victim.team = 1;
    h.bus.emit('massline:sweepImpact', sweepPayload(h, { victimId: h.player.id }));
    assert.equal(routed.length, routedBeforeSafety,
      'glancing, friendly and player payloads must never reach the damage writer');
  } finally {
    damage.destroy();
  }
});

test('Monofilament sweep reuses the accepted player-facing Massline impact feedback budget', () => {
  const h = createSweepHarness();
  const cues = [];
  h.bus.on('presentation:cue', (payload) => cues.push(payload));
  const presenter = Object.create(presentationOrchestrator);
  presenter.init({ state: h.state, bus: h.bus });
  try {
    h.bus.emit('massline:sweepImpact', sweepPayload(h));
    assert.equal(cues.length, 1);
    assert.equal(cues[0].id, 'tether.whip_impact');
    assert.equal(cues[0].sourceEvent, 'massline:sweepImpact');
    assert.equal(cues[0].targetId, h.victim.id);
    assert.ok(cues[0].tags.includes('monofilament') && cues[0].tags.includes('sweep'));
    assert.ok(cues[0].playerRelevance >= 0.88);
  } finally {
    for (const off of presenter._subscriptions || []) if (typeof off === 'function') off();
  }
});

test('an active Monofilament head snapshots through combat save and Continue', () => {
  const policy = effectiveTetherPolicy(STANDARD, {
    data: { derived: { masslineHeadId: 'monofilament_sweep' } },
  });
  const player = { id: 1, alive: true, flags: {} };
  const payload = { id: 2, alive: true, flags: { persistent: true } };
  const state = {
    playerId: player.id,
    entityList: [player, payload],
    entities: new Map([[player.id, player], [payload.id, payload]]),
    combat: {
      attachments: {
        nextId: 2,
        byId: {
          att_000001: {
            id: 'att_000001',
            defId: 'tether_standard',
            ownerId: player.id,
            targetId: payload.id,
            state: 'active',
            restLength: 80,
            tetherPolicy: policy,
          },
        },
      },
      entities: {},
      actions: { nextRequestSeq: 1, nextInstanceSeq: 1, requests: [], activeByActor: {}, cooldownReadyTickByActor: {} },
      statusNextPendingSeq: 1,
    },
  };

  const saved = serializeCombatState(state);
  assert.equal(saved.attachments.byId.att_000001.tetherPolicy.headId, 'monofilament_sweep');
  assert.deepEqual(saved.attachments.byId.att_000001.tetherPolicy.spring, STANDARD.spring);

  const restored = {};
  const summary = restoreCombatState(restored, saved, (ref) => {
    if (ref && ref.kind === 'player') return player.id;
    if (ref && ref.kind === 'persistent' && ref.saveId === String(payload.id)) return payload.id;
    return null;
  });
  assert.equal(summary.restoredAttachments, 1);
  assert.deepEqual(restored.combat.attachments.byId.att_000001.tetherPolicy, policy);
});

function createSweepHarness(options = {}) {
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    mass: 80,
    radius: 6,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 60, ...(options.ownerVel || {}) },
    rot: 0,
    data: {},
  };
  const target = {
    id: 2,
    type: 'asteroid',
    alive: true,
    team: 2,
    mass: 240,
    radius: 8,
    pos: { x: 100, z: 0 },
    vel: { x: 0, z: 60, ...(options.targetVel || {}) },
    rot: 0,
    data: {},
  };
  const victimOptions = options.victim || {};
  const victim = {
    id: 3,
    type: 'ship',
    alive: true,
    team: 1,
    mass: 45,
    radius: 4,
    pos: { x: 50, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: { ai: { forcePlayerTarget: true } },
    ...victimOptions,
    pos: { x: 50, z: 0, ...(victimOptions.pos || {}) },
    vel: { x: 0, z: 0, ...(victimOptions.vel || {}) },
    data: {
      ai: { forcePlayerTarget: true },
      ...(victimOptions.data || {}),
    },
  };
  const bus = createImmediateBus();
  const sweeps = [];
  bus.on('massline:sweepImpact', (payload) => sweeps.push(payload));
  const state = {
    mode: 'flight',
    tick: 120,
    simTime: 2,
    playerId: player.id,
    player: {
      tether: {
        active: true,
        targetId: target.id,
        attachmentId: 'att_sweep',
        phase: options.phase || 'loaded',
      },
    },
    entities: new Map([[player.id, player], [target.id, target], [victim.id, victim]]),
    entityList: [player, target, victim],
    combat: {
      attachments: {
        byId: {
          att_sweep: {
            id: 'att_sweep',
            state: 'active',
            targetId: target.id,
            tetherPolicy: { headId: options.headId || 'monofilament_sweep' },
          },
        },
      },
    },
  };
  const system = Object.create(masslineImpacts);
  system.init({ state, bus });
  return { state, bus, system, sweeps, player, target, victim };
}

function createFilamentWorld(victimSpecs) {
  const sim = createSimulation({ systems: [] });
  const { state, helpers } = sim;
  const bus = createImmediateBus();
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, mass: 80, radius: 6, pos: { x: 0, z: 0 }, vel: { x: 0, z: 60 }, data: {} });
  state.playerId = player.id;
  const rock = sim.spawn({ type: 'asteroid', team: 2, mass: 240, radius: 8, pos: { x: 100, z: 0 }, vel: { x: 0, z: 60 } });
  const victims = victimSpecs.map((spec) => sim.spawn({
    type: 'ship', team: 1, mass: spec.mass, radius: spec.radius || 4,
    pos: { x: 50, z: 400 }, vel: { x: 0, z: 0 }, data: { ai: { forcePlayerTarget: true } },
  }));
  const kernel = createCombatKernel({ state, bus, helpers });
  const registry = { get: id => id === 'combat' ? { kernel } : null };
  const impacts = Object.create(masslineImpacts);
  impacts.init({ state, bus, registry });
  const tumble = Object.create(tumbleStates);
  tumble.init({ state, bus, helpers, registry });
  state.player.tether = { active: true, targetId: rock.id, attachmentId: 'att_sweep', phase: 'loaded' };
  state.combat.attachments.byId.att_sweep = { id: 'att_sweep', state: 'active', targetId: rock.id, tetherPolicy: {} };
  state.world.alienEcology = { uniqueGrants: { mod_resonant_massline_m: 0 } };
  const step = () => {
    state.tick += 1;
    state.simTime += DT;
    for (const victim of victims) {
      victim.data.intent = { fire: true, moveX: 1, moveZ: 0 };
      kernel.statuses.advance(victim, ensureCombatant(state, victim, kernel.catalog));
    }
    tumble.update(DT, state);
    impacts.update(DT, state);
  };
  const promote = () => {
    for (const victim of victims) {
      kernel.statuses.advance(victim, ensureCombatant(state, victim, kernel.catalog));
    }
  };
  return {
    sim, state, bus, player, rock, victims, step, promote,
    dispose() {
      tumble.destroy();
      impacts.destroy();
      sim.dispose();
    },
  };
}

function createImmediateBus() {
  const listeners = new Map();
  return {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    emit(type, payload) {
      for (const fn of [...(listeners.get(type) || [])]) fn(payload);
    },
  };
}

function bodyMotionSnapshot(state) {
  return [...state.entities.values()].map((entity) => ({
    id: entity.id,
    pos: { ...entity.pos },
    vel: { ...entity.vel },
    rot: entity.rot,
  }));
}

function sweepPayload(harness, overrides = {}) {
  return {
    headId: 'monofilament_sweep',
    targetId: harness.target.id,
    victimId: harness.victim.id,
    transverseSpeed: 60,
    reducedMass: 60,
    momentum: 3600,
    pos: { x: 50, z: 0 },
    severity: 60 / 95,
    rating: 'solid',
    playerRelevance: 0.88,
    tick: harness.state.tick,
    time: harness.state.simTime,
    ...overrides,
  };
}
