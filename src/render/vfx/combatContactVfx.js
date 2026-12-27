// Received contacts and subsystem transitions. This pool owns no forces, damage or bodies.
import * as THREE from 'three';
import { ReceiptBounds } from './receiptBounds.js';
import { modelTruthRowForEntity, modelTruthHitVolume } from '../../data/modelTruth.js';
import { mountDrawScale } from '../../data/modelTruthMounts.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { SweptSurfaceBatch } from '../forceLanguage/sweptSurfaceBatch.js';
import { ActionPrimitiveComposer } from './actionPrimitives.js';
import { worldNowFor } from '../worldFrame.js';
import {
  CONTACT_VFX_MERGE_MAX_PRIORITY, SPARK_MERGE_CELL_PIXELS, contactVfxPriority, sparkMergeCellKey,
} from './vfxBudget.js';
import { CHASE_CAMERA_DISTANCE, CHASE_CAMERA_FOV_DEG, worldSizeForPixels } from '../weapons/pixelFloor.js';
import { hash32 } from '../../core/rng.js';
import { finite, finiteXZ } from '../../core/math.js';
import { impactMaterialForTarget } from '../../presentation/causalVfxGrammar.js';

// A receipt supplies one fan. The pool owns flight, deck bounce, cooling and retirement.
export function spawnImpactSparks(pool, x, y, z, angle, spread, speedMin, speedMax, count, eventSeed,
  intensity, bilateral = false, ion = false) {
  const total = Math.min(24, Math.max(1, Math.round(count)));
  for (let i = 0; i < total; i++) {
    const seed = hash32(eventSeed, i);
    if (ion && i > 0 && i >= total - 2) {
      // Two short folds fan out from the contact. At fight zoom the
      // individual needles are subpixel, so keep this root broad and hot.
      const side = i === total - 1 ? 1 : -1;
      const a = angle + side * (0.43 + (seed & 255) / 890);
      const scale = Math.min(1.35, speedMax / 60), speed = speedMax * 1.54;
      const dx = Math.cos(a), dz = Math.sin(a);
      pool.spawnShard(x + dx * scale, y + 0.9, z + dz * scale,
        dx * speed, 8, dz * speed, 0.19, 2.25 * scale, 0.1,
        intensity * 1.1, intensity * 4.3, intensity * 6.4, 0.02, 0.3, 1.5,
        2.5, a, scale * (side > 0 ? 7.4 : 5.3), (seed & 255) / 255, 0.62);
      continue;
    }
    const a = angle + ((seed & 255) / 255 - 0.5) * spread + (bilateral && i % 2 ? Math.PI : 0);
    const speed = speedMin + ((seed >>> 8) & 255) / 255 * (speedMax - speedMin);
    const lift = 3 + ((seed >>> 16) & 255) / 255 * 14;
    const travel = ion ? speed * 1.38 : speed;
    pool.spawnSpark(x, y, z, Math.cos(a) * travel, lift, Math.sin(a) * travel, seed, intensity, ion);
  }
}

function looseMatterRank(material) {
  return material === 'ice' ? 3 : material === 'rock' ? 2 : material === 'ceramic' ? 1 : 0;
}

// The solver can list either body first. The more friable face supplies
// loose matter. A mixed contact also has a steel side to shed hot filings.
export function sampleCollisionMatter(out, a, b, receipt, tx, tz) {
  const ma = a?.type === 'asteroid' ? impactMaterialForTarget(a) : 'hull';
  const mb = b?.type === 'asteroid' ? impactMaterialForTarget(b) : 'hull';
  const rankA = looseMatterRank(ma), rankB = looseMatterRank(mb);
  const fromA = rankA > rankB || (rankA && rankA === rankB && a.id < b.id);
  const source = rankA || rankB ? (fromA ? a : b) : null;
  const p = receipt.pos;
  out.height = finite(p.y, 0.2);
  out.material = source ? (fromA ? ma : mb) : 'hull';
  out.targetId = source?.id ?? receipt.aId ?? receipt.targetId ?? null;
  out.filings = rankA && rankB ? 0 : source ? 0.5 : 1;
  out.slide = ((a?.vel?.x || 0) + (b?.vel?.x || 0)) * tx + ((a?.vel?.z || 0) + (b?.vel?.z || 0)) * tz;
  // Tangential speed at the actual contact point, including rotation.
  const spin = source?.angVel || 0;
  out.vx = (source?.vel?.x || 0) - (spin && source.pos ? spin * (p.z - source.pos.z) : 0);
  out.vz = (source?.vel?.z || 0) + (spin && source.pos ? spin * (p.x - source.pos.x) : 0);
  return out;
}

export function spawnCollisionSparks(pool, local, receipt, angle, reduced, seed, slide, filings = 1) {
  const closingSpeed = Math.max(0, finite(receipt.preSolveClosingSpeed, finite(receipt.feelDeltaV)));
  const momentum = Math.max(0, finite(receipt.dp, finite(receipt.exchangedMomentum, Math.abs(finite(receipt.impulse)))));
  const energy = 0.5 * momentum * closingSpeed;
  const count = Math.round(clamp(energy / 60000, 2, 24) * (reduced ? 0.5 : 1) * filings);
  const reach = Math.min(1.8, 0.65 + energy / 1e6) * (reduced ? 0.65 : 1);
  const intensity = Math.min(1.4, 0.55 + energy / 1.5e6) * (reduced ? 0.5 : 1);
  const y = finite(receipt.pos.y, 0.3);
  // Keep the bright core seated while the shavings carry the eye down the exit line.
  // A straight-on hit has no preferred side, even if collider order changes.
  pool.spawnSpark(local.x, y, local.z, 0, 2 * reach, 0, seed, intensity);
  if (count <= 1) return;
  const graze = Math.abs(slide) > Math.max(4, 0.08 * closingSpeed);
  spawnImpactSparks(pool, local.x, y, local.z,
    angle + (graze && slide < 0 ? -Math.PI / 2 : Math.PI / 2),
    graze ? 0.68 : 1.1, 14 * reach, 58 * reach, count - 1, seed, intensity, !graze);
}

const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
const recipe=(color,life)=>Object.freeze({color:new THREE.Color(color),life});
const RECIPES=Object.freeze({
  'haul:launched':recipe(0x45ddff,.26),'haul:burst':recipe(0xff711c,.39),
  contact:recipe(0xa88a62,.42),consequence:recipe(0x7ea6be,.68),
  bank:recipe(0xd49c60,.58),mirror:recipe(0x88b8e2,.68),
  'subsystem.disabled':recipe(0xe79e52,1.10),'subsystem.restored':recipe(0x73c6bb,.95),
});
function seedOf(value){let h=2166136261;for(let i=0;i<value.length;i++)h=Math.imul(h^value.charCodeAt(i),16777619);return(h>>>0)/4294967296;}

// Camera trauma is dimensionless. Size uses the struck body's real extent and the
// receipted closing speed; even a modest control loss has a readable contact seat.
export function combatContactExtent(radius,speed,consequence=false){
  const size=clamp(finite(radius,6),1,70),energy=clamp(Math.sqrt(Math.max(0,finite(speed))/150));
  return clamp(size*(consequence?.32:.16)+(consequence?2.0:.8)+energy*(consequence?4.5:2),
    consequence?3.4:1.6,consequence?17:8);
}

export function reflectedContactExtent(radius,speed){
  return clamp(Math.max(1,finite(radius,6))*.22+1.5+Math.sqrt(clamp(finite(speed)/150))*2,4,10);
}

// The receipt names the breakup position and how many bodies broke off. Count 0 is
// the haul-broken frozen hull: no shard bodies exist, but the ice still bursts.
export function emitCombatShatter(receipt, fragments, toLocal, flash) {
  const pos = receipt?.pos;
  const count = receipt?.count;
  if (!finiteXZ(pos) || !Number.isInteger(count) || count < 0) return;
  if (fragments) {
    const local = toLocal(pos.x, pos.z, { x: 0, z: 0 });
    fragments.spawnCrystalShards(local.x, 1.2, local.z, count > 0 ? count : 6);
  }
  flash(pos.x, 1.2, pos.z, 0.08, 4, 5.8, 0.95, 0, 0xe2f5ff, 0, 0);
}

// ---- The haul (src/systems/haul.js) ----
// The throw gets a cold wake on release and a hot split on contact. Both stay behind in the world.
// `sparks` flies in local positions, `flash` and `light` in world.
const FLASH_Y = 1.2;
const FLASH_S = 0.06;
const WELD_LIGHT = Object.freeze({ ttl: FLASH_S });
const CUT_LIGHT = Object.freeze({ ttl: FLASH_S, severity: 'cut' });
const ROUND = Math.PI * 2;

/** `count` sparks from (x, z), half with reduced motion, in fans of at most 24 with a seed each. */
function haulSparks(sparks, toLocal, seed, x, z, angle, spread, slow, fast, count, reduced) {
  if (!sparks) return;
  const local = toLocal(x, z, { x: 0, z: 0 });
  let left = Math.round(reduced ? count / 2 : count);
  for (let fan = 0; left > 0; fan++, left -= 24) {
    spawnImpactSparks(sparks, local.x, FLASH_Y, local.z, angle, spread, slow, fast, left, hash32(seed, fan), 1);
  }
}

const haulSeed = (event, p, more) => hash32(event, Math.round(p.x * 8), Math.round(p.z * 8), more);

/** Twin cutters throw chips out along the lip of the rock, clear of the next load. */
export function emitWinchCut(p, sparks, toLocal, flash, light, { reduced }) {
  const pos = p?.position;
  if (!finiteXZ(pos) || !Number.isFinite(p.bearing) || !(p.qty > 0)) return;
  const seed = haulSeed('winch', pos, p.loadId);
  const hot = p.goodId === 'cmdty_scrap_metal';
  const size = Math.min(14, 6 + Math.sqrt(p.qty));
  for (const side of [-1, 1]) {
    const angle = p.bearing + side * 1.27;
    const x = pos.x + 5 * Math.cos(angle), z = pos.z + 5 * Math.sin(angle);
    haulSparks(sparks, toLocal, seed + side, x, z, angle, 0.48, 48, 125, hot ? 12 : 6, reduced);
    if (!reduced) flash(x, FLASH_Y, z, 0.08, size, 2, 0.78, 0, hot ? 0xffca67 : 0x9bf4ff, 0, 0);
  }
  if (!reduced && hot) light(pos, 'haul_weld', CUT_LIGHT);
}

/** A wreck slams into its place: a white weld at the seam and sparks away from the core. */
export function emitHaulGrew(p, sparks, toLocal, flash, light, { reduced }) {
  if (!finiteXZ(p)) return;
  flash(p.x, FLASH_Y, p.z, FLASH_S, p.radius * 0.7, p.radius, 0.95, 0, 0xffffff, 0, 0);
  haulSparks(sparks, toLocal, haulSeed('grew', p, p.memberId), p.x, p.z,
    Math.atan2(p.dirZ, p.dirX), 0.9, 40, 110, 8, reduced);
  light(p, 'haul_weld', WELD_LIGHT);
}

/** A knock took ships off the haul: sparks come back at the pilot. */
export function emitHaulShed(p, sparks, toLocal, flash, light, { reduced, pilot }) {
  if (!finiteXZ(p) || !(p.count > 0)) return;
  haulSparks(sparks, toLocal, haulSeed('shed', p, p.count), p.x, p.z,
    Math.atan2(pilot.z - p.z, pilot.x - p.x), 1.6, 40, 110, 12, reduced);
}

/** A ship the room took is gone for good: small, warm and no light. */
export function emitHaulLost(p, sparks, toLocal, flash, light, { reduced }) {
  if (!finiteXZ(p)) return;
  flash(p.x, FLASH_Y, p.z, FLASH_S, p.radius * 0.7, p.radius, 0.8, 0, 0xffb46a, 0, 0);
  haulSparks(sparks, toLocal, haulSeed('lost', p, 0), p.x, p.z, 0, ROUND, 60, 160, 16, reduced);
}

/** Did this throw end on something? One that met nothing only comes apart. */
export function haulBurstMet(p) {
  return p.struck > 0 || p.reason === 'wall' || p.reason === 'machine';
}

/**
 * Where a burst's light stands. The deck's light stops at walls, so one that starts inside the steel lights
 * nothing: there it stands on the body that carried the haul or, with that gone, a haul's width back
 * toward the pilot, the side the throw came from.
 */
function haulBurstSeat(p, pilot, core) {
  if (p.reason !== 'wall' && p.reason !== 'machine') return p;
  // An id that has a new owner by now is somewhere else.
  if (finiteXZ(core) && Math.hypot(core.x - p.x, core.z - p.z) <= p.radius * 3) return core;
  const x = pilot.x - p.x, z = pilot.z - p.z, away = Math.hypot(x, z);
  if (!(away > 0)) return p;
  const back = Math.min(p.radius, away) / away;
  return { x: p.x + x * back, z: p.z + z * back };
}

/** Return the exit bearing so the torn metal and fast sparks cut the same path. */
export function emitHaulBurst(p, sparks, toLocal, flash, light, { reduced, pilot, core, launch }) {
  if (!finiteXZ(p)) return;
  const seed = haulSeed('burst', p, p.count);
  if (!haulBurstMet(p)) {
    haulSparks(sparks, toLocal, seed, p.x, p.z, 0, ROUND, 80, 260, 8, reduced);
    return;
  }
  light(haulBurstSeat(p, pilot, core), 'haul_burst', { ttl: 0.35, distance: 6 * p.radius });
  // A core may already have bounced, despawned or been recycled. Use the flight chord first.
  const dx = p.x - launch?.x, dz = p.z - launch?.z;
  const heading = Math.hypot(dx, dz) > 1 ? Math.atan2(dz, dx) : launch?.angle;
  const count = 24 + 4 * clamp(finite(p.count), 0, 24);
  if (!Number.isFinite(heading)) {
    haulSparks(sparks, toLocal, seed, p.x, p.z, 0, ROUND, 80, 260, count, reduced);
    return;
  }
  const steel = p.reason === 'wall' || p.reason === 'machine';
  const exit = heading + (steel ? Math.PI : 0), split = steel ? .88 : .36;
  const speed = clamp(finite(p.speed), 100, 300);
  // Two fast shears, then a short, slower shower at the seat. Same total particle budget.
  const pair = 2 * Math.round(count * .19);
  for (let side = -1; side <= 1; side += 2) {
    haulSparks(sparks, toLocal, hash32(seed, side + 2), p.x, p.z,
      exit + side * split, .56, 110, 140 + speed * .5, pair, reduced);
  }
  haulSparks(sparks, toLocal, seed, p.x, p.z, 0, ROUND, 80, 128, count - pair * 2, reduced);
  return exit;
}

// A break in the collar leaves the flight axis legible. On a hit the two teeth
// drive through first, followed by irregular strips peeling away from their edges.
function drawThrow(composer, s, t, r, reduced, flash) {
  const { x, z, angle, strength, seed } = s;
  const launch = s.kind === 'haul:launched';
  const alpha = (1 - smooth((t - .24) / .76)) * flash * (.72 + strength * .28);
  const travel = reduced ? .32 : 1 - (1 - t) ** 3;
  const heat = 1 - smooth(t / .78), cut = reduced ? -.1 : smooth((t - .23) / .77) - .1;
  const reach = r * (launch ? .84 + travel * .38 : .24 + travel * .82);
  for (let side = -1; side <= 1; side += 2) {
    const phase = seed * 5 + side, arc = angle + side * (launch ? 1.87 : .98);
    composer.piece(4, x, z, arc, -.48, .48, r * (launch ? .055 : .095), r * .18,
      0, 0, reach, phase, alpha * (reduced ? .52 : .93), 1, cut, heat);
    if (reduced) continue;
    if (launch) {
      const tail = r * (.48 + travel * (1 + strength * .48));
      composer.piece(2, x, z, angle, r * .31, -tail, r * .068, r * .09,
        side * r * .12, side * reach * .91, 0, phase, alpha * .9, 1, cut, heat);
      composer.piece(3, x, z, angle, -tail * .29, -tail * .83, r * .035, r * .04,
        0, side * reach * 1.1, 0, phase + 2, alpha * .7, 1, cut, heat);
    } else {
      const blade = angle + side * (s.steel ? .88 : .36);
      const length = r * (.33 + travel * (.82 + strength * .46 + side * (seed - .5) * .48));
      composer.piece(6, x, z, blade, length * .06, length, r * .087, r * .13,
        side * r * .08, 0, 0, phase, alpha, 1, cut, heat);
      composer.piece(5, x, z, blade - side * .22, length * .26, length * .79,
        r * .042, r * .08, side * r * .13, 0, 0, phase + 3, alpha * .91, 1, cut, heat);
      composer.piece(3, x, z, blade + side * (.21 + travel * .21), length * .35, length * 1.09,
        r * .065, r * .08, side * r * .07, 0, 0, phase + 1, alpha * .88,
        smooth((t - .07) / .29), cut, heat * .72);
    }
  }
}

// The widest contact lip spans 1.33 radians. Sixteen spans hold its arc
// within 0.1% of the radius. Keep the two fine end samples where folded
// metal and welds taper sharply. The eight-sided sweep preserves the axes
// of the curled and prismatic sections. Heat and cuts are per fragment.
const CONTACT_PATH = [0, 1, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 47, 48]
  .map(step => step / 48);

export class CombatContactVfx {
  constructor(scene,{toLocal=null,capacity=24}={}){
    this.capacity=clamp(Math.floor(capacity),1,48);
    this.batch=new SweptSurfaceBatch(scene,{capacity:this.capacity*10,name:'SF_CombatContactMatter',pathSamples:CONTACT_PATH});
    this.mesh=this.batch.mesh;this.roots=[this.mesh];
    this.composer=new ActionPrimitiveComposer(this.batch,null,toLocal);
    this.slots=Array.from({length:this.capacity},()=>({alive:false}));
    this.pose={x:0,y:0,z:0,rot:0};this.time=0;this.live=0;this.dirty=false;this.disposed=false;
    this.boundsBox=new ReceiptBounds();this.boundsCache=new WeakMap();
  }
  _surfaceTop(root,row,scale,radius,animatedAsteroid=false,local=false){
    const hull=root?.userData?.hull,bounds=hull?.userData?.visualBounds||root?.userData?.visualBounds;
    if(bounds?.size)return finite(bounds.center?.[1])+bounds.size[1]*.5;
    if(row?.bounds?.size)return(finite(row.bounds.center?.[1])+row.bounds.size[1]*.5)*scale+finite(row.drawOffset?.[1]);
    // Non-ship authored bodies need their actual drawn height too. Measure an
    // unchanged root once; contacts never traverse model geometry in the frame loop.
    if(root?.isObject3D){
      let cached=this.boundsCache.get(root);const sy=root.scale.y,children=root.children.length;
      const motionBody=animatedAsteroid?(root.userData?.asteroidInstanceBody||root.children[0]||root):null;
      if(motionBody?.matrixAutoUpdate)motionBody.updateMatrix();
      if(!cached||cached.hull!==hull||cached.sy!==sy||cached.children!==children
        ||cached.motionBody!==motionBody||(motionBody&&!cached.motionMatrix?.equals(motionBody.matrix))){
        this.boundsBox.setFromObject(root);
        cached={hull,sy,children,motionBody,motionMatrix:motionBody?.matrix.clone(),
          top:this.boundsBox.isEmpty()?radius*.4:this.boundsBox.max.y-root.position.y};
        this.boundsCache.set(root,cached);
      }
      return local?cached.top:cached.top+root.position.y;
    }
    return radius*.4;
  }
  emit(kind,p,state){
    if(this.disposed||!RECIPES[kind])return false;
    const subsystem=kind.startsWith('subsystem.'),id=p.targetId??p.aId??p.surfaceId;
    const body=state.entities?.get?.(id),pos=p.pos||p.position||p.receipt?.point||(subsystem?body?.pos:null);
    if(body && p.targetGeneration != null && body.occupantGeneration !== p.targetGeneration)return false;
    if(!finiteXZ(pos)||subsystem&&(!body||body.alive===false))return false;
    const now=finite(worldNowFor(state),this.time);if(now<this.time)this.clear();
    const key=`${kind}:${id}:${p.otherId??p.bId??p.projectileId??p.subsystemId??''}:${p.tick??state.tick??now}`;
    for(const s of this.slots)if(s.key===key&&now-s.born<.12
      &&(!subsystem||s.body===body&&s.generation===body.occupantGeneration))return true;
    let s=null;for(const item of this.slots)if(!item.alive){s=item;break;}
    const priority=contactVfxPriority(kind);
    if(!s){
      // Full budget (fh2-feel-verbs-godmode-readability): a low spark folds into a
      // live low neighbour in the same screen cell; otherwise only a strictly
      // higher-priority seat may evict the lowest (then oldest) live seat, so a
      // thrown-body consequence always wins over graze and bolt-bounce sparks.
      // A refused seat returns false so the caller's fallback matter can draw.
      s=this._admitOverFullPool(priority,pos,now,key,state);
      if(s==='merged')return true;
      if(!s)return false;
    }
    if(kind==='haul:launched'||kind==='haul:burst'){
      Object.assign(s,{alive:true,key,kind,priority,recipe:RECIPES[kind],born:now,seed:seedOf(key),
        x:pos.x,z:pos.z,y:finite(pos.y,1.2),body:null,angle:p.angle,
        steel:pos.reason==='wall'||pos.reason==='machine',radius:clamp(finite(pos.radius,16),8,48),
        strength:clamp(finite(pos.speed)/420 + finite(pos.count)/22)});
      this.live++;this.dirty=true;return true;
    }
    const radius=Math.max(1,finite(body?.radius,6)),normal=p.normal||p.receipt?.normal;
    let nx=finite(normal?.x,1),nz=finite(normal?.z);const nl=Math.hypot(nx,nz)||1;nx/=nl;nz/=nl;
    if((kind==='contact'||kind==='consequence')&&(nx<0||nx===0&&nz<0)){nx=-nx;nz=-nz;}
    const tickOnly=!subsystem&&(!finiteXZ(normal)||Math.hypot(normal.x,normal.z)<1e-6);
    const angle=Math.atan2(nz,nx),rotation=finite(body?.rot);
    const reflected=kind==='bank'||kind==='mirror';
    const speed=reflected?Math.max(Math.hypot(finite(p.incoming?.x),finite(p.incoming?.z)),
      Math.hypot(finite(p.outgoing?.x),finite(p.outgoing?.z))):
      Math.max(0,finite(p.feelDeltaV,finite(p.preSolveClosingSpeed,finite(p.deltaV))));
    const row=body?modelTruthRowForEntity(body):null,scale=row?mountDrawScale(row,body):1;
    const root=state.render?.meshes?.get?.(id)||body?.view?.root||body?.mesh;
    const top=this._surfaceTop(root,row,scale,radius,body?.type==='asteroid',subsystem);
    let ox=pos.x-finite(body?.pos?.x),oz=pos.z-finite(body?.pos?.z);
    const cs=Math.cos(rotation),sn=Math.sin(rotation),localX=ox*cs+oz*sn,localZ=-ox*sn+oz*cs;
    ox=localX;oz=localZ;
    if(subsystem){
      const name=String(p.subsystemId||'');
      const volume=modelTruthHitVolume(body,name.startsWith('subsystem_')?name:`subsystem_${name}`);
      // A measured mount names the damaged component. Otherwise this is a hull-level
      // warning, centered on the receiver, never an invented component location.
      ox=volume?.center?volume.center[0]*radius:0;oz=volume?.center?volume.center[1]*radius:0;
    }
    Object.assign(s,{alive:true,key,kind,tickOnly,priority,recipe:RECIPES[kind],born:now,seed:seedOf(key),
      x:pos.x,z:pos.z,y:kind==='consequence'?finite(pos.y,.15):Math.max(finite(pos.y,.15),top-.65),
      // Disable/restore cues describe a component on the hull, not a world impact.
      angle,body:subsystem?body:null,generation:body?.occupantGeneration,oy:Math.max(.15,top-.65),
      id,ox,oz,rotation,normalAngle:angle-rotation,
      radius:subsystem?clamp(radius*.34,3.6,11):reflected?reflectedContactExtent(radius,speed):
        combatContactExtent(radius,speed,kind==='consequence'),
      incoming:finiteXZ(p.incoming)?Math.atan2(-p.incoming.z,-p.incoming.x):angle,
      outgoing:reflected&&finiteXZ(p.outgoing)&&Math.hypot(p.outgoing.x,p.outgoing.z)>1e-6?Math.atan2(p.outgoing.z,p.outgoing.x):null,
      strength:clamp(Math.sqrt(speed/150),.12,1),
    });
    this.live++;this.dirty=true;return true;
  }
  _mergeCellWu(pos,state){
    const cam=state?.render?.camera?.position;
    const dist=cam&&Number.isFinite(cam.x)&&Number.isFinite(cam.z)
      ? Math.hypot(cam.x-pos.x,cam.z-pos.z,finite(cam.y)-finite(pos.y,.15)):0;
    return worldSizeForPixels(dist>0?dist:CHASE_CAMERA_DISTANCE,SPARK_MERGE_CELL_PIXELS,
      finite(cam?.fov,CHASE_CAMERA_FOV_DEG));
  }
  _admitOverFullPool(priority,pos,now,key,state){
    if(priority<=CONTACT_VFX_MERGE_MAX_PRIORITY){
      const cellWu=this._mergeCellWu(pos,state),cell=sparkMergeCellKey(pos.x,pos.z,cellWu);
      for(const s of this.slots){
        if(!s.alive||contactVfxPriority(s.kind)>CONTACT_VFX_MERGE_MAX_PRIORITY)continue;
        if(sparkMergeCellKey(s.x,s.z,cellWu)!==cell)continue;
        // Fold into the live neighbour: latest seat, fresh life, no new slot.
        s.born=now;s.x=pos.x;s.z=pos.z;s.key=key;this.dirty=true;return 'merged';
      }
    }
    let victim=null;
    for(const s of this.slots){
      if(!s.alive)continue;
      const p=contactVfxPriority(s.kind);
      if(!victim||p<victim.p||p===victim.p&&s.born<victim.slot.born)victim={slot:s,p};
    }
    if(!victim||priority<=victim.p)return null;
    victim.slot.alive=false;this.live--;this.dirty=true;
    return victim.slot;
  }
  update(state){
    if(this.disposed)return;const now=finite(worldNowFor(state),this.time);
    if(now<this.time){this.clear();this.time=now;return;}
    if(!this.live&&!this.dirty){this.time=now;return;}
    if(now===this.time&&!this.dirty)return;this.time=now;
    const acc=resolveVfxAccessibilityProfile(state.settings),reduced=acc.id.includes('motion');
    this.batch.begin(now,reduced,acc.flashOpacityScale<1);
    for(const s of this.slots){
      if(!s.alive)continue;const age=now-s.born;
      if(age>=s.recipe.life||s.body&&(state.entities?.get?.(s.id)!==s.body||s.body.alive===false
        ||s.generation!==s.body.occupantGeneration)){
        s.alive=false;this.live--;continue;
      }
      if(s.body){
        const a=readPresentedPose(s.body,state,this.pose).rot,c=Math.cos(a),sn=Math.sin(a);
        s.y=this.pose.y+s.oy;
        s.x=this.pose.x+c*s.ox-sn*s.oz;s.z=this.pose.z+sn*s.ox+c*s.oz;s.angle=a;
      }
      this.composer.slot=s;this._draw(s,age,reduced,acc.flashOpacityScale,acc.flashSizeScale);
    }
    this.batch.end();this.dirty=false;
  }
  _draw(s,age,reduced,flash,size){
    const p=this.composer,r=s.radius*size,x=s.x,z=s.z,a=s.angle,t=age/s.recipe.life;
    if(s.kind==='haul:launched'||s.kind==='haul:burst')return drawThrow(p,s,t,r,reduced,flash);
    const alpha=smooth(age/.025)*(1-smooth((t-.62)/.38))*flash;
    const heat=1-smooth((t-.10)/.75),cut=smooth((t-.34)/.65)*1.15-.1;
    const motion=age*(reduced?.25:1),phase=s.seed*6.28318;
    if(s.tickOnly){
      p.piece(3,x,z,0,-.4,.4,.4,.4,0,0,0,phase,alpha*.55,1,cut,heat*.45);
      return;
    }
    if(s.kind==='contact'||s.kind==='consequence'){
      const hard=s.kind==='consequence';
      // Two bodies met: the seat answers both shoulders regardless of the receipt normal's
      // oriented sign (SFQ-B183), the grazing slip running tangent to that axis, with
      // independently delayed torn crests.
      for(let side=-1;side<=1;side+=2){
        const h=a+(side<0?Math.PI:0),reach=r*(.16+(1-Math.exp(-motion*5.4))*.88);
        p.piece(4,x,z,h,-.64,.69,r*.22,r*(hard?.24:.18),0,0,reach,phase+side,
          alpha*(hard?.56:.46),clamp(age/.07),cut,heat*.48);
        p.piece(3,x,z,a+Math.PI/2,-r*.68,r*.54,r*.12,r*.09,0,side*r*.15,0,
          phase+side,alpha*.46,clamp(age/.10),cut*.82,heat*.30);
        if(hard){
          const onset=smooth((age-.085)/.095),drift=(1-Math.exp(-motion*3.2))*r*.4;
          p.piece(1,x,z,a+side*Math.PI/2,0,r*.92,r*.16,r*.16,side*r*.22,drift*side,0,
            phase+side*2.1,alpha*onset*.46,clamp((age-.06)/.12),cut+.09,heat*.42);
        }
      }
    }else if(s.kind==='bank'||s.kind==='mirror'){
      const mirror=s.kind==='mirror';
      // Both legs come only from the native reflected-velocity receipt. These
      // short surface paths explain the turn without inventing another projectile.
      p.piece(mirror?5:3,x,z,s.incoming,0,r*.85,r*(mirror?.14:.24),r*.15,r*.13,0,0,
        phase,alpha*(1-smooth((age-.12)/.23)),1,cut,heat*.65);
      if(s.outgoing!==null)p.piece(mirror?2:1,x,z,s.outgoing,0,r*(mirror?1.55:1.25),
        r*(mirror?.19:.24),r*.23,mirror?r*.06:r*.25,0,0,phase+2,
        alpha*smooth((age-.04)/.055),clamp((age-.03)/.13),cut+.05,heat*.8);
      p.piece(mirror?5:6,x,z,a+Math.PI/2,-r*.43,r*.47,r*.14,r*.20,0,0,0,
        phase+4,alpha*.72,clamp(age/.08),cut,heat*.55);
    }else{
      const failed=s.kind==='subsystem.disabled';
      // Failure separates loaded ribs and then lets charge die at each break.
      // Restoration bridges those seats in order before the material cools flat.
      for(let i=0;i<3;i++){
        const delay=i*.075,onset=smooth((age-delay)/.13),side=(i-1)*r*.36;
        const release=failed?(1-Math.exp(-motion*(2.2+i)))*r*.20:0;
        p.piece(failed?5:2,x,z,a+Math.PI/2,-r*(.34+i*.07),r*(.43-i*.04),r*.20,r*.29,
          failed?(i-1)*r*.19:r*.08,side+release*(i-1),0,phase+i*1.7,
          alpha*onset*.92,clamp((age-delay)/.22),cut+i*.08,heat*(failed?.8:.85));
      }
      p.piece(3,x,z,a,-r*.45,r*.5,r*.30,r*.075,0,0,0,phase,
        alpha*.48,clamp(age/.2),cut*.8,heat*.24);
    }
  }
  reproject(dx,dz){this.batch.reproject(dx,dz);if(this.live)this.dirty=true;}
  clear(){for(const s of this.slots){s.alive=false;s.key=null;}this.live=0;this.dirty=false;this.batch.begin(this.time);this.batch.end();}
  dispose(){if(this.disposed)return;this.clear();this.disposed=true;this.batch.dispose();}
}
