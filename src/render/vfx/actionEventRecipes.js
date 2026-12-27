import { successfulPickupAmount } from '../../core/pickupAcceptance.js';
import { finite } from '../../core/math.js';
import { WORLD_CUE_ACTION_RECIPE, resolveWorldCueReceipt } from './worldCueRecipes.js';

import { powerIdentity } from '../../data/vfxProfiles.js';

const veil = powerIdentity('cloak').picture;

// Rescue is green, ransom amber, loss red. Lost is the sim outcome "abandoned".
const SURVIVOR_POD_RETIRE = Object.freeze({
  // Capture's hooks seat first, then its paired inward folds answer in one beat.
  rescued: { verb: 'catch', primitive: 'capture', color: 0x7dcea0, life: 0.72, continuous: false },
  ransomed: { verb: 'command', primitive: 'induction', color: 0xe2b15a, life: 0.72, continuous: false },
  abandoned: { verb: 'disrupt', primitive: 'induction', color: 0xc45b4a, life: 0.72, continuous: false },
  // A seizure, not a rescue: the captor's grapple filament latches from its own hull onto the
  // pod's last point (a connection, not a glow), in pirate ember — warmer and harder than the
  // amber ransom or the dull red of a pod left to die.
  captured: { verb: 'latch', primitive: 'connection', color: 0xe0623a, life: 0.9, continuous: false },
});
export { SURVIVOR_POD_RETIRE };
// Extra responses consume confirmed simulation receipts. Resolving a receipt here is
// cosmetic only: never discover collisions, change a body, or fabricate a successful action.
export const ADDITIONAL_ACTION_VFX_RECIPES = Object.freeze({
  'presentation:cue': WORLD_CUE_ACTION_RECIPE,
  // A phase receipt only retires/continues an existing committed lane; it never spawns an effect.
  'ai:doctrinePhase': {verb:'command',primitive:'induction',color:0xf4b484,life:.1,continuous:false},
  'ai:telegraph': {verb:'command',primitive:'induction',color:0xf4b484,life:1.6,continuous:false,
    variants:{
      engine_flare:{verb:'ignition',primitive:'compression',color:0xeac891,life:1.6},
      attach_spool:{verb:'catch',primitive:'capture',color:0x82cce6,life:1.6,surfaceCapture:true,surfaceWork:true},
      weapon_charge:{verb:'command',primitive:'induction',color:0xe8ae76,life:1.6,surfaceWork:true},
      // Fuse-lit kamikaze: a hot ignition burn on the hull itself, not a muzzle glow.
      detonator_fuse:{verb:'ignition',primitive:'compression',color:0xff5030,life:1.6,surfaceWork:true},
      // The remaining telegraph kinds (FB-016): each names the force that lands, on the same
      // vocabulary — repulsor push for the salted wake, a wells-capture spool for the anchor
      // field, shield-sheen for the curtain, a dim induction for the unseen lock.
      wake_mines:{verb:'fling',primitive:'pressure',color:0xffb98b,life:1.6},
      field_spool:{verb:'catch',primitive:'capture',color:0x39d0ff,life:1.6},
      pd_curtain:{verb:'cool',primitive:'deposition',color:0x83aefa,life:1.6,surfaceWork:true},
      sensor_ghost:{verb:'command',primitive:'induction',color:0x9db8d8,life:1.6},
      broadside_charge:{verb:'command',primitive:'induction',color:0xff8a5c,life:2.4,surfaceWork:true},
      swarmer_vent:{verb:'fling',primitive:'pressure',color:0xffb98b,life:2.0,surfaceWork:true},
      broadside_desperation:{verb:'command',primitive:'induction',color:0xff5c48,life:2.8,surfaceWork:true},
      pirate_stalk:{verb:'ignition',primitive:'compression',color:0xc97e5a,life:1.6},
      scan_sweep:{verb:'command',primitive:'induction',color:0x85d0da,life:1.6},
      return_fire_warning:{verb:'ignition',primitive:'compression',color:0xffc08a,life:1.4},
      attackRun:{verb:'ignition',primitive:'compression',color:0xeac891,life:1.6},
      alphaStrike:{verb:'command',primitive:'induction',color:0xe8ae76,life:1.6},
      // Kilnback: the furnace in its nose building heat — a hot ignition on the hull, held longer than a fuse.
      furnace_preheat:{verb:'ignition',primitive:'compression',color:0xff7a3a,life:2.4,surfaceWork:true},
      // Mothlight: the six-petal iris is the real gun; the lights only drift. A cold induction on the iris.
      mothlight_iris:{verb:'command',primitive:'induction',color:0xcdb8ff,life:1.8,surfaceWork:true},
      // Adjudicator 44-C: a lawful seal declared on the lane — the same official teal as the
      // scan/patrol family, held on the declaring hull's emitters.
      lawful_interdict:{verb:'command',primitive:'induction',color:0x85d0da,life:1.8,surfaceWork:true},
      // Reaver reinforcement call: the amber-over-crimson signal flare on the calling hull —
      // the hottest, longest telegraph in the family so the caller is impossible to miss.
      pack_call:{verb:'ignition',primitive:'compression',color:0xff8a3c,life:2.2,surfaceWork:true},
    }},
  'ai:flee': {verb:'vent',primitive:'compression',color:0xdcb99d,life:.85,continuous:false},
  'ai:formationBroken': {verb:'disrupt',primitive:'induction',color:0xe2a983,life:.8,surfaceWork:true,continuous:false},
  'player:scannedByPatrol': {verb:'command',primitive:'induction',color:0x85d0da,life:1,surfaceWork:true,continuous:false},
  // BREAK RANGE answers on the running hull: a drive flare at the exhaust, not the scan's
  // induction paint it interrupts.
  'customs:breakScan': {verb:'ignition',primitive:'compression',color:0xffc08a,life:.9,surfaceWork:true,continuous:false},
  'heat:changed': {verb:'catch',primitive:'capture',color:0xf1ac76,life:1,surfaceWork:true,surfaceCapture:true,continuous:false},
  // Route handoff: the travel drive yields to the local autopilot — a counter-thrust vent for a
  // direct brake, a re-lit mains burn when the solution calls for the flip. bestMode selects.
  'nav:routeBrake': {verb:'vent',primitive:'compression',color:0x9fc8ee,life:.8,surfaceWork:true,continuous:false,
    variants:{
      flipBurn:{verb:'ignition',primitive:'compression',color:0xffc08a,life:.9,surfaceWork:true},
    }},
  // Foundry ballast only reports the final seating, with no section or progress stream.
  'machine:workpiecePlaced': {verb:'arm',primitive:'capture',surfaceCapture:true,color:0xffcf84,life:.75,continuous:false},
  'salvage:cutComplete': {verb:'grind',primitive:'deposition',color:0xf3c286,life:.85,surfaceWork:true,continuous:false},
  'salvage:completed': {verb:'harvest',primitive:'deposition',color:0xc9ba98,life:1.2,continuous:false},
  'pickup:collected': {verb:'transfer',primitive:'connection',color:0x75edbd,life:.20,continuous:false},
  // A confirmed point-defence kill answers at the missile's own point — a brief disrupt/
  // induction contact spark, not a kill burst. The target is already dead when this lands.
  'pds:intercept': {verb:'disrupt',primitive:'induction',color:0xffd9a0,life:.22,continuous:false},
  'countermeasure:deployed': { verb:'fling', primitive:'pressure', color:0xdde7bb, life:1.15,
    variants:{
      chaff:{verb:'fling',primitive:'pressure',color:0xdde7bb,life:1.15},
      ecm:{verb:'disrupt',primitive:'induction',color:0xa791ff,life:.85},
      decoy:{verb:'vent',primitive:'compression',color:0xffb977,life:1.4},
    } },
  // PowerFx owns the blast. Modifiers add a mechanical response only.
  'charge:combo': {verb:'catch',primitive:'capture',color:0xffdc93,life:.34,variants:{
    anchorKick:{verb:'arm',primitive:'capture',color:0x85e2df},
    slingBomb:{verb:'catch',primitive:'capture',surfaceCapture:true,color:0xffca86},
    tailPop:{verb:'shove',primitive:'pressure',color:0xaedfff},
  }},
  'charge:stuck': {verb:'catch',primitive:'capture',color:0xf1d394,life:.55},
  'charge:armed': {verb:'arm',primitive:'capture',color:0xffa557,life:.75},
  'massline:snareCaught': {verb:'latch',primitive:'connection',color:0x76efd1,life:.8},
  'tether:reelPump': {verb:'transfer',primitive:'connection',color:0x72cfff,life:.55},
  'tether:snapCatch': {verb:'catch',primitive:'capture',color:0x9effd3,life:.8},
  'weapons:inertialShunt': {verb:'shove',primitive:'pressure',color:0xc4d8ff,life:.8},
  'cargo:volatileCorrosive': {verb:'grind',primitive:'deposition',color:0xbdde6d,life:1.1},
  'cargo:volatileCryo': {verb:'cool',primitive:'deposition',color:0x8fe1fa,life:1.3},
  'cloak:engaged': veil.engage,
  'cloak:dropped': veil.drop,
  // A fade-out is a slow shimmer. The pilot's drop stays the short cut above.
  'cloak:faded': veil.fade,
  'weapons:momentumSinkPlanted': {verb:'catch',primitive:'capture',color:0xff9d48,life:.55,continuous:false},
  'weapons:momentumSinkReleased': {verb:'fling',primitive:'pressure',color:0xfff0bf,life:.4,continuous:false},
  'optic:contact': {verb:'disrupt',primitive:'induction',color:0x8aaed3,life:.26,variants:{
    prism:{primitive:'connection',color:0x37caff,life:.35},
    reflect:{color:0xbdeaff,life:.19},
  }},
  'optic:rekindled': {verb:'harvest',primitive:'deposition',color:0xecf4ff,life:1},
  'beacon:deployed': {verb:'command',primitive:'induction',color:0x80ead8,life:1.1},
  // A warded shot's sheet lies on the aimed hull, along the hit that was absorbed.
  'combat:warded': {verb:'cool',primitive:'deposition',color:0x8fe1fa,life:.5,continuous:false},
  // The snap is a short cut on the mine. The shove is the blast that follows it.
  'mines:triggered': {verb:'cut',primitive:'connection',color:0xffe08a,life:.18,continuous:false},
  'mines:detonated': {verb:'shove',primitive:'pressure',color:0xff8a4a,life:.45,continuous:false},
  // The pod body is disposed in the same turn, so the mark is the receipt point, not the mesh.
  'survivorPod:resolved': {verb:'disrupt',primitive:'induction',color:SURVIVOR_POD_RETIRE.abandoned.color,life:.72,continuous:false,
    variants:{
      rescued:SURVIVOR_POD_RETIRE.rescued,
      ransomed:SURVIVOR_POD_RETIRE.ransomed,
      abandoned:SURVIVOR_POD_RETIRE.abandoned,
      captured:SURVIVOR_POD_RETIRE.captured,
    }},
  // A kilnback field has no hull to blame: the burn itself primes on the hull it is cooking.
  'fields:thermalHit': {verb:'prime',primitive:'capture',color:0xff8a4a,life:.5,continuous:false},
  // The hunter visibly stands down when the pod errand ends; the reason rides as the kind.
  'survivorPod:huntEnded': {verb:'cool',primitive:'deposition',color:0x9fc4d4,life:.6,continuous:false},
  // Anvil custody moves hull to hull: a transfer bead along the pair, not a market toast.
  'traffic:anvilTransfer': {verb:'transfer',primitive:'connection',color:0xb4e0c0,life:.6,continuous:false},
  // A discovery has no honest world anchor yet: it ticks at the player's own instrument.
  'formation:discovered': {verb:'survey',primitive:'induction',color:0x9fd4e8,life:.55,continuous:false},
  // Swapping holds with a parked hull answers on the player's hull, units named in the receipt.
  'cargo:parkedTransfer': {verb:'transfer',primitive:'connection',color:0xd8c49a,life:.55,continuous:false},
  // Departure is the cradle run backwards: a vent along the nose, not a second inbound chevron.
  'dock:undocked': {verb:'vent',primitive:'compression',color:0xc8dff5,life:.7,continuous:false},
  // Cargo leaves along the ship's impulse. The receipt supplies the point; the sim event does not.
  'cargo:jettisoned': {verb:'fling',primitive:'pressure',color:0xd8c49a,life:.55,continuous:false},
  'planet:plungeStage': {verb:'ignition',primitive:'compression',color:0xff8a5c,life:.8,continuous:false},
  'planet:recoveryBurn': {verb:'ignition',primitive:'compression',color:0xffb070,life:.7,continuous:false,
    variants:{ off:{verb:'cool',primitive:'deposition',color:0x8aa4c0,life:.4} }},
  'planet:collector': {verb:'harvest',primitive:'deposition',color:0xc9e6a0,life:.6,continuous:false,
    variants:{ off:{verb:'cool',primitive:'deposition',color:0x8aa4b8,life:.35} }},
  // A refused deposit is a cool surface, never a toast.
  'planet:harvestDenied': {verb:'cool',primitive:'deposition',color:0x9bb7c9,life:.45,continuous:false},
  // FB-009 — the signature verb's thirteen receipts reach the picture. One row per bus event the
  // Massline already emits, each naming the verb it already is (link, cut, end, share, snap,
  // rebound). No new physics, no new presentation channel: this table is auto-subscribed by
  // vfx.js via ACTION_VFX_EVENTS. Denials are FB-070's; these are the affirmative receipts.
  // The bridle link draws the shared filament between its two endpoints...
  'massline:bridleLinked': {verb:'latch',primitive:'connection',color:0x76efd1,life:.8,continuous:false},
  // ...a deliberate bridle cut flashes the severed pair...
  'massline:bridleCut': {verb:'cut',primitive:'connection',color:0xffd9a0,life:.4,continuous:false},
  // ...an ended bridle cools off the player's hull (the mirror is already gone when it fires)...
  'massline:bridleEnded': {verb:'cool',primitive:'deposition',color:0x9fc4d4,life:.6,continuous:false},
  // ...a selected bridle endpoint is a command mark on that body...
  'massline:bridleEndpointSelected': {verb:'command',primitive:'induction',color:0x85d0da,life:.7,continuous:false},
  // ...a setup that ends without linking withdraws quietly...
  'massline:bridleSetupEnded': {verb:'cool',primitive:'deposition',color:0x8aa4b8,life:.5,continuous:false},
  // ...the cadence phase change rides the reel-transfer family, kind = phase...
  'massline:cadenceChanged': {verb:'transfer',primitive:'connection',color:0x72cfff,life:.4,continuous:false},
  // ...NPC counterplay cuts with the cutter's own hostile amber...
  'massline:npcCounterplay': {verb:'cut',primitive:'connection',color:0xff8a5c,life:.5,continuous:false},
  // ...the player's sweep severing an NPC line flashes the authored contact point in the
  // sweep's teal; a hostile blade severing the player's line flashes the cut span amber...
  'massline:npcLineCut': {verb:'cut',primitive:'connection',color:0x9effd3,life:.45,continuous:false},
  'massline:playerLineCut': {verb:'cut',primitive:'connection',color:0xffb98b,life:.5,continuous:false},
  // ...a shared ΔV is a transfer bead along the rope...
  'chain:tetherShare': {verb:'transfer',primitive:'connection',color:0xb4e0c0,life:.5,continuous:false},
  // ...a whip snap flings the stored energy at the released mass...
  'tether:whipSnap': {verb:'fling',primitive:'pressure',color:0xfff0bf,life:.4,continuous:false},
  // ...a rebound is a short vent on the re-caught body...
  'tether:rebound': {verb:'vent',primitive:'compression',color:0x9ad0c4,life:.35,continuous:false},
  // ...and a web link runs a bead along the new strand.
  'web:linked': {verb:'latch',primitive:'connection',color:0x82cce6,life:.5,continuous:false},
  // FB-010 — the two deployable edges that had a voice-shaped hole in the picture: the snare's
  // arm tick on its anchor pair, and the seed's collapse warning on the seed itself (the body
  // despawns on `collapsed`; `collapsing` is the beat the player is standing on).
  'massline:snareArmed': {verb:'arm',primitive:'capture',color:0xffa557,life:.75,continuous:false},
  'massSeed:collapsing': {verb:'disrupt',primitive:'induction',color:0xff5030,life:.7,continuous:false},
  // FB-013 — the two heads whose defining moment had no receipt at all: the tractor's capture
  // (a catch on the taken body) and the frame coupler's rigid lock (a latch along the pair).
  'tether:tractorCapture': {verb:'catch',primitive:'capture',color:0x87caff,life:.6,surfaceCapture:true,continuous:false},
  'tether:couplerLock': {verb:'latch',primitive:'connection',color:0x9bdfff,life:.55,continuous:false},
  // Worldfeel — a developed rock refuses the beam, a hull skims a face, cargo heat changes stage.
  // continuous:false so reduced-motion's one-shot path is the picture, not a held loop.
  'mining:beamLocked': {verb:'catch',primitive:'capture',color:0xffb35c,life:.35,continuous:false,surfaceWork:true},
  'flight:sweptHull': {verb:'grind',primitive:'deposition',color:0xffac52,life:.22,continuous:false},
  'cargo:volatileExposed': {verb:'disrupt',primitive:'induction',color:0xffb35c,life:.7,continuous:false,
    variants:{
      warming:{verb:'catch',primitive:'capture',color:0xe2b15a,life:.55,continuous:false},
      critical:{verb:'disrupt',primitive:'induction',color:0xff6a3a,life:.8,continuous:false},
      venting:{verb:'fling',primitive:'pressure',color:0xff5030,life:.45,continuous:false},
    }},
});

const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.z);
const body = (state,id) => state.entities?.get?.(id);
const atHeight = (x,z,y) => Number.isFinite(y) ? {x,y,z} : {x,z};
const copyPoint = p => atHeight(p.x,p.z,p.y);

/** Validated committed-run geometry carried by the actual telegraph, not an inferred target. */
export function committedAttackLaneReceipt(name, p, state) {
  if (name !== 'ai:telegraph' || p?.kind !== 'engine_flare' || p.phase !== 'engine_flare') return null;
  const source = body(state, p.entityId), target = body(state, p.targetId), line = p.attackLine, aim = p.aimCommit;
  if (p.doctrineId === 'interceptor_flyby' || p.doctrineId === 'brawler_commit') {
    if (!source || source.alive === false || !point(source.pos)
      || !target || target.alive === false
      || !Number.isSafeInteger(p.sourceGeneration) || source.occupantGeneration !== p.sourceGeneration
      || !Number.isSafeInteger(p.targetGeneration) || target.occupantGeneration !== p.targetGeneration
      || !Number.isInteger(p.tick) || !Number.isInteger(aim?.untilTick) || aim.untilTick <= p.tick
      || (Number.isInteger(state.tick) && state.tick > aim.untilTick)
      || !Number.isFinite(line?.heading) || !Number.isFinite(line?.range) || line.range <= 0 || line.range > 2000
      || !Number.isFinite(aim?.bearing) || !Number.isFinite(aim?.capRad) || aim.capRad <= 0 || aim.capRad >= Math.PI / 2
      || Math.abs(Math.atan2(Math.sin(line.heading-aim.bearing), Math.cos(line.heading-aim.bearing))) > 1e-6) return null;
    return { sourceGeneration:p.sourceGeneration, targetId:p.targetId, target,
      targetGeneration:p.targetGeneration, startTick:p.tick, untilTick:aim.untilTick,
      bearing:aim.bearing, capRad:aim.capRad, range:line.range, aimCommit:aim };
  }
  // CW-TELLS (INV-21 item 3): every OTHER doctrine that publishes an engine_flare cue with a
  // real attackLine paints its own committed lane — the HUD already promises a FLYBY for these
  // cues, so the picture must promise the same line. No frozen fire solution exists for these
  // hulls (their line is the live approach corridor), so the lane carries what the telegraph
  // itself carries: the line's own heading/range/halfWidth and the cue's own duration window.
  // It dies with the cue; the pass itself is the read once the hull is flying it.
  const durationTicks = Number.isFinite(p.durationTicks) ? Math.max(1, Math.floor(p.durationTicks)) : null;
  if (!source || source.alive === false || !point(source.pos)
    || !target || target.alive === false
    || !Number.isInteger(p.tick) || durationTicks == null
    || !Number.isFinite(line?.heading) || !Number.isFinite(line?.range) || line.range <= 0 || line.range > 2000
    || !Number.isFinite(line?.halfWidth) || line.halfWidth <= 0) return null;
  const capRad = Math.atan2(line.halfWidth, line.range);
  if (!(capRad > 0) || capRad >= Math.PI / 2) return null;
  return { sourceGeneration: source.occupantGeneration ?? null, targetId: p.targetId, target,
    targetGeneration: target.occupantGeneration ?? null, startTick: p.tick, untilTick: p.tick + durationTicks,
    bearing: line.heading, capRad, range: line.range, aimCommit: null };
}

export function resolveAdditionalActionVfxReceipt(name,p,state) {
  if(name==='machine:workpiecePlaced'){
    const part=body(state,p?.entityId);
    if(!p?.siteId||!point(part?.pos)||part.alive===false)return null;
    return {...p,targetId:part.id,kind:p.siteId,attachToTarget:true};
  }
  if(name==='presentation:cue')return resolveWorldCueReceipt(p,state);
  if(name==='ai:telegraph'||name==='ai:flee'){
    const source=body(state,p.entityId);if(!point(source?.pos)||source.alive===false)return null;
    if(name==='ai:telegraph'&&!['engine_flare','attach_spool','weapon_charge','detonator_fuse','shield_lance','wake_mines','field_spool','pd_curtain','sensor_ghost','broadside_charge','swarmer_vent','broadside_desperation','pirate_stalk','scan_sweep','return_fire_warning','attackRun','alphaStrike','furnace_preheat','mothlight_iris','lawful_interdict','pack_call'].includes(p.kind))return null;
    const aft=name==='ai:flee'||p.kind==='engine_flare';
    const a=(source.rot||0)+(aft?Math.PI:0),r=source.radius||6;
    return {...p,targetId:source.id,sourceId:source.id,
      pos:name==='ai:flee'?{x:source.pos.x+Math.cos(a)*r*.9,z:source.pos.z+Math.sin(a)*r*.9}:undefined,
      bodySurface:!aft,attachToTarget:true,direction:{x:Math.cos(a),z:Math.sin(a)}};
  }
  if(name==='ai:formationBroken'){
    let member=body(state,p.leaderId);
    if(!member?.alive)member=null;
    const squadId=p.squadId??p.groupId;
    if(!member&&squadId!=null)for(const candidate of state.entities?.values?.()||[]){
      if(candidate.alive!==false&&candidate.data?.squadId===squadId){member=candidate;break;}
    }
    if(!point(member?.pos))return null;
    return {...p,targetId:member.id,sourceId:member.id,bodySurface:true,attachToTarget:true};
  }
  if(name==='player:scannedByPatrol'||name==='heat:changed'||name==='customs:breakScan'){
    if(name==='heat:changed'&&!p.wantedCrossed)return null;
    const ship=body(state,state.playerId);if(!point(ship?.pos)||ship.alive===false)return null;
    return {...p,targetId:ship.id,sourceId:ship.id,bodySurface:true,attachToTarget:true};
  }
  if(name==='nav:routeBrake'){
    const ship=body(state,state.playerId);if(!point(ship?.pos)||ship.alive===false)return null;
    return {...p,kind:p.bestMode,targetId:ship.id,sourceId:ship.id,bodySurface:true,attachToTarget:true};
  }
  if(name==='salvage:cutComplete'){
    const plate=body(state,p.payloadId),target=body(state,p.targetId);
    return {...p,sourceId:state.playerId,pos:plate?.pos??target?.pos,bodySurface:true,attachToTarget:true};
  }
  if(name==='salvage:completed')return {...p,targetId:p.wreckId,sourceId:state.playerId};
  if(name==='pickup:collected'){
    if(!(successfulPickupAmount(p)>0)||!point(p.pos))return null;
    const collector=body(state,p.collectorId??state.playerId);
    if(!point(collector?.pos))return null;
    // Seat the intake on the side that received the drop. Its inward direction
    // stays hull-local even when the pickup vanishes and the collector banks.
    const dx=p.pos.x-collector.pos.x,dz=p.pos.z-collector.pos.z;
    const a=dx||dz?Math.atan2(dz,dx):collector.rot||0,r=collector.radius||6;
    const nx=Math.cos(a),nz=Math.sin(a);
    return {...p,targetId:collector.id,sourceId:p.pickupId,sourcePos:copyPoint(p.pos),
      pos:{x:collector.pos.x+nx*r,z:collector.pos.z+nz*r,y:finite(collector.pos.y)+1.5},
      direction:{x:-nx,z:-nz},attachToTarget:true};
  }
  if (name === 'countermeasure:deployed') {
    const ship=body(state,p.shipId), cm=ship?.data?.cm, effect=cm?.effect;
    if (!ship || !effect || !Number.isFinite(effect.originX) || !Number.isFinite(effect.originZ)) return null;
    // Chaff/decoy originate at the actual seeker-diversion point behind the hull.
    // ECM instead follows its real transmitting hull. Receipt x/z is only hull centre.
    const durationS = Number.isFinite(cm.effectT) ? cm.effectT
      : Number.isFinite(p.durationS) ? p.durationS : effect.cfg?.durationS;
    const pos=atHeight(effect.originX,effect.originZ,Number.isFinite(p.y)?p.y:ship.pos?.y);
    return {...p,targetId:ship.id,sourceId:ship.id,
      countermeasureEffect:effect, durationS,
      pos,attachToTarget:p.kind==='ecm',
      direction:{x:-Math.cos(ship.rot||0),z:-Math.sin(ship.rot||0)}};
  }
  if (name==='pds:intercept') {
    // The intercepted shot is already retired — anchor the spark to the receipted point.
    // A missing/non-finite point fabricates nothing rather than falling back onto the hull.
    if (!p || !point(p.pos)) return null;
    const out = {...p,pos:copyPoint(p.pos),sourceId:p.shipId,targetId:null,attachToTarget:false};
    if (point(p.dir)) out.direction = copyPoint(p.dir);
    return out;
  }
  if (name==='charge:combo') {
    if (p.combo==='tailPop') return {...p,kind:p.combo,targetId:p.ownerId,attachToTarget:true};
    if (!point(p.pos) || p.chargeId==null) return null;
    if (p.combo==='anchorKick' && p.anchorId!=null)
      return {...p,kind:p.combo,targetId:p.anchorId,attachToTarget:false};
    if (p.combo==='slingBomb') return {...p,kind:p.combo,targetId:p.chargeId,attachToTarget:false};
    return null;
  }
  if (name==='charge:stuck' || name==='charge:armed') {
    const charge=body(state,p.chargeId);
    if (!charge?.alive || charge.type!=='charge' || !charge.data?.armed) return null;
    if (name==='charge:stuck' && charge.data.hostId!==p.hostId) return null;
    return {...p,targetId:p.chargeId,sourceId:charge.data.ownerId,
      targetGeneration:charge.occupantGeneration,attachToTarget:true};
  }
  if (name==='massline:snareCaught') return {...p,sourceId:p.anchorId,attachToTarget:true};
  // These are player-only telemetry/tool publishers, unlike generic combat receipts.
  if (name==='tether:reelPump' || name==='tether:snapCatch') return {...p,sourceId:state.playerId};
  if (name==='cloak:engaged' || name==='cloak:dropped') return {...p,targetId:state.playerId};
  if (name==='cloak:faded') {
    const id = p.targetId ?? state.playerId;
    const ship = body(state, id);
    if (!point(ship?.pos)) return null;
    return {...p, targetId: id, sourceId: p.observerId ?? id, pos: copyPoint(ship.pos)};
  }
  if (name==='weapons:momentumSinkPlanted' || name==='weapons:momentumSinkReleased') {
    const id = p.targetId ?? p.ownerId;
    const ent = body(state, id);
    if (!point(ent?.pos)) return null;
    return {...p, targetId: ent.id, sourceId: p.ownerId, pos: copyPoint(ent.pos)};
  }
  if (name==='weapons:inertialShunt') {
    // This ephemeral receipt is not a saved compatibility format. Old/partial receipts
    // cannot prove target delivery: fail closed, without suppressing the source receipt.
    if (p.targetImpulseAccepted !== true || !Number.isFinite(p.targetDeltaV) || p.targetDeltaV <= 0
      || !Number.isFinite(p.momentumTransferred) || p.momentumTransferred <= 0) return null;
    const a=body(state,p.shunterId), b=body(state,p.targetId);
    if (!point(a?.pos) || !point(b?.pos)) return null;
    // The receipt has no manifold point. A directed body response is honest; an
    // invented exact contact or an outgoing projectile would not be.
    // Reuse the shove family's bounded visual envelope, driven only by admitted delta-V.
    // A caller's blastRadius or planned impulse must not inflate a protected nudge.
    return {...p,sourceId:p.shunterId,blastRadius:p.targetDeltaV,
      direction:{x:b.pos.x-a.pos.x,z:b.pos.z-a.pos.z}};
  }
  if (name==='cargo:volatileCorrosive' || name==='cargo:volatileCryo') {
    return {...p,sourceId:p.podId};
  }
  if (name==='optic:contact') return {...p,sourceId:p.ownerId};
  if (name==='beacon:deployed') {
    const records=state.beacons;
    const record=Array.isArray(records)?records.find(b=>b.id===p.id):records?.get?.(p.id);
    const target=body(state,record?.entityId);
    return {...p,targetId:target?.id,pos:point(p.pos)?copyPoint(p.pos):target?.pos};
  }
  if (name === 'survivorPod:resolved') {
    // Lost is the sim outcome "abandoned". A missing point must not flash at the origin.
    const variant = SURVIVOR_POD_RETIRE[p && p.outcome];
    if (!Object.hasOwn(SURVIVOR_POD_RETIRE,p?.outcome) || !variant || !point(p.pos)) return null;
    if (p.outcome === 'captured') {
      // The filament runs from the captor's hull to the point the pod was taken at. The pod is
      // already disposed; a captor that is gone too still marks the point, with no source line.
      const captor = body(state, p.captorId);
      const live = captor && captor.alive !== false && point(captor.pos);
      const out = {...p, kind: 'captured', pos: copyPoint(p.pos), targetId: null,
        sourceId: live ? captor.id : p.entityId, attachToTarget: false};
      if (live) out.direction = {x: p.pos.x - captor.pos.x, z: p.pos.z - captor.pos.z};
      return out;
    }
    return {...p, kind: p.outcome, pos: copyPoint(p.pos), targetId: null, sourceId: p.entityId, attachToTarget: false};
  }
  if (name === 'fields:thermalHit') {
    const target = body(state, p && p.targetId);
    if (!target || target.alive === false || !point(target.pos)) return null;
    return {...p, targetId: target.id, sourceId: target.id, attachToTarget: true};
  }
  if (name === 'survivorPod:huntEnded') {
    const hunter = body(state, p && p.hunterId);
    if (!hunter || hunter.alive === false || !point(hunter.pos)) return null;
    return {...p, kind: p.reason || undefined, targetId: hunter.id, sourceId: hunter.id, attachToTarget: true};
  }
  if (name === 'traffic:anvilTransfer') {
    const source = body(state, p && p.sourceId), receiver = body(state, p && p.receiverId);
    if (!point(source?.pos) || !point(receiver?.pos)) return null;
    return {...p, targetId: receiver.id, sourceId: source.id, attachToTarget: true,
      direction: {x: receiver.pos.x - source.pos.x, z: receiver.pos.z - source.pos.z}};
  }
  if (name === 'formation:discovered' || name === 'cargo:parkedTransfer') {
    const ship = body(state, state && state.playerId);
    if (!point(ship?.pos) || ship.alive === false) return null;
    return {...p, targetId: ship.id, sourceId: ship.id, attachToTarget: true};
  }
  if (name === 'mines:triggered' || name === 'mines:detonated') {
    if (!point(p && p.pos)) return null;
    return {...p, pos: copyPoint(p.pos), sourceId: p.mineId, targetId: p.targetId, attachToTarget: false};
  }
  if (name === 'dock:undocked' || name === 'cargo:jettisoned') {
    const ship = body(state, state && state.playerId);
    if (!point(ship && ship.pos) || ship.alive === false) return null;
    const heading = ship.rot || 0;
    let dx = Math.cos(heading);
    let dz = Math.sin(heading);
    if (name === 'cargo:jettisoned') {
      const vx = ship.vel && ship.vel.x;
      const vz = ship.vel && ship.vel.z;
      if (Math.hypot(vx || 0, vz || 0) > 1) { dx = vx; dz = vz; }
      else { dx = -dx; dz = -dz; }
    }
    return {...p, targetId: ship.id, sourceId: ship.id, pos: copyPoint(ship.pos),
      direction: { x: dx, z: dz }, attachToTarget: false};
  }
  if (name === 'planet:plungeStage') {
    const ent = body(state, p && p.id);
    if (!point(ent && ent.pos)) return null;
    const vx = ent.vel && ent.vel.x;
    const vz = ent.vel && ent.vel.z;
    const moving = Math.hypot(vx || 0, vz || 0) > 1;
    return {...p, targetId: ent.id, sourceId: ent.id, pos: copyPoint(ent.pos), attachToTarget: false,
      direction: moving ? { x: vx, z: vz } : { x: Math.cos(ent.rot || 0), z: Math.sin(ent.rot || 0) }};
  }
  if (name === 'planet:recoveryBurn' || name === 'planet:collector' || name === 'planet:harvestDenied') {
    const ship = body(state, state && state.playerId);
    if (!point(ship && ship.pos) || ship.alive === false) return null;
    const aft = name === 'planet:recoveryBurn';
    const a = (ship.rot || 0) + (aft ? Math.PI : 0);
    const kind = name === 'planet:harvestDenied' ? undefined : (p && p.on ? 'on' : 'off');
    return {...p, kind, targetId: ship.id, sourceId: ship.id, pos: copyPoint(ship.pos),
      direction: { x: Math.cos(a), z: Math.sin(a) }, attachToTarget: false};
  }
  if (name === 'combat:warded') {
    const aimed = body(state, p && p.targetId);
    const normal = p && p.normal;
    const nx = Number(normal && normal.x);
    const nz = Number(normal && normal.z);
    if (!aimed || aimed.alive === false || !point(aimed.pos)) return null;
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-8) return null;
    // No surfaceWork: that would replace this normal with the escort-to-target bearing.
    const out = {
      targetId: aimed.id,
      sourceId: p.escortId,
      escortId: p.escortId,
      attackerId: p.attackerId,
      normal: { x: nx, z: nz },
    };
    if (point(p.pos)) out.pos = copyPoint(p.pos);
    if (p.approach && Number.isFinite(Number(p.approach.x)) && Number.isFinite(Number(p.approach.z))) {
      out.approach = { x: Number(p.approach.x), z: Number(p.approach.z) };
    }
    return out;
  }
  // ── FB-009: the Massline's thirteen receipts resolve to the bodies they name. ──
  // A missing endpoint fabricates nothing: a dead endpoint means no line, so no picture.
  if (name === 'massline:bridleLinked' || name === 'massline:bridleCut') {
    const a = body(state, p.sourceId), b = body(state, p.targetId);
    if (!point(a?.pos) || !point(b?.pos)) return null;
    return { ...p, sourceId: a.id, targetId: b.id, attachToTarget: true };
  }
  // The bridle mirror is already cleared when the line ends; the rope was the player's
  // controlled attachment, so the withdrawal reads off the player's hull.
  if (name === 'massline:bridleEnded') {
    const ship = body(state, state.playerId);
    if (!point(ship?.pos) || ship.alive === false) return null;
    return { ...p, targetId: ship.id, sourceId: ship.id, bodySurface: true, attachToTarget: true };
  }
  if (name === 'massline:bridleEndpointSelected') {
    const endpoint = body(state, p.sourceId);
    if (!point(endpoint?.pos)) return null;
    return { ...p, targetId: endpoint.id, sourceId: state.playerId, attachToTarget: true };
  }
  // A cancelled setup cools on the endpoint it had, or on the player when none survived. A
  // fallback that names a hull which is itself gone fabricates nothing.
  if (name === 'massline:bridleSetupEnded') {
    const endpoint = body(state, p.sourceId);
    const ship = body(state, state.playerId);
    const targetId = endpoint && point(endpoint.pos) ? endpoint.id
      : ship && point(ship.pos) && ship.alive !== false ? state.playerId : null;
    if (targetId == null) return null;
    return { ...p, targetId, sourceId: state.playerId, bodySurface: targetId === state.playerId };
  }
  if (name === 'massline:cadenceChanged') {
    const ship = body(state, p.sourceId ?? state.playerId);
    if (!point(ship?.pos) || ship.alive === false) return null;
    return { ...p, kind: p.phase, targetId: ship.id, sourceId: ship.id, bodySurface: true, attachToTarget: true };
  }
  if (name === 'massline:npcCounterplay') {
    const actor = body(state, p.actorId);
    if (!point(actor?.pos)) return null;
    return { ...p, targetId: actor.id, sourceId: actor.id, bodySurface: true, attachToTarget: true };
  }
  // The player's blade cutting an NPC line: the authored contact point is the receipt.
  if (name === 'massline:npcLineCut') {
    if (!point(p.contact)) return null;
    return { ...p, pos: copyPoint(p.contact), sourceId: state.playerId,
      targetId: p.ownerId ?? null, attachToTarget: false };
  }
  // A hostile blade severing one of the player's lines: flash the severed span's midpoint,
  // falling back to the player's hull when the endpoints are already gone.
  if (name === 'massline:playerLineCut') {
    const a = body(state, p.ownerId), b = body(state, p.targetId);
    if (point(a?.pos) && point(b?.pos)) {
      const pos = { x: (a.pos.x + b.pos.x) / 2, z: (a.pos.z + b.pos.z) / 2 };
      if (Number.isFinite(a.pos.y) || Number.isFinite(b.pos.y)) {
        pos.y = (finite(a.pos.y) + finite(b.pos.y)) / 2;
      }
      return { ...p, sourceId: p.cutterId ?? a.id, targetId: a.id, attachToTarget: true, pos };
    }
    const ship = body(state, state.playerId);
    if (!point(ship?.pos)) return null;
    return { ...p, sourceId: p.cutterId ?? null, targetId: ship.id, bodySurface: true, attachToTarget: true };
  }
  if (name === 'chain:tetherShare') {
    const a = body(state, p.fromId), b = body(state, p.toId);
    if (!point(a?.pos) || !point(b?.pos)) return null;
    return { ...p, sourceId: a.id, targetId: b.id, attachToTarget: true };
  }
  if (name === 'tether:whipSnap') {
    const target = body(state, p.targetId);
    if (!point(target?.pos)) return null;
    return { ...p, targetId: target.id, sourceId: state.playerId, attachToTarget: true };
  }
  if (name === 'tether:rebound') {
    const target = body(state, p.targetId ?? p.ownerId);
    if (!point(target?.pos)) return null;
    return { ...p, targetId: target.id,
      sourceId: p.actorId ?? p.controllerId ?? state.playerId, attachToTarget: true };
  }
  if (name === 'web:linked') {
    const a = body(state, p.ownerId), b = body(state, p.targetId);
    if (!point(a?.pos) || !point(b?.pos)) return null;
    return { ...p, sourceId: a.id, targetId: b.id, attachToTarget: true };
  }
  // ── FB-010: the deployables' arm/collapse edges resolve to their own bodies. ──
  if (name === 'massline:snareArmed') {
    const a = body(state, p.sourceId), b = body(state, p.targetId);
    if (!point(a?.pos) || !point(b?.pos)) return null;
    return { ...p, sourceId: a.id, targetId: b.id, attachToTarget: true };
  }
  if (name === 'massSeed:collapsing') {
    const seed = body(state, p.seedId);
    if (!point(seed?.pos)) return null;
    return { ...p, pos: copyPoint(seed.pos), targetId: seed.id, sourceId: seed.id, attachToTarget: true };
  }
  // FB-013 — the tractor's capture lands on the taken body; the coupler's lock spans its pair.
  if (name === 'tether:tractorCapture') {
    const target = body(state, p.targetId);
    if (!point(target?.pos)) return null;
    return { ...p, targetId: target.id, sourceId: p.sourceId ?? state.playerId, attachToTarget: true };
  }
  if (name === 'tether:couplerLock') {
    const a = body(state, p.sourceId ?? state.playerId), b = body(state, p.targetId);
    if (!point(a?.pos) || !point(b?.pos)) return null;
    return { ...p, sourceId: a.id, targetId: b.id, attachToTarget: true };
  }
  // Worldfeel receipts copy points off the payload. A missing body fabricates nothing.
  if (name === 'mining:beamLocked') {
    const rock = body(state, p && p.asteroidId);
    if (!point(rock?.pos) || rock.alive === false) return null;
    return {
      targetId: rock.id,
      sourceId: state && state.playerId,
      pos: copyPoint(rock.pos),
      attachToTarget: true,
    };
  }
  if (name === 'flight:sweptHull') {
    const near = p && p.sliding === true && Number.isFinite(p.contactDistance)
      && p.contactDistance >= 0 && p.contactDistance <= 3;
    if (!near || p.active === false) return null;
    const ship = body(state, p.shipId ?? (state && state.playerId));
    const face = body(state, p.contactId);
    // Advisory contactPoint is the obstacle's predicted centre, not the face
    // the hull is skimming. Put the grind at the near surface of the real body.
    if (point(face?.pos) && point(ship?.pos) && face.radius > 0) {
      const dx = ship.pos.x - face.pos.x, dz = ship.pos.z - face.pos.z;
      const distance = Math.hypot(dx, dz);
      if (!(distance > 0)) return null;
      // The skid trails the relative slide along the face. A moving obstacle
      // can reverse that direction even while the ship holds its heading.
      const tx = -dz / distance, tz = dx / distance;
      const vx = (ship.vel?.x || 0) - (face.vel?.x || 0);
      const vz = (ship.vel?.z || 0) - (face.vel?.z || 0);
      const slip = vx * tx + vz * tz;
      const tail = -Math.sign(slip);
      return {
        targetId: ship && ship.id,
        shipId: p.shipId,
        contactId: p.contactId,
        sliding: p.sliding === true,
        pos: atHeight(face.pos.x + dx / distance * face.radius, face.pos.z + dz / distance * face.radius, ship.pos.y),
        direction: { x: tx * (tail || 1), z: tz * (tail || 1) },
        kind: Math.abs(slip) > 0.1 ? 'skid' : 'glint',
        attachToTarget: false,
      };
    }
    if (!point(ship?.pos) || ship.alive === false) return null;
    return {
      targetId: ship.id,
      shipId: p.shipId,
      contactId: p.contactId,
      sliding: p.sliding === true,
      pos: copyPoint(ship.pos),
      kind: 'glint',
      attachToTarget: true,
    };
  }
  if (name === 'cargo:volatileExposed') {
    const stage = p && p.stage;
    if (stage !== 'warming' && stage !== 'critical' && stage !== 'venting') return null;
    const pod = body(state, p.podId);
    if (!point(pod?.pos) || pod.alive === false) return null;
    return {
      kind: stage,
      targetId: pod.id,
      sourceId: pod.id,
      pos: copyPoint(pod.pos),
      attachToTarget: true,
    };
  }
  return p;
}
