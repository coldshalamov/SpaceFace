// node scripts/engine/wing-planner.mjs
// Fixed-pose planning experiment. No game loop, renderer, physics integration or shots.
// The two arms see the same hulls and inputs, but deliberately have different attack pressure.
// The initial 120-tick case has 1,073 → 479 pilot-ticks with an active firing intent.
// To restore pressure, let the encounter planner reserve overlapping future attack windows
// against a rolling budget of *authorized* intent ticks. Invite the next pilot early enough
// for its full warning, carry the reservation through the pass, and let invalid shots lapse.
// Each firing pilot still needs local sensing and normal fire authority.
// Recount the work at equal pressure before claiming an improvement in combat.
import { pathToFileURL } from 'node:url';
import { AICoreBrain, PACK_PHASE } from '../../src/ai/core/brain.js';
import { CombatDoctrineRuntime } from '../../src/ai/combatDoctrine.js';
import { cancelDoctrineRow } from '../../src/ai/core/worldView.js';
import { clearMap, writeInterest, chooseDirection } from '../../src/ai/core/steer.js';
import { writeCoreMotor } from '../../src/ai/core/motor.js';
import { RulesOfEngagement } from '../../src/ai/doctrine.js';
import { createSimulation } from '../../src/core/sim.js';
import { buildStepSpatialQuery } from '../../src/core/spatialQuery.js';
import { aiPorts } from '../../src/systems/aiPorts.js';
import { applyAIFiringIntent, clearEntityAIFiringIntent } from '../../src/systems/aiFireIntent.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';

const WINGS = 5, MEMBERS = 4, GAP = 12, START = 120, TICKS = 120;

// A supplied threat segment models a swept wreck or the player-to-load line. A live
// version needs a broad phase for these inputs and must respect each observer's visibility.
function nearSegment(e, segment) {
  const { x, z, dx, dz, radius } = segment;
  const u = e.pos.x - x, v = e.pos.z - z;
  const t = Math.max(0, Math.min(1, (u * dx + v * dz) / (dx * dx + dz * dz || 1)));
  return (u - t * dx) ** 2 + (v - t * dz) ** 2 <= (radius + e.radius) ** 2;
}

// Keep the existing cast, ship grid, incoming-body pass, hazard batches and command writer.
// Only scheduled pilots, outstanding warnings/strikes and emergencies pay for the full mind.
class WingPlanner extends AICoreBrain {
  admitFighters(state, ctx, ships, tick, cast) {
    super.admitFighters(state, ctx, ships, tick, cast);
    const time = tick - START;
    if (time % GAP === 0) {
      const pass = time / GAP;
      const wing = pass % WINGS, seat = Math.floor(pass / WINGS) % MEMBERS;
      ctx.slots[wing * MEMBERS + seat].until = tick + WINGS * GAP;
      ctx.count.starts.push(time);
      const target = state.entities.get(state.playerId);
      const x = target.pos.x + target.vel.x * 0.5, z = target.pos.z + target.vel.z * 0.5;
      for (const slot of ctx.slots) {
        // Each wing has distinct tangent lanes and a short approach queue behind its lead.
        const lead = Math.max(0, Math.floor((pass - slot.wing) / WINGS)) % MEMBERS;
        const rank = (slot.seat - lead + MEMBERS) % MEMBERS;
        const radius = 285 + rank * 30;
        slot.x = x + slot.cos * radius - slot.sin * slot.offset;
        slot.z = z + slot.sin * radius + slot.cos * slot.offset;
      }
    }
    let keep = 0;
    for (const r of this.doctrineRows) {
      const slot = ctx.byId.get(r.id), e = r.entity;
      const alarm = e.hull < slot.hull || e.shield < slot.shield ? 'hit'
        : r.incoming.length ? 'incoming'
        : ctx.segment && nearSegment(e, ctx.segment) ? ctx.segment.kind : null;
      slot.hull = e.hull;
      slot.shield = e.shield;
      if (alarm) {
        if (!slot.full) {
          slot.promotion = { time, alarm, id: r.id, sampled: false };
          ctx.count.promotions.push(slot.promotion);
        }
        slot.alertUntil = tick + GAP;
      }
      const full = tick < slot.until || tick < slot.alertUntil
        || r.phase === PACK_PHASE.WINDUP || r.phase === PACK_PHASE.STRIKE;
      if (full) {
        if (!slot.full || alarm) r.pendingThink = true;
        this.doctrineRows[keep++] = r;
      } else if (slot.full) {
        cancelDoctrineRow(r, ctx, state, tick);
        r.phase = PACK_PHASE.APPROACH;
      }
      slot.full = full;
    }
    this.doctrineRows.length = keep;
  }

  _think(state, ctx, r, tick, player, decide) {
    const slot = ctx.byId.get(r.id), e = r.entity;
    const helm = this.cast.resolveHelm(e, state, 'pack');
    if (slot.full || !helm.ok || !player) {
      if (slot.promotion?.time === tick - START) slot.promotion.sampled = !!r.frame && decide;
      return super._think(state, ctx, r, tick, player, decide, helm);
    }
    ctx.count.reserveSteers++;
    clearEntityAIFiringIntent(e, 'approach_slot');
    const { x, z } = e.pos, { x: vx, z: vz } = e.vel;
    const dx = slot.x - x, dz = slot.z - z, distance = Math.hypot(dx, dz);
    const speed = Math.min(100, distance * 1.6);
    clearMap(this.interest);
    clearMap(this.danger);
    writeInterest(this.interest, dx / (distance || 1), dz / (distance || 1), 1, 0.15, true);
    this._steerHazards(r, tick, x, z, vx, vz, e.radius, speed, Infinity, 100);
    this._avoidShips(r, x, z, vx, vz, e.radius, this.danger);
    const c = chooseDirection(this.interest, this.danger, this.choice);
    const pace = r.brakeForSurface ? 0 : speed * (1 - 0.55 * c.danger);
    writeCoreMotor(r, tick, e, e.rot, vx, vz, c.x * pace, c.z * pace,
      Math.atan2(player.pos.z - z, player.pos.x - x), false, 100);
    r.lastSteerTick = r.lastTick = tick;
  }
}

function fixture(sim, holdFire) {
  const slots = [];
  for (let w = 0; w < WINGS; w++) {
    const angle = 2 * Math.PI * w / WINGS;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    for (let seat = 0; seat < MEMBERS; seat++) {
      const offset = (seat - 1.5) * 65;
      const x = 245 * cos - offset * sin, z = 245 * sin + offset * cos;
      const spec = makeEnemySpawnSpec(seat % 2 ? 'corsair_raider' : 'reaver_pirate', 2, { x, z }, {
        motive: 'arena_contract', engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry',
        startedTick: 0, noFireResponseWindowS: 1,
      });
      spec.rot = Math.atan2(-z, -x);
      spec.data.runCohort = 'survival';
      Object.assign(spec.data.ai, { huntPlayer: true, forcePlayerTarget: true, hostileTeams: [0],
        wingId: 'wing-' + w, roe: holdFire ? RulesOfEngagement.HOLD_FIRE : 'weapons_free',
        activity: { kind: 'attack_run', startedTick: 0 } });
      const e = sim.spawn(spec);
      slots.push({ e, wing: w, seat, offset, cos, sin, full: false, until: 0, alertUntil: 0,
        hull: e.hull, shield: e.shield });
    }
  }
  return slots;
}

export function runWingCase({ shared = false, holdFire = false } = {}) {
  // Only entity creation and the production AI sensor port. Drive the actual pack entry
  // directly so the two arms get identical observations without advancing a world.
  const sim = createSimulation({ seed: 42, systems: [aiPorts] });
  try {
    const { state } = sim;
    Object.assign(state, { mode: 'flight', tick: START, simTime: 2,
      run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6 } });
    const player = sim.spawn({ type: 'ship', isPlayer: true, team: 0, mass: 38, radius: 12,
      hull: 100, hullMax: 100, pos: { x: 0, z: 0 } });
    state.playerId = player.id;
    const slots = fixture(sim, holdFire), ships = [player, ...slots.map(s => s.e)];
    const brain = shared ? new WingPlanner({ seed: 42 }) : new AICoreBrain({ seed: 42 });
    const doctrines = new CombatDoctrineRuntime({ seed: 42 });
    const count = { starts: [], promotions: [], sensorRows: 0, doctrineUpdates: 0, hazardRows: 0,
      controls: 0, reserveSteers: 0, fireChecks: 0, fireIntentTicks: 0, reserveFire: 0 };
    const publish = decision => { count.fireChecks++; applyAIFiringIntent(decision, state); };
    const ctx = { slots, byId: new Map(slots.map(s => [s.e.id, s])), count, bus: sim.bus,
      sensors: sim.helpers.aiSensors, publishDoctrine: publish, refreshFire: publish,
      doctrines: {
        update(...args) { count.doctrineUpdates++; return doctrines.update(...args); },
        forget(id) { doctrines.forget(id); },
      } };
    for (let time = 0; time < TICKS; time++) {
      state.tick = START + time;
      state.simTime = state.tick / 60;
      // Segment inputs exercise the challenger's admission policy only. These are
      // not physical collisions or a measurement of the current game's reaction time.
      const wreck = slots[19].e.pos, load = slots[15].e.pos;
      ctx.segment = time === 17 ? { kind: 'wreck', x: wreck.x - 40, z: wreck.z, dx: 80, dz: 0, radius: 8 }
        : time === 29 ? { kind: 'tether', x: 0, z: 0, dx: load.x, dz: load.z, radius: 4 } : null;
      if (time === 41) slots[11].e.hull--;
      buildStepSpatialQuery(state);
      brain.step(state, ctx, ships, state.tick);
      count.sensorRows += brain.lastStats.sensorRows;
      count.hazardRows += brain.lastStats.hazardQueries;
      for (const slot of slots) {
        const r = brain.records.get(slot.e.id);
        if (r?.req?.tick === state.tick) count.controls++;
        if (slot.e.data.intent?.fire) {
          count.fireIntentTicks++;
          if (shared && !slot.full) count.reserveFire++;
        }
      }
    }
    count.fullSteers = count.controls - count.reserveSteers;
    return count;
  } finally {
    sim.dispose();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify({ scope: '5 wings x 4 pilots, 120 fixed-pose ticks. Scripted alarms, no physics or FPS.',
    caveat: 'Fire-intent ticks count pilots asking to fire, not shots. Pressure is intentionally different.',
    current: runWingCase(), shared: runWingCase({ shared: true }) }, null, 2));
}
