// LAST_ARGUMENT_INTEGRATION_V1
import { withLastArgument, observeLastArgument, isLastArgumentFight } from './lastArgument.js';
// Production construction of the capital boss encounter system (packet 09: Three Capitals).
//
// `createCapitalBossEncounters` requires two explicitly injected ports and refuses to run without
// them. This module is the production wiring: the owner is declared once in src/sim/schedule.js
// and bound into the generated Node production-fidelity table (src/runtime/nodeSystemFactoryTable.js)
// and presentation registry (src/runtime/presentationRegistry.js), so every client drives the identical executable scores.
//
// Ownership rules preserved here:
//   - observe() reads the LIVE capability view (helpers.getCombatCapabilities) — never a cached
//     copy — and decides lifecycle activity with an explicit Boolean, including the 620/900 WU
//     engage/suspend hysteresis (capitalBossInRange) and the docked/unloaded/sector gates.
//   - spawnWing() runs inside the mission owner: the wing ledger lives in mission params, specs go
//     through makeEnemySpawnSpec, and every member is spawned (and stamped) through the missions
//     system's ONE owned-spawn boundary, so budget, placement safety and target registration
//     cannot be forgotten by a caller.
//   - No transform, hull, wallet, subsystem or AI-intent write happens here; the score writes its
//     own GameState orders and the tactical owner stays the sole AI-intent writer.
import {
  createCapitalBossEncounters,
  observeCapitalBody,
  capitalBossInRange,
} from './capitalBossEncounters.js';
import { spawnCapitalBossWing } from '../missions/capitalBossSpawn.js';
import { requireCapitalBossEncounter } from '../data/encounters/capital-boss.js';
import { makeEnemySpawnSpec } from './combat.js';
import { missions } from './missions.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { swarmLevel } from '../data/swarmMode.js';
import { WAVE_30_SYSTEM_EVENT } from '../data/survivalActs.js';
import { SURVIVAL_COHORT_TAG, levelForWave } from './waveMaterialization.js';
import { GAUNTLET_REGENT_FIGHT_ID, SURVIVAL_WAVE_OWNER_PREFIX } from './survivalWave.js';
import { swarmPilotHasActed, findSwarmLocalSeat } from './swarmSafety.js';
import { SWARM_MAW_OFFCUT, SWARM_MAW_OFFCUT_KEEP_KEY, SWARM_MAW_OFFCUT_TAG } from '../data/swarmMawOffcut.js';
import { initBossArmorPlates, accumulateBossPlateTear } from '../combat/bossArmorPlates.js';
import { KILN_FIGHT_LINES } from '../data/swarmJuice.js';
import { isSwarmIronMawFight } from '../combat/capitalBossGeometry.js';

/**
 * FB-024 — swarm champion fights carry the `swarm:` prefix on their fight id; the record
 * says so with mode 'swarm'. They bind the SAME injected ports, but there is no mission row: the run owns the ledger and the spawn, and
 * "active" means a live survival run with both roles still on the field.
 */
// A Swarm fight is record.mode === 'swarm'; the round is record.wave (never read off the id).
const waveOfFight = (record) => (record && record.wave > 0 ? record.wave : 1);

function survivalRunLive(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'survival' && run.phase === 'active');
}

function missionById(state, fightId) {
  const active = state && state.missions && state.missions.active;
  if (!Array.isArray(active) || fightId == null) return null;
  return active.find((m) => m && String(m.id) === String(fightId)) || null;
}

function previousPositionOf(state, entityId) {
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(entityId)
    : null;
  const prev = entity && entity.prevPos;
  return prev && Number.isFinite(prev.x) && Number.isFinite(prev.z)
    ? { x: prev.x, z: prev.z }
    : null;
}

/** Sector level for spawned actors, same formula the mission spawner uses. */
function sectorLevelForMission(state, mission) {
  const sector = mission && SECTOR_BY_ID.get(mission.destSectorId);
  const [lvLo, lvHi] = sector ? (sector.enemyLevel || [2, 4]) : [2, 4];
  return Math.round((lvLo + lvHi) / 2);
}

/**
 * S14 — a fallen swarm capital pays its mass forward: four to six big chunks spawned where the
 * hull died, every one an ordinary tetherable throw-mass that outlives the round. The run's
 * rng deals the count and the scatter; a record-stamped ledger keeps a restore or a second
 * start from minting a second field.
 * PRI-11c — each proposed piece is seated through the arena's clearance search before it
 * exists: the authored seat stands when it is clear, a blocked one walks to the nearest
 * clear spot inside the bounded band, and a slot with no clear seat at all is spent
 * unspawned rather than landing inside the pilot's immediate flight path. The round-five
 * champion's first piece is re-authored as the hand-sized offcut (src/data/swarmMawOffcut.js)
 * — an ordinary dynamic body the arena keeps through round six and then releases.
 */
const SWARM_BOSS_CHUNKS = Object.freeze({
  min: 4, max: 6,
  radius: [14, 18],
  mass: [90, 140],
  hull: 320,
  scatterMin: 18, scatterMax: 64,
});

function spawnSwarmBossChunks(context, record, boss) {
  const spawn = context && context.helpers && context.helpers.spawnEntity;
  const state = context && context.state;
  if (typeof spawn !== 'function' || !state || !boss || !boss.pos) return [];
  const rng = typeof state.rng === 'function' ? state.rng : null;
  const roll = (lo, hi) => lo + (rng ? rng() : 0.5) * (hi - lo);
  const count = Math.round(roll(SWARM_BOSS_CHUNKS.min, SWARM_BOSS_CHUNKS.max + 0.999));
  const bossName = (boss.data && ((boss.data.boss && boss.data.boss.name) || boss.data.scanLabel || boss.data.name)) || 'capital hulk';
  const name = String(bossName).replace(/\s+/g, ' ').toUpperCase();
  const label = `${name} CHUNK`;
  const vel = boss.vel && Number.isFinite(boss.vel.x) ? boss.vel : { x: 0, z: 0 };
  // W-2 2026-12-06: the Maw leaves its offcut on whatever round it is fielded, known by its record.
  const offcutRound = isSwarmIronMawFight(record);
  const ids = [];
  for (let i = 0; i < count; i++) {
    const angle = roll(0, Math.PI * 2);
    const dist = roll(SWARM_BOSS_CHUNKS.scatterMin, SWARM_BOSS_CHUNKS.scatterMax);
    const kick = roll(4, 14);
    const spec = {
      type: 'wreck',
      team: 2,
      pos: { x: boss.pos.x + Math.cos(angle) * dist, z: boss.pos.z + Math.sin(angle) * dist },
      vel: { x: vel.x + Math.cos(angle) * kick, z: vel.z + Math.sin(angle) * kick },
      radius: roll(SWARM_BOSS_CHUNKS.radius[0], SWARM_BOSS_CHUNKS.radius[1]),
      mass: roll(SWARM_BOSS_CHUNKS.mass[0], SWARM_BOSS_CHUNKS.mass[1]),
      hull: SWARM_BOSS_CHUNKS.hull,
      hullMax: SWARM_BOSS_CHUNKS.hull,
      collides: true,
      data: {
        tetherable: true,
        masslineTetherable: true,
        physicalRole: 'throw_mass',
        swarmBossChunk: true,
        scanLabel: label,
        capitalBossActorKey: `${record.fightId}/boss_chunk/${i}`,
        capitalBossEncounterId: record.encounterId,
      },
      flags: { persistent: true },
    };
    if (offcutRound && i === 0) {
      // The authored native mass is required: the wreck material would otherwise re-derive
      // a far heavier body from the small radius, and the offcut would stop being throwable.
      spec.radius = SWARM_MAW_OFFCUT.radius;
      spec.mass = SWARM_MAW_OFFCUT.mass;
      spec.physicsBody = { mass: SWARM_MAW_OFFCUT.mass, radius: SWARM_MAW_OFFCUT.radius, dynamic: true };
      spec.data.scanLabel = `${name} OFFCUT`;
      spec.data[SWARM_MAW_OFFCUT_TAG] = true;
      const fightWave = waveOfFight(record);
      if (Number.isInteger(fightWave)) {
        spec.data[SWARM_MAW_OFFCUT_KEEP_KEY] = fightWave + SWARM_MAW_OFFCUT.keepRoundsAfter;
      }
    }
    const seat = findSwarmLocalSeat(state, spec.pos, spec.radius,
      { velocity: spec.vel, clearance: 4 });
    if (!seat) continue;
    spec.pos.x = seat.x;
    spec.pos.z = seat.z;
    const entity = spawn(spec);
    if (entity && entity.id != null) ids.push(entity.id);
  }
  return ids;
}

/**
 * CX-113 — the Iron Maw's own death. The hull splits along the keel into two heavy halves that
 * are real terrain through round six; sixty scrap pieces fountain from the firebox and are
 * drawn in to the pilot. The aftermath owner (not a new system) places every body.
 */
function spawnMawDeath(context, record, boss) {
  const spawn = context && context.helpers && context.helpers.spawnEntity;
  const state = context && context.state;
  if (typeof spawn !== 'function' || !state || !boss || !boss.pos) return null;
  const death = requireCapitalBossEncounter(record.encounterId).swarmMouth?.death;
  if (!death) return null;
  const rot = Number(boss.rot) || 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const px = -sin;
  const pz = cos;
  const vel = boss.vel && Number.isFinite(boss.vel.x) ? boss.vel : { x: 0, z: 0 };
  const halves = [];
  for (const side of [-1, 1]) {
    const entity = spawn({
      type: 'wreck', team: 2,
      pos: { x: boss.pos.x + px * death.halfSeparation * side,
        z: boss.pos.z + pz * death.halfSeparation * side },
      vel: { x: vel.x + px * 12 * side, z: vel.z + pz * 12 * side },
      rot, angVel: 0.35 * side,
      radius: death.halfRadius, mass: death.halfMass,
      hull: death.halfHull, hullMax: death.halfHull, collides: true,
      physicsBody: { radius: death.halfRadius, mass: death.halfMass, dynamic: true },
      data: {
        kind: 'wreck', label: 'Iron Maw half', scanLabel: 'Iron Maw half',
        name: 'Iron Maw half', masslineTetherable: true, tetherable: true,
        physicalRole: 'throw_mass', swarmBossChunk: false, mawHalf: true,
        // The arena's keep-through-round-six tag is the one authored lifetime promise; a half
        // is the same kind of kept wreck as the offcut, just much heavier.
        [SWARM_MAW_OFFCUT_TAG]: true,
        capitalBossEncounterId: record.encounterId,
        identityKey: `maw_half:${record.fightId}/${side < 0 ? 'port' : 'starboard'}`,
      },
      flags: { persistent: true },
    });
    if (entity && entity.id != null) halves.push(entity.id);
  }
  // Fifty-nine along a golden-angle fan plus the first one dead ahead: a fountain, not a ring.
  const scrap = [];
  const mouthX = boss.pos.x + cos * 70;
  const mouthZ = boss.pos.z + sin * 70;
  const total = Math.max(0, death.scrapCount | 0);
  const [slow, fast] = death.scrapSpeed;
  for (let i = 0; i < total; i += 1) {
    const angle = rot + i * 2.399963229728653;
    const speed = slow + (i % 9) * ((fast - slow) / 8);
    const entity = spawn({
      type: 'pickup', team: 2,
      pos: { x: mouthX + Math.cos(angle) * (8 + (i % 5) * 3),
        z: mouthZ + Math.sin(angle) * (8 + (i % 5) * 3) },
      vel: { x: Math.cos(angle) * speed + vel.x, z: Math.sin(angle) * speed + vel.z },
      radius: 2, mass: 1, hull: 1, hullMax: 1,
      collides: false, physicsBody: false,
      ttl: death.scrapTtlSeconds,
      data: {
        kind: 'scrap', mawScrap: true, scrapFlight: true,
        tetherable: false, masslineTetherable: false,
        mawScrapPullAt: state.simTime + death.scrapPullDelaySeconds,
        capitalBossEncounterId: record.encounterId,
      },
    });
    if (entity && entity.id != null) scrap.push(entity.id);
  }
  return {
    halves, scrap, at: state.simTime,
    houseLightSeconds: death.houseLightSeconds,
    seamFireSeconds: death.seamFireSeconds,
    killFeedLine: death.killFeedLine,
  };
}

/**
 * S14 rites — wrapped around the production encounters object the same way withLastArgument
 * is: the system mutates, never forks. Three swarm-only beats ride the existing seams:
 *   - `capitalBoss:actChanged` → the act's own three-word callout through `swarm:announce`.
 *   - `entity:killed` on the champion → the death into ammunition chunks above.
 *   - the run's FIRST fallen champion → `run.swarmFirstBossDown`, the milestone the results
 *     plate turns into the IRON MAW DOWN variant, plus the push that mounts it.
 * All of it is gated on `swarm:` fight ids — contract bosses and Adventure never see it.
 */
function withSwarmBossRites(system) {
  const original = { init: system.init, destroy: system.destroy };
  const unsubs = [];
  let context = null;
  system.init = function (ctx) {
    original.init.call(system, ctx);
    context = ctx;
    const listen = (event, fn) => {
      const off = ctx.bus.on(event, fn);
      if (typeof off === 'function') unsubs.push(off);
      else if (typeof ctx.bus.off === 'function') unsubs.push(() => ctx.bus.off(event, fn));
    };

    listen('capitalBoss:actChanged', (change) => {
      if (!change || !Number.isInteger(change.index)) return;
      const state = context.state;
      const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
      if (!fights) return;
      // The change carries no fightId — correlate the live swarm record at that act.
      const record = Object.values(fights).find((r) => r && !r.terminal
        && r.mode === 'swarm' && r.actIndex === change.index);
      if (!record) return;
      const act = (requireCapitalBossEncounter(record.encounterId).score.acts || [])[change.index];
      if (!act || typeof act.callout !== 'string' || !act.callout) return;
      ctx.bus.emit('swarm:announce', { kind: 'bossact', text: act.callout, count: 1 });
    });

    listen('entity:killed', (p) => {
      if (!p || p.id == null) return;
      const state = context.state;
      const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
      if (!fights) return;
      for (const [fightId, record] of Object.entries(fights)) {
        if (record.mode !== 'swarm' || record.bossId !== p.id || record.swarmAmmoChunks) continue;
        const boss = state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(record.bossId) : null;
        // CX-113: the Iron Maw's own death — two halves that stay through round six, sixty scrap
        // pieces, the two-second house-light change and the kill-feed line from COPY.md.
        if (isSwarmIronMawFight(record) && !record.mawDeath) {
          record.mawDeath = spawnMawDeath(context, record, boss);
          if (record.mawDeath) {
            const death = record.mawDeath;
            context.bus.emit('capitalBoss:mawDeath', {
              fightId, bossId: record.bossId,
              halves: [...death.halves], scrap: [...death.scrap], scrapCount: death.scrap.length,
              houseLightSeconds: death.houseLightSeconds, seamFireSeconds: death.seamFireSeconds,
              killFeedLine: death.killFeedLine,
              pos: boss && boss.pos ? { x: boss.pos.x, z: boss.pos.z } : null,
              bossRot: Number(boss?.rot) || 0, bossRadius: Number(boss?.radius) || 0,
            });
            const line = KILN_FIGHT_LINES.death;
            const say = context.helpers && context.helpers.voice && context.helpers.voice.say;
            if (line) {
              if (say) say.call(context.helpers.voice, { channel: 'chatter', text: line, kind: 'info', ttl: 4, id: `capital-kiln:${fightId}:death` });
              else context.bus.emit('toast', { text: line, kind: 'info', ttl: 4, channel: 'capitalBoss' });
            }
          }
        }
        record.swarmAmmoChunks = spawnSwarmBossChunks(context, record, boss);
        // The run's first fallen champion is stamped on the run's record — the name and the
        // round, nothing more. It no longer stops the run with a plate: a boss round flows
        // straight on through the level-up breath (the Bench is the only menu in a run,
        // design/overhaul/04_SWARM.md section 2); BOSS DOWN is the in-flight beat (swarmJuice).
        const run = state.run;
        const telemetry = run && (run.telemetry || (run.telemetry = {}));
        if (run && run.kind === 'survival' && run.ruleset === 'swarm' && telemetry.firstBossDown == null) {
          const encounter = requireCapitalBossEncounter(record.encounterId);
          telemetry.firstBossDown = {
            name: (encounter.score && encounter.score.name) || 'BOSS',
            wave: run.wave,
          };
        }
      }
    });
  };
  system.destroy = function () {
    for (const off of unsubs.splice(0)) off();
    if (typeof original.destroy === 'function') original.destroy.call(system);
    context = null;
  };
  return system;
}

/**
 * build_map row 448 — rope-detachable boss armor plates ride the same wrapper pattern as the
 * swarm rites: the system mutates, never forks. Each fixed step lazily initializes plates on
 * every live capital boss, accumulates tear while the player holds a Massline on it, and when
 * a plate tears free spawns the physical throwable plate through the one spawn seam, stamps
 * the tear ledger, and speaks: boss:plateDetached, an audio/vfx cue pair, and a plain toast.
 * Whip impacts and player releases on the boss feed the tear as one-shot bursts. Adventure
 * contract bosses and swarm champions share the machinery; non-bosses never see it.
 */
function withBossArmorPlates(system) {
  const original = { init: system.init, update: system.update, destroy: system.destroy };
  const unsubs = [];
  let context = null;

  function detach(contextRef, boss, outcome) {
    const state = contextRef.state;
    const bus = contextRef.bus;
    const spawn = contextRef.helpers && contextRef.helpers.spawnEntity;
    const plate = outcome.plate;
    let detachedEntityId = null;
    if (typeof spawn === 'function') {
      const entity = spawn(outcome.spawnSpec);
      if (entity && entity.id != null) {
        detachedEntityId = entity.id;
        plate.detachedEntityId = entity.id;
      }
    }
    if (bus && typeof bus.emit === 'function') {
      bus.emit('boss:plateDetached', {
        bossId: boss.id,
        plateId: plate.id,
        detachedEntityId,
        exposedArcCenterDeg: plate.arcCenterDeg,
        exposedArcHalfDeg: plate.arcHalfDeg,
      });
      bus.emit('audio:sfx', { id: 'boss_plate_tear', pos: boss.pos && { x: boss.pos.x, z: boss.pos.z } });
      bus.emit('vfx:burst', { kind: 'armor_plate_tear', pos: outcome.spawnSpec.pos });
      bus.emit('toast', { text: 'Armor plate ripped off — weak spot exposed!', kind: 'good', ttl: 2.6 });
    }
  }

  function tickBosses(state, dt) {
    const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
    if (!fights || !state.entities || typeof state.entities.get !== 'function') return;
    for (const record of Object.values(fights)) {
      if (!record || record.terminal || record.bossId == null) continue;
      const boss = state.entities.get(record.bossId);
      if (!boss || boss.alive === false || !boss.pos) continue;
      if (!boss.data) boss.data = {};
      if (!Array.isArray(boss.data.armorPlates)) {
        initBossArmorPlates(boss, boss.data.prowSurface ? boss.data : null);
        if (!Array.isArray(boss.data.armorPlates)) continue;
      }
      const player = state.player || null;
      const reelInSpeed = player && player.reelIn === true ? 24 : 0;
      const outcome = accumulateBossPlateTear(state, boss, dt, {
        headId: player && player.lineHeadId,
        reelInSpeed,
      });
      if (outcome && outcome.detached) detach(context, boss, outcome);
    }
  }

  function burstOn(payload, amount) {
    if (!payload || payload.targetId == null || !context) return;
    const state = context.state;
    const boss = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.targetId) : null;
    if (!boss || !boss.data || !Array.isArray(boss.data.armorPlates)) return;
    const outcome = accumulateBossPlateTear(state, boss, 1 / 60, {
      headId: state.player && state.player.lineHeadId,
      burst: amount,
    });
    if (outcome && outcome.detached) detach(context, boss, outcome);
  }

  system.init = function (ctx) {
    original.init.call(system, ctx);
    context = ctx;
    const listen = (event, fn) => {
      const off = ctx.bus.on(event, fn);
      if (typeof off === 'function') unsubs.push(off);
      else if (ctx.bus && typeof ctx.bus.off === 'function') unsubs.push(() => ctx.bus.off(event, fn));
    };
    listen('tether:releaseRated', (p) => burstOn(p, 30));
    listen('tether:whipImpact', (p) => burstOn(p, p && p.rating === 'crushing' ? 46 : 22));
  };
  if (typeof original.update === 'function') {
    system.update = function (dt, state) {
      original.update.call(system, dt, state);
      if (context && state) tickBosses(state, Number.isFinite(dt) && dt > 0 ? dt : 1 / 60);
    };
  }
  system.destroy = function () {
    for (const off of unsubs.splice(0)) off();
    if (typeof original.destroy === 'function') original.destroy.call(system);
    context = null;
  };
  return system;
}

/** Production port construction, shared by the registry singleton and per-runtime instances. */
export function createProductionCapitalBossEncounters() {
  return withBossArmorPlates(withSwarmBossRites(withLastArgument(createCapitalBossEncounters({
    observe(record, state, helpers) {
      if (isLastArgumentFight(record)) return observeLastArgument(record, state, helpers);
      const swarmFight = record.mode === 'swarm';
      const gauntletFight = record.fightId === GAUNTLET_REGENT_FIGHT_ID;
      const runFight = swarmFight || gauntletFight;
      const mission = runFight ? null : missionById(state, record.fightId);
      const bossEntity = state.entities.get(record.bossId);
      const targetEntity = state.entities.get(state.playerId);
      const boss = observeCapitalBody(
        bossEntity,
        bossEntity && helpers && typeof helpers.getCombatCapabilities === 'function'
          ? helpers.getCombatCapabilities(bossEntity.id)
          : null,
        bossEntity ? previousPositionOf(state, bossEntity.id) : null,
      );
      const target = observeCapitalBody(
        targetEntity,
        null,
        targetEntity ? previousPositionOf(state, targetEntity.id) : null,
      );
      // Explicit lifecycle activity: the fight suspends while the mission is settled, the player
      // is docked, the boss's sector is unloaded, the pause freeze skips fixed ticks entirely, or
      // the pair leaves the 620/900 WU hysteresis band. Absence of an entity record is NOT a kill.
      // A Crucible score is run-owned and has no campaign mission or sector to check.
      const missionLive = runFight
        ? survivalRunLive(state) && (!gauntletFight
          || (state.run.ruleset === 'scored' && state.run.wave === WAVE_30_SYSTEM_EVENT.wave))
        : !!(mission && mission.status === 'active');
      const sectorLive = runFight
        ? true
        : !!(state.world
          && state.world.currentSectorId
          && state.world.currentSectorId === mission?.destSectorId);
      const notDocked = !(state.ui && (state.ui.docked === true || state.ui.dockedStationId != null));
      const inRange = capitalBossInRange(record, boss, target);
      const characterAdmitted = !swarmFight || !bossEntity?.data?.ironKraken || swarmPilotHasActed(state);
      return {
        boss,
        target,
        active: Boolean(missionLive && sectorLive && notDocked && boss && target && inRange && characterAdmitted),
        targets: target ? [target] : [],
      };
    },

    spawnWing(command, record, ctx, onReserved) {
      const state = ctx.state;
      const boss = state.entities.get(record.bossId);
      if (!boss) throw new Error('Wing request reached an unresolved boss');
      const swarmFight = record.mode === 'swarm';
      if (swarmFight || record.fightId === GAUNTLET_REGENT_FIGHT_ID) {
        // The survival run is the owner: its wave's budget slot pays for the wing, its ledger
        // survives the tick, and each member is restamped as a run cohort exactly like a wave
        // materialization — arena contract, player hunt, morale/surrender immune.
        const wave = waveOfFight(record);
        const ownerId = `${SURVIVAL_WAVE_OWNER_PREFIX}${wave}`;
        // The ledger's owner for a swarm fight is the capital system's own state root — the
        // run record itself rejects unknown keys (`validateRunState` whitelists), while this
        // store is already serialized as the fight ledger's home. `restore` drops it, which is
        // safe: a restored fight carries bound wing ids and the score never re-requests a wing.
        const store = state.capitalBossEncounters && typeof state.capitalBossEncounters === 'object'
          ? state.capitalBossEncounters : null;
        if (!store) throw new Error('Wing request reached no capital encounter store');
        const ledgers = (store.swarmWingLedgers ??= {});
        const ledger = (ledgers[record.fightId] ??= {});
        const budget = ctx.helpers && ctx.helpers.spawnBudget;
        const spawn = ctx.helpers && ctx.helpers.spawnEntity;
        if (typeof spawn !== 'function') throw new Error('No spawn port for a Crucible wing');
        const memberCount = command && command.wing && Array.isArray(command.wing.members)
          ? command.wing.members.length : 0;
        const granted = budget && typeof budget.request === 'function'
          ? Math.max(0, budget.request(memberCount, ownerId) | 0)
          : memberCount;
        if (swarmFight && granted < memberCount) {
          if (granted) budget.releaseSome?.(ownerId, granted);
          return [];
        }
        onReserved?.(granted);
        let issued = 0;
        const ids = spawnCapitalBossWing({
          command,
          record,
          boss,
          level: swarmFight ? swarmLevel(wave) : levelForWave(wave),
          ledger,
          makeEnemySpawnSpec,
          spawnEntity: (spec) => {
            if (issued >= granted) return null;
            issued += 1;
            // Same cohort stamp the wave's own bodies carry — lawful hulls become arena
            // combatants, and every member hunts the pilot until the round resolves.
            const data = (spec.data = spec.data || {});
            data.ai = data.ai || {};
            data.ai.spawnContext = 'encounter';
            data.ai.forcePlayerTarget = true;
            data.ai.huntPlayer = true;
            data.ai.moraleImmune = true;
            data.ai.surrenderImmune = true;
            if (data.ai.lawful === true) {
              data.ai.lawful = false;
              data.ai.roe = 'weapons_free';
              data.ai.motive = 'arena_contract';
              data.ai.engagementTrigger = 'authorized_hostile_spawn';
            }
            data.runCohort = SURVIVAL_COHORT_TAG;
            data.runWave = wave;
            const entity = spawn(spec);
            const id = entity && entity.id;
            if (id != null && budget && typeof budget.bindEntity === 'function') {
              budget.bindEntity(id, ownerId);
            }
            return entity;
          },
        });
        const unused = granted - ids.filter(id => id != null).length;
        if (unused > 0) budget?.releaseSome?.(ownerId, unused);
        // Wing members are real hostiles on the field — they must join the wave's cohort
        // accounting or a living screen would linger, uncounted, into the draft window.
        if (Array.isArray(ids) && ctx.bus && typeof ctx.bus.emit === 'function') {
          const landed = ids.filter((id) => id != null);
          if (landed.length > 0) {
            ctx.bus.emit('survivalWave:cohortJoined', { wave, ids: landed });
          }
        }
        return ids;
      }
      const mission = missionById(state, record.fightId);
      if (!mission) throw new Error('Wing request reached an unresolved mission/boss');
      mission.params ??= {};
      // The wing ledger is mission-owned durable state, serialized with mission params. The score
      // requests each wing at most once; the ledger (not the score) is what survives a reload.
      const ledger = (mission.params.capitalWingLedger ??= {});
      // Resolve the REGISTERED missions owner (the same instance that owns budget/placement/stamp)
      // rather than assuming the import-time singleton — sim forks and the registry both qualify.
      const owner = (ctx.registry && typeof ctx.registry.get === 'function'
        && ctx.registry.get('missions')) || missions;
      return spawnCapitalBossWing({
        command,
        record,
        boss,
        level: sectorLevelForMission(state, mission),
        ledger,
        makeEnemySpawnSpec,
        spawnEntity: (spec) => owner.spawnOwnedCapitalBossActor(mission, spec),
      });
    },
  }))));
}

/** The production singleton registered by the browser registry and the Node factory table. */
export const capitalBossEncounters = createProductionCapitalBossEncounters();

export default capitalBossEncounters;
