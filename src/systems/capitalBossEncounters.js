import { entityIndexFresh, queryTypes } from '../core/entityQuery.js';
import { CAPITAL_BOSS_ENCOUNTER_ID, CAPITAL_BOSS_FOREMAN_ENCOUNTER_ID, requireCapitalBossEncounter } from '../data/encounters/capital-boss.js';
import { weaponBurst } from '../data/swarmBossTricks.js';
import { IRON_MAW } from '../data/encounters/capital-boss/iron-maw.js';
import { LAST_ARGUMENT } from '../data/lastArgument.js';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { balanceFracture, inheritFractureCredit, reserveFracture } from './hullFracture.js';
import { carryFractureSocket } from './attachmentWorlds.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse, shouldSyncPhysicsBodyEntity, syncDerivedPhysicsMass } from '../core/physicsAuthority.js';
import { entityLocalPointToWorld } from '../combat/geometry.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { capitalPlatePull, capitalPlateUnderLine } from '../combat/capitalPlates.js';
import { hasSwarmIronMawMouth, ironMawArmorOpen, ironMawPart, ironMawRecoveryInstruction, isSwarmIronMawFight, liveSwarmIronMaw, pointSegmentDistanceSquared, readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { spawnSwarmCapitalBallast } from '../missions/capitalBossSpawn.js';
import { createCapitalBossFight,restoreCapitalBossFight,rebindCapitalBossFight,
  requestCapitalBossWing,bindCapitalBossWing,stepCapitalBossFight,validFightId,jamMawBroadside } from '../combat/capitalBossScore.js';
import { capitalOrderKey } from '../ai/capitalBossOrders.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { stepCapitalBossField, onCapitalBossKnock, startCapitalBossField, enterCapitalBossAct } from '../combat/capitalBossFields.js';
import { isPlayerOwnedActor, readPlayerAssistChain } from '../combat/impulseKernel.js';
import { SUBSYSTEM_BY_ID } from '../data/combatDefs.js';
import { bossOf, fightModeOf, fightWaveOf, stampBoss } from './capitalBossRecord.js';
import { swarmGateFor, swarmLevel, SWARM_BREATH_TICKS, SWARM_RULESET } from '../data/swarmMode.js';
import { SWARM_SPAWN_RETRY_TICKS } from './swarmSafety.js';
import { materializeWaveBatch, SURVIVAL_SPAWN_DISTANCE } from './waveMaterialization.js';
import { waveOwnerId } from './survivalWave.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { foundryCapitalSolidContact } from './foundryGate.js';
import { KILN_BOSS_EVENT_LINES } from '../data/barks.js';
import { jsonClone } from '../core/jsonTree.js';

// Same thrown-mass part tear missions.js applies to a contract capital. The router there is not
// exported and writes mission params, so a swarm champion — no mission row — emits the same
// combat:routeDamage packet from here. Mission fight ids are ignored, so that path stays the
// missions owner's and is not hit twice.
const THROWN_MASS_SUBSYSTEM_DAMAGE = 40;
const MAW_SOLID_CONTACT_SPEED = 55;
const MAW_SWEEP_ORIGIN = Object.freeze({ x: 0, z: 0 });
const MAW_SUPPLY_WAIT_TICKS = SWARM_BREATH_TICKS + SWARM_SPAWN_RETRY_TICKS + 1;
const MAW_FOOD_PACKAGE_INDEX = 65;
const MAW_FOOD_SKIP_TYPES = new Set(['projectile', 'fx', 'beacon', 'station', 'wall', 'obstacle']);
const MAW_FOOD_TYPES = Object.freeze(['ship', 'drone']);
const THROWN_MASS_ROLE_FALLBACK = Object.freeze([
  'subsystem_drive', 'subsystem_weapon', 'subsystem_tether_spool',
]);

function thrownMassSubsystemOrder(capital, encounterId) {
  const stamped = capital && capital.data && capital.data.capitalSubsystemRoles;
  let roles = stamped;
  if (!roles) {
    try { roles = requireCapitalBossEncounter(encounterId).subsystemRoles; }
    catch (_) { roles = null; }
  }
  roles = roles || {};
  return [
    roles.thrusters || THROWN_MASS_ROLE_FALLBACK[0],
    roles.turrets || THROWN_MASS_ROLE_FALLBACK[1],
    roles.bays || THROWN_MASS_ROLE_FALLBACK[2],
  ];
}

function capitalSubsystemWorldPos(entity, subsystemId) {
  const def = SUBSYSTEM_BY_ID.get(subsystemId);
  const center = def && def.volume && Array.isArray(def.volume.center) ? def.volume.center : [0, 0];
  const radius = Math.max(1, Number(entity && entity.radius) || 20);
  const lx = (Number(center[0]) || 0) * radius;
  const lz = (Number(center[1]) || 0) * radius;
  const rot = Number(entity && entity.rot) || 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return {
    x: (entity && entity.pos && entity.pos.x || 0) + lx * cos - lz * sin,
    z: (entity && entity.pos && entity.pos.z || 0) + lx * sin + lz * cos,
  };
}

function swarmChampionMassHit(kind, payload, bossId) {
  if (bossId == null || !payload) return false;
  if (kind === 'whip') {
    if (payload.victimId == null || payload.victimId !== bossId) return false;
    const rating = payload.rating;
    if (rating && rating !== 'solid' && rating !== 'crushing') return false;
    return true;
  }
  if (payload.payloadId == null) return false;
  return payload.aimTargetId === bossId || payload.payloadId === bossId;
}

const sort=(a,b)=>a<b?-1:a>b?1:0;
const CAPABILITIES={drive:'drive',weapon:'weapon',sensor:'sensor',tether:'tether_spool',power:'power'};
/** Converts the VERIFIED kernel.capabilities()/helpers.getCombatCapabilities result. */
export function observeCapitalBody(entity,capabilityView=null,previousPos=null) {
  if(!entity) return null;
  const capabilities=capabilityView?.capabilities||{};
  return {id:entity.id,alive:entity.alive!==false,hull:entity.hull,hullMax:entity.hullMax,
    pos:combatEventPosition(entity.pos),previousPos:previousPos?combatEventPosition(previousPos,entity.pos.y):null,
    radius:entity.radius||0,rot:entity.rot||0,laneWidth:Number(entity.data?.capitalLaneWidth)||0,
    // Temporary statuses may block an action family without destroying its subsystem.
    blockedActionTags:[...(capabilityView?.blockedActionTags||[])],
    disabled:Object.entries(CAPABILITIES).filter(([k])=>capabilities[k]===false).map(([,v])=>`subsystem_${v}`)};
}
/**
 * Simulation system. Required ports are owned by existing mission/world/lifecycle systems:
 *   observe(record,state,helpers) -> {boss,target,active,targets?}; positions are XZ with optional height.
 *   spawnWing(command,record,ctx) -> IDs, synchronously (max two, no retry/reward side effects).
 * No transform, hull, wallet, subsystem, or AI data write occurs here.
 */
export function createCapitalBossEncounters({observe,spawnWing}={}, system={}) {
  if(typeof observe!=='function'||typeof spawnWing!=='function')
    throw new TypeError('Capital bosses require explicit observation and mission-owned wing spawning');
  let ctx=null;const unsubs=[];
  // The frozen worker consumes raw counter ticks without advancing simulation time or
  // invoking combat. These process-local observations distinguish those holes from a
  // genuinely missed active score step; they never survive restore or a new fight life.
  const scoreClocks=new WeakMap();
  // The score owns the character's role binding on every route, including a future mission
  // spawn and save rematerialization. The marker carries no second animation/attack clock.
  const bindCharacter=(record,attached=true)=>{
    const body=ctx?.state.entities?.get(record.bossId),p=ironKrakenProfileFor(body);
    if(p?.scoreId!==record.encounterId||!body?.data?.ironKraken) return;
    if(attached) body.data.ironKraken.fightId=record.fightId;
    else if(body.data.ironKraken.fightId===record.fightId) body.data.ironKraken.fightId=null;
  };
  // Per swarm fight, not mission params. Detach drops it; a mission fight never reads it.
  const thrownMassHits=new Map();
  const routeSwarmThrownMass=(record,capital)=>{
    const order=thrownMassSubsystemOrder(capital,record.encounterId);
    const hits=thrownMassHits.get(record.fightId)||0;
    const subsystemId=order[hits%order.length];
    thrownMassHits.set(record.fightId,hits+1);
    const packet=scalarHitToDamagePacket({
      damage:THROWN_MASS_SUBSYSTEM_DAMAGE,
      damageType:'kinetic',
      pos:capitalSubsystemWorldPos(capital,subsystemId),
      subsystemShare:1,
      source:{kind:'thrown_mass',subsystemId},
    });
    packet.hit={...(packet.hit||{}),subsystemId,pos:packet.hit&&packet.hit.pos};
    packet.flags={ignoreFriendlyFire:true,allowAnyTarget:true};
    const request={
      attackerId:ctx.state.playerId,
      targetId:capital.id,
      packet,
      origin:{kind:'thrown_mass',id:capital.id,subsystemId},
    };
    // Same seam missions.js emits. The kernel's combat:routeDamage listener is the writer.
    ctx.bus.emit('combat:routeDamage',request);
  };
  const mawLineAttempts = new WeakMap();
  const mawMouth = {};
  const mawPreviousCrossing = {};
  const mawCurrentCrossing = {};
  const mawCandidates = [];
  const mawThrowableScratch = [];
  const mawThrowableTypeScratch = [];
  const mawFoodScratch = [];
  const physicsDynamicRows = (state) => entityIndexFresh(state)
    && Array.isArray(state.entityIndex.physicsDynamics)
    ? state.entityIndex.physicsDynamics
    : state.entities.values();
  const mawSpec = IRON_MAW.swarmMouth;
  const mawLineAttempt = (body, record, attachmentId) => {
    let attempt = mawLineAttempts.get(body);
    if (!attempt || attempt.record !== record || attempt.attachmentId !== attachmentId) {
      attempt = { record, attachmentId, releaseTime: null, spent: false };
      mawLineAttempts.set(body, attempt);
    }
    return attempt;
  };
  const rememberMawRelease = (cut) => {
    const { state } = ctx;
    if (cut?.reason !== 'tether_cut' || cut.actorId !== state.playerId || cut.ownerId !== state.playerId) return;
    const record = liveSwarmIronMaw(state);
    if (!record) return;
    const body = state.entities.get(cut.targetId);
    const attachment = state.combat?.attachments?.byId?.[cut.attachmentId];
    if (!body?.alive || attachment?.state !== 'broken' || attachment.brokenTick !== state.tick
        || attachment.ownerId !== state.playerId || attachment.targetId !== body.id
        || attachment.targetGeneration !== body.occupantGeneration) return;
    mawLineAttempt(body, record, attachment.id).releaseTime = state.simTime;
  };
  // Kiln speaks at most three lines across the fight; the ledger rides the fight record so a
  // save/restore cannot repeat one.
  const sayMawLine = (record, moment) => {
    if (!record) return false;
    const said = record.mawLines ??= {};
    if (said[moment] === true) return false;
    said[moment] = true;
    const text = KILN_BOSS_EVENT_LINES.iron_maw[moment];
    if (!text) return false;
    const say = ctx.helpers.voice?.say;
    if (say) say.call(ctx.helpers.voice, { channel: 'chatter', text, kind: 'info', ttl: 4, id: `capital-kiln:${record.fightId}:${moment}` });
    else ctx.bus.emit('toast', { text, kind: 'info', ttl: 4, channel: 'capitalBoss' });
    return true;
  };
  const isMawWreckage = (body, record) => {
    const data = body?.data;
    if (!data) return false;
    if (data.mawHalf === true) return true;
    if (data.capitalPlate?.fightId === record.fightId) return true;
    return typeof data.capitalBossActorKey === 'string'
      && data.capitalBossActorKey.startsWith(`${record.fightId}/`);
  };
  const triggerMawStun = (record, cause, point = null) => {
    const until = record.clock + mawSpec.keelbreakerStunTicks;
    if (Number.isFinite(record.mawStunUntil) && record.mawStunUntil >= until) return false;
    record.mawStunUntil = until;
    if (record.cast && record.cast.beatId === 'keelbreaker') {
      ctx.bus.emit('capitalBoss:telegraphEnd', {
        fightId: record.fightId, castId: record.cast.id, reason: 'stunned',
      });
      record.cast = null;
    }
    const boss = ctx.state.entities.get(record.bossId);
    record.phase = 'recovery';
    record.recovery = {
      beatId: 'keelbreaker', startedAt: record.clock,
      durationTicks: mawSpec.keelbreakerStunTicks,
      heading: Number(boss?.rot) || 0, cancelled: true, stunned: true,
    };
    record.nextAt = Math.max(record.nextAt, until);
    ctx.bus.emit('capitalBoss:keelbreakerStun', {
      fightId: record.fightId, bossId: record.bossId, cause, until,
      pos: point ? { x: point.x, z: point.z } : null,
    });
    return true;
  };
  const onSwarmMass=(kind,payload)=>{
    if(!ctx||!payload) return;
    const fights=ctx.state&&ctx.state.capitalBossEncounters&&ctx.state.capitalBossEncounters.fights;
    const entities=ctx.state&&ctx.state.entities;
    if(!fights||!entities||typeof entities.get!=='function') return;
    for(const id of Object.keys(fights)){
      const record=fights[id];
      if(!record||record.terminal||record.mode!=='swarm') continue;
      // Iron Maw's part strikes belong to physical contact. Aiming only identifies a destination.
      if(record.encounterId===CAPITAL_BOSS_ENCOUNTER_ID) continue;
      if(!swarmChampionMassHit(kind,payload,record.bossId)) continue;
      // Returning the crown is a contact trick. A missed throw cannot score
      // the generic aim-based subsystem hit as well as the real collision.
      if (record.encounterId === 'capital_boss_regent'
          && entities.get(payload.payloadId ?? payload.massId)?.data?.capitalPlate?.plateId === 'crown_plate') continue;
      const capital=entities.get(record.bossId);
      if(!capital||capital.alive===false||!capital.pos) continue;
      routeSwarmThrownMass(record,capital);
    }
  };
  const onMawContact = (impact) => {
    if (!impact || !(impact.preSolveClosingSpeed >= MAW_SOLID_CONTACT_SPEED)) return;
    const { state } = ctx;
    if (impact.tick !== state.tick) return;
    const record = liveSwarmIronMaw(state);
    if (!record) return;
    const bossIsA = record.bossId === impact.aId;
    if (!bossIsA && record.bossId !== impact.bId) return;
    const bodyId = bossIsA ? impact.bId : impact.aId;
    if (bodyId === state.playerId || impact.causalActorId !== bodyId) return;
    const boss = state.entities.get(record.bossId);
    const body = state.entities.get(bodyId);
    if (!boss?.alive || boss.data?.lootTableId !== 'dreadnought_boss' || !body?.alive) return;
    if (impact.backend === 'rapier-dynamic') {
      if (boss.occupantGeneration !== (bossIsA ? impact.aGeneration : impact.bGeneration)
          || body.occupantGeneration !== (bossIsA ? impact.bGeneration : impact.aGeneration)) return;
    } else if (impact.backend !== 'custom') return;

    const tether = state.player?.tether;
    const attachment = tether?.active && tether.targetId === bodyId
      ? state.combat?.attachments?.byId?.[tether.attachmentId] : null;
    const held = attachment?.state === 'active' && attachment.ownerId === state.playerId
      && attachment.targetId === bodyId && attachment.targetGeneration === body.occupantGeneration;
    // A Keelbreaker that ends against the Maw's own earlier wreckage is the room's own answer.
    if (record.cast?.beatId === 'keelbreaker' && isMawWreckage(body, record)) {
      triggerMawStun(record, 'wreckage', impact.pos);
      return;
    }
    const attempt = held ? mawLineAttempt(body, record, attachment.id) : mawLineAttempts.get(body);
    if (attempt?.record !== record || attempt.spent) return;
    // CX-113: a thrown or towed mass that reaches the hull always pays its closed-jaw bite.
    // There is no release-time rule and no spit-back — nothing is refused.
    attempt.spent = true;
    mawHullBite(body, boss, impact.pos);
  };
  const mawBiteFor = body => {
    if (body.data?.detonator) {
      const spent = ctx.registry?.get?.('impulseCharges')?.isDetonatorSpent?.(body);
      // No live charge owner to say otherwise: a detonator hull is still a live Dart.
      if (spent !== true) return 'liveDart';
    }
    if (body.data?.capitalPlate || body.data?.roomKind === 'ingots') return 'palletOrPlate';
    if (body.type === 'ship' || body.type === 'wreck') return 'husk';
    return 'slugOrSlag';
  };
  const mawHullBite = (body, boss, point) => {
    const bite = mawBiteFor(body);
    const damage = boss.hullMax * mawSpec.bites[bite].closed;
    const chain = readPlayerAssistChain(body, ctx.state, { observeOnly: true });
    ctx.helpers.routeCombatDamage({
      attackerId: chain?.rootActorId ?? null,
      targetId: boss.id,
      packet: {
        channels: { kinetic: damage }, subsystemShare: 0,
        flags: { structuralHull: true, ignoreFriendlyFire: true },
        source: { kind: 'iron_maw_hull', entityId: body.id, bite, ...(chain && { assistChain: chain }) },
      },
      origin: { kind: 'iron_maw_hull', id: body.id, bite },
    });
    ctx.bus.emit('capitalBoss:mawHullBite', {
      fightId: liveSwarmIronMaw(ctx.state)?.fightId ?? null,
      bossId: boss.id, bodyId: body.id, bite, damage,
      pos: point ? { x: point.x, z: point.z } : null,
    });
    return damage;
  };
  // W-2 2026-12-06: one test for "the player's payload" shared by the intake scan (no speed
  // floor) and the credit rule: on the Line, or carrying the player's assist chain.
  const isOnPlayerLine = (state, body) => {
    const tether = state.player?.tether;
    const impacts = state.player?.masslineImpacts;
    return (tether?.active === true && tether.targetId === body.id)
      || (impacts?.tracking === true && impacts.massId === body.id);
  };
  const swallowMawPayload = (body, mouth) => {
    const { state, helpers } = ctx;
    const { fight, boss, jawOpen, stunnedOpen, stuckOpen } = mouth;
    const bite = mawBiteFor(body);
    const recovery = fight.recovery;
    const stunUntil = fight.mawStunUntil;
    const chain = readPlayerAssistChain(body, state, { observeOnly: true });
    const onPlayerLine = isOnPlayerLine(state, body);
    // R45-MAW-CREDIT: the jaw still eats anything that reaches it, but the boss is beaten by
    // the player's verb. A body on or released from the Line pays in full; one the player shot
    // in pays at 0.35; drift (the Maw's own slugs, food Wasps, husks) is eaten for the room's
    // sake but deals NOTHING: the boss never loses hull to what the player did not cause.
    // A currently latched or tracked body is the player's feed even when its freshest assist
    // stamp came from the shot that knocked it loose.
    const credit = onPlayerLine || (chain && chain.rootVerb !== 'weapon_hit') ? 'full'
      : chain ? 'shot' : 'none';
    const held = (state.player?.tether?.active === true && state.player.tether.targetId === body.id)
      || (state.player?.masslineImpacts?.tracking === true && state.player.masslineImpacts.massId === body.id
        && state.player.masslineImpacts.slung !== true);
    const thrown = !held && chain?.rootActorId === state.playerId && chain.rootVerb === 'tether_throw';
    let hit = { hullDamage: 0 };
    if (credit !== 'none') {
      const creditScale = credit === 'full' ? 1 : 0.35;
      hit = helpers.routeCombatDamage({
        attackerId: chain?.rootActorId ?? null,
        targetId: boss.id,
        packet: { channels: { kinetic: boss.hullMax * mawSpec.bites[bite].open * creditScale * (thrown ? 3 : 1) }, subsystemShare: 0,
          flags: { structuralHull: true, ignoreFriendlyFire: true },
          source: { kind: 'iron_maw_intake', entityId: body.id, credit, ...(chain && { assistChain: chain }) } },
        origin: { kind: 'iron_maw_intake', id: body.id },
      });
      if (!(hit?.hullDamage > 0)) return false;
      // A shot can nudge loose scrap in. Only a deliberate free throw opens
      // the plating. Attach the opening to this bite cycle, never to the hull.
      if (thrown || (!held && chain?.rootVerb === 'power_field' && chain.rootActorId === state.playerId)) {
        (state.swarm ??= {}).mawFedAt = state.simTime;
        if (jawOpen && recovery && boss.alive !== false && fight.recovery === recovery) {
          recovery.mawFed = true;
          boss.data.weaponDamageMult = 1;
        }
      }
    }
    if (!helpers.removeEntity(body.id, { reason: 'iron_maw_swallowed' })) return false;
    if (bite === 'liveDart') {
      // Damage can finish the fight synchronously. Extend only the still-live opening that
      // admitted this Dart. The jaw that stays open after 120 seconds needs no timer. Drift is
      // the room feeding the boss, not the player's answer, so it neither extends the opening
      // nor earns Kiln's lesson line.
      if (credit !== 'none') {
        if (!stuckOpen && boss.alive !== false && liveSwarmIronMaw(state) === fight) {
          const extraTicks = mawSpec.liveDartExtensionTicks;
          if (jawOpen && recovery && fight.recovery === recovery) {
            recovery.durationTicks += extraTicks;
            fight.nextAt += extraTicks;
          } else if (stunnedOpen && fight.mawStunUntil === stunUntil) {
            fight.mawStunUntil += extraTicks;
            fight.nextAt = Math.max(fight.nextAt, fight.mawStunUntil);
            if (recovery?.stunned && fight.recovery === recovery) recovery.durationTicks += extraTicks;
          }
        }
        sayMawLine(fight, 'liveDartSwallow');
      }
    } else if (credit !== 'none') {
      sayMawLine(fight, 'firstSwallow');
    }
    ctx.bus.emit('capitalBoss:mawSwallowed', { fightId: fight.fightId, bossId: boss.id, bodyId: body.id,
      occupantGeneration: body.occupantGeneration, bite, damage: hit.hullDamage,
      credit, rootVerb: chain?.rootVerb ?? null,
      pos: { x: mouth.x, z: mouth.z }, bossPos: { x: boss.pos.x, z: boss.pos.z },
      bossRot: Number(boss.rot) || 0, bossRadius: Number(boss.radius) || 0 });
    return true;
  };
  const onMawSupplyAdmitted = (materialization) => {
    const supply = materialization?.mawSupply;
    if (!supply) return;
    const { state } = ctx;
    const record = liveSwarmIronMaw(state);
    if (!record || state.run.ruleset !== SWARM_RULESET
        || supply.runToken !== (state.run.retireToken ?? null)
        || supply.bossId !== record.bossId || record.mawSupplyRequestedAt == null
        || record.mawSupplyAdmission) return;
    const dart = state.entities.get(supply.entityId);
    if (dart?.alive && dart.data?.lootTableId === 'detonator_dart'
        && (dart.occupantGeneration ?? null) === supply.occupantGeneration) {
      record.mawSupplyAdmission = { entityId: dart.id, occupantGeneration: supply.occupantGeneration };
    }
  };
  const canStartMawCast = (record, beat) => {
    if (!beat.expose || record.mawSupplyTell) return true;
    record.mawSupplyRequestedAt ??= record.clock;
    const admission = record.mawSupplyAdmission;
    const dart = admission && ctx.state.entities.get(admission.entityId);
    return (dart?.alive && (dart.occupantGeneration ?? null) === admission.occupantGeneration)
      || record.clock - record.mawSupplyRequestedAt >= MAW_SUPPLY_WAIT_TICKS;
  };
  const root=()=>{
    if(!ctx.state.capitalBossEncounters) ctx.state.capitalBossEncounters={version:1,fights:{},orders:{}};
    return ctx.state.capitalBossEncounters;
  };
  const mawCounter = () => ironMawRecoveryInstruction(ctx.state);
  const publishMawCounter = record => {
    if (record.phase === 'recovery' && record.recovery && mawSpec.openingBeats.includes(record.recovery.beatId)
        && hasSwarmIronMawMouth(record, ctx.state.entities.get(record.bossId))) {
      record.recovery.mawCounter = mawCounter();
    }
  };
  const launchMawKeelbreaker = (record, command) => {
    const { state } = ctx;
    const boss = state.entities.get(record.bossId);
    if (!boss?.alive) return;
    const shape = (Array.isArray(command.shapes) ? command.shapes : [])
      .find((s) => s && s.kind === 'lane');
    const heading = shape?.a && shape?.b
      ? Math.atan2(shape.b.z - shape.a.z, shape.b.x - shape.a.x)
      : Number.isFinite(shape?.heading) ? shape.heading : (Number(boss.rot) || 0);
    const { distance, speed } = mawSpec.keelbreakerLunge;
    record.mawLunge = { at: record.clock, heading, until: record.clock + Math.round(distance / speed * 60) };
  };
  // The engines hold the hull at the charge's speed for the whole lane it drew. Whatever stops it
  // ends it: a wall, a pillar, a heavy body, the pilot, or a drive shot out from under it.
  const driveMawLunge = (record, state) => {
    const lunge = record.mawLunge;
    if (!lunge) return;
    const boss = state.entities.get(record.bossId);
    const { speed } = mawSpec.keelbreakerLunge;
    const x = Math.cos(lunge.heading), z = Math.sin(lunge.heading);
    const blocked = record.clock > lunge.at + 1 && boss && boss.vel.x * x + boss.vel.z * z < speed * 0.5;
    if (!boss?.alive || blocked || record.cast?.beatId !== 'keelbreaker' || record.clock >= lunge.until) {
      delete record.mawLunge;
      return;
    }
    queuePhysicsImpulse(boss, { x: x * speed, z: z * speed },
      { actorId: record.bossId, tag: 'iron_maw_keelbreaker', tick: state.tick, externalEffect: true, launch: mawSpec.keelbreakerLunge });
  };
  const spawnMawSlugs = (record, command) => {
    const { state, helpers } = ctx;
    const spawn = helpers.spawnEntity;
    if (typeof spawn !== 'function') return [];
    const boss = state.entities.get(record.bossId);
    if (!boss?.pos) return [];
    const shapes = (Array.isArray(command.shapes) ? command.shapes : [])
      .filter((s) => s && s.kind === 'sector');
    const sectors = shapes.length ? shapes : [null];
    const count = Math.max(1, mawSpec.slugs.count | 0);
    const ids = [];
    for (let sIdx = 0; sIdx < sectors.length; sIdx += 1) {
      const shape = sectors[sIdx];
      const heading = Number.isFinite(shape?.heading) ? shape.heading : (Number(boss.rot) || 0);
      const halfAngle = Number.isFinite(shape?.halfAngle) ? shape.halfAngle : 0.62;
      const base = Number(shape?.inner) > 0 ? shape.inner : 0;
      for (let i = 0; i < count; i++) {
        const lane = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
        const angle = heading + lane * halfAngle * mawSpec.slugs.spread;
        const distance = Math.max(base + mawSpec.slugs.radius, mawSpec.slugs.distance);
        const spec = {
          type: 'asteroid', team: 2,
          pos: { x: boss.pos.x + Math.cos(angle) * distance, z: boss.pos.z + Math.sin(angle) * distance },
          vel: { x: Math.cos(angle) * 8 + (Number(boss.vel?.x) || 0), z: Math.sin(angle) * 8 + (Number(boss.vel?.z) || 0) },
          radius: mawSpec.slugs.radius, mass: mawSpec.slugs.mass,
          hull: 70, hullMax: 70, collides: true,
          physicsBody: { radius: mawSpec.slugs.radius, mass: mawSpec.slugs.mass, dynamic: true },
          ttl: mawSpec.slugs.ttlSeconds,
          data: {
            tetherable: true, masslineTetherable: true, physicalRole: 'throw_mass',
            scanLabel: 'Spent shell', ironMawSlug: true,
            capitalBossEncounterId: record.encounterId,
            capitalBossSlugKey: `${record.fightId}/${command.beatId}/${sIdx}/${i}`,
          },
        };
        const body = spawn(spec);
        if (body?.id != null) ids.push(body.id);
      }
    }
    if (ids.length) {
      const ledger = Array.isArray(record.mawSlugs) ? record.mawSlugs : (record.mawSlugs = []);
      ledger.push(...ids);
      if (ledger.length > 24) ledger.splice(0, ledger.length - 24);
      ctx.bus.emit('capitalBoss:mawSlugs', {
        fightId: record.fightId, bossId: record.bossId, beatId: command.beatId, ids: [...ids],
      });
    }
    return ids;
  };
  const openingMaw = (r, beatId) => beatId === 'sounding_shot' && r?.wave === 5
    && ctx.state.run?.arenaId === FOUNDRY_ARENA_ID && isSwarmIronMawFight(r);
  // SIM-MAW-THIRDS: in Swarm the Maw comes alone — its screen stayed in Adventure.
  const canAdmitWing = wing => wing.id !== 'maw_screen'
    && (ctx.helpers.spawnBudget?.available?.() ?? Infinity) >= wing.members.length;
  // Screen wings are static encounter data: resolve each encounter's act-1 wing
  // once per system instance. Fight liveness is still read live on every call, so
  // a cached wing can never resurrect a dead boss's screen.
  const screenWingByEncounter = new Map();
  function screenWing(encounterId) {
    let wing = screenWingByEncounter.get(encounterId);
    if (wing === undefined) {
      wing = requireCapitalBossEncounter(encounterId).score.wings.find(w => w.atAct === 1) || null;
      screenWingByEncounter.set(encounterId, wing);
    }
    return wing;
  }
  function liveScreen() {
    const { state } = ctx;
    if (state.run?.kind !== 'survival' || state.run.ruleset !== SWARM_RULESET) return null;
    const fights = root().fights;
    for (const id in fights) {
      const fight = fights[id];
      if (fight.mode !== 'swarm' || fight.wave !== state.run.wave || fight.terminal
        || fight.bossKilled || fight.targetKilled || !state.entities.get(fight.bossId)?.alive) continue;
      const wing = screenWing(fight.encounterId);
      if (wing) return { fight, wing };
    }
    return null;
  }
  function capitalScreen() {
    const live = liveScreen();
    if (!live) return null;
    const { fight, wing } = live;
    const slot = fight.wings[wing.id];
    const engaged = fight.started && !fight.suspended && fight.actIndex >= 0;
    return {
      bossId: fight.bossId, targetId: fight.targetId, packageId: wing.id,
      engaged, committed: !!fight.cast,
      available: engaged && !slot && canAdmitWing(wing),
      inbound: slot && fight.clock < slot.readyAt ? slot.ids.length : 0,
    };
  }
  function callCapitalScreen(packageId, onReserved) {
    const live = liveScreen();
    if (!live || live.wing.id !== packageId) return null;
    const { fight, wing } = live;
    if (fight.actIndex < 0 || !canAdmitWing(wing)) return null;
    const c = requestCapitalBossWing(fight, wing, ctx.state.tick, ctx.state.simTime);
    if (!c) return null;
    runCommand(c, fight, count => onReserved(count, fight.bossId));
    return fight.wings[wing.id]?.ids ?? null;
  }
  const runCommand=(c,r,onReserved)=>{
    const store=root();
    if ((c.type === 'telegraph' || c.type === 'recovery') && openingMaw(r, c.beatId)) {
      if (c.type === 'telegraph') c.counter = 'Throw scrap across the muzzle to jam one barrel.';
      else {
        const boss = ctx.state.entities.get(r.bossId);
        if (boss?.alive && boss.data) {
          boss.data.swarmWeakSpotUntil = ctx.state.simTime + c.durationTicks / 60;
          boss.data.swarmWeakSpotMult = 1.5;
          c.counter = 'Guns on the hot barrel. Hit it now.';
          ctx.bus.emit('toast', { text: 'Barrel hot · Fire now for +50% damage', kind: 'good', ttl: c.durationTicks / 60 });
        }
      }
    }
    if (isSwarmIronMawFight(r)
        && (c.type === 'telegraph' || c.type === 'recovery')
        && mawSpec.openingBeats.includes(c.beatId)) {
      if (c.type === 'telegraph') {
        if (c.beatId !== 'sounding_shot') r.mawSupplyTell = true;
      } else {
        r.recovery.durationTicks = c.durationTicks = mawSpec.openTicks;
        r.nextAt = r.recovery.startedAt + mawSpec.openTicks;
        if (hasSwarmIronMawMouth(r, ctx.state.entities.get(r.bossId))) {
          c.mouthLine = `${mawSpec.recoveryTitle}. ${mawCounter()}`;
        }
      }
    }
    if (c.type === 'attack' && isSwarmIronMawFight(r)) {
      if (c.beatId === 'keelbreaker') launchMawKeelbreaker(r, c);
      if (mawSpec.slugBeats.includes(c.beatId)) spawnMawSlugs(r, c);
    }
    // FND-SIM-BOSS-FIELDS: a beat carrying `field` opens the generic boss push
    // (capitalBossFields.js owns the start record and the step).
    if (c.type === 'attack') {
      const beat = requireCapitalBossEncounter(r.encounterId).score.beats.find((b) => b.id === c.beatId);
      // Sector shapes carry their heading; lane shapes do not, so fall back to the cast's
      // locked aim (a lane aimed at the pilot) before the hull's facing.
      if (beat?.field) startCapitalBossField(r, beat,
        c.shapes?.[0]?.heading ?? r.cast?.heading ?? ctx.state.entities.get(r.bossId)?.rot);
    }
    if(c.type==='order') {
      // The stun is a room fact, not a score fact: the hull brakes where it is while the score
      // waits for it. `mawStunUntil` also keeps the jaw open in readIronMawMouth.
      if (Number.isFinite(r.mawStunUntil) && r.mawStunUntil > r.clock) {
        c.forward = 0;
        c.brake = true;
      }
      store.orders[capitalOrderKey(c.entityId)]={fightId:r.fightId,scoreOwnsAttacks:true,
        suppressStockFire:c.suppressStockFire,heading:c.heading,forward:c.forward,brake:c.brake,phase:c.phase,
        ...(c.velocity?{velocity:c.velocity}:{})};
    } else if(c.type==='wingGate') {
      for(const order of c.orders) store.orders[capitalOrderKey(order.entityId)]={...order,fightId:r.fightId,scoreOwnsAttacks:false};
    } else if(c.type==='damage') {
      // This is the existing sole damage writer. It enforces shields, difficulty, invulnerability,
      // law, subsystem transitions, statuses and kills. Never replace with entity.hull -= ... .
      ctx.helpers.routeCombatDamage({attackerId:c.attackerId,targetId:c.targetId,packet:c.packet,origin:c.origin});
    } else if(c.type==='wingRequested') {
      const ids=spawnWing(c,r,ctx,onReserved);
      if(!Array.isArray(ids)) throw new TypeError('spawnWing must synchronously return a bounded ID array');
      if (r.mode === 'swarm' && !ids.length) {
        delete r.wings[c.wing.id];
        return;
      }
      bindCapitalBossWing(r,c.wing.id,ids);
      for(const id of ids) if(id!=null) store.orders[capitalOrderKey(id)]={fightId:r.fightId,scoreOwnsAttacks:false,suppressStockFire:true};
      const bark=typeof c.wing?.bark==='string'?c.wing.bark.trim():'';
      if(r.mode !== 'swarm' && bark && ids.some(id => id != null)) {
        const say=ctx.helpers.voice?.say;
        if(say) say.call(ctx.helpers.voice,{channel:'chatter',text:bark,kind:'info',ttl:4,id:`capital-wing:${r.fightId}:${c.wing.id}`});
        else ctx.bus.emit('toast',{text:bark,kind:'info',ttl:4,channel:'capitalBoss'});
      }
    } else if(c.type==='voice') {
      if (r.mode !== 'swarm') {
        const say=ctx.helpers.voice?.say;
        if(say) say.call(ctx.helpers.voice,{channel:c.priority,text:c.text,kind:'info',ttl:4,id:`capital:${r.fightId}`});
        else ctx.bus.emit('toast',{text:c.text,kind:'info',ttl:4});
      }
    }
    // GOLD-COLOSSI: entering an act tears the plates whose shedOnAct is the act that just
    // ended — the rope is the faster route; the act shed guarantees the ladder.
    if(c.type==='actChanged') {
      // A field or knock armed in the old act does not leak into the next one; the new
      // act's knock spec (if authored) goes live.
      enterCapitalBossAct(r, requireCapitalBossEncounter(r.encounterId).score.acts[c.index]);
      system._shedPlatesForAct(r,c.index);
    }
    // Presentation/telemetry are facts; they are not a second executor for damage or spawns.
    const bossName = c.type === 'started' ? bossOf(ctx.state.entities.get(r.bossId))?.name : null;
    ctx.bus.emit(`capitalBoss:${c.type}`, bossName ? { ...c, name: bossName } : c);
  };
  Object.assign(system,{
    name:'capitalBossEncounters',
    scanSwarmMawIntake(dt, trackedSling = null) {
      const { state, helpers } = ctx;
      if (!(dt > 0)) return null;
      const mouth = readIronMawMouth(state, mawMouth);
      if (!mouth) {
        if (state.run?.wave !== 5 || state.run?.arenaId !== FOUNDRY_ARENA_ID) return null;
        const r = liveSwarmIronMaw(state);
        if (!openingMaw(r, r?.cast?.beatId) || r.suspended || r.phase !== 'tell' || r.cast.fired) return null;
        for (const body of physicsDynamicRows(state)) {
          if (!body?.alive || !body.prevPos || !body.pos || !(body.radius > 0)
              || (body.type !== 'asteroid' && body.type !== 'wreck')
              || (state.player?.tether?.active && state.player.tether.targetId === body.id)) continue;
          const dx = body.pos.x - body.prevPos.x, dz = body.pos.z - body.prevPos.z;
          if (dx * dx + dz * dz < (MAW_SOLID_CONTACT_SPEED * dt) ** 2) continue;
          const chain = readPlayerAssistChain(body, state, { observeOnly: true });
          if (!chain || chain.rootVerb === 'weapon_hit') continue;
          const warning = jamMawBroadside(r, body);
          if (!warning) continue;
          ctx.bus.emit('capitalBoss:telegraph', { type: 'telegraph', fightId: r.fightId,
            encounterId: r.encounterId, tick: state.tick, simTime: state.simTime, ...warning,
            counter: 'One barrel jammed. Clear the live wedge.' });
          ctx.bus.emit('toast', { text: 'One barrel jammed · Clear the live wedge', kind: 'warn', ttl: 2 });
          break;
        }
        return null;
      }
      if (typeof helpers.removeEntity !== 'function') return null;
      const { boss } = mouth;
      const prevBoss = boss.prevPos || boss.pos;
      const prevAngle = boss.prevRot ?? boss.rot ?? 0;
      const prevX = prevBoss.x + Math.cos(prevAngle) * mawSpec.centerAhead;
      const prevZ = prevBoss.z + Math.sin(prevAngle) * mawSpec.centerAhead;
      const indexedBodies = entityIndexFresh(state) && Array.isArray(state.entityIndex.physicsDynamics)
        ? state.entityIndex.physicsDynamics : null;
      // `speedAbove` is the drift floor: a body nobody on the player's side delivered must be
      // moving faster than this to be eaten. The player's own payloads have no floor.
      const minStepDistance2 = (mawSpec.speedAbove * dt) ** 2;
      for (const body of indexedBodies ?? state.entities.values()) {
        if (!body?.alive || body === boss || body.id === state.playerId || !body.pos
            || !(body.radius > 0) || !(body.mass > 0) || body.type === 'projectile' || body.type === 'fx'
            || (!indexedBodies && (!shouldSyncPhysicsBodyEntity(body) || !isDynamicPhysicsBodyEntity(body)))) continue;
        const from = body.prevPos || body.pos;
        // A lunge can sweep the mouth over slow bodies. Qualify the body's own motion
        // before using the moving mouth's frame to test contact.
        const dx = body.pos.x - from.x;
        const dz = body.pos.z - from.z;
        if (!(dx * dx + dz * dz > minStepDistance2) && !isOnPlayerLine(state, body)
            && !readPlayerAssistChain(body, state, { observeOnly: true })) continue;
        mawPreviousCrossing.x = from.x - prevX;
        mawPreviousCrossing.z = from.z - prevZ;
        mawCurrentCrossing.x = body.pos.x - mouth.x;
        mawCurrentCrossing.z = body.pos.z - mouth.z;
        const reach = mouth.radius + body.radius;
        if (pointSegmentDistanceSquared(MAW_SWEEP_ORIGIN, mawPreviousCrossing, mawCurrentCrossing) > reach * reach
            || state.capitalBossEncounters.orders[capitalOrderKey(body.id)]?.scoreOwnsAttacks) continue;
        mawCandidates.push(body);
      }
      // Deaths can publish synchronous receipts. Settle only the intersected lives in stable order.
      mawCandidates.sort((a, b) => sort(String(a.id), String(b.id)));
      let consumedSling = null;
      try {
        for (const body of mawCandidates) {
          if (boss.alive === false || liveSwarmIronMaw(state) !== mouth.fight) break;
          if (body.alive && state.entities.get(body.id) === body && swallowMawPayload(body, mouth)
              && body === trackedSling) consumedSling = body;
        }
      } finally {
        mawCandidates.length = 0;
      }
      return consumedSling;
    },
    init(context) {
      if(ctx) throw new Error('Capital boss system already initialized');
      if(!context?.state||!context.bus?.on||!context.bus?.emit||!context.helpers?.routeCombatDamage)
        throw new TypeError('Initialize after combat kernel helpers and the event bus');
      ctx=context;root();
      ctx.helpers.capitalScreen = capitalScreen;
      ctx.helpers.callCapitalScreen = callCapitalScreen;
      const listen=(event,fn)=>{const off=ctx.bus.on(event,fn);if(typeof off==='function') unsubs.push(off);
        else if(typeof ctx.bus.off==='function') unsubs.push(()=>ctx.bus.off(event,fn));};
      listen('game:newGame',()=>{
        ctx.state.capitalBossEncounters={version:1,fights:{},orders:{}};
        thrownMassHits.clear();
      });
      listen('capitalBoss:start',p=>system.start(p));
      listen('capitalBoss:detach',p=>system.detach(p.fightId));
      listen('run:wavePlanned',(payload)=>{
        const liveMaw = liveSwarmIronMaw(ctx.state);
        if (!liveMaw || liveMaw.wave !== payload?.wave) system._clearMawFood(ctx.state);
      });
      listen('run:ended',()=>system._clearMawFood(ctx.state));
      listen('run:waveMaterialized',onMawSupplyAdmitted);
      // KILLED is a combat fact. DESTROYED may be virtualization/save restoration and is not death.
      listen('entity:killed',p=>{
        if(p?.id==null) return;
        for(const r of Object.values(root().fights)) {
          if(r.terminal) continue;
          if(p.id===r.bossId) r.bossKilled=true;
          if(p.id===r.targetId) r.targetKilled=true;
        }
      });
      // Swarm champions have no mission row. A mass hit tears the next named part. Contract
      // fights are not swarm: ids, so missions.js remains their only router.
      listen('tether:whipImpact',p=>onSwarmMass('whip',p));
      listen('massline:throw',p=>onSwarmMass('throw',p));
      listen('tether:broken',rememberMawRelease);
      listen('physics:impact',onMawContact);
      // FND-SIM-BOSS-FIELDS: a thrown body can knock the boss itself (act `knock` gate
      // and the assist-chain rule live in capitalBossFields.js).
      listen('physics:impact',(impact)=>{
        if(!impact) return;
        for(const r of Object.values(root().fights)) {
          if(r.terminal) continue;
          if(r.bossId!==impact.aId && r.bossId!==impact.bId) continue;
          const boss=ctx.state.entities.get(r.bossId);
          const body=ctx.state.entities.get(r.bossId===impact.aId?impact.bId:impact.aId);
          if(boss&&body) onCapitalBossKnock(r,boss,body,impact,ctx.state);
        }
      });
      // SWARM-BOSSES-1 — the Mirrorjaw's trick record. Every fight runs its authored score;
      // only the Foreman's score carries a beat authored `packetSource: 'mirror'`, and the
      // score asks this record at fire time. A gun hit that reached the hull writes the copy; a
      // hit the shields or armor ate does not, and neither does a thrown body's collision
      // origin — the "last gun that hit the hull" and "it cannot copy a rock" rules.
      // Iron Maw pressure clock: only hull the player took off the Maw counts.
      listen('combat:damage',p=>{
        if(!p||p.targetId==null||!(p.hullDamage>0)||!isPlayerOwnedActor(ctx.state,p.attackerId)) return;
        const r=liveSwarmIronMaw(ctx.state);
        if(r&&r.bossId===p.targetId) r.mawPlayerHullHit=true;
      });
      listen('combat:damage',p=>{
        if(!p||p.targetId==null||!(p.hullDamage>0)||!p.origin||p.origin.kind!=='weapon') return;
        const weaponId=p.weaponId||p.origin.weaponId||p.origin.id;
        if(typeof weaponId!=='string'||!weaponId) return;
        for(const r of Object.values(root().fights)) {
          if(r.terminal||r.encounterId!==CAPITAL_BOSS_FOREMAN_ENCOUNTER_ID||r.bossId!==p.targetId) continue;
          const burst=weaponBurst(weaponId);
          if(!burst||!(burst.damage>0)) continue;
          r.mirrorEcho={weaponId,name:burst.name,
            packet:scalarHitToDamagePacket({damage:burst.damage,damageType:burst.damageType})};
        }
      });
      // Row 463 retry act: a player defeat ends the score in 'defeat' and the terminal record is
      // never stepped again — a returning player used to find a permanently silent, braked boss
      // that still completed the mission when shot. Player respawn rewinds every such fight whose
      // mission is still active; a save:loaded heal covers older saves written mid-defeat.
      // Recovery also rewinds a fight the death INTERRUPTED before the score stepped to 'defeat':
      // when the boss's own authored hit lands the kill inside the score's step, the after-action
      // screen pauses the sim before the next tick, so the record is still live at the berth.
      listen('player:respawn',()=>system._rewindDefeatedFights('recovery',{interrupted:true}));
      // A hull saved before it carried its boss record gets one from its fight, once.
      listen('save:loaded',()=>system._restampBosses());
      listen('save:loaded',()=>{
        const player=ctx.state.entities&&typeof ctx.state.entities.get==='function'
          ?ctx.state.entities.get(ctx.state.playerId):null;
        // Heal only over a live hull: a missing player or an open wreck (recovery pending) waits
        // for player:respawn instead of re-arming a fight against a dead target.
        if(!player||player.alive===false||(player.flags&&player.flags.defeated)) return;
        system._rewindDefeatedFights('save_loaded');
      });
    },
    start({encounterId,fightId,bossId,targetId,mirror=1,mode,wave}) {
      if(!validFightId(fightId)) throw new TypeError('Invalid fight id');
      // The record says what kind of fight it is; the id is only its key. A start that names no
      // mode (an older caller, a hand-built fixture) is read once from its id.
      const fightMode=typeof mode==='string'?mode:fightModeOf(fightId);
      const fightWave=Number.isInteger(wave)?wave:fightWaveOf(fightId);
      const store=root(),id=fightId,old=store.fights[id];
      // A swarm champion's hull is already on the field. The throw-mass is not. The ledger
      // keeps a second start from doubling rocks, including ones the player already spent.
      const placeSwarmBallast=(liveBossId)=>{
        if(fightMode!=='swarm') return;
        const spawn=ctx.helpers&&ctx.helpers.spawnEntity;
        if(typeof spawn!=='function') return;
        const boss=ctx.state.entities&&ctx.state.entities.get(liveBossId);
        if(!boss||boss.alive===false||!boss.pos) return;
        const ledgers=(store.swarmBallastLedgers??={});
        const ledger=(ledgers[id]??={});
        spawnSwarmCapitalBallast({
          fightId:id,encounter:requireCapitalBossEncounter(encounterId),boss,ledger,spawnEntity:spawn,
          state:ctx.state,
        });
      };
      if(old) {
        if(old.encounterId!==encounterId) throw new Error('Fight id reused for a different encounter');
        if(old.bossId!==bossId||old.targetId!==targetId) system.rebind(id,{bossId,targetId});
        bindCharacter(old);
        placeSwarmBallast(old.bossId);
        return old;
      }
      if(Object.keys(store.fights).length>=16) throw new Error('Detach settled capital fights before creating another');
      if(Object.values(store.fights).filter(r=>!r.terminal).length>=3) throw new Error('At most three live capital fights');
      const r=createCapitalBossFight({encounterId,fightId,bossId,targetId,mirror,tick:ctx.state.tick});
      r.mode=fightMode;r.wave=fightWave;
      store.fights[id]=r;
      bindCharacter(r);
      // Close the stock-fire gate BEFORE the first AI tick, not on the first authored cast.
      store.orders[capitalOrderKey(bossId)]={fightId:id,scoreOwnsAttacks:true,suppressStockFire:true,forward:0,brake:true,phase:'intro'};
      placeSwarmBallast(bossId);
      return r;
    },
    _mawThrowablesNear(state, bossId) {
      const player = state.entities.get(state.playerId);
      if (!player?.pos) return 0;
      const limit2 = mawSpec.food.withinWu * mawSpec.food.withinWu;
      let count = 0;
      let bodies;
      if (entityIndexFresh(state) && state.entityIndex.byType instanceof Map) {
        mawThrowableTypeScratch.length = 0;
        for (const type of state.entityIndex.byType.keys()) {
          if (!MAW_FOOD_SKIP_TYPES.has(type)) mawThrowableTypeScratch.push(type);
        }
        bodies = mawThrowableTypeScratch.length
          ? queryTypes(state, mawThrowableTypeScratch, mawThrowableScratch, 'list')
          : ((mawThrowableScratch.length = 0), mawThrowableScratch);
      } else {
        bodies = Array.isArray(state.entityList) ? state.entityList : state.entities.values();
      }
      for (const body of bodies) {
        if (!body || body.alive === false || !body.pos || body.id === state.playerId || body.id === bossId) continue;
        if (body.type === 'projectile' || body.type === 'fx' || body.type === 'beacon'
            || body.type === 'station' || body.type === 'wall' || body.type === 'obstacle') continue;
        if (!(Number(body.mass) > 0) || !(Number(body.radius) > 0)) continue;
        if (body.data?.masslineTetherable === false || body.data?.tetherable === false || body.data?.letGo) continue;
        if (body.physicsBody && body.physicsBody.dynamic === false) continue;
        const dx = body.pos.x - player.pos.x;
        const dz = body.pos.z - player.pos.z;
        if (dx * dx + dz * dz <= limit2) {
          count += 1;
          if (count >= mawSpec.food.minThrowables) return count;
        }
      }
      return count;
    },
    // One stall clock for the Swarm Maw: fight ticks since the player last took hull off it. The
    // score reads it (stalledTicksAtLeast) so an idle pilot is pressed into acts II and III. Only
    // hull loss the player caused (combat:damage with the player, or an assist chain rooted at the
    // player, as attacker) resets it. The clock starts with the fight, so a pilot who never fires
    // sees act II at fight tick 1800: that is intended pressure.
    _stepMawStall(record, state) {
      const boss = state.entities.get(record.bossId);
      if (!boss || !Number.isFinite(boss.hull)) return;
      if (record.mawPlayerHullHit) { record.mawPlayerHullHit = false; record.mawStallTicks = 0; }
      else if (record.started && !record.terminal && !record.suspended) record.mawStallTicks = (record.mawStallTicks | 0) + 1;
      record.mawLastHull = boss.hull;
    },
    _stepMawFood(record, state) {
      if (!isSwarmIronMawFight(record) || !record.started || state.run?.ruleset !== SWARM_RULESET) return 0;
      const wave = state.run.wave;
      if (!Number.isFinite(record.mawFoodAt)) record.mawFoodAt = record.clock;
      if (record.clock - record.mawFoodAt < mawSpec.food.intervalTicks) return 0;
      record.mawFoodAt = record.clock;
      if (this._mawThrowablesNear(state, record.bossId) >= mawSpec.food.minThrowables) return 0;
      const index = Number.isInteger(record.mawFoodCount) ? record.mawFoodCount : 0;
      record.mawFoodCount = index + 1;
      const seed = typeof state.rng === 'function' ? Math.floor(state.rng() * 0x7fffffff) : index + 1;
      const receipt = materializeWaveBatch(ctx, {
        ownerId: waveOwnerId(wave),
        enemyId: mawSpec.food.enemyId,
        level: swarmLevel(wave),
        count: 1,
        gateGroup: swarmGateFor(wave, index + 3),
        distance: SURVIVAL_SPAWN_DISTANCE,
        seed, wave,
        packageIndex: MAW_FOOD_PACKAGE_INDEX,
        batchIndex: index,
        role: 'fodder', swarm: true, champion: false,
        arenaId: state.run?.arenaId,
        foundryDoorId: activeFoundryHall(state)?.gateDoor?.id,
      });
      const ids = Array.isArray(receipt?.spawnedIds) ? receipt.spawnedIds.filter((id) => id != null) : [];
      const despawnAt = Number.isFinite(state.simTime) ? state.simTime + 20 : null;
      for (const id of ids) {
        const body = state.entities.get(id);
        if (body?.data) {
          body.data.mawFood = true;
          // A food body is the room's, not the wave's: it never counts toward the round quota,
          // and it leaves on its own clock if the pilot ignores it.
          if (despawnAt != null) {
            body.data.despawnAt = despawnAt;
            body.data.despawnAtReason = { at: despawnAt, reason: 'maw_food_roamed' };
          }
        }
      }
      if (ids.length) {
        ctx.bus.emit('capitalBoss:mawFood', {
          fightId: record.fightId, bossId: record.bossId, wave, ids: [...ids],
        });
      }
      return ids.length;
    },
    _clearMawFood(state) {
      if (!state?.entities) return 0;
      const remove = ctx.helpers && ctx.helpers.removeEntity;
      let cleared = 0;
      for (const body of queryTypes(state, MAW_FOOD_TYPES, mawFoodScratch, 'list')) {
        if (!body?.alive || body.data?.mawFood !== true) continue;
        if (typeof remove === 'function') remove(body.id, { reason: 'maw_food_wave_end' });
        else body.alive = false;
        cleared += 1;
      }
      return cleared;
    },
    _checkMawKeelbreaker(record, state) {
      if (!isSwarmIronMawFight(record)) return false;
      if (record.cast?.beatId !== 'keelbreaker' || record.cast.fired !== true) return false;
      const boss = state.entities.get(record.bossId);
      if (!boss?.alive || !boss.pos) return false;
      const contact = foundryCapitalSolidContact(state, boss), way = record.mawLunge?.heading;
      // A wall beside or behind the hull is where it set off from, not where the charge ended.
      if (contact?.kind === 'solid' && way != null
          && contact.x * Math.cos(way) + contact.z * Math.sin(way) > -0.3) return false;
      return contact ? triggerMawStun(record, contact.kind, boss.pos) : false;
    },
    _stepMawScrap(record, state, dt) {
      const scrap = record.mawDeath?.scrap;
      if (!Array.isArray(scrap) || scrap.length === 0) return 0;
      const player = state.entities.get(state.playerId);
      const step = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      for (let i = scrap.length - 1; i >= 0; i -= 1) {
        const body = state.entities.get(scrap[i]);
        if (!body?.alive || !body.pos) { scrap.splice(i, 1); continue; }
        if (player?.pos && now >= (Number(body.data?.mawScrapPullAt) || Infinity)) {
          const dx = player.pos.x - body.pos.x;
          const dz = player.pos.z - body.pos.z;
          const distance = Math.hypot(dx, dz);
          if (distance <= 14) {
            if (typeof ctx.helpers.removeEntity === 'function') {
              ctx.helpers.removeEntity(body.id, { reason: 'maw_scrap_collected' });
            } else {
              body.alive = false;
            }
            scrap.splice(i, 1);
            continue;
          }
          const d = distance || 1;
          body.vel.x += (dx / d) * 900 * step;
          body.vel.z += (dz / d) * 900 * step;
          const speed = Math.hypot(body.vel.x, body.vel.z);
          if (speed > 1400) {
            body.vel.x *= 1400 / speed;
            body.vel.z *= 1400 / speed;
          }
        }
        body.pos.x += (Number(body.vel?.x) || 0) * step;
        body.pos.z += (Number(body.vel?.z) || 0) * step;
        body.vel.x *= 1 - Math.min(0.9, 0.75 * step);
        body.vel.z *= 1 - Math.min(0.9, 0.75 * step);
      }
      return scrap.length;
    },
    update(_dt,state=ctx?.state) {
      if(!ctx||state!==ctx.state) throw new TypeError('Capital system GameState mismatch');
      // One sorted fight order per tick drives both loops below. Membership is
      // re-read per fight, so a fight detached or restored mid-tick is never
      // stepped from a stale record. A fight started mid-tick joins next tick;
      // the scrap loop it would newly join steps only death scrap, which a new
      // fight cannot have yet, so skipping it this tick changes nothing.
      const fightIds = Object.keys(root().fights).sort(sort);
      for(const id of fightIds) {
        const r=root().fights[id];
        // A finished fight pays for no plate: the cover drops with the score (a rewind re-stamps it).
        if(r.terminal) { stepCapitalBossField(r,null,state); system._clearPlateCover(r,state); continue; }
        const o=observe(r,state,ctx.helpers);
        if(!o||typeof o.active!=='boolean') throw new TypeError('observe must explicitly decide lifecycle activity');
        const previous=scoreClocks.get(r),boss=state.entities.get(r.bossId),target=state.entities.get(r.targetId);
        if(previous && r.started && !r.suspended && !r.terminal && state.tick>r.lastTick+1
          && previous.tick===r.lastTick && _dt>0 && _dt<=1/60+1e-8
          && Math.abs(state.simTime-previous.simTime-_dt)<1e-8
          && previous.world===state.world && previous.sector===state.world?.currentSectorId
          && previous.enterSerial===state.world?.enterSerial && previous.restore===state.contextRestoreSeq
          && previous.boss===boss && previous.bossLife===boss?.occupantGeneration
          && previous.target===target && previous.targetLife===target?.occupantGeneration) {
          // Exactly one active dt elapsed: consume only that one score step, retaining
          // the cast/phase clock. No attack executes for any frozen counter tick.
          r.lastTick=state.tick-1;
        }
        const commands = stepCapitalBossFight(r,{...o,
          canAdmitWing: r.mode === 'swarm' ? canAdmitWing : undefined,
          boss:r.bossKilled?{id:r.bossId,alive:false,hull:0}:o.boss,
          target:r.targetKilled?{id:r.targetId,alive:false,hull:0}:o.target,
          canStartCast:isSwarmIronMawFight(r)
            &&state.run?.ruleset===SWARM_RULESET?canStartMawCast:undefined,
          stallTicks:isSwarmIronMawFight(r)?(r.mawStallTicks|0):undefined,
          tick:state.tick,simTime:state.simTime});
        // Use the advanced clock so the armor closes on the same tick as the jaw.
        if (boss?.alive !== false && boss?.data && hasSwarmIronMawMouth(r, boss)) {
          boss.data.hullPartEnd = ironMawPart(boss).end;
          boss.data.weaponDamageMult = ironMawArmorOpen(r) ? 1 : mawSpec.gunDamage;
        }
        for(const c of commands) runCommand(c,r);
        stepCapitalBossField(r,boss,state);
        const clock=previous||{};
        clock.tick=r.lastTick;clock.simTime=state.simTime;clock.world=state.world;
        clock.sector=state.world?.currentSectorId;clock.enterSerial=state.world?.enterSerial;
        clock.restore=state.contextRestoreSeq;clock.boss=boss;clock.bossLife=boss?.occupantGeneration;
        clock.target=target;clock.targetLife=target?.occupantGeneration;
        if(!previous) scoreClocks.set(r,clock);
        system._stepPlates(r,state);
        publishMawCounter(r);
        if (isSwarmIronMawFight(r)) {
          system._checkMawKeelbreaker(r, state);
          driveMawLunge(r, state);
          system._stepMawFood(r, state);
          system._stepMawStall(r, state);
        }
      }
      for (const id of fightIds) {
        const r = root().fights[id];
        if (r) system._stepMawScrap(r, state, _dt);
      }
    },
    // GOLD-COLOSSI: a plate is fight data until it tears — no per-tick pose, no new joint.
    // Row 547 W-COLOSSI opened the gate to swarm champions: their authored plates are live
    // exactly like a contract boss's — rope tears and act sheds leave tetherable slabs, and
    // the swarm mass-hit router still lands its subsystem damage on whatever the remaining
    // plates do not cover. Only the Last Argument keeps its own lifecycle — its authored
    // plates are data-only and never spawn bodies here.
    _platesLive(r) {
      return !!(r && !r.terminal && Array.isArray(r.plates) && r.plates.length
        && typeof r.fightId === 'string'
        && r.encounterId !== LAST_ARGUMENT.scoreId);
    },
    _plateSpec(r, plateId) {
      let specs = null;
      try { specs = requireCapitalBossEncounter(r.encounterId).plates; } catch (_) { specs = null; }
      return Array.isArray(specs) ? specs.find((p) => p && p.id === plateId) || null : null;
    },
    // A material socket names the face directly. For a centre joint the
    // rope's bearing at the break names the loaded plate.
    _plateLatchNear(plateSpec, boss, attachment) {
      if(!plateSpec || !boss || !attachment) return false;
      const owner = ctx.state.entities && ctx.state.entities.get(attachment.ownerId);
      const local = attachment.targetAnchorLocal;
      if (local && Math.hypot(local.x, local.z) > 1e-6) {
        return capitalPlateUnderLine(plateSpec, boss, { pos: entityLocalPointToWorld(boss, local) });
      }
      return capitalPlateUnderLine(plateSpec, boss, owner);
    },
    _plateAnchorWorld(plateSpec, boss) {
      const br = Math.max(1, Number(boss && boss.radius) || 20);
      return entityLocalPointToWorld(boss,
        { x: plateSpec.anchor.x * br, z: plateSpec.anchor.z * br });
    },
    _playerAttachmentOn(bossId, state) {
      const byId = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
      if(!byId) return null;
      for (const id in byId) {
        const a = byId[id];
        if(a && a.state === 'active' && a.ownerId === state.playerId && a.targetId === bossId) return a;
      }
      return null;
    },
    _stampPlateCover(r, boss) {
      if(!boss || !boss.data) return;
      const cover = {};
      for (const rec of (r.plates || [])) {
        if(!rec || !rec.attached) continue;
        const spec = this._plateSpec(r, rec.id);
        if(spec && spec.covers) cover[spec.covers] = true;
      }
      boss.data.capitalPlateCover = Object.keys(cover).length ? cover : null;
    },
    _clearPlateCover(r, state = ctx.state) {
      const boss = r && state && state.entities && state.entities.get && state.entities.get(r.bossId);
      if(boss && boss.data && boss.data.capitalPlateCover) boss.data.capitalPlateCover = null;
    },
    _stepPlates(r, state) {
      if(!this._platesLive(r)) { if(r && r.terminal) this._clearPlateCover(r, state); return; }
      const boss = state.entities && state.entities.get(r.bossId);
      if(!boss || boss.alive === false || !boss.pos) { this._stampPlateCover(r, boss); return; }
      if (r.actIndex > 0) this._shedPlatesForAct(r, r.actIndex);
      this._stampPlateCover(r, boss);
      const attachment = this._playerAttachmentOn(boss.id, state);
      // Raw line force as a fraction of a starter hull's full-burn pull — never tensionEstimate,
      // which is load against the near-unbreakable break rating and never leaves ~1e-3.
      const tension = capitalPlatePull(attachment);
      for (const rec of r.plates) {
        if(!rec || !rec.attached) continue;
        const spec = this._plateSpec(r, rec.id);
        if(!spec) continue;
        const strained = !!(attachment && tension >= spec.holdTension
          && this._plateLatchNear(spec, boss, attachment));
        rec.strainTicks = strained ? (rec.strainTicks | 0) + 1 : 0;
        if(rec.strainTicks >= 30) {
          this._tearPlate(r, boss, rec, spec, { attachment, cause: 'tether' });
        }
      }
    },
    // Both the score plates and the radial armour use this one mass transfer.
    detachPlate(boss, spec, attachment, settle) {
      const mass = boss.physicsBody?.mass || boss.mass;
      if (!(mass > 0.2)) return null;
      const admission = reserveFracture(ctx.state, 1);
      if (!admission) return null;
      spec.mass = Math.min(mass / 2, spec.mass);
      const rest = mass - spec.mass;
      const dx = spec.pos.x - boss.pos.x, dz = spec.pos.z - boss.pos.z;
      const core = {
        radius: boss.radius, mass: rest,
        pos: { x: boss.pos.x - dx * spec.mass / rest, z: boss.pos.z - dz * spec.mass / rest },
        vel: boss.vel, physicsBody: { inertiaY: (boss.physicsBody?.inertiaY || 0.5 * mass * boss.radius ** 2) * rest / mass },
      };
      balanceFracture(boss, [core, spec]);
      const pieces = admission.commit(ctx.helpers, [spec], group => {
        const plate = group[0];
        inheritFractureCredit(ctx.state, boss, group);
        settle(plate);
        if (attachment) carryFractureSocket(ctx.state, this._attachmentService(), attachment, boss, () => plate);
        boss.mass = rest;
        syncDerivedPhysicsMass(boss, rest, core.physicsBody.inertiaY, boss.radius);
        Object.assign(boss.pos, core.pos);
        Object.assign(boss.vel ||= {}, core.vel);
        boss.angVel = core.angVel;
      });
      return pieces?.[0] ?? null;
    },
    _tearPlate(r, boss, rec, spec, { attachment = null, cause = 'tether' } = {}) {
      if(!rec || !rec.attached) return null;
      if (!attachment) {
        const line = this._playerAttachmentOn(boss.id, ctx.state);
        if (line && this._plateLatchNear(spec, boss, line)) attachment = line;
      }
      const world = this._plateAnchorWorld(spec, boss);
      const player = ctx.state.entities && ctx.state.entities.get(attachment && attachment.ownerId);
      // Separation runs down the line for a rope tear, radially off the boss for an act shed.
      let dx = world.x - boss.pos.x, dz = world.z - boss.pos.z;
      if(attachment && player && player.pos) { dx = player.pos.x - world.x; dz = player.pos.z - world.z; }
      const d = Math.hypot(dx, dz) || 1;
      const crown = r.mode === 'swarm' && r.encounterId === 'capital_boss_regent' && spec.id === 'crown_plate';
      // Authored anchors sit inside the hull. Clear the collision envelope
      // before releasing the crown, inheriting the velocity of the rotating seat.
      const ox = world.x - boss.pos.x, oz = world.z - boss.pos.z;
      const offset = Math.hypot(ox, oz) || 1;
      const scale = crown ? ((boss.radius || 32) + spec.radius + 3) / offset : 1;
      const plate = this.detachPlate(boss, {
        type: 'wreck',
        // Campaign salvage belongs to this sector, not the mission-pinned boss. Swarm
        // slabs remain arena-owned and never enter the campaign world-record bag.
        ...(r.mode!=='swarm' ? { homeSectorId: boss.homeSectorId
          || boss.data?.homeSectorId || ctx.state.world?.currentSectorId } : {}),
        pos: crown ? { x: boss.pos.x + ox * scale, z: boss.pos.z + oz * scale } : { x: world.x, z: world.z },
        vel: { x: (boss.vel?.x || 0) + 12 * dx / d, z: (boss.vel?.z || 0) + 12 * dz / d },
        radius: spec.radius, mass: spec.mass,
        ...(crown ? { hull: 240, hullMax: 240 } : { hull: 1, hullMax: 1 }), collides: true,
        physicsBody: { radius: spec.radius, dynamic: true },
        data: {
          kind: 'wreck', label: spec.label, scanLabel: spec.label, name: spec.label,
          masslineTetherable: true,
          capitalPlate: { fightId: r.fightId, mode: r.mode, bossId: r.bossId, plateId: spec.id, covers: spec.covers },
          identityKey: `capital_plate:${r.fightId}/${spec.id}`,
          // The aftermath package keeps a torn plate reading as a boss part, not generic
          // debris — the same render path fracture pieces use. Row 547 lets a plate name its
          // own authored piece (a door reads as a cargo module, an emitter as a turret); the
          // armor slab stays the default.
          fractureVisual: { partId: spec.partId || 'place_aftermath_aft_armor_slab', label: spec.label },
          fractureVictimRadius: Number(boss.radius) || null,
          loot: [], salvagePool: { cmdty_scrap_metal: 2 }, salvageTimeLeft: 8,
        },
      }, attachment, () => {
        rec.attached = false;
        rec.strainTicks = 0;
        this._stampPlateCover(r, boss);
      });
      if (!plate) return null;
      if (attachment && cause === 'tether') {
        // The rope tear names itself in the boss toast lane, the same receipt the act shed gets.
        const name = (requireCapitalBossEncounter(r.encounterId).score || {}).name || 'the boss';
        ctx.bus.emit('toast', {
          text: `You tear ${name}'s ${spec.label} free.`,
          kind: 'info', ttl: 4, channel: 'capitalBoss',
        });
      }
      ctx.bus.emit('capitalBoss:plateTorn', {
        fightId: r.fightId, bossId: r.bossId, plateId: spec.id, label: spec.label,
        covers: spec.covers, cause, entityId: plate.id,
      });
      return plate;
    },
    _shedPlatesForAct(r, newActIndex) {
      if(!this._platesLive(r)) return;
      const boss = ctx.state.entities && ctx.state.entities.get(r.bossId);
      if(!boss || boss.alive === false || !boss.pos) return;
      // shedOnAct N holds through act N and tears as it ends. A score that skips an act (one
      // heavy hit past two hull gates) still sheds every plate whose act it passed — `<=`, not
      // `===`, or the skipped act's plate would cover its subsystem for the rest of the fight.
      const shedAfter = newActIndex - 1;
      for (const rec of r.plates) {
        if(!rec || !rec.attached) continue;
        const spec = this._plateSpec(r, rec.id);
        if(!spec || spec.shedOnAct == null || spec.shedOnAct > shedAfter) continue;
        const torn = this._tearPlate(r, boss, rec, spec, { cause: 'actShed' });
        if(torn) {
          const name = (requireCapitalBossEncounter(r.encounterId).score || {}).name || 'The boss';
          ctx.bus.emit('toast', {
            text: r.mode === 'swarm' && r.encounterId === 'capital_boss_regent' && spec.id === 'crown_plate'
              ? 'Crown loose. Sling it back or shoot the open nose.'
              : `${name} sheds its ${spec.label}.`,
            kind: 'info', ttl: 4, channel: 'capitalBoss',
          });
        }
      }
    },
    _attachmentService() {
      const registry = ctx.registry || (ctx.helpers && ctx.helpers.registry);
      const actions = registry && registry.get && registry.get('actions');
      if(actions && actions.kernel) return actions.kernel.attachments || null;
      const combat = registry && registry.get && registry.get('combat');
      return combat && combat.kernel ? combat.kernel.attachments || null : null;
    },
    /**
     * Row 463: rewind a defeat-terminated fight back into its current act. Only a 'defeat'
     * terminal qualifies — the score reaches it solely from the target's death
     * (capitalBossScore.js finish('defeat')); victory/mutual terminals (a boss kill) never rewind.
     * The act replays from its opening (sequence cursor reset), hull damage the player dealt
     * stays dealt, and the fight re-arms suspended so the ordinary observe→resumed path restarts
     * it only when the player is back in range. Swarm champions and the Last Argument are
     * excluded: they have their own lifecycle owners.
     */
    rewindAct(fightId,reason='retry',{interrupted=false}={}) {
      const store=root(),r=store.fights[String(fightId)];
      if(!r||r.bossKilled===true) return false;
      // `interrupted` (recovery only): a started, still non-terminal fight against the player
      // whose death the score never observed — the paused after-action screen froze it first.
      const live=interrupted&&r.terminal==null&&r.started===true&&r.targetId===ctx.state.playerId;
      if(r.terminal!=='defeat'&&!live) return false;
      if(r.mode==='swarm') return false;
      if(r.encounterId===LAST_ARGUMENT.scoreId) return false;
      if(r.cast) ctx.bus.emit('capitalBoss:telegraphEnd',{fightId:r.fightId,castId:r.cast.id,reason:'rewind'});
      r.cast=null;r.recovery=null;r.terminal=null;r.targetKilled=false;
      r.sequence=0;r.actStartedAt=r.clock;r.phase='suspended';r.suspended=true;
      r.nextAt=r.clock;r.lastOrderSignature=null;r.lastWingGate=null;
      // The terminal order row must not stick: write the same suspended row step() would.
      store.orders[capitalOrderKey(r.bossId)]={fightId:r.fightId,scoreOwnsAttacks:true,
        suppressStockFire:true,forward:0,brake:true,phase:'suspended'};
      ctx.bus.emit('capitalBoss:actRetried',{fightId:r.fightId,actIndex:r.actIndex,reason});
      return true;
    },
    // Every defeat-terminal fight whose mission row is still live gets its act rewound. The
    // mission owner settles the contract; a settled or absent row leaves the hulk terminal.
    _rewindDefeatedFights(reason,{interrupted=false}={}) {
      const fights=root().fights;
      const active=(ctx.state.missions&&Array.isArray(ctx.state.missions.active)&&ctx.state.missions.active)||[];
      for(const [id,r] of Object.entries(fights)) {
        if(!r||r.bossKilled===true) continue;
        if(r.terminal!=='defeat'&&!(interrupted&&r.terminal==null)) continue;
        const m=active.find(row=>row&&String(row.id)===String(r.fightId));
        if(!m||m.status!=='active') continue;
        system.rewindAct(id,reason,{interrupted});
      }
    },
    _restampBosses() {
      const entities=ctx&&ctx.state&&ctx.state.entities;
      const fights=ctx&&ctx.state&&ctx.state.capitalBossEncounters&&ctx.state.capitalBossEncounters.fights;
      if(!fights||!entities||typeof entities.get!=='function') return 0;
      let stamped=0;
      for(const r of Object.values(fights)) {
        if(!r||r.terminal||r.bossId==null) continue;
        const boss=entities.get(r.bossId);
        if(!boss||boss.alive===false||bossOf(boss)) continue;
        let spec=null;
        try { spec=requireCapitalBossEncounter(r.encounterId); } catch { spec=null; }
        stampBoss(boss,{kind:r.mode==='swarm'?'swarm':'capital',name:(spec&&spec.score&&spec.score.name)||'',
          wave:r.wave,fightId:r.fightId,scoreId:r.encounterId,mode:r.mode});
        stamped+=1;
      }
      return stamped;
    },
    detach(fightId) {
      const store=root(),r=store.fights[String(fightId)];if(!r) return false;
      bindCharacter(r,false);
      if(r.cast) ctx.bus.emit('capitalBoss:telegraphEnd',{fightId:r.fightId,castId:r.cast.id,reason:'detached'});
      // Removal/cleanup of entities is the mission owner’s decision, not ours.
      for(const [k,order] of Object.entries(store.orders)) if(order.fightId===r.fightId) delete store.orders[k];
      thrownMassHits.delete(r.fightId);
      system._clearPlateCover(r);
      delete store.fights[String(fightId)];return true;
    },
    // Uninitialized owner (headless fixtures) serializes nothing — absent-owner semantics.
    serialize() {return ctx?jsonClone(root()):undefined;},
    restore(data) {
      if(!data||data.version!==1||typeof data.fights!=='object'||!data.orders) throw new TypeError('Invalid capital system save');
      const fights={};
      if(Object.keys(data.fights).length>16) throw new TypeError('Capital save exceeds record budget');
      for(const [id,r] of Object.entries(data.fights)) {
        if(!validFightId(id)||id!==r.fightId) throw new TypeError('Capital save identity mismatch');
        fights[id]=restoreCapitalBossFight(r);
        // Older records carry no mode/wave: read them once from the id.
        if(typeof fights[id].mode!=='string') fights[id].mode=fightModeOf(id);
        if(!Number.isInteger(fights[id].wave)) fights[id].wave=fightWaveOf(id);
      }
      ctx.state.capitalBossEncounters={version:1,fights,orders:jsonClone(data.orders)};
      system._restampBosses();
    },
    rebind(fightId,roles) {
      const r=root().fights[String(fightId)];if(!r) throw new Error('Unknown fight to rebind');
      for(const [k,v] of Object.entries(root().orders)) if(v.fightId===r.fightId) delete root().orders[k];
      // Rematerialization is not a same-position promise. Cancel the old world-space shot and
      // grant the normal resume warning; an in-place restore (no rebind) preserves exact timing.
      if(r.cast) ctx.bus.emit('capitalBoss:telegraphEnd',{fightId:r.fightId,castId:r.cast.id,reason:'rebound'});
      r.cast=null;r.recovery=null;r.suspended=true;r.phase='suspended';
      bindCharacter(r,false);
      rebindCapitalBossFight(r,roles);
      bindCharacter(r);
      root().orders[capitalOrderKey(r.bossId)]={fightId:r.fightId,scoreOwnsAttacks:true,suppressStockFire:true,forward:0,brake:true,phase:r.phase};
      for(const w of Object.values(r.wings)) for(const id of w.ids) if(id!=null) root().orders[capitalOrderKey(id)]={fightId:r.fightId,suppressStockFire:true,scoreOwnsAttacks:false};
    },
    destroy() {
      for (const off of unsubs.splice(0)) off();
      if (ctx?.helpers.capitalScreen === capitalScreen) {
        delete ctx.helpers.capitalScreen;
        delete ctx.helpers.callCapitalScreen;
      }
      ctx = null;
    },
  });
  return system;
}
/** Select encounter-specific distance hysteresis without changing time while absent/docked. */
export function capitalBossInRange(record,boss,target) {
  if(!boss||!target) return false;
  // W-2 2026-12-06: a Swarm capital fight never goes quiet at range; the pilot who drifts away
  // finds the fight still running, not a frozen boss.
  if(record.mode==='swarm') return true;
  const s=requireCapitalBossEncounter(record.encounterId).score;
  return Math.hypot(target.pos.x-boss.pos.x,target.pos.z-boss.pos.z)<=
    (record.started&&!record.suspended?s.suspendRadius:s.engageRadius);
}
