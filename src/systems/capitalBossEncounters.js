import { CAPITAL_BOSS_ENCOUNTER_ID, CAPITAL_BOSS_FOREMAN_ENCOUNTER_ID, requireCapitalBossEncounter } from '../data/encounters/capital-boss.js';
import { weaponBurst } from '../data/swarmBossTricks.js';
import { IRON_MAW } from '../data/encounters/capital-boss/iron-maw.js';
import { LAST_ARGUMENT } from '../data/lastArgument.js';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { entityLocalPointToWorld } from '../combat/geometry.js';
import { capitalPlatePull, capitalPlateUnderLine } from '../combat/capitalPlates.js';
import { ironMawRecoveryInstruction, liveSwarmIronMaw, pointSegmentDistanceSquared, readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { spawnSwarmCapitalBallast } from '../missions/capitalBossSpawn.js';
import { createCapitalBossFight,restoreCapitalBossFight,rebindCapitalBossFight,
  bindCapitalBossWing,stepCapitalBossFight,validFightId } from '../combat/capitalBossScore.js';
import { capitalOrderKey } from '../ai/capitalBossOrders.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { SUBSYSTEM_DEFS } from '../data/combatDefs.js';
import { SWARM_BREATH_TICKS, SWARM_RULESET } from '../data/swarmMode.js';
import { SWARM_SPAWN_RETRY_TICKS } from './swarmSafety.js';

// Same thrown-mass part tear missions.js applies to a contract capital. The router there is not
// exported and writes mission params, so a swarm champion — no mission row — emits the same
// combat:routeDamage packet from here. Mission fight ids are ignored, so that path stays the
// missions owner's and is not hit twice.
const THROWN_MASS_SUBSYSTEM_DAMAGE = 40;
const MAW_SOLID_CONTACT_SPEED = 55;
const MAW_RELEASE_WINDOW_S = 6;
const MAW_SUPPLY_WAIT_TICKS = SWARM_BREATH_TICKS + SWARM_SPAWN_RETRY_TICKS + 1;
const CAPITAL_SUBSYSTEM_BY_ID = new Map(SUBSYSTEM_DEFS.map((def) => [def.id, def]));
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
  const def = CAPITAL_SUBSYSTEM_BY_ID.get(subsystemId);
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

const clone=v=>JSON.parse(JSON.stringify(v));
const sort=(a,b)=>a<b?-1:a>b?1:0;
const CAPABILITIES={drive:'drive',weapon:'weapon',sensor:'sensor',tether:'tether_spool',power:'power'};
/** Converts the VERIFIED kernel.capabilities()/helpers.getCombatCapabilities result. */
export function observeCapitalBody(entity,capabilityView=null,previousPos=null) {
  if(!entity) return null;
  const capabilities=capabilityView?.capabilities||{};
  return {id:entity.id,alive:entity.alive!==false,hull:entity.hull,hullMax:entity.hullMax,
    pos:{x:entity.pos.x,z:entity.pos.z},previousPos:previousPos?{...previousPos}:null,
    radius:entity.radius||0,rot:entity.rot||0,
    // Temporary statuses may block an action family without destroying its subsystem.
    blockedActionTags:[...(capabilityView?.blockedActionTags||[])],
    disabled:Object.entries(CAPABILITIES).filter(([k])=>capabilities[k]===false).map(([,v])=>`subsystem_${v}`)};
}
/**
 * Simulation system. Required ports are owned by existing mission/world/lifecycle systems:
 *   observe(record,state,helpers) -> {boss,target,active,targets?}; positions are XZ.
 *   spawnWing(command,record,ctx) -> IDs, synchronously (max two, no retry/reward side effects).
 * No transform, hull, wallet, subsystem, or AI data write occurs here.
 */
export function createCapitalBossEncounters({observe,spawnWing}={}) {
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
  let fedDart = null;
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
  const onSwarmMass=(kind,payload)=>{
    if(!ctx||!payload) return;
    const fights=ctx.state&&ctx.state.capitalBossEncounters&&ctx.state.capitalBossEncounters.fights;
    const entities=ctx.state&&ctx.state.entities;
    if(!fights||!entities||typeof entities.get!=='function') return;
    for(const id of Object.keys(fights)){
      if(typeof id!=='string'||!id.startsWith('swarm:')) continue;
      const record=fights[id];
      if(!record||record.terminal) continue;
      // Iron Maw's part strikes belong to physical contact. Aiming only identifies a destination.
      if(record.encounterId===CAPITAL_BOSS_ENCOUNTER_ID) continue;
      if(!swarmChampionMassHit(kind,payload,record.bossId)) continue;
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
    const attempt = held ? mawLineAttempt(body, record, attachment.id) : mawLineAttempts.get(body);
    if (attempt?.record !== record || attempt.spent) return;
    if (!held && (attempt.releaseTime == null || state.simTime - attempt.releaseTime > MAW_RELEASE_WINDOW_S)) return;
    attempt.spent = true;
    routeSwarmThrownMass(record, boss);
  };
  const settleMawFeeding = (receipt) => {
    const { state } = ctx;
    if (receipt.trigger !== 'iron_maw_mouth' || !fedDart
        || receipt.entityId !== fedDart.body.id || receipt.occupantGeneration !== fedDart.body.occupantGeneration) return;
    const { record, recovery, boss } = fedDart;
    fedDart = null;
    if (liveSwarmIronMaw(state) !== record || record.recovery !== recovery
        || state.entities.get(boss.id) !== boss || !boss.alive) return;
    const exposure = IRON_MAW.score.beats.find((beat) => beat.id === recovery.beatId)?.expose;
    if (!exposure) return;
    const extendedUntil = recovery.startedAt + 2 * exposure.durationTicks;
    record.nextAt = Math.max(record.nextAt, extendedUntil);
    ctx.helpers.routeCombatDamage({
      attackerId: state.playerId, targetId: boss.id,
      packet: { channels: {}, statuses: [{ id: exposure.status, stacks: 1, durationTicks: extendedUntil - record.clock }], flags: {} },
      origin: { kind: 'capital_exposure', id: record.fightId },
    });
    ctx.bus.emit('toast', { text: 'Detonator inside. The Maw stays exposed.', kind: 'info', ttl: 3 });
  };
  const onMawSupplyAdmitted = (materialization) => {
    const supply = materialization?.mawSupply;
    if (!supply) return;
    const { state } = ctx;
    const record = liveSwarmIronMaw(state);
    if (!record || state.run.wave !== 5 || state.run.ruleset !== SWARM_RULESET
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
  const isSpentDetonator = body => ctx.registry?.get('impulseCharges')?.isDetonatorSpent?.(body) === true;
  const mawCounter = () => ironMawRecoveryInstruction(ctx.state, isSpentDetonator);
  const publishMawCounter = record => {
    if (record?.fightId === 'swarm:w5' && record.encounterId === CAPITAL_BOSS_ENCOUNTER_ID
        && record.phase === 'recovery' && record.recovery && !record.recovery.mawFed) {
      record.recovery.mawCounter = mawCounter();
    }
  };
  const runCommand=(c,r)=>{
    const store=root();
    if (r.fightId === 'swarm:w5' && r.encounterId === CAPITAL_BOSS_ENCOUNTER_ID
        && (c.type === 'telegraph' || c.type === 'recovery')
        && IRON_MAW.score.beats.some((beat) => beat.id === c.beatId && beat.expose)) {
      if (c.type === 'telegraph') r.mawSupplyTell = true;
      else c.mouthLine = `${IRON_MAW.swarmMouth.recoveryTitle}. ${mawCounter()}`;
    }
    if(c.type==='order') {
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
      const ids=spawnWing(c,r,ctx);
      if(!Array.isArray(ids)) throw new TypeError('spawnWing must synchronously return a bounded ID array');
      bindCapitalBossWing(r,c.wing.id,ids);
      for(const id of ids) if(id!=null) store.orders[capitalOrderKey(id)]={fightId:r.fightId,scoreOwnsAttacks:false,suppressStockFire:true};
      const bark=typeof c.wing?.bark==='string'?c.wing.bark.trim():'';
      if(bark) {
        const say=ctx.helpers.voice?.say;
        if(say) say.call(ctx.helpers.voice,{channel:'chatter',text:bark,kind:'info',ttl:4,id:`capital-wing:${r.fightId}:${c.wing.id}`});
        else ctx.bus.emit('toast',{text:bark,kind:'info',ttl:4,channel:'capitalBoss'});
      }
    } else if(c.type==='voice') {
      const say=ctx.helpers.voice?.say;
      if(say) say.call(ctx.helpers.voice,{channel:c.priority,text:c.text,kind:'info',ttl:4,id:`capital:${r.fightId}`});
      else ctx.bus.emit('toast',{text:c.text,kind:'info',ttl:4});
    }
    // GOLD-COLOSSI: entering an act tears the plates whose shedOnAct is the act that just
    // ended — the rope is the faster route; the act shed guarantees the ladder.
    if(c.type==='actChanged') system._shedPlatesForAct(r,c.index);
    // Presentation/telemetry are facts; they are not a second executor for damage or spawns.
    ctx.bus.emit(`capitalBoss:${c.type}`,c);
  };
  const system={
    name:'capitalBossEncounters',
    trySwarmMawIntake(body) {
      const { state } = ctx;
      const attempt = mawLineAttempts.get(body);
      if (!body?.alive || attempt?.releaseTime == null || attempt.spent
          || state.simTime - attempt.releaseTime > MAW_RELEASE_WINDOW_S) return null;
      const mouth = readIronMawMouth(state, mawMouth);
      if (mouth?.fight !== attempt.record || state.entities.get(body.id) !== body) return null;
      const { boss, fight, forwardX, forwardZ } = mouth;
      const closing = (boss.vel.x - body.vel.x) * forwardX + (boss.vel.z - body.vel.z) * forwardZ;
      if (closing < MAW_SOLID_CONTACT_SPEED) return null;
      const reach = mouth.radius + body.radius;
      if (pointSegmentDistanceSquared(mouth, body.prevPos || body.pos, body.pos) > reach * reach) return null;

      const charges = ctx.registry?.get('impulseCharges');
      if (body.data?.detonator && !charges?.isDetonatorSpent?.(body)) {
        const blastOffset = boss.radius * IRON_MAW.swarmMouth.blastOffset;
        const blastPoint = { x: boss.pos.x + forwardX * blastOffset, z: boss.pos.z + forwardZ * blastOffset };
        if (!charges?.queueMawDetonator?.(body, blastPoint, state.playerId)) return null;
        fedDart = { body, record: fight, boss, recovery: fight.recovery };
        fight.recovery.mawFed = true;
      } else {
        const speed = closing * IRON_MAW.swarmMouth.returnSpeedScale;
        if (!queuePhysicsImpulse(body, {
          x: (boss.vel.x + forwardX * speed - body.vel.x) * body.mass,
          z: (boss.vel.z + forwardZ * speed - body.vel.z) * body.mass,
        }, { actorId: boss.id, tag: 'iron_maw_spit', appliedTick: state.tick })) return null;
        ctx.bus.emit('toast', { text: 'Iron Maw spat your throw back.', kind: 'warn', ttl: 2 });
      }
      attempt.spent = true;
      return boss.id;
    },
    init(context) {
      if(ctx) throw new Error('Capital boss system already initialized');
      if(!context?.state||!context.bus?.on||!context.bus?.emit||!context.helpers?.routeCombatDamage)
        throw new TypeError('Initialize after combat kernel helpers and the event bus');
      ctx=context;root();
      const listen=(event,fn)=>{const off=ctx.bus.on(event,fn);if(typeof off==='function') unsubs.push(off);
        else if(typeof ctx.bus.off==='function') unsubs.push(()=>ctx.bus.off(event,fn));};
      listen('game:newGame',()=>{
        ctx.state.capitalBossEncounters={version:1,fights:{},orders:{}};
        thrownMassHits.clear();
        fedDart = null;
      });
      listen('capitalBoss:start',p=>system.start(p));
      listen('capitalBoss:detach',p=>system.detach(p.fightId));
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
      // SWARM-BOSSES-1 — the Mirrorjaw's trick record. Every fight runs its authored score;
      // only the Foreman's score carries a beat authored `packetSource: 'mirror'`, and the
      // score asks this record at fire time. A gun hit writes the copy; a thrown body's
      // collision origin never does, which is the whole "it cannot copy a rock" rule.
      listen('combat:damage',p=>{
        if(!p||p.targetId==null||!p.origin||p.origin.kind!=='weapon') return;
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
      listen('detonator:detonated', receipt => {
        if (receipt.trigger === 'iron_maw_mouth') settleMawFeeding(receipt);
        // Detonation happens after the score step. Refresh this same opening
        // before its worker projection can advertise an already spent payload.
        else publishMawCounter(liveSwarmIronMaw(ctx.state));
      });
      // Row 463 retry act: a player defeat ends the score in 'defeat' and the terminal record is
      // never stepped again — a returning player used to find a permanently silent, braked boss
      // that still completed the mission when shot. Player respawn rewinds every such fight whose
      // mission is still active; a save:loaded heal covers older saves written mid-defeat.
      // Recovery also rewinds a fight the death INTERRUPTED before the score stepped to 'defeat':
      // when the boss's own authored hit lands the kill inside the score's step, the after-action
      // screen pauses the sim before the next tick, so the record is still live at the berth.
      listen('player:respawn',()=>system._rewindDefeatedFights('recovery',{interrupted:true}));
      listen('save:loaded',()=>{
        const player=ctx.state.entities&&typeof ctx.state.entities.get==='function'
          ?ctx.state.entities.get(ctx.state.playerId):null;
        // Heal only over a live hull: a missing player or an open wreck (recovery pending) waits
        // for player:respawn instead of re-arming a fight against a dead target.
        if(!player||player.alive===false||(player.flags&&player.flags.defeated)) return;
        system._rewindDefeatedFights('save_loaded');
      });
    },
    start({encounterId,fightId,bossId,targetId,mirror=1}) {
      if(!validFightId(fightId)) throw new TypeError('Invalid fight id');
      const store=root(),id=fightId,old=store.fights[id];
      // A swarm champion's hull is already on the field. The throw-mass is not. The ledger
      // keeps a second start from doubling rocks, including ones the player already spent.
      const placeSwarmBallast=(liveBossId)=>{
        if(typeof id!=='string'||!id.startsWith('swarm:')) return;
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
      store.fights[id]=r;
      bindCharacter(r);
      // Close the stock-fire gate BEFORE the first AI tick, not on the first authored cast.
      store.orders[capitalOrderKey(bossId)]={fightId:id,scoreOwnsAttacks:true,suppressStockFire:true,forward:0,brake:true,phase:'intro'};
      placeSwarmBallast(bossId);
      return r;
    },
    update(_dt,state=ctx?.state) {
      if(!ctx||state!==ctx.state) throw new TypeError('Capital system GameState mismatch');
      for(const id of Object.keys(root().fights).sort(sort)) {
        const r=root().fights[id];
        // A finished fight pays for no plate: the cover drops with the score (a rewind re-stamps it).
        if(r.terminal) { system._clearPlateCover(r,state); continue; }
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
        for(const c of stepCapitalBossFight(r,{...o,
          boss:r.bossKilled?{id:r.bossId,alive:false,hull:0}:o.boss,
          target:r.targetKilled?{id:r.targetId,alive:false,hull:0}:o.target,
          canStartCast:r.fightId==='swarm:w5'&&r.encounterId===CAPITAL_BOSS_ENCOUNTER_ID
            &&state.run?.ruleset===SWARM_RULESET?canStartMawCast:undefined,
          tick:state.tick,simTime:state.simTime})) runCommand(c,r);
        const clock=previous||{};
        clock.tick=r.lastTick;clock.simTime=state.simTime;clock.world=state.world;
        clock.sector=state.world?.currentSectorId;clock.enterSerial=state.world?.enterSerial;
        clock.restore=state.contextRestoreSeq;clock.boss=boss;clock.bossLife=boss?.occupantGeneration;
        clock.target=target;clock.targetLife=target?.occupantGeneration;
        if(!previous) scoreClocks.set(r,clock);
        system._stepPlates(r,state);
        publishMawCounter(r);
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
    // A capital is roped at its centre of mass, so the latch contact point names no plate; the
    // plate under the line is the one facing the pilot (src/combat/capitalPlates.js).
    _plateLatchNear(plateSpec, boss, attachment) {
      if(!plateSpec || !boss || !attachment) return false;
      const owner = ctx.state.entities && ctx.state.entities.get(attachment.ownerId);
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
      this._stampPlateCover(r, boss);
      const attachment = this._playerAttachmentOn(boss.id, state);
      // Raw line force as a fraction of a starter hull's full-burn pull — never tensionEstimate,
      // which is load against the near-unbreakable break rating and never leaves ~1e-3.
      const tension = capitalPlatePull(attachment);
      for (const rec of r.plates) {
        if(!rec || !rec.attached) continue;
        const spec = this._plateSpec(r, rec.id);
        if(!spec) { rec.attached = false; continue; }
        const strained = !!(attachment && tension >= spec.holdTension
          && this._plateLatchNear(spec, boss, attachment));
        rec.strainTicks = strained ? (rec.strainTicks | 0) + 1 : 0;
        if(rec.strainTicks >= 30) {
          this._tearPlate(r, boss, rec, spec, { attachment, cause: 'tether' });
        }
      }
    },
    _tearPlate(r, boss, rec, spec, { attachment = null, cause = 'tether' } = {}) {
      if(!rec || !rec.attached) return null;
      rec.attached = false; rec.strainTicks = 0;
      const spawn = ctx.helpers && ctx.helpers.spawnEntity;
      const world = this._plateAnchorWorld(spec, boss);
      const player = ctx.state.entities && ctx.state.entities.get(attachment && attachment.ownerId);
      // Separation runs down the line for a rope tear, radially off the boss for an act shed.
      let dx = world.x - boss.pos.x, dz = world.z - boss.pos.z;
      if(attachment && player && player.pos) { dx = world.x - player.pos.x; dz = world.z - player.pos.z; }
      const d = Math.hypot(dx, dz) || 1;
      const plate = spawn && spawn({
        type: 'wreck',
        // Campaign salvage belongs to this sector, not the mission-pinned boss. Swarm
        // slabs remain arena-owned and never enter the campaign world-record bag.
        ...(!r.fightId.startsWith('swarm:') ? { homeSectorId: boss.homeSectorId
          || boss.data?.homeSectorId || ctx.state.world?.currentSectorId } : {}),
        pos: { x: world.x, z: world.z },
        vel: { x: Number(boss.vel && boss.vel.x) || 0, z: Number(boss.vel && boss.vel.z) || 0 },
        radius: spec.radius, mass: spec.mass,
        hull: 1, hullMax: 1, collides: true,
        physicsBody: { radius: spec.radius, dynamic: true },
        data: {
          kind: 'wreck', label: spec.label, scanLabel: spec.label, name: spec.label,
          masslineTetherable: true,
          capitalPlate: { fightId: r.fightId, bossId: r.bossId, plateId: spec.id, covers: spec.covers },
          identityKey: `capital_plate:${r.fightId}/${spec.id}`,
          // The aftermath package keeps a torn plate reading as a boss part, not generic
          // debris — the same render path fracture pieces use. Row 547 lets a plate name its
          // own authored piece (a door reads as a cargo module, an emitter as a turret); the
          // armor slab stays the default.
          fractureVisual: { partId: spec.partId || 'place_aftermath_aft_armor_slab', label: spec.label },
          fractureVictimRadius: Number(boss.radius) || null,
          loot: [], salvagePool: { cmdty_scrap_metal: 2 }, salvageTimeLeft: 8,
        },
      });
      if(plate) {
        queuePhysicsImpulse(plate, { x: (dx / d) * spec.mass * 12, z: (dz / d) * spec.mass * 12 },
          { tag: 'capital_plate_tear', tick: ctx.state.tick, externalEffect: true });
      }
      // The player's line moves onto the freed slab through the sanctioned cut+create path —
      // never a silent rebind of a live joint.
      if(plate && attachment && cause === 'tether') {
        const svc = this._attachmentService();
        if(svc) {
          svc.cut(attachment.id, attachment.ownerId, 'capital_plate_tear');
          // The player's OWN line moves to the slab: keep its def (a specialist massline is a
          // different contract than tether_standard — its own break rating, spring, and the
          // readers that key on defId) plus its controller and control mode. Both ends at
          // centre of mass — the same anchors a player latch on a dynamic wreck uses.
          svc.create({ defId: attachment.defId || 'tether_standard', ownerId: attachment.ownerId,
            targetId: plate.id,
            ...(attachment.controllerId != null ? { controllerId: attachment.controllerId } : {}),
            ...(typeof attachment.controlMode === 'string' ? { controlMode: attachment.controlMode } : {}),
            sourceWorld: player && player.pos ? { x: player.pos.x, y: 0, z: player.pos.z } : undefined,
            targetWorld: { x: plate.pos.x, y: 0, z: plate.pos.z } });
        }
        // The rope tear names itself in the boss toast lane, the same receipt the act shed gets.
        const name = (requireCapitalBossEncounter(r.encounterId).score || {}).name || 'the boss';
        ctx.bus.emit('toast', {
          text: `You tear ${name}'s ${spec.label} free.`,
          kind: 'info', ttl: 4, channel: 'capitalBoss',
        });
      }
      this._stampPlateCover(r, boss);
      ctx.bus.emit('capitalBoss:plateTorn', {
        fightId: r.fightId, bossId: r.bossId, plateId: spec.id, label: spec.label,
        covers: spec.covers, cause, entityId: plate && plate.id != null ? plate.id : null,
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
            text: `${name} sheds its ${spec.label}.`,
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
      if(typeof r.fightId==='string'&&r.fightId.startsWith('swarm:')) return false;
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
    serialize() {return ctx?clone(root()):undefined;},
    restore(data) {
      if(!data||data.version!==1||typeof data.fights!=='object'||!data.orders) throw new TypeError('Invalid capital system save');
      const fights={};
      if(Object.keys(data.fights).length>16) throw new TypeError('Capital save exceeds record budget');
      for(const [id,r] of Object.entries(data.fights)) {
        if(!validFightId(id)||id!==r.fightId) throw new TypeError('Capital save identity mismatch');
        fights[id]=restoreCapitalBossFight(r);
      }
      ctx.state.capitalBossEncounters={version:1,fights,orders:clone(data.orders)};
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
    destroy() {for(const off of unsubs.splice(0)) off();ctx=null;},
  };
  return system;
}
/** Select encounter-specific distance hysteresis without changing time while absent/docked. */
export function capitalBossInRange(record,boss,target) {
  if(!boss||!target) return false;
  const s=requireCapitalBossEncounter(record.encounterId).score;
  return Math.hypot(target.pos.x-boss.pos.x,target.pos.z-boss.pos.z)<=
    (record.started&&!record.suspended?s.suspendRadius:s.engageRadius);
}
