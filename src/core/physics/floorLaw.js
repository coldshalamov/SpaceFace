// Arena floor, loose-body motion and the planar publication pass share the native body table.
import { POST_HAS, POST_P_DIRTY, POST_W_DIRTY, POST_Q_DIRTY, POST_Q_READ } from '../physicsBodyTable.js';
import {
  BODY_ALL, BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION, PLANAR_STRIDE, PLANAR_QW, PLANAR_QX, PLANAR_QY, PLANAR_QZ,
  PLANAR_TX, PLANAR_TY, PLANAR_TZ, PLANAR_VX, PLANAR_VY, PLANAR_VZ, PLANAR_WX, PLANAR_WY, PLANAR_WZ, writeRow,
  bodyTranslation, bodyLinvel, bodyAngvel, setBodyTranslationXYZ, setBodyLinvelXYZ, setBodyAngvelXYZ,
  applyBodyImpulse, castProjectileBall,
} from '../rapierBodyIO.js';
import { FLOOR_CARRY_DECK_GAP, FLOOR_CARRY_RATE, FLOOR_LAW_LOOSE_TYPES } from '../../data/arenaFloorLaw.js';
import { LIFT_PANELS, LIFT_THICKNESS, LIFT_TOP_Y, liftDepth, liftSlide, liftWidth } from '../../data/foundryDoor.js';
import { HAUL } from '../../data/haul.js';
import { resolveCraftProportions } from '../craftProportions.js';
import { globalToFrame } from '../coordinates.js';
import { invalidateColliderRadius } from '../articulatedColliderBounds.js';
import { wakeSleepingBody } from './sleepPolicy.js';
import {
  yawFromRow, stageYaw, positive, finite, _vecReadScratch, _vecWriteScratch, closePreStepSamples, invalidatePreStepYaw,
  markPreStepYawAuthoritative, quatFromYaw, wrapAngle, coincidentSpineForCollider, floorBodyHalfExtents,
} from './bodyRecord.js';
import {
  contactMaterialFor, applyColliderContactMaterial, COLLISION_GROUP_CRAFT, computeCollisionGroups,
  configureContactEvents,
} from './contactResponse.js';

const PILOT_DEPTH = Symbol('pilotDepth');
const TOW_DEPTH = Symbol('towDepth');
const EXIT_SECONDS = 0.5;
const NO_BOXES = [];

function inFootprint(box, x, z) {
  return Math.abs(x - box.at.x) <= box.halfX && Math.abs(z - box.at.z) <= box.halfZ;
}

// Layout centres are global, even when the solver rebases its local origin.
export function depthBoxAt(ownerOrBoxes, x, z, y = 0) {
  const boxes = Array.isArray(ownerOrBoxes) ? ownerOrBoxes : ownerOrBoxes?.floorPhysics?.depthBoxes;
  if (boxes) for (const box of boxes) {
    if (box?.id != null && box.at && y >= box.floorY && y <= box.ceilingY && inFootprint(box, x, z)) return box;
  }
  return null;
}

export function bodyHeight(rec) {
  if (rec?.depthBox == null && !rec?.floorBody && !rec?.elevatedLane) return { y: 0, vy: 0 };
  return { y: finite(rec.entity.pos?.y), vy: finite(rec.entity.vel?.y) };
}

export class FloorLaw {
  constructor(owner) {
    this.owner = owner;
    this.depthBoxes = null;
    this.planeRow = this.stagePlaneRow;
  }

  setDepthBoxes(boxes) {
    // A removed site still owes any departing bodies their return to the lane.
    this.depthBoxes = boxes?.length ? boxes : this.depthBoxes && NO_BOXES;
  }

  // Let a reeled wreck follow a dive under a spar. The spring still acts on
  // the planar chord. Only drive vertical velocity, so the solver can stop
  // the load against the roof on the way back up, including after release.
  prepareTow(rec) {
    if (rec.floorBody || (rec.depthBox != null && rec.depthBox !== TOW_DEPTH)) return;
    let height = 0;
    if (rec._lines) for (const line of rec._lines) {
      const pilot = line.owner.entity;
      if (line.target === rec && line.defId === 'tether_standard' && pilot.isPlayer && pilot._chaseFlight) {
        height = finite(pilot.pos.y);
        break;
      }
    }
    const { body } = rec;
    if (rec.depthBox !== TOW_DEPTH) {
      if (Math.abs(height) < 0.025 && !rec.elevatedLane && !rec.entity.vel.y) return;
      rec.depthBox = TOW_DEPTH;
      rec.elevatedLane = false;
      body.setEnabledTranslations(true, true, true, true);
      if (rec.entity.vel.y) {
        const v = bodyLinvel(body, _vecReadScratch);
        setBodyLinvelXYZ(body, v.x, finite(rec.entity.vel.y), v.z);
      }
    }
    this.planeRow = this.depthRow;
    rec._towHeight = height;
    const d = height - bodyTranslation(body, _vecReadScratch).y;
    const v = bodyLinvel(body, _vecReadScratch);
    // Start braking one stopping distance out. Aim softly near the line
    // so changing view or dropping a heavy load never snaps it to the deck.
    const target = Math.sign(d) * Math.min(96, Math.sqrt(420 * Math.abs(d)), 6 * Math.abs(d));
    const step = 280 * this.owner.fixedDt;
    const vy = Math.fround(v.y + Math.max(-step, Math.min(step, target - v.y)));
    if (vy !== v.y) {
      setBodyLinvelXYZ(body, v.x, vy, v.z);
      wakeSleepingBody(this.owner, rec);
    }
  }

  // A chase pilot flies the same rigid body through every contact and tow.
  // Only the vertical drive belongs here. XZ and yaw still go through the helm.
  prepareAltitude(rec) {
    const { entity, body } = rec;
    if (entity.data?.towLift && !entity.isPlayer) return this.prepareTow(rec);
    if (!entity.isPlayer || !entity._chaseFlight) {
      if (rec.depthBox !== PILOT_DEPTH) return;
      const box = depthBoxAt(this.depthBoxes, entity.pos.x, entity.pos.z, entity.pos.y);
      body.setGravityScale(1, true);
      rec.depthBox = box?.id;
      rec._depthBounds = box;
      if (!box) {
        body.setEnabledTranslations(true, false, true, true);
        entity.pos.y = entity.vel.y = 0;
      } else this.planeRow = this.depthRow;
      return;
    }
    this.planeRow = this.depthRow;
    const enter = rec.depthBox !== PILOT_DEPTH;
    if (enter) {
      // The drive, unlike dropped wrecks, supplies hover thrust at every
      // height. Set this on entry even if the arena loads a deck mid-flight.
      body.setGravityScale(0, true);
      rec.depthBox = PILOT_DEPTH;
      rec._depthBounds = rec._depthExit = null;
      body.setEnabledTranslations(true, true, true, true);
      const p = bodyTranslation(body, _vecReadScratch);
      if (p.y !== entity.pos.y) setBodyTranslationXYZ(body, p.x, finite(entity.pos.y), p.z);
    }
    const v = bodyLinvel(body, _vecReadScratch);
    const vy = Math.fround(finite(entity.vel.y));
    if (v.y !== vy) setBodyLinvelXYZ(body, v.x, vy, v.z);
    if (enter || vy) wakeSleepingBody(this.owner, rec);
  }

  // Run after roster sync so newly minted and restored bodies join before
  // their first solve. Resting rows also need to wake when a site changes.
  prepareDepth() {
    const boxes = this.depthBoxes;
    let active = false;
    for (const rec of this.owner.dynamicRecords) {
      if (rec.floorBody || rec.depthBox === PILOT_DEPTH || rec.depthBox === TOW_DEPTH
        || (rec.entity.isPlayer && rec.entity._chaseFlight)) continue;
      const { entity, spec, body } = rec;
      const { x, z } = entity.pos;
      if (rec.depthBox != null) {
        active = true;
        const box = boxes?.find(b => b.id === rec.depthBox);
        rec._depthBounds = box;
        if (!box || !inFootprint(box, x, z)) wakeSleepingBody(this.owner, rec);
        continue;
      }
      const y = finite(entity.pos.y);
      const box = depthBoxAt(boxes, x, z, y);
      if (!box || entity.type === 'projectile' || spec.material === 'projectile'
        || spec.material === 'sensor' || contactMaterialFor(entity, spec).ghost) continue;
      active = true;
      rec.depthBox = box.id;
      rec._depthBounds = box;
      body.setEnabledTranslations(true, true, true, true);
      const p = bodyTranslation(body, _vecReadScratch);
      setBodyTranslationXYZ(body, p.x, y, p.z);
      const v = bodyLinvel(body, _vecReadScratch);
      setBodyLinvelXYZ(body, v.x, finite(entity.vel?.y), v.z);
      wakeSleepingBody(this.owner, rec);
    }
    // Select once per solve. Open lanes never look up a box per body.
    this.planeRow = active ? this.depthRow : this.stagePlaneRow;
    if (!active && !boxes.length) this.depthBoxes = null;
  }

  depthRow(rec, row) {
    if (rec.depthBox == null) return this.stagePlaneRow(rec, row);
    const owner = this.owner;
    const post = owner._bodyTable.post;
    const o = owner._postFields(rec, row, BODY_TRANSLATION | BODY_LINVEL | BODY_ANGVEL);
    const x = post[o + PLANAR_TX] + owner._frameOrigin.x;
    const z = post[o + PLANAR_TZ] + owner._frameOrigin.z;
    let y = finite(post[o + PLANAR_TY]);
    let vy = finite(post[o + PLANAR_VY]);
    const box = rec._depthBounds;
    if (rec.depthBox === PILOT_DEPTH) {
      const { _chaseFloorY: floor, _chaseCeilingY: ceiling } = rec.entity;
      if (y <= floor) { y = floor; vy = Math.max(0, vy); }
      if (y >= ceiling) { y = ceiling; vy = Math.min(0, vy); }
    } else if (rec.depthBox === TOW_DEPTH) {
      if (Math.abs(rec._towHeight) < 0.025 && Math.abs(y) < 0.025 && Math.abs(vy) < 0.25) {
        rec.body.setEnabledTranslations(true, false, true, true);
        rec.depthBox = undefined;
        y = vy = 0;
      }
    } else if (box && inFootprint(box, x, z)) {
      rec._depthExit = null;
      if (y <= box.floorY) { y = box.floorY; vy = Math.max(0, vy); }
      if (y >= box.ceilingY) { y = box.ceilingY; vy = Math.min(0, vy); }
    } else {
      // Linearly brake the return velocity to zero in half a simulation
      // second. Re-entering the mouth cancels the return immediately.
      const exit = rec._depthExit ??= { tick: owner.tick, y };
      const left = 1 - (owner.tick - exit.tick) * owner.fixedDt / EXIT_SECONDS;
      if (left > 0) {
        y = exit.y * left * left;
        vy = -2 * exit.y * left / EXIT_SECONDS;
      } else {
        y = vy = 0;
        rec.body.setEnabledTranslations(true, false, true, true);
        rec.depthBox = undefined;
        rec._depthExit = rec._depthBounds = null;
      }
    }
    rec.entity.pos.y = y;
    rec.entity.vel.y = vy;
    // Unlocking or locking the axis can change velocity. Only reuse the
    // sample while the box is still active and no native write intervened.
    return this.stagePlaneRow(rec, row, y, vy, rec.depthBox == null ? undefined : o);
  }

  // ---- FLOOR-GRAVITY-1: the arena floor law -------------------------------------------------
  // One law per arena (src/data/arenaFloorLaw.js). Null keeps the planar owner exactly as it was:
  // world gravity 0, every body's Y locked, no floor. A law turns on world gravity (Y-locked
  // bodies cannot feel it), lays a static floor slab under the hall, rebuilds loose bodies as free
  // 3D bodies and gives every craft a bounded keel. Returns true when the law changed.
  setFloorLaw(law) {
    const next = law && Number.isFinite(law.gravity) && law.gravity > 0 && law.at
      && Number.isFinite(law.at.x) && Number.isFinite(law.at.z) ? law : null;
    const key = next ? [next.id, next.at.x, next.at.z, next.gravity].join('|') : null;
    if (key === this.owner._floorLawKey) {
      if (next && (!this.owner._floorStatic || this.owner.world.getRigidBody(this.owner._floorStatic.body.handle) !== this.owner._floorStatic.body)) {
        this.owner._floorStatic = null;
        this.buildFloorStatic();
      }
      if (this.owner._floorConversions && this.owner._floorConversions.size) this.convertFloorRecords();
      return false;
    }
    this.owner._floorLawKey = key;
    this.owner._floorLaw = next;
    this.owner.world.gravity = { x: 0, y: next ? -next.gravity : 0, z: 0 };
    this.removeFloorStatic();
    if (next) this.buildFloorStatic();
    // Every record whose shape depends on the law converts: loose bodies are re-minted by the
    // next sync (their mirrored pose and velocity carry over); craft gain or lose a keel in place.
    const pending = this.owner._floorConversions || (this.owner._floorConversions = new Set());
    for (const rec of this.owner.records.values()) pending.add(rec);
    this.convertFloorRecords();
    return true;
  }

  floorLaw() { return this.owner._floorLaw; }

  // A floor body can tumble onto any corner. Reserve its enclosing sphere in the
  // shared XZ broad phase, then cast only against the actual rounded box below.
  floorBodyBound(entity) {
    if (!this.owner._floorLaw) return 0;
    const rec = this.owner.records.get(entity.id);
    if (!rec?.floorBody || rec.entity !== entity) return 0;
    const { hx, hy, hz, border } = floorBodyHalfExtents(entity, rec.spec);
    return Math.hypot(hx - border, hy - border, hz - border) + border;
  }

  sweepFloorBody(out, entity, start, end, radius) {
    const rec = this.owner.records.get(entity.id);
    if (!rec?.floorBody || rec.entity !== entity || !this.owner._floorLaw) return false;
    const origin = this.owner._frameOrigin;
    const dx = end.x - start.x, dz = end.z - start.z;
    const y = start.y ?? this.owner._floorLaw.hoverY, dy = (end.y ?? y) - y;
    if (!castProjectileBall(this.owner.RAPIER, rec.collider, start.x - origin.x,
      y, start.z - origin.z, dx, dz, radius, out, dy)) return false;
    out.hit = true;
    out.x = start.x + dx * out.t;
    out.z = start.z + dz * out.t;
    if (dy || y !== this.owner._floorLaw.hoverY) {
      out.y = y + dy * out.t;
      out.nx = -out.nx; out.ny = -out.ny; out.nz = -out.nz;
      return true;
    }
    out.ny = undefined;
    // The second shape is unrotated. Its inward normal is the surface normal
    // in world space. A vertical graze has no planar bank direction.
    const length = Math.hypot(out.nx, out.nz);
    if (length > 1e-6) {
      out.nx = -out.nx / length;
      out.nz = -out.nz / length;
    } else {
      const travel = Math.hypot(dx, dz) || 1;
      out.nx = -dx / travel;
      out.nz = -dz / travel;
    }
    return true;
  }

  convertFloorRecords() {
    const law = this.owner._floorLaw;
    for (const rec of Array.from(this.owner._floorConversions)) {
      const entity = rec.entity;
      if (!entity || this.owner.records.get(entity.id) !== rec) { this.owner._floorConversions.delete(rec); continue; }
      const material = contactMaterialFor(entity, rec.spec);
      const wantFloor = law !== null && floorLawLooseEligible(this.owner, law, entity, rec.spec, material);
      const wantKeel = law !== null && !wantFloor && rec.spec.dynamic === true && !material.ghost
        && (entity.type === 'ship' || entity.type === 'drone');
      if ((rec.floorBody === true) !== wantFloor) {
        // Re-mint as the other kind. A tethered body waits for its line to go (retried each step).
        if (!wantFloor) {
          // Back in the plane: no height, no tilt left for the picture to draw.
          if (entity.pos) entity.pos.y = 0;
          if (entity.vel) entity.vel.y = 0;
          if (entity.quat) entity.quat = undefined;
        }
        if (this.owner._removeRecord(entity.id, rec)) this.owner._floorConversions.delete(rec);
        continue;
      }
      if ((rec.keel === true) !== wantKeel) this.setRecordKeel(rec, wantKeel, material);
      this.owner._floorConversions.delete(rec);
    }
  }

  setRecordKeel(rec, on, material) {
    // Floor transitions change the collider set without replacing the craft.
    invalidateColliderRadius(rec);
    const R = this.owner.RAPIER;
    if (on) {
      const collider = this.owner.world.createCollider(
        buildKeelColliderDesc(R, rec.entity, rec.spec, material, this.owner._floorLaw, this.owner.captureContactImpacts), rec.body);
      rec.colliders = Array.isArray(rec.colliders) && rec.colliders.length ? rec.colliders.concat([collider]) : [rec.collider, collider];
      rec.coincidentSpines = rec.colliders.map((owned) => coincidentSpineForCollider(owned));
      this.owner._colliderOwners.set(collider.handle, { rec, collider });
      rec.keel = true;
      return;
    }
    const kept = [];
    for (const collider of rec.colliders || []) {
      if (((collider.collisionGroups() >>> 16) & COLLISION_GROUP_KEEL) !== 0) {
        this.owner._colliderOwners.delete(collider.handle);
        this.owner.world.removeCollider(collider, true);
      } else kept.push(collider);
    }
    rec.colliders = kept;
    rec.collider = kept[0] || rec.collider;
    rec.coincidentSpines = kept.map((owned) => coincidentSpineForCollider(owned));
    rec.keel = false;
  }

  buildFloorStatic() {
    const law = this.owner._floorLaw;
    if (!law) return;
    const R = this.owner.RAPIER;
    const body = this.owner.world.createRigidBody(R.RigidBodyDesc.fixed());
    // The deck reaches far past the hall's walls: every place a loose body can reach (the freight
    // tunnels, the gatehouse, a body knocked through a door) has a floor under it.
    const halfX = Math.max(positive(law.halfX, 2600) + 400, FLOOR_SLAB_MIN_HALF);
    const halfZ = Math.max(positive(law.halfZ, 2000) + 400, FLOOR_SLAB_MIN_HALF);
    const depth = 60;
    const desc = R.ColliderDesc.cuboid(halfX, depth, halfZ)
      .setTranslation(0, law.floorTopY - depth, 0)
      .setFriction(law.floorFriction)
      .setFrictionCombineRule(R.CoefficientCombineRule.Multiply)
      .setRestitution(law.restitution)
      .setCollisionGroups((COLLISION_GROUP_FLOOR << 16) | COLLISION_GROUP_FLOOR_BODY);
    const collider = this.owner.world.createCollider(desc, body);
    this.owner._floorStatic = { body, collider };
    this.placeFloorStatic();
  }

  // The same leaves as liftContact, mounted on the deck so only loose bodies
  // meet them. The solver owns the tilted box, its spin and the actual rebound.
  // Use deck-local coordinates so a rebase carries the door along with it.
  syncLift(lift) {
    const { _floorStatic: floor, _floorLaw: law, world, RAPIER: R } = this.owner;
    if (floor.gate && floor.gate.door !== lift?.door) {
      for (const leaf of floor.gate.leaves) if (leaf) world.removeCollider(leaf, true);
      floor.gate = null;
    }
    if (!lift || floor.gate?.aperture === lift.aperture) return;
    const gate = floor.gate ??= { door: lift.door, leaves: [] };
    gate.aperture = lift.aperture;
    const { pos, halfWidth: w } = gate.door;
    const hx = LIFT_THICKNESS / 2, hy = (LIFT_TOP_Y - law.floorTopY) / 2;
    let index = 0;
    for (let panel = 0; panel < LIFT_PANELS; panel++) {
      const centre = liftSlide(panel, w, gate.aperture);
      const half = liftWidth(panel, w / LIFT_PANELS) / 2;
      // The part behind the jamb is outside the opening, even on a partial stroke.
      const lo = centre - half, hi = Math.min(w, centre + half);
      const hz = (hi - lo) / 2;
      for (let side = -1; side <= 1; side += 2, index++) {
        const leaf = gate.leaves[index];
        if (hz <= 0 || gate.aperture === 1) {
          if (leaf) world.removeCollider(leaf, true);
          gate.leaves[index] = null;
          continue;
        }
        const x = pos.x - law.at.x + liftDepth(panel);
        const y = law.floorTopY + hy, z = pos.z - law.at.z + side * (lo + hz);
        if (leaf) {
          leaf.setHalfExtents({ x: hx, y: hy, z: hz });
          leaf.setTranslationWrtParent({ x, y, z });
        } else {
          const desc = R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
            .setFriction(law.floorFriction).setFrictionCombineRule(R.CoefficientCombineRule.Multiply)
            .setRestitution(law.restitution)
            .setCollisionGroups((COLLISION_GROUP_FLOOR << 16) | COLLISION_GROUP_FLOOR_BODY);
          gate.leaves[index] = world.createCollider(desc, floor.body);
        }
      }
    }
  }

  placeFloorStatic() {
    const law = this.owner._floorLaw;
    const floor = this.owner._floorStatic;
    if (!law || !floor) return;
    const local = globalToFrame(law.at, this.owner._frameOrigin, this.owner._frameScratch);
    setBodyTranslationXYZ(floor.body, local.x, 0, local.z);
  }

  removeFloorStatic() {
    const floor = this.owner._floorStatic;
    this.owner._floorStatic = null;
    if (!floor) return;
    if (this.owner.world.getRigidBody(floor.body.handle) === floor.body) this.owner.world.removeRigidBody(floor.body);
  }

  /**
   * A line takes a load off an overhead clamp (the crane's billet when the jaws open): the clearance
   * belonged to the clamp, so the load drops to the line's height. It leaves at the speed the carry
   * spring brakes to a stop exactly there (x e^-rt): most of the way down in a quarter second, never
   * pressed onto whatever lies under it.
   */
  dropOntoLine(rec) {
    const law = this.owner._floorLaw;
    const drop = finite(bodyTranslation(rec.body, _vecReadScratch).y) - floorCarryY(rec, law);
    if (!(drop > 0)) return;
    const v = bodyLinvel(rec.body, _vecReadScratch);
    setBodyLinvelXYZ(rec.body, finite(v.x), -FLOOR_CARRY_RATE * drop, finite(v.z));
  }

  /**
   * What a body flying off its line met this step. Steel met hard ends the flight, so scrap does not
   * hang in the air at the foot of a wall. A ship never ends it, and neither does another loose body.
   * Call while the step's contacts stand.
   */
  meetInFlight(rec) {
    if (!rec._floorThrow?.released) return;
    const id = rec.entity.id;
    for (const hit of rec.stepContacts) {
      if (!(hit.preSolveClosingSpeed >= HAUL.breakSpeed)) continue;
      const other = this.owner.records.get(hit.aId === id ? hit.bId : hit.aId);
      if (other && (other.spec.dynamic !== true || other.entity.type === 'station')) {
        endFloorThrow(rec);
        return;
      }
    }
  }

  captureFloorExpected(rec, row) {
    // A single solver row contains the whole 3D pose and both velocities.
    // Prediction replaces only the planar fields after the last native read.
    const owner = this.owner, table = owner._bodyTable;
    const pred = table.pred, o = row * PLANAR_STRIDE;
    const dt = owner.fixedDt, law = owner._floorLaw;
    owner._batchIO.readRow(owner.world, table.handle, row, pred, BODY_ALL);
    const px = pred[o + PLANAR_TX], pz = pred[o + PLANAR_TZ];
    // Judged by the speed it goes into the step with, on the step it is let go too. The solver stops a
    // light body on the ship it breaks, and the push that carries it through (askHaulVelocity) has only
    // just landed. Below the speed that breaks a ship it falls: a slow release is a set-down.
    if (rec._floorThrow?.released && Math.hypot(finite(pred[o + PLANAR_VX]), finite(pred[o + PLANAR_VZ])) < HAUL.breakSpeed) {
      endFloorThrow(rec);
    }
    if ((rec._floorCarried === true || rec._floorThrow?.released) && law) {
      // Critically damped lift to the line's height (about half a second from the floor). The
      // line holds its load up and brakes it onto that height, but never presses it down harder
      // than its own weight: a load that comes to rest on another body is not pinned there, and
      // slides off when the line pulls. A load taken from overhead drops on its own (dropOntoLine).
      // A body flying off its line keeps that height the same way, whatever it knocks into.
      const vy = finite(pred[o + PLANAR_VY]);
      const ay = Math.max(-positive(law.gravity, 0),
        -FLOOR_CARRY_STIFFNESS * (finite(pred[o + PLANAR_TY]) - floorCarryY(rec, law)) - FLOOR_CARRY_DAMPING * vy);
      const liftVy = vy + ay * dt;
      setBodyLinvelXYZ(rec.body, finite(pred[o + PLANAR_VX]), liftVy, finite(pred[o + PLANAR_VZ]));
      // Retain the exact native f32 result, including constrained bodies.
      owner._batchIO.readRow(owner.world, table.handle, row, pred, BODY_LINVEL);
      // The line's lift is gameplay-owned: it may rise faster than a contact squeeze.
      rec._floorRiseAllow = Math.max(finite(rec._floorRiseAllow), finite(liftVy));
    }
    if (rec._floorThrow) {
      rec._floorThrow.x = px;
      rec._floorThrow.z = pz;
    }
    const mass = positive(rec.effectiveMass, rec.spec.mass);
    const vx = finite(pred[o + PLANAR_VX]) + rec.controlForce.x / mass * dt;
    const vz = finite(pred[o + PLANAR_VZ]) + rec.controlForce.z / mass * dt;
    const wy = -finite(pred[o + PLANAR_WY]);
    const yaw = wrapAngle(yawFromRow(pred, o) + wy * dt);
    const vy = pred[o + PLANAR_VY];
    table.setPrediction(row, finite(px) + vx * dt, finite(pz) + vz * dt, vx, vz, yaw, wy);
    if (rec._skippedSleepKinematics && rec.spec.ccd) owner.contactResponse.gateWakeCcd(rec, vx, vy, vz);
    closePreStepSamples(rec);
    return vy;
  }

  // The floor body's post-step publication: full 3D pose from the solver, no plane. The entity's
  // rot stays its heading (gameplay reads x/z and heading); pos.y and quat carry the picture.
  // Writes land at once; returns the row whose kin columns now hold the published motion.
  floorKinematics(rec, row = this.owner._ensureRow(rec)) {
    const law = this.owner._floorLaw;
    const table = this.owner._bodyTable;
    const post = table.post;
    // Recoil-only rows can miss solver readback and need a live attitude.
    const flags = table.postFlags[row] | (rec._postStepReadTick === this.owner.tick ? 0 : POST_Q_DIRTY);
    const o = this.owner._postFields(rec, row, BODY_ALL, flags);
    const pX = post[o + PLANAR_TX];
    const pY = post[o + PLANAR_TY];
    const pZ = post[o + PLANAR_TZ];
    const flight = rec._floorThrow;
    if (flight) {
      flight.remaining -= Math.hypot(pX - flight.x, pZ - flight.z);
      // The contact stamp includes piercing hits that bypass solver impulses. Those drop a box throw;
      // what a body off its line meets is meetInFlight's to judge.
      const struck = !flight.released && rec._hadContactTick === this.owner.tick;
      if (struck || flight.remaining <= 0 || --flight.ticks <= 0) endFloorThrow(rec);
    }
    const wX = post[o + PLANAR_WX];
    const wY = post[o + PLANAR_WY];
    const wZ = post[o + PLANAR_WZ];
    let vx = finite(post[o + PLANAR_VX]);
    let vy = finite(post[o + PLANAR_VY]);
    let vz = finite(post[o + PLANAR_VZ]);
    let py = finite(pY);
    const rescued = law && py < law.floorTopY - FLOOR_OUT_OF_WORLD_DEPTH;
    if (rescued) {
      // A body below the deck has left the world (a solver fault or a place the floor does not
      // reach). It never falls forever: it is put back on the deck where it is, at rest, and
      // counted, so a rescue that ever fires shows in the physics diagnostics.
      py = law.floorTopY + floorBodyHalfExtents(rec.entity, rec.spec).hy + 0.01;
      setBodyTranslationXYZ(rec.body, finite(pX), py, finite(pZ));
      setBodyLinvelXYZ(rec.body, 0, 0, 0);
      setBodyAngvelXYZ(rec.body, 0, 0, 0);
      vx = 0; vy = 0; vz = 0;
      rec._floorPrevVy = 0;
      this.owner._diagnostics.floorRescues = (this.owner._diagnostics.floorRescues | 0) + 1;
    }
    const ceiling = law ? law.maxSpeed : Infinity;
    // Skip the scaled hypot and its temporary argument storage for ordinary
    // floor motion. Preserve the exact comparison and scale near the limit.
    const speed = vx * vx + vy * vy + vz * vz >= ceiling * ceiling * 0.999999
      ? Math.hypot(vx, vy, vz) : 0;
    if (speed > ceiling) {
      const k = ceiling / speed;
      vx *= k; vy *= k; vz *= k;
      setBodyLinvelXYZ(rec.body, vx, vy, vz);
    }
    // The post row already holds both native vectors. A rescue zeroed both,
    // and only a speed correction can have changed the linear sample.
    if (law && !rescued) {
      const riseMax = Math.min(FLOOR_RISE_MAX,
        Math.max(FLOOR_CONTACT_RISE_MAX, finite(rec._floorRiseAllow)));
      boundMotion(rec.body, riseMax, vx, vy, vz, wX, wY, wZ, speed > ceiling);
      if (vy > riseMax) vy = riseMax;
    }
    if (rec._floorRiseAllow > 0) {
      rec._floorRiseAllow = Math.max(0, rec._floorRiseAllow - (law ? positive(law.gravity, 0) : 0) * this.owner.fixedDt);
    }
    table.setPose(row, pX, pZ);
    invalidatePreStepYaw(rec);
    table.setKinematics(row, finite(pX), finite(pZ), vx, vz, wrapAngle(yawFromRow(post, o)), -finite(wY) || 0);
    const entity = rec.entity;
    if (entity) {
      const y = py;
      if (entity.pos) entity.pos.y = y;
      if (entity.vel) entity.vel.y = vy;
      // Read by ploughFlight.js: a throw breaks ships for as long as it flies.
      if (rec._floorThrow?.released) entity._levelTick = this.owner._simTick;
      const quat = entity.quat || (entity.quat = { x: 0, y: 0, z: 0, w: 1 });
      quat.x = post[o + PLANAR_QX]; quat.y = post[o + PLANAR_QY];
      quat.z = post[o + PLANAR_QZ]; quat.w = post[o + PLANAR_QW];
      // A landing: the body was falling hard and the floor stopped it this step.
      const prevVy = finite(rec._floorPrevVy);
      if (law && prevVy < -law.landingMinSpeed && vy > prevVy * 0.4) {
        const list = this.owner._floorLandings || (this.owner._floorLandings = []);
        if (list.length < 32) {
          list.push({ entityId: entity.id, type: entity.type, x: finite(entity.pos && entity.pos.x), z: finite(entity.pos && entity.pos.z),
            y, speed: -prevVy, mass: positive(rec.effectiveMass, rec.spec.mass), radius: positive(rec.spec.radius, 1) });
        }
      }
      rec._floorPrevVy = vy;
    }
    return row;
  }

  /** Landings since the last drain (FLOOR-GRAVITY-1): the presentation's dust, sparks and clang. */
  drainFloorLandings() {
    const list = this.owner._floorLandings;
    if (!list || !list.length) return null;
    this.owner._floorLandings = [];
    return list;
  }

  // The plane pass for one record, writes landing at once (recoil records, tests, hooks). The
  // fixed step runs the same kernel over every published row and writes them in one batch.
  // Returns the row whose kin columns hold the published motion.
  enforcePlane(rec) {
    const row = this.owner._ensureRow(rec);
    const mask = this.planeRow(rec, row);
    if (mask !== 0) writeRow(this.owner.world, this.owner._bodyTable, row, mask);
    return row;
  }

  // Plane kernel: hold the body at its lane height with yaw-only rotation, stage the writes that requires
  // into table.staged and return their mask, and publish the row's kinematics. Inputs come from
  // the row's readback where it is still the body's value: a give pass that rewrote a part marks
  // it dirty and it is read live (Rapier stores f32 and normalizes rotations, so a written value
  // is never mirrored).
  stagePlaneRow(rec, row, y = rec.elevatedLane ? Math.fround(finite(rec.entity.pos.y)) : 0, vy = 0, sampledOffset) {
    const table = this.owner._bodyTable;
    const post = table.post;
    const staged = table.staged;
    const flags = table.postFlags[row];
    const current = rec._postStepReadTick === this.owner.tick;
    const o = sampledOffset ?? (current && (flags & ~POST_Q_READ) === POST_HAS
      ? row * PLANAR_STRIDE
      : this.owner._postFields(rec, row, BODY_TRANSLATION | BODY_LINVEL | BODY_ANGVEL, flags));
    const pX = post[o + PLANAR_TX];
    const pY = post[o + PLANAR_TY];
    const pZ = post[o + PLANAR_TZ];
    const vX = post[o + PLANAR_VX];
    const vY = post[o + PLANAR_VY];
    const vZ = post[o + PLANAR_VZ];
    const wX = post[o + PLANAR_WX];
    const wY = post[o + PLANAR_WY];
    const wZ = post[o + PLANAR_WZ];
    // Non-craft planar bodies with a trusted yaw mirror, zero pre/post angular velocity, no torque
    // and no contact this step did not rotate inside world.step(); skip the quaternion read.
    const entity = rec.entity;
    const entType = entity ? entity.type : null;
    const skipQuatRead = (flags & (POST_HAS | POST_Q_READ | POST_Q_DIRTY | POST_W_DIRTY)) === POST_HAS
      && current && rec._preStepYawTrusted === true
      && rec._hadContactTick !== this.owner.tick
      && wX === 0 && wY === 0 && wZ === 0
      && table.pred[o + PLANAR_WY] === 0
      && rec.controlTorque.y === 0
      && entType !== 'ship' && entType !== 'drone'
      && table.kinKnown(row) && entity.rot === table.kinYaw[row];
    if (!skipQuatRead && (flags & (POST_HAS | POST_Q_READ | POST_Q_DIRTY)) !== (POST_HAS | POST_Q_READ)) {
      this.owner._readBodyRow(row, BODY_ROTATION);
    }
    const yaw = skipQuatRead ? rec._preStepYaw : wrapAngle(yawFromRow(post, o));
    let mask = 0;
    const x = finite(pX);
    const z = finite(pZ);
    const vx = finite(vX);
    const vz = finite(vZ);
    const wy = -finite(wY) || 0;
    // The body table's pose columns mirror the body's stored f32 pose (write sites store the
    // f32-rounded value) so _maybeResyncBodyPose can compare without a translation() read.
    if (Math.abs(finite(pY) - y) > 1e-9 || x !== pX || z !== pZ) {
      staged[o + PLANAR_TX] = x;
      staged[o + PLANAR_TY] = y;
      staged[o + PLANAR_TZ] = z;
      mask |= BODY_TRANSLATION;
      table.setPose(row, x, z);
      table.markPostDirty(row, POST_P_DIRTY);
    } else {
      table.setPose(row, pX, pZ);
    }
    if (Math.abs(finite(vY) - vy) > 1e-9 || vx !== vX || vz !== vZ) {
      staged[o + PLANAR_VX] = vx;
      staged[o + PLANAR_VY] = vy;
      staged[o + PLANAR_VZ] = vz;
      mask |= BODY_LINVEL;
    }
    if (!skipQuatRead && (Math.abs(finite(post[o + PLANAR_QX])) > 1e-9 || Math.abs(finite(post[o + PLANAR_QZ])) > 1e-9
      || !Number.isFinite(post[o + PLANAR_QY]) || !Number.isFinite(post[o + PLANAR_QW]))) {
      stageYaw(staged, o, yaw);
      mask |= BODY_ROTATION;
      invalidatePreStepYaw(rec);
    }
    if (Math.abs(finite(wX)) > 1e-9 || Math.abs(finite(wZ)) > 1e-9 || wY !== -wy) {
      staged[o + PLANAR_WX] = 0;
      staged[o + PLANAR_WY] = -wy;
      staged[o + PLANAR_WZ] = 0;
      mask |= BODY_ANGVEL;
    }
    table.setKinematics(row, x, z, vx, vz, yaw, wy);
    if (!(mask & BODY_ROTATION)) markPreStepYawAuthoritative(rec, yaw);
    return mask;
  }
}

// ---- FLOOR-GRAVITY-1 helpers ------------------------------------------------------------------
// Collision groups the floor law adds. A loose body joins FLOOR_BODY and also meets the floor
// slab and craft keels; a keel meets only floor bodies (craft-craft contact is unchanged); the
// floor slab meets only floor bodies (craft fly in the plane above it).
const COLLISION_GROUP_FLOOR_BODY = 0x0010;
const COLLISION_GROUP_KEEL = 0x0020;
const COLLISION_GROUP_FLOOR = 0x0040;
// A hit lifts a floor body by this fraction of its horizontal kick, up to the ceiling (WU/s).
const FLOOR_LIFT_FRACTION = 0.3;
// A carried body's lift to the line's height: a critically damped spring at FLOOR_CARRY_RATE (s^-1).
const FLOOR_CARRY_STIFFNESS = FLOOR_CARRY_RATE * FLOOR_CARRY_RATE;
const FLOOR_CARRY_DAMPING = 2 * FLOOR_CARRY_RATE;
const FLOOR_LIFT_MAX = 100;
// Loose bodies meet the craft between its belly and roof. The ordinary hull
// proxy is a planar extrusion and has no reliable vertical extent.
const KEEL_MIN_HALF_HEIGHT = 6;
// The deck slab's least half extent (WU) and the depth below the deck at which a body has left
// the world and is put back on it.
const FLOOR_SLAB_MIN_HALF = 16000;
const FLOOR_OUT_OF_WORLD_DEPTH = 120;

export function floorLawLooseEligible(owner, law, entity, spec, material) {
  if (!law || !entity || !spec || spec.dynamic !== true) return false;
  if (!FLOOR_LAW_LOOSE_TYPES.has(entity.type)) return false;
  if (material && material.ghost) return false;
  if (spec.material === 'projectile' || spec.material === 'sensor') return false;
  if (entity.isPlayer === true) return false;
  // A haul flies in the ships' plane whatever its core is: the wrecks stuck to it are at that height.
  if (entity._haul) return false;
  if (owner._bodyPlugins.custody.ownsRoot(entity)) return false;
  return true;
}

/**
 * The height a line carries a floor body at: the ships' plane, or for a body too tall to sit in it,
 * just clear of the deck (never ground into it).
 */
function floorCarryY(rec, law) {
  return Math.max(law.hoverY, law.floorTopY + floorBodyHalfExtents(rec.entity, rec.spec).hy + FLOOR_CARRY_DECK_GAP);
}

/**
 * Spawn height. A body that knows its height keeps it. A new one with no height lies on the floor
 * (the arena's placed rocks, a round's cargo), except a wreck: a killed hull's wreck starts where
 * the hull flew, in the ships' plane, and crashes down.
 */
export function floorSpawnY(entity, law, spec = null) {
  // The core of a haul just let go starts in the plane it was flying in.
  if (entity && entity._haulFreed) return law.hoverY;
  const y = entity && entity.pos && entity.pos.y;
  if (Number.isFinite(y) && y !== 0 && y >= law.floorTopY && y <= law.hoverY + 400) return y;
  const clearance = entity?.data?.craneClearance;
  if (entity?.data?.craneHeld === true && Number.isFinite(clearance)) {
    return law.floorTopY + floorBodyHalfExtents(entity, spec).hy + clearance;
  }
  if (entity && entity.type === 'wreck') return law.hoverY;
  if (Number.isFinite(y) && y === 0 && entity && entity.quat) return y;
  return law.floorTopY + floorBodyHalfExtents(entity, spec).hy + 0.01;
}

export function floorSpawnQuat(entity) {
  const q = entity && entity.quat;
  if (q && [q.x, q.y, q.z, q.w].every(Number.isFinite)) {
    const n = Math.hypot(q.x, q.y, q.z, q.w);
    if (n > 0.5) return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
  }
  return quatFromYaw(finite(entity && entity.rot));
}

function floorLawCollisionGroups(entity, spec, material) {
  const base = computeCollisionGroups(entity, spec, material);
  const member = ((base >>> 16) & 0xffff) | COLLISION_GROUP_FLOOR_BODY;
  // Only the keel has the hull's vertical extent.
  const filter = ((base & 0xffff) & ~COLLISION_GROUP_CRAFT) | (entity?.data?.collisionTearOff === true ? 0 : COLLISION_GROUP_FLOOR_BODY) | COLLISION_GROUP_KEEL | COLLISION_GROUP_FLOOR;
  return (member << 16) | filter;
}

export function buildFloorBodyColliderDesc(R, entity, spec, material, law, captureContactImpacts = true) {
  const e = floorBodyHalfExtents(entity, spec);
  const desc = R.ColliderDesc.roundCuboid(
    Math.max(0.05, e.hx - e.border), Math.max(0.05, e.hy - e.border), Math.max(0.05, e.hz - e.border), e.border)
    .setDensity(0);
  applyColliderContactMaterial(R, desc, material);
  // Body-body and body-floor contacts carry Coulomb friction (Multiply: body x body, body x floor);
  // a craft's hull and keel are frictionless, so ship-on-rock contact is unchanged.
  desc.setFriction(law.bodyFriction);
  desc.setFrictionCombineRule(R.CoefficientCombineRule.Multiply);
  desc.setCollisionGroups(floorLawCollisionGroups(entity, spec, material));
  if (captureContactImpacts) configureContactEvents(R, desc, material);
  return desc;
}

function bladeKeelDesc(R, hl, halfHeight, hw, cheekX, cheekZ) {
  const points = [];
  for (const y of [-halfHeight, halfHeight]) for (const side of [-1, 1]) {
    points.push(hl, y, hw * side, cheekX, y, cheekZ * side, -hl, y, hw * side);
  }
  return R.ColliderDesc.convexHull(new Float32Array(points));
}

/** Loose-body contacts use the craft's footprint and height. Craft-craft contacts keep the hull. */
export function buildKeelColliderDesc(R, entity, spec, material, law, captureContactImpacts = true) {
  const proportions = resolveCraftProportions(entity, spec);
  const R_ref = positive(spec && spec.radius, positive(entity && entity.radius, 14));
  const hl = Math.max(0.1, positive(proportions && proportions.length, 1.35) * R_ref) * 0.5;
  const hw = Math.max(0.1, positive(proportions && proportions.halfWidth, 0.42) * R_ref);
  const com = (spec && spec.centerOfMass) || {};
  const cx = finite(com.x, 0);
  const cz = finite(com.z, 0);
  const halfHeight = Math.max(KEEL_MIN_HALF_HEIGHT, positive(proportions && proportions.height, 0.35) * R_ref);
  // The pilot's ram blade is wider than the truck behind it: drums meet its cheeks, not a box inside them.
  const blade = entity?.isPlayer === true ? entity.data?.derived?.signature?.blade : null;
  const desc = (blade ? bladeKeelDesc(R, hl, halfHeight, hw, blade.cheekX * R_ref, blade.halfWidth * R_ref)
    : R.ColliderDesc.cuboid(hl, halfHeight, hw))
    .setTranslation(cx, law.hoverY, cz)
    .setDensity(0)
    .setFriction(0)
    .setFrictionCombineRule(R.CoefficientCombineRule.Min)
    .setRestitution(finite(material && material.restitution, 0.2))
    .setCollisionGroups((COLLISION_GROUP_KEEL << 16) | COLLISION_GROUP_FLOOR_BODY);
  if (captureContactImpacts) configureContactEvents(R, desc, material);
  return desc;
}

// The level flight: gravity off, at the height a line carries a load, for this much of the body's own
// travel or this long. Then it falls to the deck like anything else.
const THROW_CARRY_WU = 300;
const FLOOR_THROW_MAX_S = 2;
// Off a line it is as long as a haul flies (150 ticks): at 116 WU/s that is the whole 300 WU.
const FLOOR_RELEASE_MAX_S = 2.5;

function startFloorFlight(rec, range, seconds, dt, released) {
  rec._floorThrow = { remaining: Math.max(THROW_CARRY_WU, finite(range)), ticks: Math.ceil(seconds / dt), x: 0, z: 0, released };
  // The line's own lift ends here, or its last step would put the gravity back.
  rec._floorCarried = false;
  rec.body.setGravityScale(0, true);
}

// The box and salvo already chose the planar velocity. Lift into the hull
// band once, keeping oversized loads off the deck. Measure actual travel in
// each solve's local frame so damping and frame shifts cannot change range.
export function launchFloorThrow(rec, law, aim, dt) {
  const p = bodyTranslation(rec.body, _vecReadScratch);
  const v = bodyLinvel(rec.body, _vecWriteScratch);
  const origin = rec.entity.pos;
  // A short flick or stick release can point just past the cleared launch position.
  const range = aim ? Math.hypot(aim.x - origin.x, aim.z - origin.z) : 0;
  startFloorFlight(rec, range, FLOOR_THROW_MAX_S, dt, false);
  rec._floorPrevVy = 0;
  setBodyTranslationXYZ(rec.body, p.x, floorCarryY(rec, law), p.z);
  setBodyLinvelXYZ(rec.body, v.x, 0, v.z);
}

/**
 * A floor body has come off whatever held it: a line, let go or snapped, or a haul. It flies on level
 * at the ships, its speed along the deck left alone. captureFloorExpected ends the flight of one that
 * is too slow before the next solve: a push may still be on its way to it.
 */
export function flyLevelOnRelease(rec, dt) {
  startFloorFlight(rec, 0, FLOOR_RELEASE_MAX_S, dt, true);
}

export function endFloorThrow(rec) {
  rec._floorThrow = null;
  rec.body.setGravityScale(1, true);
}

// A free body's motion has the same kind of sanity bound a planar body's has (its yaw-rate
// ceiling and contact dv budget). Nothing in a hall throws a body up faster than a blast's lift,
// and nothing spins debris faster than a hard tumble: past these, the motion is a
// solver fault (a tiny body's tilted inertia turning a far blast's yaw kick into a tumble, a deep
// overlap resolving), and left alone it launches the body off the deck.
const FLOOR_RISE_MAX = 120;   // WU/s upward (above FLOOR_LIFT_MAX 100)
// Measured (bench --floor-stats rise trace, swarm1): a tiny flat wreck at rest on the deck, with
// no hit, throw or line on it (its last contact receipt was 30 s old), took +216 to +326 WU/s of
// pure upward speed from its floor contact in one step — a solver pop, not a gameplay lift. The
// 120 cap caught it, but 24 WU above the plane still reads as a launch for debris the player did
// not touch. A rise with no gameplay cause is bounded separately: a squeeze or a deep-overlap
// resolve hops the body (80 WU/s ≈ 21 WU above the deck, under the plane), never throws it.
const FLOOR_CONTACT_RISE_MAX = 80;
const FLOOR_SPIN_MAX = 24;    // rad/s, about four turns a second

function boundMotion(body, riseMax, vx, vy, vz, wx, wy, wz, speedClamped) {
  const spin = wx * wx + wy * wy + wz * wz < FLOOR_SPIN_MAX * FLOOR_SPIN_MAX * 0.999999
    ? 0 : Math.hypot(finite(wx), finite(wy), finite(wz));
  if (!(vy > riseMax || spin > FLOOR_SPIN_MAX)) return;
  if (speedClamped) {
    const v = bodyLinvel(body, _vecReadScratch);
    vx = v.x; vy = v.y; vz = v.z;
  }
  if (vy > riseMax) {
    setBodyLinvelXYZ(body, finite(vx), riseMax, finite(vz));
  }
  if (spin > FLOOR_SPIN_MAX) {
    const k = FLOOR_SPIN_MAX / spin;
    setBodyAngvelXYZ(body, finite(wx) * k, finite(wy) * k, finite(wz) * k);
  }
}

export function boundFloorBodyMotion(rec, riseMax = FLOOR_RISE_MAX) {
  if (!rec || !rec.body) return;
  const v = bodyLinvel(rec.body, _vecReadScratch);
  const w = bodyAngvel(rec.body, _vecWriteScratch);
  boundMotion(rec.body, riseMax, v.x, finite(v.y), v.z, w.x, w.y, w.z, false);
}

// A body off its line flies on through hits that change its speed by less than this. On a crate a gun's
// round is worth 17 WU/s at most and a siege lance or a torpedo 42; a kick gun's is 50 and up on a rock.
const FLIGHT_KNOCK_SPEED = 45;

/** A hit on a floor body kicks it up as well as out, and ends its level flight. */
export function applyFloorLift(rec, impulse, law) {
  const mass = positive(rec.effectiveMass, rec.spec && rec.spec.mass);
  if (!(mass > 0)) return;
  const kick = Math.hypot(finite(impulse && impulse.x), finite(impulse && impulse.z)) / mass;
  if (rec._floorThrow) {
    if (rec._floorThrow.released && kick < FLIGHT_KNOCK_SPEED) return;
    endFloorThrow(rec);
  }
  if (!(kick > 1)) return;
  const vy = finite(bodyLinvel(rec.body, _vecReadScratch).y);
  const lift = Math.min(FLOOR_LIFT_MAX, kick * FLOOR_LIFT_FRACTION);
  if (vy >= lift) return;
  // A gameplay hit's lift is allowed past the contact bound; the allowance decays with gravity.
  rec._floorRiseAllow = Math.max(finite(rec._floorRiseAllow), lift);
  _vecWriteScratch.x = 0;
  _vecWriteScratch.y = (lift - Math.max(0, vy)) * mass;
  _vecWriteScratch.z = 0;
  applyBodyImpulse(rec.body, _vecWriteScratch, true);
}
