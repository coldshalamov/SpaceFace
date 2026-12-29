// PQ-146: bounded observations of applied physics. This module never changes motion or damage.
// The journal belongs to the registered grammar; physics supplies observations, not awards.
import { resolveGovernedCombatSpeed, getPropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { SHIPS, SHIP_BY_ID } from '../data/ships.js';
import { resolveCollisionConsequence } from './impulseKernel.js';
import { isHostileForAI } from '../ai/hostility.js';
import { witnessLineOfSight } from './lineOfSight.js';
import { finite } from '../core/math.js';
import { entityRemovalCursor, someEntityRemovedSince } from '../core/entityQuery.js';
export const EVIDENCE_REVISION = 2;
export const EVIDENCE_LIMITS = Object.freeze({ episodes: 32, nodes: 32, terminals: 8, edges: 4, horizon: 480, gap: 180 });
const JOURNALS = new WeakMap();
const IMPULSE_OBSERVERS=new WeakMap();
export function registerStuntImpulseObserver(state, fn, entityType = null) {
  let listeners = IMPULSE_OBSERVERS.get(state);
  if (!listeners) IMPULSE_OBSERVERS.set(state, listeners = new Map());
  listeners.set(fn, entityType);
  return () => listeners.delete(fn);
}
let activeState = null;
const point = (v) => ({ x: finite(v?.x), z: finite(v?.z) });
const idKey = (id) => `${typeof id}:${String(id)}`;
const REFERENCE_HULL = SHIP_BY_ID.get('ship_kestrel');
const SHIP_MASS_BY_ID = new Map(SHIPS.map(s => [s.id, s.mass]));
// THE WORLD ANSWERS (toy chest): who a body was, as the journal saw it at first observation. A live
// hull carries its faction; a wreck remembers the hull it was (aftermathWrecks hulkFactionId); a
// jettisoned cargo pod remembers what is inside. Unknown stays null - never guessed.
const JETTISONED_CARGO_PAYLOAD='jettisoned_cargo';
function lifeFactionId(entity) {
  const d=entity.data||{};
  const f=entity.type==='wreck'?(d.hulkFactionId??d.provenance?.victimFactionId??entity.factionId):(entity.factionId??d.factionId);
  return typeof f==='string'&&f?f:null;
}
function lifeCargo(entity) {
  const d=entity.data;
  if(entity.type!=='payload'||!d||d.payloadType!==JETTISONED_CARGO_PAYLOAD)return null;
  const amount=Number(d.amount);
  return typeof d.commodityId==='string'&&d.commodityId&&amount>0?{commodityId:d.commodityId,amount}:null;
}
export const angleBetween = (a, b) => {
  const m = Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z);
  return m > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.z * b.z) / m))) * 180 / Math.PI : 0;
};

// In a busy fight, newer contacts usually evict the oldest at capacity
// long before their time limit. The lower bound may lag evictions but can
// never delay expiry, even when a replay inserts an older contact.
class ContactHistory extends Map {
  #oldest = Infinity;
  set(key, value) {
    if (value.tick < this.#oldest) this.#oldest = value.tick;
    return super.set(key, value);
  }

  prune(tick) {
    if (tick - this.#oldest <= EVIDENCE_LIMITS.gap) return;
    this.#oldest = Infinity;
    this.forEach((contact, key) => {
      if (tick - contact.tick > EVIDENCE_LIMITS.gap) this.delete(key);
      else if (contact.tick < this.#oldest) this.#oldest = contact.tick;
    });
  }
}

export function bindStuntEvidence(state) {
  activeState = state;
  let journal = JOURNALS.get(state);
  if (!journal) {
    journal = { revision: EVIDENCE_REVISION, sequence: 0, lives: new Map(), livesByEntity: new WeakMap(), roots: new Map(), bodies: new Map(), contacts: new ContactHistory(), constraints: new Map(), bridles: new Map(), withheld: 0,
      referenceMass: REFERENCE_HULL.mass, referenceCruise: getPropulsionProfile(REFERENCE_HULL.driveId).combatSpeed };
    JOURNALS.set(state, journal);
  }
  return journal;
}
export function unbindStuntEvidence(state) { if (activeState === state) activeState = null; }
export function journalFor(state = activeState) { return state && JOURNALS.get(state); }
export function resetStuntEvidence(state) { const sequence=JOURNALS.get(state)?.sequence??0;JOURNALS.delete(state);const j=bindStuntEvidence(state);j.sequence=sequence;return j; }
export function bodyLife(entity, state = activeState) {
  const j = journalFor(state);
  if (!entity || entity.id == null || !j) return null;
  const cachedByEntity = j.livesByEntity && j.livesByEntity.get(entity);
  if (cachedByEntity && cachedByEntity.entity === entity) return cachedByEntity;
  const key = idKey(entity.id);
  let life = j.lives.get(key);
  if (life && life.entity === entity) {
    if (j.livesByEntity) j.livesByEntity.set(entity, life);
    return life;
  }
  // A restored life is rebound only through restoreStuntEvidence, never by a reused numeric ID.
  const id = `life:${key}:${++j.sequence}`;
  const isCraft = entity.type === 'ship' || entity.type === 'drone';
  const cruise = isCraft ? resolveGovernedCombatSpeed(entity, state) : j.referenceCruise;
  const hullId = entity.data ? (entity.data.shipId ?? entity.data.defId) : undefined;
  const shipMass = hullId !== undefined ? SHIP_MASS_BY_ID.get(hullId) : undefined;
  life = { id, entity, name: entity.name ?? entity.data?.name ?? String(entity.id), type: entity.type,
    mass: finite(entity.physicsBody?.mass ?? entity.mass), hull: finite(entity.hullMax ?? entity.hull),
    dryMass: finite(shipMass ?? entity.physicsBody?.mass ?? entity.mass),
    encounterId: entity.data?.encounter?.id ?? entity.data?.encounterId ?? (entity.data?.runCohort==='survival'?`${state.run?.seed}:${entity.data.runWave}`:null),
    cruise, radius: Math.max(0.01, finite(entity.radius ?? entity.r ?? entity.size)),
    length: Math.max(0.02, finite(entity.hullLength ?? entity.length ?? (entity.radius ?? entity.r ?? entity.size) * 2)),
    factionId: lifeFactionId(entity), cargo: lifeCargo(entity),
    deathTick: entity.alive === false || entity.type === 'wreck' ? finite(state.tick) : null };
  j.lives.set(key, life);
  if (j.livesByEntity) j.livesByEntity.set(entity, life);
  // A record made for a body that already left the world is due at the next sweep.
  if (state.entities?.get?.(entity.id) !== entity) j.livesStale = true;
  return life;
}
export function noteBodyDeath(entity, state = activeState) {
  const life = bodyLife(entity, state);
  if (life && life.deathTick == null) life.deathTick = finite(state.tick);
  return life;
}
function node(j, root, value) {
  if (root.nodes.length >= EVIDENCE_LIMITS.nodes) { root.truncated = true; j.withheld++; return false; }
  root.nodes.push({ ...value, id: `edge:${++j.sequence}` });
  return true;
}
function liveRoot(j, id, tick) {
  const root = j.roots.get(id);
  return root && !root.truncated && tick >= root.tick && tick - root.tick <= EVIDENCE_LIMITS.horizon ? root : null;
}
export function observeAppliedImpulse(entity, before, after, provenance, tick, kind = 'impulse', state = activeState, delivery = null) {
  if (delivery) delivery.notified = false;
  const j = journalFor(state);
  if (!j || !entity || state.entities?.get(entity.id)!==entity || !before || !after || !Number.isFinite(tick)) return null;
  if(tick>state.tick || tick<state.tick-480)return null;
  const dvx = after.x - before.x;
  const dvz = after.z - before.z;
  if (!Number.isFinite(dvx) || !Number.isFinite(dvz) || (dvx * dvx + dvz * dvz) < 1e-16) return null;
  const life = bodyLife(entity, state);
  const dv = { x: dvx, z: dvz };
  const delivered=root=>{
    // Read the live subscription order on every delivery. A callback may
    // touch native motion, even if it unregisters itself before returning.
    const listeners = IMPULSE_OBSERVERS.get(state);
    if (listeners) for (const fn of listeners.keys()) {
      const type = listeners.get(fn);
      if (type != null && type !== entity.type) continue;
      fn({entity,before,after,provenance,tick,kind,root});
      if (delivery) delivery.notified = true;
    }
    return root;
  };
  const existing = j.bodies.get(life.id);
  if(kind==='field') {
    const root=existing&&liveRoot(j,existing.rootId,tick),f=provenance?.field;
    if(!root||existing.edges>=4)return delivered(null);
    if(!f){root.truncated=true;j.withheld++;delete root.fieldActive;return null;}
    let span=root.fieldActive;
    if(span&&span.fieldId!==f.id){root.truncated=true;j.withheld++;return null;}
    if(!span){
      const origin=existing.origin??root;
      const rx=origin.pos.x-f.x,rz=origin.pos.z-f.z,v=origin.before,s=v.x*v.x+v.z*v.z;
      const t=s>0?Math.max(0,Math.min(3,-(rx*v.x+rz*v.z)/s)):0;
      const miss=Math.hypot(rx+v.x*t,rz+v.z*t)-(f.radius+life.radius);
      // The verified kind rides the producer row (f.kind); rows minted before that carriage
      // still name it in the provenance tag (`field_well` / `field_repulsor`). Unknown stays
      // null — recognition reads unknown as neutral, never as the pilot's Pull or Shove.
      const tagKind=typeof provenance?.tag==='string'&&provenance.tag.startsWith('field_')?provenance.tag.slice(6):null;
      span=root.fieldActive={fieldId:f.id,fieldOwnerId:f.ownerId??null,fieldKind:typeof f.kind==='string'&&f.kind?f.kind:tagKind,entityId:entity.id,lifeId:life.id,entryTick:tick,lastTick:tick,before:point(before),after:point(after),dv:{x:0,z:0},
        entryCausal:miss>=0.25*(f.radius+life.radius)};
    } else if(span.fieldKind==null&&typeof f.kind==='string'&&f.kind)span.fieldKind=f.kind;
    span.dv.x+=dv.x;span.dv.z+=dv.z;span.after.x=after.x;span.after.z=after.z;span.lastTick=tick;
    existing.lastTick=tick;
    return delivered(root);
  }
  const actorId = provenance?.actorId;
  // Unknown force can remove retained useful ownership; it never creates player authorship.
  if (actorId == null || actorId !== state.playerId || kind === 'collision') {
    if (existing) { existing.other.x += dv.x; existing.other.z += dv.z; }
    return delivered(null);
  }
  const previous = existing && liveRoot(j, existing.rootId, tick);
  const continuingConstraint=kind==='constraint'&&previous?.constraint?.attached&&previous.constraint.id===provenance.attachmentId;
  const previousNode = continuingConstraint?previous.nodes.find(n=>n.kind==='constraint'):previous?.nodes.at(-1);
  const grouped = previous && previousNode?.kind === kind && tick - (previousNode.endTick ?? previousNode.tick) <= 45
    && (kind === 'constraint' || angleBetween(previousNode.dv ?? dv, dv) <= 15) && previous.sourceLife === life.id;
  if (grouped) {
    previous.dv.x += dv.x; previous.dv.z += dv.z;
    previous.after = point(after);
    previousNode.dv.x += dv.x; previousNode.dv.z += dv.z;
    previousNode.endTick = tick;
    existing.useful.x += dv.x; existing.useful.z += dv.z;
    existing.lastTick=tick;
    return delivered(previous);
  }
  pruneEvidence(state, tick);
  if (j.roots.size + (j.pendingRootTicks?.size || 0) >= EVIDENCE_LIMITS.episodes) { j.withheld++; return null; }
  const playerBody = state.entities?.get?.(state.playerId);
  const id = `root:${++j.sequence}`;
  const playerLife = bodyLife(playerBody, state);
  const root = { id, actorId, sourceId: entity.id, sourceLife: life.id, tick,
    kind, weaponId: provenance.weaponId ?? null, pos: point(entity.pos), before: point(before), after: point(after), dv,
    reference: { mass: life.mass, hull: life.hull, cruise: life.cruise, radius: life.radius, length: life.length },
    playerMass: playerLife?.dryMass ?? 0,
    playerLength: playerLife?.length ?? 0, encounterId:life.encounterId,
    sourceName: life.name, sceneReferenceMass:j.referenceMass, referenceMomentum:0.2*j.referenceMass*j.referenceCruise,
    sourceType: entity.type, sourceDeathTick: life.deathTick,sourceHostile:isHostileForAI(state,entity,playerBody),
    sourceFactionId: life.factionId??null, sourceCargo: life.cargo?{...life.cargo}:null,
    // PQ-146 §6.2: the player's position and whether the direct player→source line was blocked at
    // the opening of the proved chain. Line Contracts read these; scoring does not.
    playerPos: playerBody?.pos ? point(playerBody.pos) : null,
    sourceOccludedAtRoot: playerBody?.pos && entity.id !== playerBody.id
      ? !witnessLineOfSight(state, { id: playerBody.id, pos: playerBody.pos }, entity.pos, [playerBody.id, entity.id]) : null,
    previousRoot: previous && tick - previous.tick <= 120 ? previous.id : null,
    nodes: [], terminals: [], truncated: false };
  node(j, root, { kind, tick, entityId: entity.id, lifeId: life.id, pos: point(entity.pos), before: point(before), after: point(after), dv: point(dv) });
  j.roots.set(root.id, root);
  j.bodies.set(life.id, { rootId: root.id, lastTick: tick, edges: 0, useful: point(dv), other: { x: 0, z: 0 },origin:{pos:point(entity.pos),before:point(before),tick} });
  return delivered(root);
}

// The solver can skip both native velocity samples for non-player lines.
export function constraintJournal(attachment, state = activeState) {
  return state && attachment.ownerId === state.playerId ? journalFor(state) : null;
}

const BUCK_TICKS = 6; // CAPTURE_SLACK_S in attachmentSprings.js
export function observeConstraint(attachment, before, after, tick, state = activeState) {
  const j = constraintJournal(attachment, state);
  if (!j) return;
  tick=state.tick;
  const source = attachment.owner.entity, target = attachment.target.entity;
  const life = bodyLife(target, state);
  const tension = attachment.springState?.lastTension ?? 0;
  const dx = target.pos.x - source.pos.x, dz = target.pos.z - source.pos.z;
  const angle = Math.atan2(dz, dx);
  let c = j.constraints.get(attachment.id);
  if (!c) {
    c = { id: attachment.id, actorId: source.id, targetId: target.id, lifeId: life.id, startTick: tick,
      loadedTicks: 0, sweep: 0, angle, start: point(target.pos),sourceStart:point(source.pos),displacement: 0, attached: true, rootId: null };
    j.constraints.set(c.id, c);
  }
  c.attached = true;
  c.lastTick = tick;
  if (!(tension > 0) || !before || !after) {
    // A taut line bucks. It is the same swing until it has hung slack long enough to be caught afresh.
    if (c.loadedTicks > 0 && (c.slackTicks = (c.slackTicks || 0) + 1) <= BUCK_TICKS) { c.loadedTicks++; return; }
    c.loadedTicks = 0; c.sweep = 0; c.angle = angle; c.start.x=target.pos.x; c.start.z=target.pos.z;c.sourceStart=point(source.pos);c.startTick=tick;c.displacement=0; return;
  }
  const root = observeAppliedImpulse(target, before, after, { actorId: source.id, weaponId: attachment.defId,attachmentId:attachment.id }, tick, 'constraint', state);
  if (root) c.rootId = root.id;
  c.loadedTicks++; c.slackTicks = 0;
  c.sweep += Math.abs(Math.atan2(Math.sin(angle - c.angle), Math.cos(angle - c.angle))) * 180 / Math.PI;
  c.angle = angle;
  c.displacement = Math.hypot(target.pos.x - c.start.x, target.pos.z - c.start.z);
  if (root) root.constraint = c;
}
export function observeRelease(attachmentId, tick, reason, state = activeState) {
  const j = journalFor(state), c = j?.constraints.get(attachmentId);
  if (!c || !c.attached) return;
  tick=state.tick;
  c.attached = false;
  c.release = { id: `release:${++j.sequence}`, tick, reason, grade: null };
  const root = liveRoot(j, c.rootId, tick);
  if (root) { root.constraint = c; root.release = c.release;
    node(j,root,{kind:'release',tick,entityId:c.targetId,lifeId:c.lifeId,releaseId:c.release.id,reason});
    const influence=j.bodies.get(c.lifeId);if(influence)influence.lastTick=tick; }
}
export function observeReleaseGrade(targetId, grade, tick, state = activeState) {
  const j = journalFor(state);
  if (!j) return;
  for (const c of j.constraints.values()) if (c.targetId === targetId && c.release && Math.abs(c.release.tick - tick) <= 1) {
    c.release.grade = grade;
    const root = j.roots.get(c.rootId);
    if (root?.release?.id === c.release.id) root.release.grade = grade;
  }
}
export function contactKey(tick, a, b) {
  // Two-element sort is a compare-swap: idKey always returns a string, so string <= is the
  // same UTF-16 order Array.prototype.sort() would use, and equal keys join identically.
  const ka = idKey(a), kb = idKey(b);
  return ka <= kb ? `${tick}|${ka}|${kb}` : `${tick}|${kb}|${ka}`;
}
export function observeContact(a, b, contact, state = activeState) {
  return recordOwnedContact(a, b, { ...contact }, state);
}

// The solver already assembled a private observation separate from its
// receipt. Complete that record in place. External observers keep their input.
export function recordOwnedContact(a, b, contact, state = activeState) {
  const j = journalFor(state);
  if (!j || state.entities?.get(a.id)!==a || state.entities?.get(b.id)!==b || !contact.beforeA || !contact.beforeB) return;
  const tick = finite(state.tick), la = bodyLife(a, state), lb = bodyLife(b, state);
  contact.tick = tick;
  contact.aId = a.id;
  contact.bId = b.id;
  contact.aLife = la.id;
  contact.bLife = lb.id;
  contact.aPos = point(contact.positionA ?? a.pos);
  contact.bPos = point(contact.positionB ?? b.pos);
  contact.aRef = { ...la, entity: undefined };
  contact.bRef = { ...lb, entity: undefined };
  contact.paths = [];
  // Both sides observe the same pre-contact ancestry. A transfer cannot bounce back in this loop.
  const ia=j.bodies.get(la.id),ib=j.bodies.get(lb.id);
  for (let direction = 0; direction < 2; direction++) {
    const forward = direction === 0;
    const source = forward ? a : b;
    const target = forward ? b : a;
    const sl = forward ? la : lb;
    const tl = forward ? lb : la;
    const sv = forward ? contact.beforeA : contact.beforeB;
    const tv = forward ? contact.beforeB : contact.beforeA;
    const influence = forward ? ia : ib;
    const root = influence && liveRoot(j, influence.rootId, tick);
    if (!root || tick < influence.lastTick || tick - influence.lastTick > EVIDENCE_LIMITS.gap || influence.edges >= EVIDENCE_LIMITS.edges) continue;
    const sourcePos=source===a?contact.aPos:contact.bPos,targetPos=target===a?contact.aPos:contact.bPos;
    const axis = { x: targetPos.x - sourcePos.x, z: targetPos.z - sourcePos.z };
    const mag = Math.hypot(axis.x, axis.z);
    if (!(mag > 0)) continue;
    axis.x /= mag; axis.z /= mag;
    const normalLength=Math.hypot(contact.normal?.x??0,contact.normal?.z??0);
    if(normalLength>0) {
      const sign=(axis.x*contact.normal.x+axis.z*contact.normal.z)>=0?1:-1;
      axis.x=sign*contact.normal.x/normalLength;axis.z=sign*contact.normal.z/normalLength;
    }
    const helpful = Math.max(0, influence.useful.x * axis.x + influence.useful.z * axis.z);
    const otherHelpful = Math.max(0, influence.other.x * axis.x + influence.other.z * axis.z);
    const useful = Math.hypot(influence.useful.x, influence.useful.z);
    const origin=influence.origin??root;
    const dt = (tick - origin.tick) / 60;
    const radius = sl.radius + tl.radius;
    const tx = targetPos.x - tv.x * dt, tz = targetPos.z - tv.z * dt;
    const rx = origin.pos.x - tx, rz = origin.pos.z - tz;
    const vx = origin.before.x - tv.x, vz = origin.before.z - tv.z;
    const speed2 = vx * vx + vz * vz;
    // Do not turn arriving sooner at a wall into a miss-to-hit: test the whole local flight
    // corridor, including where the unchanged trajectory would arrive after this contact.
    const t = speed2 > 0 ? Math.max(0, Math.min(3, -(rx * vx + rz * vz) / speed2)) : 0;
    const missDistance = Math.hypot(rx + vx * t, rz + vz * t) - radius;
    const changedCorridor = missDistance >= 0.25 * radius;
    const power = helpful >= 0.15 * root.reference.cruise && helpful >= 0.6 * (helpful + otherHelpful);
    const priorMagnitude=Math.hypot(origin.before.x,origin.before.z);
    const side=priorMagnitude>0?{x:-origin.before.z/priorMagnitude,z:origin.before.x/priorMagnitude}:null;
    const lateral=side?influence.useful.x*side.x+influence.useful.z*side.z:0;
    const retainedLateral=side?((influence.useful.x+influence.other.x)*side.x+(influence.useful.z+influence.other.z)*side.z)*Math.sign(lateral):0;
    const steering = useful >= 0.1 * root.reference.cruise && angleBetween(origin.before,sv) >= 15 && changedCorridor
      &&retainedLateral>=.1*root.reference.cruise;
    // A negative accumulated other component cancels attribution instead of refreshing it.
    const retained = (influence.useful.x + influence.other.x) * axis.x + (influence.useful.z + influence.other.z) * axis.z;
    const priorSpeed=Math.sqrt(speed2),reducedMass=target.physicsBody?.dynamic===false?sl.mass:sl.mass*tl.mass/(sl.mass+tl.mass);
    // A conservative upper bound on the unchanged contact uses elastic reversal (2mu*v).
    // Only a bound below both death and the quarter-hull gate proves sub-material severity;
    // shields, armor and uncertain helm loss cannot turn this into a permissive fallback.
    const priorSource=changedCorridor?null:resolveCollisionConsequence({target:source,other:target,exchangedMomentum:2*reducedMass*priorSpeed,preSolveClosingSpeed:priorSpeed,tick});
    const priorTarget=changedCorridor?null:resolveCollisionConsequence({target,other:source,exchangedMomentum:2*reducedMass*priorSpeed,preSolveClosingSpeed:priorSpeed,tick});
    const submaterialSource=!!priorSource&&priorSource.impactDamage<Math.min(source.hull,.25*sl.hull);
    const submaterialTarget=!!priorTarget&&priorTarget.impactDamage<Math.min(target.hull,.25*tl.hull);
    if ((!changedCorridor&&!submaterialSource&&!submaterialTarget) || (!(power&&retained>0) && !steering)) continue;
    // PQ-146 §6.2: was the direct player→target line occluded at the opening of the proved chain?
    // For the chain's own source the root-time measurement is exact. For another victim, only an
    // unimpelled body can be honestly back-projected to the opening tick — an impelled one reads
    // as unknown rather than guessed.
    let playerOccludedAtRoot=null;
    if(root.playerPos) {
      if(tl.id===root.sourceLife)playerOccludedAtRoot=root.sourceOccludedAtRoot===true;
      else if(!j.bodies.has(tl.id)) {
        const back=(tick-root.tick)/60;
        const thenPos={x:targetPos.x-tv.x*back,z:targetPos.z-tv.z*back};
        playerOccludedAtRoot=!witnessLineOfSight(state,{id:state.playerId,pos:root.playerPos},thenPos,[state.playerId,source.id,target.id]);
      }
    }
    // Closing speed is how fast the pair was approaching, not how the solver aimed its
    // max-force vector. On a sphere that vector can sit tangential to the center line and
    // project a real strike (~120) down to 0, so a flail kill never clears half cruise.
    // The contact's pre-solve radial closing is that center-line approach; the force-axis
    // projection stays as the fallback for contacts that never recorded one.
    const normalClosing = Math.max(0, (sv.x-tv.x)*axis.x+(sv.z-tv.z)*axis.z);
    const radialClosing = Number.isFinite(contact.preSolveClosingSpeed) ? Math.max(0, contact.preSolveClosingSpeed) : 0;
    const path = { rootId: root.id, sourceId: source.id, targetId: target.id, sourceLife: sl.id, targetLife: tl.id, playerOccludedAtRoot,
      sourceOccludedAtRoot:sl.id===root.sourceLife?root.sourceOccludedAtRoot:null,
      tick, edges: influence.edges + 1, usefulDeltaV: useful, closingSpeed: Math.max(normalClosing, radialClosing),
      missDistance,changedCorridor,submaterialSource,submaterialTarget,priorSpeed,normal: axis, sourceVelocity: point(sv), targetVelocity: point(tv),
      momentum: (target.physicsBody?.dynamic === false || ['asteroid','station','planet'].includes(target.type) ? sl.mass : sl.mass*tl.mass/(sl.mass+tl.mass)) * Math.max(0,(sv.x-tv.x)*axis.x+(sv.z-tv.z)*axis.z) };
    contact.paths.push(path);
    // One per-direction pass for ongoing + prior-transfer (first match each, as the two
    // finds did), pure and before the contact push below, so a cap-failure continue stays
    // exact; the intercept find further down is unchanged and sees the same first match.
    const carried=j.bodies.get(tl.id);
    let ongoing=null,priorNode=null;
    for(const n of root.nodes){
      if(n.kind!=='contact'||n.sourceLife!==sl.id||n.targetLife!==tl.id)continue;
      if(!ongoing&&tick-(n.endTick??n.tick)<=1)ongoing=n;
      if(!priorNode&&carried&&n.tick===carried.contactTick)priorNode=n;
    }
    let contactNode=ongoing;
    if(ongoing){ongoing.endTick=tick;ongoing.momentum=Math.max(ongoing.momentum,path.momentum);}
    else if (!node(j, root, { ...path, kind: 'contact', pos: point(contact.pos) })) continue;
    else contactNode=root.nodes.at(-1);
    const transferred = source.id === a.id ? contact.afterB : contact.afterA;
    if (transferred&&target.physicsBody?.dynamic!==false&&!['asteroid','station','planet'].includes(target.type)) {
      // The solver resolves one physical contact over consecutive ticks. The transfer to the
      // struck body is the whole episode's velocity change measured from its pre-contact motion,
      // never one tick's slice, so the origin of its new corridor stays at the first contact tick.
      // A native pair may separate for a few ticks between solver receipts. Its first
      // player-authored push is not natural pre-existing motion on re-contact. Retain
      // that counterfactual only for the same transfer edge and unchanged carried
      // net motion; an unmatched independent velocity starts a fresh conservative
      // counterfactual. This does not reconstruct a history of net-zero forces.
      // Match the 1e-3 native motion tolerance used by restoreStuntEvidence below;
      // 1e-8 is the journal's existing minimum observable impulse. Attached rope
      // interception keeps its episode-local baseline and is not extended here.
      const sameEpisode=!!(ongoing&&carried&&carried.rootId===root.id&&carried.contactTick===ongoing.tick);
      // priorNode is the pre-push first match from the pass above. When ongoing missed, the
      // just-pushed contact node is the last node the original find could see: it matches
      // exactly when carried.contactTick is this tick, so it stands in only then.
      const priorTransfer=!sameEpisode&&carried&&(priorNode??(!ongoing&&carried.contactTick===tick?contactNode:null));
      const retaining=!!(carried&&carried.rootId===root.id&&carried.edges===path.edges
        &&priorTransfer&&carried.origin&&root.constraint?.attached!==true&&tick>=carried.lastTick
        &&tick-carried.lastTick<=EVIDENCE_LIMITS.gap
        &&Math.hypot(carried.other.x,carried.other.z)<1e-8
        &&Math.hypot(tv.x-carried.origin.before.x-carried.useful.x,
          tv.z-carried.origin.before.z-carried.useful.z)<=1e-3);
      const continuing=sameEpisode||retaining;
      const before=continuing?carried.origin.before:point(tv);
      const dv = { x: transferred.x-before.x, z: transferred.z-before.z };
      const line=root.constraint,player=line&&state.entities.get(line.actorId);
      // A rendered rope is not a collider. Only an actual endpoint/body contact can supply
      // this receipt; the victim must also cross the displaced loaded segment, then have a
      // separate downstream physical consequence. Damage-only monofilament sweeps never enter.
      if(line?.attached&&line.loadedTicks>=9&&player&&source.id===line.targetId&&target.id!==line.actorId
        &&tick-line.startTick<=90&&line.displacement>0&&line.sourceStart) {
        if(!continuing) {
          const lx=sourcePos.x-player.pos.x,lz=sourcePos.z-player.pos.z,ll=lx*lx+lz*lz;
          const along=ll>0?((targetPos.x-player.pos.x)*lx+(targetPos.z-player.pos.z)*lz)/ll:-1;
          const previousTarget={x:targetPos.x-tv.x*(tick-line.startTick)/60,z:targetPos.z-tv.z*(tick-line.startTick)/60};
          contactNode.lineNear=along>0&&along<1&&Math.hypot(targetPos.x-player.pos.x-lx*along,targetPos.z-player.pos.z-lz*along)<=tl.radius;
          contactNode.lineOldMiss=segmentSeparation(line.sourceStart,line.start,previousTarget,{x:previousTarget.x+tv.x*1.5,z:previousTarget.z+tv.z*1.5})>tl.radius;
        }
        const transverse=Math.hypot(before.x,before.z)>0?Math.abs(dv.x*before.z-dv.z*before.x)/Math.hypot(before.x,before.z):0;
        const intercept=root.nodes.find(n=>n.kind==='line_intercept'&&n.lifeId===tl.id&&n.contactTick===contactNode.tick);
        if(intercept){intercept.deltaV=Math.max(intercept.deltaV,transverse);intercept.after=point(transferred);intercept.endTick=tick;}
        else if(contactNode.lineNear&&contactNode.lineOldMiss&&transverse>=.3*tl.cruise)node(j,root,{kind:'line_intercept',tick,contactTick:contactNode.tick,entityId:target.id,lifeId:tl.id,
          sourceId:source.id,targetId:target.id,loadedTicks:line.loadedTicks,endpointDisplacement:line.displacement,
          displacementTick:line.startTick,deltaV:transverse,crossedPriorCorridor:true,normal:point(axis),before:point(before),after:point(transferred)});
      }
      j.bodies.set(tl.id, { rootId: root.id, lastTick: tick, edges: path.edges, useful: dv, other: { x:0,z:0 },
        origin:continuing?carried.origin:{pos:point(target.pos),before,tick},contactTick:contactNode.tick });
    }
  }
  j.contacts.set(contactKey(tick,a.id,b.id), contact);
  if(j.contacts.size>256)j.contacts.delete(j.contacts.keys().next().value);
}
function segmentSeparation(a,b,c,d) {
  const cross=(p,q,r)=>(q.x-p.x)*(r.z-p.z)-(q.z-p.z)*(r.x-p.x);
  const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
  if(ab1*ab2<0&&cd1*cd2<0)return 0;
  const pointSegment=(p,q,r)=>{const x=r.x-q.x,z=r.z-q.z,len=x*x+z*z,t=len?Math.max(0,Math.min(1,((p.x-q.x)*x+(p.z-q.z)*z)/len)):0;return Math.hypot(p.x-q.x-t*x,p.z-q.z-t*z);};
  return Math.min(pointSegment(a,c,d),pointSegment(b,c,d),pointSegment(c,a,b),pointSegment(d,a,b));
}
/**
 * Query half of evidenceForConsequence: resolves the same {root,path,contact,previousRoot}
 * record but returns the LIVE journal objects — for callers that read a few scalars
 * synchronously and drop the result. Anything that crosses a frame boundary (emit payloads,
 * deferred consumers) must keep the structuredClone: the journal's nodes/paths arrays are
 * appended across ticks and a shared record would leak post-emit mutations into a frozen
 * receipt.
 */
export function evidenceForConsequenceLive(receipt, state = activeState) {
  const j = journalFor(state);
  const contact = j?.contacts.get(contactKey(receipt.tick,receipt.targetId,receipt.otherId));
  const path = contact?.paths.find(p => (p.targetId === receipt.targetId&&(p.changedCorridor||p.submaterialTarget))
    || (p.sourceId === receipt.targetId&&(p.changedCorridor||p.submaterialSource)&&(['terrain','structure'].includes(receipt.surface)||receipt.otherMass>=150)));
  const root = path && liveRoot(j,path.rootId,receipt.tick);
  if (root) return { revision:EVIDENCE_REVISION, root, path, contact, previousRoot: root.previousRoot ? liveRoot(j,root.previousRoot,receipt.tick) : null };
  // A rope the player tied between two hulls is evidence too, even though no impulse the journal
  // measured reached the struck body: the pair is the root (THE WORLD ANSWERS T1).
  return j?.bridles?.size ? bridleEvidence(j, receipt, state, contact) : null;
}
export function evidenceForConsequence(receipt, state = activeState) {
  const e = evidenceForConsequenceLive(receipt, state);
  return e && structuredClone(e);
}
export function pruneEvidence(state, tick, livesSweepEvery = 1) {
  const j = journalFor(state); if (!j) return;
  // Map.forEach passes the key separately. Iterating entries here used to
  // allocate a pair for every live contact and body on every simulation step.
  let closingField = false;
  j.roots.forEach((r, id) => {
    if (tick - r.tick > 480 || tick < r.tick) j.roots.delete(id);
    else if (r.fieldActive && !(r.fieldActive.lastTick >= tick - 1)) closingField = true;
  });
  j.pendingRootTicks?.forEach((saved, id) => { if (tick - saved > 480 || tick < saved) j.pendingRootTicks.delete(id); });
  j.bodies.forEach((b, id) => { if (!j.roots.has(b.rootId)) { j.bodies.delete(id); j.livesStale = true; } });
  j.contacts.prune(tick);
  j.constraints.forEach((c, id) => { if (!c.attached && tick - c.lastTick > 480) j.constraints.delete(id); });
  j.bridles?.forEach((b, id) => {
    if (tick - b.startTick > EVIDENCE_LIMITS.horizon || tick < b.startTick) j.bridles.delete(id);
  });
  // `lives` is the one unbounded collection here: a long fight accrues a record per body that
  // ever entered an observation. The per-tick caller sweeps it on a cadence, and no caller
  // sweeps unless some record can have gone stale since the last sweep.
  if ((livesSweepEvery <= 1 || tick % livesSweepEvery === 0) && takeStaleLives(j, state.entities)) {
    j.lives.forEach((l, id) => {
      if (state.entities?.get?.(l.entity.id)!==l.entity && !j.bodies.has(l.id)) {
        j.lives.delete(id);
        j.livesByEntity?.delete(l.entity);
      }
    });
  }
  // The live tick closes fields after stale influences have been removed.
  // No second pass over the roots is needed until a field interval ends.
  return closingField;
}
// A record is swept when its body is no longer the Map's occupant and no influence holds it.
// After a sweep none qualifies, until a body with a record leaves the Map, an influence is
// dropped, or a record is made for a body already gone.
function takeStaleLives(j, entities) {
  const cursor = entityRemovalCursor(entities);
  const stale = j.livesStale || cursor < 0 || j.livesMap !== entities
    || someEntityRemovedSince(entities, j.livesCursor, e => j.livesByEntity?.has(e) !== false);
  j.livesMap = entities;
  j.livesCursor = cursor;
  j.livesStale = false;
  return stale;
}
export function closeFieldIntervals(state,tick) {
  const j=journalFor(state);if(!j)return;
  for(const r of j.roots.values()){
    const f=r.fieldActive;if(!f||f.lastTick>=tick-1)continue;
    const influence=j.bodies.get(f.lifeId);
    if(f.entryCausal&&influence&&influence.edges<4) {
      node(j,r,{kind:'field_exit',fieldId:f.fieldId,fieldOwnerId:f.fieldOwnerId??null,fieldKind:f.fieldKind??null,entityId:f.entityId,lifeId:f.lifeId,entryTick:f.entryTick,tick:f.lastTick,
        entryCausal:true,bend:angleBetween(f.before,f.after),deltaV:Math.hypot(f.dv.x,f.dv.z),before:f.before,after:f.after});
      influence.edges++;
      // The proved field is a transfer, not a new player root. Retain only the old useful
      // magnitude along the measured exit trajectory; the field's energy is never player impulse.
      const speed=Math.hypot(f.after.x,f.after.z),mag=Math.hypot(influence.useful.x,influence.useful.z);
      if(speed>0){influence.useful.x=mag*f.after.x/speed;influence.useful.z=mag*f.after.z/speed;}
    }
    delete r.fieldActive;
  }
}

/** Save only roots whose physical bodies will be restored, and compact facts without live pointers. */
export function serializeStuntEvidence(state,extraIds=[]) {
  const j=journalFor(state);if(!j)return null;
  pruneEvidence(state,state.tick);
  const ids = pendingReferences(state, j, false);
  ids.add(state.playerId);
  for (const id of extraIds) ids.add(id);
  const lives = [];
  j.lives.forEach((life, key) => {
    const e = life.entity;
    if (!ids.has(e.id) && !j.bodies.has(life.id)) return;
    lives.push([key, { ...life, entity: undefined, entityId: e.id,
      position: point(e.pos), velocity: point(e.vel), entityType: e.type }]);
  });
  return {revision:2,sequence:j.sequence,referenceMass:j.referenceMass,referenceCruise:j.referenceCruise, lives,
    roots:[...j.roots],bodies:[...j.bodies],constraints:[...j.constraints],withheld:j.withheld};
}
export function restoreStuntEvidence(state,raw,remap=null,{append=false}={}) {
  const j=append?journalFor(state):resetStuntEvidence(state);
  if(!j)return null;
  j.livesStale=true;
  if(raw?.revision!==2 || !Number.isSafeInteger(raw.sequence))return j;
  raw=structuredClone(raw);
  const mapped=id=>remap?.get(String(id))??id;
  const remapNode=n=>{for(const key of ['entityId','actorId','sourceId','targetId','projectileOwnerId','fieldOwnerId'])if(n[key]!=null)n[key]=mapped(n[key]);};
  for(const [,r] of raw.roots??[]){remapNode(r);for(const n of r.nodes??[])remapNode(n);if(r.constraint)remapNode(r.constraint);if(r.fieldActive)remapNode(r.fieldActive);}
  for(const [,c] of raw.constraints??[])remapNode(c);
  j.sequence=append?Math.max(j.sequence,raw.sequence):raw.sequence;
  for(const [key,saved] of (raw.lives??[])) {
    const e=state.entities?.get?.(mapped(saved.entityId));
    if(!e || e.type!==(saved.entityType??saved.type) || Math.hypot(e.pos.x-saved.position.x,e.pos.z-saved.position.z)>1e-3
      || Math.hypot(e.vel.x-saved.velocity.x,e.vel.z-saved.velocity.z)>1e-3)continue;
    const prior=j.lives.get(idKey(e.id));
    // A newly admitted semantic body can take its saved life, but fresh earned evidence on
    // that body must never be replaced by a late callback from its earlier saved lifetime.
    if(append&&prior&&prior.id!==saved.id&&(j.bodies.has(prior.id)
      ||Object.values(j.projectiles?.shots||{}).some(shot=>shot.lifeId===prior.id)))continue;
    const restored = {...saved,entity:e};
    j.lives.set(idKey(e.id),restored);
    if (j.livesByEntity) j.livesByEntity.set(e, restored);
  }
  const validLives=new Set([...j.lives.values()].map(l=>l.id));
  for(const [id,r] of (raw.roots??[]).slice(0,32))if((!append||!j.roots.has(id)&&j.roots.size<32)
    &&validLives.has(r.sourceLife)&&r.nodes?.length<=32&&r.tick<=state.tick&&state.tick-r.tick<=480)j.roots.set(id,r);
  for(const [life,b] of (raw.bodies??[]))if((!append||!j.bodies.has(life))&&validLives.has(life)&&j.roots.has(b.rootId)&&b.edges<=4)j.bodies.set(life,b);
  for(const [id,c] of (raw.constraints??[]).slice(0,32))if((!append||!j.constraints.has(id)&&j.constraints.size<32)
    &&validLives.has(c.lifeId)&&j.roots.has(c.rootId))j.constraints.set(id,c);
  j.withheld=append?Math.max(j.withheld,raw.withheld??0):raw.withheld??0;
  return j;
}
export function pendingStuntBodyIds(state) {
  return pendingReferences(state, journalFor(state), true);
}

function pendingReferences(state, j, includeLives) {
  const out = new Set();
  for(const field of Object.values(state.fields?.deployed??{}))if(field.emitterId!=null)out.add(field.emitterId);
  for(const episode of Object.values(state.story?.titles?.stuntWitnessing?.episodes??{}))
    for(const observer of Object.values(episode.observers??{}))if(observer.id!=null)out.add(observer.id);
  for(const report of state.story?.titles?.stuntWitnessing?.reports??[]){out.add(report.senderId);out.add(report.receiverId);}
  for(const bark of state.barkDirector?.stuntRecognition?.pending??[])if(bark.speakerId!=null)out.add(bark.speakerId);
  if (includeLives && j?.bodies.size) {
    for (const life of j.lives.values()) if (j.bodies.has(life.id)) out.add(life.entity.id);
  }
  for (const c of j?.constraints.values() ?? []) if (j.roots.has(c.rootId)) {
    out.add(c.actorId);
    out.add(c.targetId);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// THE WORLD ANSWERS T1 - Bolas. "Twin Bridle ties two light hostiles; their coupled inertia makes
// them orbit each other; the pair lawn-darts into the nearest rock."
//
// tetherGameplay owns the rope (massline:bridleLinked / bridleCut / bridleEnded) and the catch
// tumble; the journal only OBSERVES. The link opens one root per bridled hull (the relative
// velocity the rope redistributed is the pair's "throw", split by the partner's mass exactly as
// tetherGameplay._tumbleBridledPair splits it), and every tick the pair's own geometry accrues the
// orbit sweep: how far the line between the hulls has turned. A later hard contact by either hull
// within the root horizon is then evidence like any other: classifyStuntEvidence reads the orbit and
// the closing speed, and the same receipt that carries the evidence carries the player's
// provenance, so a kill the pair causes is the player's.
export const BRIDLE_EVIDENCE = Object.freeze({
  // Half a turn of the pair line is an orbit; a rope that never swung is a leash, not bolas.
  orbitDegrees: 90,
  // How hard the pair must have been going, as a fraction of the struck hull's reference cruise.
  closingFraction: 0.25,
  // A cut or ended rope keeps its momentum: contacts still count this long afterwards.
  endedGapTicks: EVIDENCE_LIMITS.gap,
});
const BRIDLE_HULLS = new Set(['ship', 'drone']);
const isBridleHull = (state, e) => !!e && e.id !== state.playerId && e.alive !== false && BRIDLE_HULLS.has(e.type);
export function observeTwinBridle(state, link, tick = state?.tick) {
  const j = journalFor(state);
  if (!j || !link || link.attachmentId == null || state.playerId == null || !Number.isFinite(tick)) return null;
  const key = idKey(link.attachmentId);
  const known = j.bridles.get(key);
  // A duplicate or replayed link receipt is the same rope, never a second episode.
  if (known) return known;
  const a = state.entities?.get?.(link.sourceId), b = state.entities?.get?.(link.targetId);
  if (a === b || !isBridleHull(state, a) || !isBridleHull(state, b)) return null;
  const mass = e => Math.max(0.1, finite(e.physicsBody?.mass ?? e.mass) || 1);
  const ma = mass(a), mb = mass(b), sum = ma + mb;
  const rx = finite(a.vel?.x) - finite(b.vel?.x), rz = finite(a.vel?.z) - finite(b.vel?.z);
  const provenance = { actorId: state.playerId, weaponId: 'attachment_twin_bridle', attachmentId: link.attachmentId };
  const open = (e, dv) => observeAppliedImpulse(e, point(e.vel), { x: finite(e.vel?.x) + dv.x, z: finite(e.vel?.z) + dv.z }, provenance, tick, 'bridle', state);
  const rootA = open(a, { x: -rx * mb / sum, z: -rz * mb / sum });
  const rootB = rootA && open(b, { x: rx * ma / sum, z: rz * ma / sum });
  if (!rootA || !rootB) return null;
  const la = bodyLife(a, state), lb = bodyLife(b, state);
  rootA.bridle = { id: link.attachmentId, partnerId: b.id, partnerLife: lb.id };
  rootB.bridle = { id: link.attachmentId, partnerId: a.id, partnerLife: la.id };
  const entry = { id: link.attachmentId, aId: a.id, bId: b.id, aLife: la.id, bLife: lb.id, aRoot: rootA.id, bRoot: rootB.id,
    startTick: tick, endTick: null, lastTick: tick, angle: Math.atan2(finite(b.pos?.z) - finite(a.pos?.z), finite(b.pos?.x) - finite(a.pos?.x)), sweep: 0 };
  j.bridles.set(key, entry);
  if (j.bridles.size > 8) j.bridles.delete(j.bridles.keys().next().value);
  return entry;
}
export function closeTwinBridle(state, attachmentId, tick = state?.tick) {
  const entry = journalFor(state)?.bridles.get(idKey(attachmentId));
  if (entry && entry.endTick == null && Number.isFinite(tick)) entry.endTick = tick;
  return entry ?? null;
}
/** Per-tick orbit sweep. A dead or missing partner ends the rope; the sweep it earned stays. */
export function updateTwinBridles(state, tick = state?.tick) {
  const j = journalFor(state);
  if (!j?.bridles?.size || !Number.isFinite(tick)) return;
  for (const [key, b] of j.bridles) {
    if (tick - b.startTick > EVIDENCE_LIMITS.horizon || tick < b.startTick) { j.bridles.delete(key); continue; }
    if (b.endTick != null || b.lastTick === tick) continue;
    const a = state.entities?.get?.(b.aId), c = state.entities?.get?.(b.bId);
    if (!a || !c || a.alive === false || c.alive === false) { b.endTick = tick; continue; }
    const angle = Math.atan2(finite(c.pos?.z) - finite(a.pos?.z), finite(c.pos?.x) - finite(a.pos?.x));
    b.sweep += Math.abs(Math.atan2(Math.sin(angle - b.angle), Math.cos(angle - b.angle))) * 180 / Math.PI;
    b.angle = angle;
    b.lastTick = tick;
  }
}
/** The receipt's own contact, resolved against a live bridle: a pure read of the journal. */
function bridleEvidence(j, receipt, state, contact) {
  const { tick, targetId, otherId } = receipt;
  if (targetId == null || otherId == null || targetId === state.playerId || otherId === state.playerId) return null;
  for (const entry of j.bridles.values()) {
    if (!Number.isFinite(tick) || tick < entry.startTick || tick - entry.startTick > EVIDENCE_LIMITS.horizon) continue;
    if (entry.endTick != null && tick - entry.endTick > BRIDLE_EVIDENCE.endedGapTicks) continue;
    // The struck body may be a bridled hull (it hit rock or a hull) or the body a bridled hull hit.
    const struck = targetId === entry.aId || targetId === entry.bId;
    const memberId = struck ? targetId : otherId;
    if (memberId !== entry.aId && memberId !== entry.bId) continue;
    const partnerId = memberId === entry.aId ? entry.bId : entry.aId;
    // The pair bumping each other while they orbit is the rope working, not its consequence.
    if (targetId === partnerId || otherId === partnerId) continue;
    const root = liveRoot(j, memberId === entry.aId ? entry.aRoot : entry.bRoot, tick);
    if (!root) continue;
    const member = state.entities?.get?.(memberId), victim = state.entities?.get?.(targetId), other = state.entities?.get?.(otherId);
    if (!member || !victim || !other) continue;
    const lm = bodyLife(member, state), lv = bodyLife(victim, state), lo = bodyLife(other, state);
    if (!lm || !lv || !lo) continue;
    const contactRecord = contact ?? { tick, aId: targetId, bId: otherId, aLife: lv.id, bLife: lo.id,
      aPos: point(victim.pos), bPos: point(other.pos), aRef: { ...lv, entity: undefined }, bRef: { ...lo, entity: undefined }, paths: [] };
    const sourceId = memberId, sinkId = memberId === targetId ? otherId : targetId;
    const dx = point(other.pos).x - point(victim.pos).x, dz = point(other.pos).z - point(victim.pos).z, mag = Math.hypot(dx, dz);
    const closing = Math.max(0, finite(contact?.preSolveClosingSpeed), finite(receipt.feelDeltaV));
    const path = { rootId: root.id, sourceId, targetId: sinkId, sourceLife: lm.id, targetLife: sinkId === targetId ? lv.id : lo.id,
      playerOccludedAtRoot: null, sourceOccludedAtRoot: root.sourceOccludedAtRoot ?? null, tick, edges: 1, usefulDeltaV: Math.hypot(root.dv.x, root.dv.z),
      closingSpeed: closing, missDistance: 0, changedCorridor: true, submaterialSource: false, submaterialTarget: false, priorSpeed: closing,
      normal: mag > 0 ? { x: dx / mag, z: dz / mag } : { x: 0, z: 0 }, sourceVelocity: point(member.vel), targetVelocity: point(sinkId === targetId ? victim.vel : other.vel),
      momentum: lm.mass * closing };
    return { revision: EVIDENCE_REVISION, root, path, contact: contactRecord, previousRoot: null,
      bridle: { id: entry.id, partnerId, orbitDegrees: entry.sweep, ticksLinked: (entry.endTick ?? tick) - entry.startTick, ended: entry.endTick != null } };
  }
  return null;
}
