// The pointer's hands and eyes: it reads what the sim selected, lifted, roped and let go of, and tells the
// living swarm (livingPointer.js) what to be this frame. Read-only: it draws `state.player.targetId` and
// what the input layer reports about the leash (`state.render.pointerLeash`), and never writes sim state.
//
//   free     the swarm at the mouse, shown only once the mouse has a place. It replaces the platform cursor
//            (`state.render.worldPointerLive` tells the UI layer so). On a pad or a touch stick it is drawn
//            where the stick aims.
//   sweep    the first 120 ms of a lock: part of it leaves the mouse and closes round the target from both
//            sides. The bright centre stays at the mouse, because the Rope still reads it.
//   locked   a split crystal rosette under the hull and a hard lead glyph (diamond) where the guns
//            meet the target: its presented position plus the sim's `state.player.aimLead` (dx, dz), or its
//            centre when there is no lead. Dragging the leash pulls a taut strand out of the glyph; the
//            glyph itself stays on the aim. Hit ticks (shield white, hull red, kill lamp-hot; 130 ms, kill
//            240 ms) flash on the glyph, or on the free pointer when nothing is locked.
//   let go   the grains marking the hull fly home.
//
// In Adventure it is the ship's plain dot until the pilot finds the swarm (`state.player.pointerBond`,
// written by systems/pointerBond.js). Everything it marks is still marked, by still grains that do not fly.
//
// While telekinesis is aiming, the mouse is the aim: the glyph leaves. Nothing travels across frames the
// player did not see (menu, pad, cards, death).
//
// The swarm's finger rests on what F would take. Where it is drawn the HUD leaves its own small mark off:
// `state.render.friendFinger` is the id of that body, or null.

import * as THREE from 'three';
import { SF_DEV } from '../core/devMode.js';
import { hourMarks } from './hourMarks.js';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { createPointerRay } from '../core/pointerRay.js';
import { isSwarmRun } from '../core/runState.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { clamp01 } from '../core/math.js';
import { POINTER_LEASH, leashBreakPx } from '../ui/pointerLeash.js';
import { presentedXZ } from './frameView.js';
import { createMarksFade } from './frameMarks.js';
import { createFriendWorks } from './friendWorks.js';
import { wreckIsSeated } from './haulPresentation.js';
import { worldNowFor } from './worldFrame.js';
import { createLivingPointer, createPointerFrame, POINTER_ROLE } from './livingPointer.js';
import { playerBlowFraction, HULL_BLOW_MIN_FRACTION } from './shakeAdmission.js';
import { createEverywhere } from './alien/everywhere.js';
import { SHOVE } from './friendShove.js';
import { PULL } from './friendPull.js';
import { powerBody } from './vfx/kit/powerVisualShared.js';
import { pilotViewMix, pointerAsleep } from '../presentation/flightOptics.js';
import { canMarkSwarmBody } from '../presentation/shipMarker.js';
import { acquisitionDisplayTarget, latchTargetWithinReach, lineAcquisition } from '../ui/line/model.js';
export { pointerAsleep };
import {
  PALETTE, REACH_IN, REACH_OUT, SIGIL_CLASS, SIGIL_OBJECT_SCALE, SIGIL_RADIUS_SCALE, resolveSelectionSigil,
  sigilRadius,
} from './selectionSigil.js';

// The leash numbers live in one table beside the spring that uses them (src/ui/pointerLeash.js). The
// input layer writes `state.render.pointerLeash = { x, y, max }` each frame: the offset of the pointer
// from the lock point in screen pixels (y down) and the break distance in pixels.
export { POINTER_LEASH, leashBreakPx };

export const RETICLE = Object.freeze({
  sweepS: 0.12,
  renderOrder: 46,
  bodyOrder: 9,       // the swarm's body: after the hulls, before the Rope, shots, beams and warnings
  crowd: 12,          // this many ships near the pointer and it makes itself small
  crowdWu: 260,
  idleWu: 110,        // how far off the bow it waits when no stick is pushed
  lookS: 0.16,        // how often it counts them
  scoutWu: 460,       // the first thing it ever does for you: a broken arc under the nearest enemy
  scoutS: 1.6,
});

export const HIT_TICK_S = Object.freeze({ shield: 0.13, hull: 0.13, kill: 0.24 });
const HIT_RANK = { shield: 1, hull: 2, kill: 3 };
const HIT_COLOR = {
  shield: new THREE.Color(0.86, 0.96, 1.0),
  hull: new THREE.Color(1.0, 0.24, 0.2),
  kill: new THREE.Color(1.0, 0.85, 0.55),
};
// How far clear of the ball the claw holds the Rope, and never past this much of the way home.
const GRIP_CLEAR = 7;
const GRIP_FAR = 0.6;
const ABOARD_MAX = 8;
const THROW_S = 0.1;          // the Rope is this long in the air (linePresentation.js)
// The body floats this far over the plane, or clear of whatever it is pointing at.
const BODY_LIFT = 12;
const CHASE_AHEAD = 150;      // with nothing under the sight in third person: five hulls beyond yours
const ARM_OF = { pull: 0, shove: 1, pin: 2, bomb: 3, rig: 4, plow: 4 };

export function createTargetReticle({
  scene = null,
  eventTarget = (typeof window !== 'undefined' ? window : null),
  raycast = null,        // helpers.raycastToPlane(ndc, out) -> { x, z } global world, or falsy
  cursorRay = createPointerRay(raycast), pointerScreen = null,
  resolve = resolveSelectionSigil, // who is selected: (state) => {id, x, y, z, radius, klass} | null
  onLockCue = null,      // (phase, {id, klass}) on a lock transition: 'sweep' | 'land' | 'break'
} = {}) {
  // The hand-open / death hide (frameMarks.js): one fade for everything the pointer is.
  const marksFade = createMarksFade();
  const F = createPointerFrame();
  // ?creature=blue: the round blue creature is the pointer. Off until the owner has seen it in flight.
  const hour = SF_DEV && typeof location !== 'undefined' && /[?&]opening=hour\b/.test(location.search);
  const blue = hour || (typeof location !== 'undefined' && /[?&]creature=blue\b/.test(location.search || '')) ? createEverywhere() : null;
  F.bare = !!blue;
  const swarm = createLivingPointer(F.bare);
  const { mesh } = swarm;
  mesh.renderOrder = RETICLE.renderOrder;
  const group = new THREE.Group();
  group.name = 'sf-target-reticle-group';
  const signs = hour && hourMarks(group);
  swarm.body.renderOrder = RETICLE.bodyOrder;
  // What its arms are out doing for Pin, Bomb and Plow: the same specks in the same place in the order.
  const works = createFriendWorks(blue ? null : swarm.material, F.bare);
  if (works.mesh) works.mesh.renderOrder = RETICLE.bodyOrder;
  if (blue) group.add(mesh);
  else group.add(swarm.body, works.mesh, mesh);
  if (blue) group.add(blue.mesh);
  if (scene && scene.add) scene.add(group);

  // ---- main-thread pointer (the sim's aimWorld lags at near-freeze) ----
  const screen = pointerScreen || { x: 0, y: 0, has: false };
  const ndc = cursorRay.ndc;
  const hit2 = { x: 0, z: 0 };
  const cursor = { x: 0, y: 0, z: 0, nx: 0, ny: 0, ok: false, wpp: 0.5 }; // ground hit, and the ray's own NDC
  const at = { x: 0, y: 0, z: 0 };
  const pl = { x: 0, z: 0 };       // pointer, local frame
  const tl = { x: 0, z: 0 };       // target, local frame
  const eye = new THREE.Vector3();
  const subject = { id: null, x: 0, y: 0, z: 0, radius: 6, klass: SIGIL_CLASS.CARGO, hailGlyph: false };
  let stateRef = null;
  let toLocal = null;
  function onMove(e) {
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) { screen.x = e.clientX; screen.y = e.clientY; screen.has = true; }
  }
  function onLeave() { screen.has = false; }
  const events = pointerScreen ? [] : [['mousemove', onMove], ['mousedown', onMove], ['blur', onLeave]];
  if (eventTarget && eventTarget.addEventListener) {
    for (const [type, fn] of events) eventTarget.addEventListener(type, fn, { passive: true, capture: true });
  }

  function updateCursor(frame) {
    cursor.ok = false;
    if (!raycast || !screen.has || typeof window === 'undefined' || !(window.innerWidth > 0) || !(window.innerHeight > 0)) return;
    const h = cursorRay.screenToGround(screen.x, screen.y,
      window.innerWidth, window.innerHeight, stateRef, false, frame);
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z)) return;
    cursor.x = h.x; cursor.y = Number.isFinite(h.y) ? h.y : 0; cursor.z = h.z; cursor.ok = true;
    cursor.nx = ndc.x; cursor.ny = ndc.y;
    // World units per screen pixel at the pointer: one more ground hit a pixel to the right.
    ndc.x += 2 / window.innerWidth;
    const h2 = raycast(ndc, hit2);
    if (h2 && Number.isFinite(h2.x) && Number.isFinite(h2.z)) {
      const w = Math.hypot(h2.x - cursor.x, h2.z - cursor.z);
      if (w > 1e-4) cursor.wpp += (w - cursor.wpp) * 0.5;
    }
  }

  // No mouse in play: the sight is where the stick aims, pinned to the edge of the glass like the HUD's.
  function stickCursor(state, camera) {
    const input = state.input, aim = input && input.aimWorld;
    cursor.ok = false;
    if (!camera || state.mode !== 'flight' || !aim || !(input.aimFromStick || input.viewAimHeld || input.autoFire || input.aimFromIdleStick)
      || !Number.isFinite(aim.x) || !Number.isFinite(aim.z)) return;
    // Pushed, it is where the player points and where the Rope will reach, before the guns are helped on to anyone.
    const point = input.aimFromStick && input.tetherPointer?.active ? input.tetherPointer : aim;
    let { x, z } = point;
    let y = Number.isFinite(point.y) ? point.y : 0;
    if (input.autoFire) { // the combat stick steers with the mouse, so its sight is the middle of the glass
      const mid = cursorRay.screenToGround(null, null, F.width, F.height, state);
      if (mid) { x = mid.x; y = Number.isFinite(mid.y) ? mid.y : 0; z = mid.z; }
      eye.set(0, 0, 0.5);
    } else {
      if (input.aimFromIdleStick) { // nobody is pointing: it waits off the bow, on the line the guns are laid
        if (!F.ship.on || !Number.isFinite(input.aimAngle)) return;
        y = F.ship.y;
        x = F.ship.gx + Math.cos(input.aimAngle) * RETICLE.idleWu; z = F.ship.gz + Math.sin(input.aimAngle) * RETICLE.idleWu;
      }
      toLocal(x, z, at);
      eye.set(at.x, y, at.z).applyMatrix4(camera.matrixWorldInverse);
      if (eye.z >= 0) return;
      eye.applyMatrix4(camera.projectionMatrix);
    }
    toLocal(x, z, at);
    cursor.x = x; cursor.y = y; cursor.z = z; cursor.ok = true;
    cursor.nx = Math.max(-1, Math.min(1, eye.x)); cursor.ny = Math.max(-1, Math.min(1, eye.y));
    cursor.wpp = wppAt(camera, at.x, at.z, y);
  }

  /** World units one CSS pixel covers at a point in the flight plane, across the view. */
  function wppAt(camera, x, z, y = 0) {
    if (!camera?.matrixWorldInverse || !(camera.projectionMatrix?.elements[5] > 0)) return cursor.wpp;
    eye.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const depth = camera.isOrthographicCamera ? 1 : Math.max(1, -eye.z);
    return 2 * depth / (camera.projectionMatrix.elements[5] * F.height);
  }

  // ---- state machine ----
  let mode = 'free';           // free | sweep | locked
  let lockId = null;
  let lockKlass = SIGIL_CLASS.HOSTILE;
  let lockRadius = 6;
  let sweepT = 1;
  let cx = 0; let cz = 0;      // the pointer when free, else target + lean
  let leanX = 0; let leanZ = 0;
  let unseen = true;           // the last frame drew no pointer, so nothing may travel out of it
  // The lock's sound twin: 'land' heard exactly once per lock (the teeth closing), no matter how
  // many frames the lock is held. Reset on every new lock and drop.
  let lockLanded = false;
  function fireLockCue(phase, id) {
    if (typeof onLockCue !== 'function') return;
    try { onLockCue(phase, { id: id === undefined ? lockId : id, klass: lockKlass }); }
    catch (_) { /* a cue must never break the pointer */ }
  }
  function landLock() {
    if (lockLanded) return;
    lockLanded = true;
    fireLockCue('land');
  }
  const ink = new THREE.Color();
  let live = false;
  let hitKind = null; let hitT = 9;     // the last landed hit and its age (wall seconds)

  /** A hit the player landed (combat:damage / entity:killed receipts): flash the ticks on the glyph. */
  function noteHit(kind) {
    const rank = HIT_RANK[kind];
    if (!rank) return;
    const lit = hitKind && hitT < HIT_TICK_S[hitKind];
    if (lit && HIT_RANK[hitKind] > rank) return;
    hitKind = kind; hitT = 0;
  }
  function shooting() {
    const input = stateRef?.input;
    return !!(input?.fire || (input?.autoFire && input.autoAim?.targetId != null));
  }
  function noteDamage(p) {
    const me = stateRef && stateRef.playerId;
    if (blue && me != null && p?.targetId === me && !shooting()) {
      const pilot = stateRef.entities?.get?.(me);
      if (playerBlowFraction(p,pilot?.hullMax) >= HULL_BLOW_MIN_FRACTION) blue.flinch();
    }
    if (!p || me == null || p.attackerId !== me || p.targetId === me) return;
    if (p.applied === 0 && !(p.shieldDamage > 0)) return;
    noteHit(p.shieldHit && p.shieldDamage > 0 ? 'shield' : 'hull');
  }
  function noteKilled(p) {
    const me = stateRef && stateRef.playerId;
    if (!p || me == null || p.killerId !== me || p.id === me) return;
    noteHit('kill');
  }

  function resolveSubject(st) {
    const s = resolve(st);
    if (!s) return null;
    subject.id = s.id; subject.radius = s.radius; subject.klass = s.klass; subject.reach = s.reach || null;
    subject.hailGlyph = s.hailGlyph === true;
    subject.fKey = s.fKey === true; // the F is drawn only when F is the key the player can press
    toLocal(s.x, s.z, tl);
    subject.x = tl.x; subject.y = Number.isFinite(s.y) ? s.y : 0; subject.z = tl.z;
    return subject;
  }

  function freeNow() { mode = 'free'; lockId = null; lockLanded = false; sweepT = 1; leanX = leanZ = 0; }
  function adoptLock(sub) {
    lockId = sub.id; lockKlass = sub.klass; lockRadius = sub.radius;
    lockLanded = false; leanX = leanZ = 0;
  }
  const hoopRadius = (r, klass) => sigilRadius(r, klass === SIGIL_CLASS.CARGO ? SIGIL_RADIUS_SCALE * SIGIL_OBJECT_SCALE : SIGIL_RADIUS_SCALE);

  // The sim's lead for this target, or nothing.
  function leadOffset(sub) {
    const rec = stateRef && stateRef.player && stateRef.player.aimLead;
    const led = rec && rec.valid === true && rec.targetId === sub.id && Number.isFinite(rec.dx) && Number.isFinite(rec.dz);
    return led ? rec : null;
  }

  // ---- what it sees around it: counted a few times a second, not every frame ----
  let lookT = 0, near = 0, nearestFoe = null;
  const stuck = [];
  function look(state, step) {
    lookT -= step;
    if (lookT > 0) return;
    lookT = RETICLE.lookS;
    near = 0; nearestFoe = null; stuck.length = 0;
    const lanes = state.entityIndex, me = state.playerId;
    const ships = lanes?.ships, wrecks = lanes?.wrecks;
    const ox = cursor.ok ? cursor.x : F.ship.gx, oz = cursor.ok ? cursor.z : F.ship.gz;
    let best = RETICLE.scoutWu * RETICLE.scoutWu;
    if (ships) for (let i = 0; i < ships.length; i++) {
      const e = ships[i];
      if (!e || e.alive === false || e.id === me || !e.pos) continue;
      const d = (e.pos.x - ox) ** 2 + (e.pos.z - oz) ** 2;
      if (d < RETICLE.crowdWu * RETICLE.crowdWu) near++;
      if (scoutT >= 0 && scoutId == null && d < best && hostile(state, e)) { best = d; nearestFoe = e.id; }
    }
    if (F.grip.on && wrecks) {
      for (let i = 0; i < wrecks.length && stuck.length < ABOARD_MAX; i++) {
        if (wrecks[i]?.pos && wrecks[i].alive !== false && wrecks[i].id !== F.grip.id && wreckIsSeated(wrecks[i])) stuck.push(wrecks[i].id);
      }
    }
  }
  function hostile(state, e) {
    try { return isHostileToPlayer(e, state.player?.team, state); } catch (_) { return false; }
  }

  // ---- the hands: whatever Telekinesis has hold of ----
  /** Telekinesis: the boxes as drawn, who is really in them, and how the throw went. */
  let liftCast = null, liftReady = 0, liftFull = 1;
  function readLift(state, held) {
    const v = swarm.lift, tk = state.player?.telekinesis, cast = held ? held.cast : null;
    const now = worldNowFor(state), left = Math.max(0, (Number(tk?.readyAt) || 0) - now);
    if (tk?.readyAt !== liftReady) { liftReady = tk?.readyAt; liftFull = Math.max(0.001, left); }
    F.charge = left > 0 ? clamp01(1 - left / liftFull) : 1;
    if (!held) { if (v.on) v.end(); return; }
    if (held.aiming) {
      const { boxes, clip } = held;
      v.aim();
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        toLocal(b.x0, b.z0, tl); const x0 = tl.x, z0 = tl.z;
        toLocal(b.x1, b.z1, tl); v.seat(i, x0, z0, tl.x, tl.z);
      }
      v.drawing = held.drawing; v.clip.ok = clip.ok;
      if (clip.ok) {
        toLocal(clip.x0, clip.z0, tl); v.clip.x0 = tl.x; v.clip.z0 = tl.z;
        toLocal(clip.x1, clip.z1, tl); v.clip.x1 = tl.x; v.clip.z1 = tl.z;
      }
      v.aimed = held.aimed; if (held.aimed) { v.ux = held.way.x; v.uz = held.way.z; }
      if (held.windup.on) { toLocal(held.windup.x, held.windup.z, tl); v.windup.on = true; v.windup.x = tl.x; v.windup.z = tl.z; }
      for (let i = 0; i < held.n; i++) if (held.free(i)) {
        toLocal(held.x[i], held.z[i], tl);
        v.hold(held.ids[i], held.life(i), tl.x, held.y[i], tl.z, held.r[i], held.heavy(i), held.reach(i));
      }
      v.sealed(boxes.length);
    } else if (v.aiming) v.release(false);
    const tick = cast ? cast.tick : -1;
    if (liftCast !== null && cast && tick !== liftCast && v.on && v.since < 0.15) {
      const n = cast.dir && cast.ids ? cast.ids.length : 0;
      v.release(n > 0, cast.dir?.x, cast.dir?.z);
      for (let i = 0; i < n; i++) v.went(v.slot(cast.ids[i]));
    }
    liftCast = tick;
    // Gone with the load: the hands stay on it, wherever it has got to.
    if (v.flung) for (let i = 0; i < v.used.length; i++) if (v.used[i] && v.thrown[i] && v.let[i] < 0) {
      const body = hitBody(v.id[i], v.gen[i]);
      if (!body) { v.let[i] = 0; continue; }
      toLocal(body.pos.x, body.pos.z, tl); v.x[i] = tl.x; v.y[i] = body.pos.y || 0; v.z[i] = tl.z;
    }
  }

  // ---- the grip ----
  let gripLife = null, loadLife = null, threw = Infinity;
  // Start at the load fitting and walk back on the same polyline the ribbon
  // draws. Clear the whole haul, including a wreck stuck to this one. Keep
  // the joint near the catch when a short line can't clear both hulls.
  function seatGrip(g, line, bx, by, bz, clearance) {
    const { segments, x, z, along, length } = line;
    // The ribbon stores horizontal arc length and a linear vertical rise.
    // Use the flown distance when the pilot is above or below the haul.
    const ay = line.ay || 0, rise = line.dy || 0;
    g.reach = Math.hypot(length, rise);
    const stop = 1 - GRIP_FAR, minGap = Math.min(GRIP_FAR, GRIP_CLEAR / g.reach);
    let u = stop;
    for (let i = segments; i > 0; i--) {
      const far = Math.hypot(x[i - 1] - bx, ay + along[i - 1] * rise - by, z[i - 1] - bz);
      if (far >= clearance) {
        const near = Math.hypot(x[i] - bx, ay + along[i] * rise - by, z[i] - bz);
        const f = Math.max(0, Math.min(1, (clearance - near) / Math.max(1e-5, far - near)));
        u = Math.max(stop, Math.min(1 - minGap, along[i] - (along[i] - along[i - 1]) * f));
        break;
      }
      if (along[i - 1] <= stop) break;
    }
    let b = segments;
    while (b > 1 && along[b - 1] > u) b--;
    const a = b - 1, span = Math.max(1e-6, along[b] - along[a]);
    const t = (along[b] - u) / span;
    const dx = x[a] - x[b], dy = -rise * span, dz = z[a] - z[b];
    const unit = Math.hypot(dx, dy, dz) || 1;
    g.x = x[b] + dx * t; g.y = ay + u * rise; g.z = z[b] + dz * t;
    g.dx = dx / unit; g.dy = dy / unit; g.dz = dz / unit;
  }

  function readLine(state, cable, camera) {
    const g = F.grip, was = g.on ? g.id : null;
    const id = cable?.wasActive && cable.mesh?.visible !== false ? cable.lastTargetId : null;
    const body = id != null ? state.entities?.get?.(id) : null;
    g.on = !!(body && body.alive !== false
      && (cable.lastTargetGeneration == null || body.occupantGeneration === cable.lastTargetGeneration)
      && canMarkSwarmBody(state, body)
      && presentedXZ(state, body, at));
    if (g.on) {
      toLocal(at.x, at.z, tl);
      const bx = tl.x, by = at.y, bz = tl.z;
      const dx = (cable.sourcePose?.x ?? at.x) - at.x, dy = (cable.sourcePose?.y ?? F.ship.y) - by;
      const dz = (cable.sourcePose?.z ?? at.z + 1) - at.z;
      // Clear of the whole ball, whichever way round it has turned.
      let out = Math.max(3, Number(body.radius) || 6);
      if (!F.asleep) for (let i = 0; i < stuck.length; i++) {
        const e = state.entities.get(stuck[i]);
        if (!e || e.alive === false || !presentedXZ(state, e, at)) continue;
        toLocal(at.x, at.z, tl);
        out = Math.max(out, Math.hypot(tl.x - bx, at.y - by, tl.z - bz) + (Number(e.radius) || 6) * 0.7);
      }
      const line = cable.centerline;
      if (line?.segments && (line.length > 1e-5 || Math.abs(line.dy) > 1e-5)) {
        seatGrip(g, line, bx, by, bz, out + GRIP_CLEAR);
      } else {
        const d = Math.hypot(dx, dy, dz) || 1;
        const t = Math.min((out + GRIP_CLEAR) / d, GRIP_FAR);
        g.x = bx + dx * t; g.y = by + dy * t; g.z = bz + dz * t;
        g.dx = dx / d; g.dy = dy / d; g.dz = dz / d;
        g.reach = d;
      }
      g.wpp = wppAt(camera, g.x, g.z, g.y);
      g.load = Math.min(1, Math.max(0, cable.loadSmooth || 0, cable.strainSmooth || 0, cable.overloadMix || 0));
      g.hot = Math.max(0, Math.min(1, cable.stress || 0));
      const mass = Number(body.mass) || 0;
      g.heavy = mass / (mass + 60);
      if (id !== was || gripLife !== (body.occupantGeneration ?? null)) {
        swarm.reseatGrip();
        gripLife = body.occupantGeneration ?? null;
      }
      g.id = id; loadLife = gripLife;
      // A Rope just thrown, not one that was already out when this picture began.
      if (cable.throwAge < THROW_S && cable.throwAge < threw && cable.lastRemote !== true) bitten = true;
    }
    threw = Number.isFinite(cable?.throwAge) ? cable.throwAge : Infinity;
    // Where the load is, and for a moment after it has been let go: the claw runs on with it. A line that
    // is only hidden, or a load that has died, is not something it let go of.
    const l = F.load, prey = g.on || (swarm.running && !cable?.wasActive) ? state.entities?.get?.(g.id) : null;
    l.on = !!(prey && prey.alive !== false && (prey.occupantGeneration ?? null) === loadLife && presentedXZ(state, prey, at));
    if (l.on) { toLocal(at.x, at.z, tl); l.x = tl.x; l.y = at.y; l.z = tl.z; l.r = Math.max(3, Number(prey.radius) || 6); }
  }

  // ---- the body: where it hangs, what its finger rests on, which of its arms are at home ----
  const seen = { x: 0, y: 0, depth: 0 };
  /** A point in the local frame, from the eye in CSS px, y up, and how far into the picture it is. */
  function fromEye(camera, x, y, z, out) {
    const p = camera?.projectionMatrix?.elements;
    if (!p || !camera.matrixWorldInverse) return false;
    eye.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    out.depth = -eye.z;
    if (!camera.isOrthographicCamera && !(out.depth > 1)) return false;
    eye.applyMatrix4(camera.projectionMatrix);
    out.x = (eye.x - F.core.nx) * 0.5 * F.width; out.y = (eye.y - F.core.ny) * 0.5 * F.height;
    return true;
  }
  let bitten = false, bodyDepth = NaN, lift = BODY_LIFT;

  function readReach(state, camera, toolAim) {
    const r = F.reach;
    r.on = false; r.id = null;
    const receipt = F.core.on && !F.asleep && !swarm.waking && !toolAim && !F.grip.on ? lineAcquisition(state) : null;
    const pick = receipt?.selected;
    if (!pick || pick.status !== 'ready' || pick.targetId === state.playerId) return;
    const body = acquisitionDisplayTarget(state, pick);
    if (!body || !canMarkSwarmBody(state, body) || !presentedXZ(state, body, at)) return;
    const pilot = state.entities?.get?.(state.playerId);
    if (!receipt.presentedPointer && !latchTargetWithinReach(state, pilot, body)) return;
    toLocal(at.x, at.z, tl);
    const y = Number.isFinite(at.y) ? at.y : 0, size = Math.max(2, Number(body.radius) || 6);
    if (!fromEye(camera, tl.x, y, tl.z, seen)) return;
    const wide = Math.abs(F.core.nx * 0.5 * F.width + seen.x) < F.width * 0.5, tall = Math.abs(F.core.ny * 0.5 * F.height + seen.y) < F.height * 0.5;
    if (!wide || !tall) return;
    // The nearest edge to the hand. With the hand already on it, the edge nearest your ship.
    const wpp = wppAt(camera, tl.x, tl.z, y), d = Math.hypot(seen.x, seen.y);
    let ux = -seen.x / (d || 1), uy = -seen.y / (d || 1);
    if (d * wpp < size * 1.15) {
      const hx = F.home.x - seen.x, hy = F.home.y - seen.y, h = Math.hypot(hx, hy);
      if (h > 1) { ux = hx / h; uy = hy / h; } else { ux = -1; uy = 0; }
    }
    const { right, up, into } = F, side = size * 0.92, near = size * 0.45;
    r.x = tl.x + (right.x * ux + up.x * uy) * side - into.x * near;
    r.y = y + (right.y * ux + up.y * uy) * side - into.y * near;
    r.z = tl.z + (right.z * ux + up.z * uy) * side - into.z * near;
    if (!fromEye(camera, r.x, r.y, r.z, seen)) return;
    r.px = seen.x; r.py = seen.y; r.on = true; r.id = pick.targetId; r.r = size;
  }

  function readBody(state, camera, winch, step) {
    const c = F.core, b = F.body, s = F.ship, h = F.home, view = F.pilotView;
    // Your ship on the glass. In third person it can be behind the lens: then home is down and toward you.
    const ahead = s.on && fromEye(camera, s.x, s.y, s.z, seen), shipDepth = ahead ? seen.depth : 0;
    if (ahead) { h.x = seen.x; h.y = seen.y; h.hull = s.r / wppAt(camera, s.x, s.z, s.y); }
    else { h.x = 0; h.y = -0.5 * F.height; h.hull = 50; }
    F.winch.on = s.on;
    if (s.on) {
      const ok = winch && Number.isFinite(winch.ax) && Number.isFinite(winch.az);
      if (ok) { toLocal(winch.ax, winch.az, tl); F.winch.x = tl.x; F.winch.y = winch.ay || 0; F.winch.z = tl.z; }
      else { F.winch.x = s.x; F.winch.y = s.y; F.winch.z = s.z; }
    }
    b.x = c.x; b.y = c.y; b.z = c.z; b.wpp = c.wpp;
    const p = camera?.projectionMatrix?.elements, m = camera?.matrixWorld?.elements;
    if (!c.on || !p || !m || !camera.matrixWorldInverse || camera.isOrthographicCamera) { bodyDepth = NaN; return; }
    const r = F.reach, over = r.on && Math.hypot(r.px, r.py) * c.wpp < r.r * 2 ? r.r + 6 : 0;
    const ease = F.snap || F.reduced ? 1 : 1 - Math.exp(-step / 0.045);
    lift += (Math.max(BODY_LIFT, over) - lift) * ease;
    // It always lies on the eye's own line of sight, so wherever it hangs the eye is at its heart.
    fromEye(camera, c.x, c.y, c.z, seen);
    let want = Math.max(4, seen.depth - lift);
    if (view > 0) {
      let far = (shipDepth || 60) + CHASE_AHEAD;
      const thing = r.on ? r : F.mark.on && !F.mark.scout ? F.mark : null;
      if (thing && fromEye(camera, thing.x, thing.y, thing.z, seen)) far = Math.max(20, seen.depth - 4);
      want += (far - want) * view;
      bodyDepth = Number.isFinite(bodyDepth) ? bodyDepth + (want - bodyDepth) * ease : want;
    } else bodyDepth = want;
    const d = bodyDepth, x = (c.nx + p[8]) * d / p[0], y = (c.ny + p[9]) * d / p[5];
    b.x = m[12] + F.right.x * x + F.up.x * y + F.into.x * d;
    b.y = m[13] + F.right.y * x + F.up.y * y + F.into.y * d;
    b.z = m[14] + F.right.z * x + F.up.z * y + F.into.z * d;
    b.wpp = 2 * d / (p[5] * F.height);
  }

  // The bar says which powers there are and when each is back (ui/orrery/hudAdapter.js). Until it has spoken, all five.
  function readArms(state, preview) {
    const a = F.arms, tiles = state.render?.powerTiles, now = worldNowFor(state);
    for (let j = 0; j < a.shown.length; j++) {
      const left = tiles ? Math.max(0, (tiles.readyAt[j] || 0) - now) : 0;
      a.shown[j] = tiles ? tiles.shown[j] : 1;
      a.left[j] = left;
      a.away[j] = tiles && (tiles.out[j] || left > 0) ? 1 : 0;
    }
    const arm = preview && !preview.blocked ? ARM_OF[preview.power] : undefined;
    a.work = arm === undefined ? -1 : arm;
    const camera = state.render?.camera;
    works.read(state, toLocal, camera, camera && F.ship.on ? wppAt(camera, F.ship.x, F.ship.z, F.ship.y) : 0);
    works.arms(a);
  }

  // ---- Shove: the force goes out of your hull, and so does the friend ----
  const struck = { pos: {} };
  const castOf = (fieldId) => { for (const v of swarm.volleys) if (v.on && v.fieldId === fieldId) return v; return null; };
  /** Where somebody is drawn now, if that is still the one who was hit. */
  function hitBody(id, gen) {
    const body = id == null ? null : powerBody(stateRef, id, struck);
    return body && (gen == null || body.generation == null || body.generation === gen) ? body : null;
  }
  const hitRow = (id, gen, x, z, y, body) => ({ id: body ? id : null, gen, gx: body ? body.pos.x : x, gz: body ? body.pos.z : z,
    y: (body ? body.pos.y : y) || 0, r: body?.radius || 5, mass: Number(body?.source.mass) || 0 });
  function readVolleys(state) {
    const now = worldNowFor(state);
    for (const v of swarm.volleys) {
      if (!v.on) continue;
      v.age = now - v.born;
      if (v.age < -0.05 || v.age > (F.reduced ? SHOVE.restS : SHOVE.total)) { v.end(); continue; }
      toLocal(v.centre.gx, v.centre.gz, tl); v.centre.x = tl.x; v.centre.z = tl.z;
      if (blue) {
        for (const h of v.impacts.values()) {
          if (h.gone || (h.at != null && v.age-h.at > SHOVE.clingS)) continue;
          const row = hitBody(h.id, h.gen);
          if (!row) { h.gone = true; continue; }
          toLocal(row.pos.x, row.pos.z, tl);
          h.x = tl.x; h.z = tl.z; h.y = row.pos.y || 0;
        }
        continue;
      }
      for (let i = 0; i < v.n; i++) {
        if (!v.hit[i]) continue;
        const body = v.gone[i] || v.let[i] >= 0 ? null : hitBody(v.id[i], v.gen[i]);
        if (body) { v.gx[i] = body.pos.x; v.gz[i] = body.pos.z; v.y[i] = body.pos.y || 0; v.r[i] = body.radius || 5; }
        else if (v.id[i] != null && v.land[i] >= 0 && v.let[i] < 0) v.gone[i] = 1; // it broke: nothing left to hold
        toLocal(v.gx[i], v.gz[i], tl); v.x[i] = tl.x; v.z[i] = tl.z;
      }
    }
  }

  // ---- Pull: the friend has hold of whoever the force has, for as long as it has them ----
  const haulOf = (fieldId) => { for (const v of swarm.hauls) if (v.on && v.letGo < 0 && v.fieldId === fieldId) return v; return null; };
  function readHauls(state) {
    const now = worldNowFor(state), active = state.fields?.active;
    for (const v of swarm.hauls) {
      if (!v.on) continue;
      v.age = now - v.born;
      const c = v.centre;
      let field = null;
      if (active) for (const f of active) if (f?.id === v.fieldId && f.kind === 'well' && f.center) { field = f; break; }
      if (field) { v.seen = true; c.gx = field.center.x; c.gz = field.center.z; v.reach = field.radius || v.reach; }
      else if (v.letGo < 0 && (v.seen || v.age > 0.2)) v.letGo = v.age;
      if (v.age < -0.05 || (v.letGo >= 0 && (F.reduced || v.age - v.letGo > PULL.total))) { v.end(); continue; }
      toLocal(c.gx, c.gz, tl); c.x = tl.x; c.z = tl.z;
      for (let i = 0; i < v.used.length; i++) {
        if (!v.used[i]) continue;
        const body = v.let[i] >= 0 ? null : hitBody(v.id[i], v.gen[i]); // the hands open on it, wherever it has got to
        if (body) {
          const dx = body.pos.x - c.gx, dz = body.pos.z - c.gz, d = Math.hypot(dx, dz);
          v.gx[i] = body.pos.x; v.gz[i] = body.pos.z; v.y[i] = body.pos.y || 0; v.r[i] = body.radius || 5;
          v.closing[i] = d > 1 && body.vel ? Math.max(0, -((body.vel.x || 0) * dx + (body.vel.z || 0) * dz) / d) : 0;
          if (v.letGo < 0 && d - v.r[i] > v.reach * 1.04) v.drop(i); // out of reach, and the force is off it
        } else if (v.letGo < 0) v.drop(i);
        toLocal(v.gx[i], v.gz[i], tl); v.x[i] = tl.x; v.z[i] = tl.z;
      }
    }
  }
  function pulled(p) {
    if (p.planted || !(p.radius > 0) || !p.center || !toLocal) return;
    const id = String(p.fieldId), hx = F.core.x - F.ship.x, hz = F.core.z - F.ship.z;
    const v = swarm.pull({ gx: p.center.x, gz: p.center.z, reach: p.radius, born: worldNowFor(stateRef), fieldId: p.fieldId,
      free: !!p.collector || id.includes('oneoff') || !id.startsWith('field_well_'), axis: Math.atan2(hz, hx) });
    if (blue) v.duration = p.expireAt - v.born;
    v.seen = false; v.tick = Number(id.split('_').at(-2));
  }

  // ---- being born: the opening of a run, and the find ----
  let armed = true, wasAsleep = null, scoutT = -1, scoutId = null;
  function readLife(state, marks) {
    const run = state.run;
    const before = !isSwarmRun(run) || run.phase === 'inactive' || run.phase === 'loadout' || run.phase === 'ended' || run.phase === 'victory';
    if (before) armed = true;
    else if (armed && marks === 1 && cursor.ok && F.ship.on) { armed = false; F.snap = F.reduced; swarm.open(F); }
    const b = state.player?.pointerBond;
    // Found just now, not loaded from a save that already had it.
    const now = state.render?.frameRecord?.display?.presentedTimeS;
    if (wasAsleep === true && !F.asleep && Number.isFinite(b?.at) && !(Math.abs(now - b.at) >= 5)) {
      toLocal(Number.isFinite(b?.x) ? b.x : F.ship.gx, Number.isFinite(b?.z) ? b.z : F.ship.gz, at);
      if (!F.reduced) swarm.wake(at.x, at.z, b.y ?? F.nest.y);
      scoutT = F.reduced ? 1.4 : 0; scoutId = null;
    }
    wasAsleep = F.asleep;
  }

  function readCamera(camera) {
    const m = camera?.matrixWorld?.elements;
    if (!m) return;
    F.right.x = m[0]; F.right.y = m[1]; F.right.z = m[2];
    F.up.x = m[4]; F.up.y = m[5]; F.up.z = m[6];
    F.lens.x = m[12]; F.lens.y = m[13]; F.lens.z = m[14];
    F.into.x = -m[8]; F.into.y = -m[9]; F.into.z = -m[10];
  }

  function setMark(sub, camera) {
    const m = F.mark;
    m.on = !!sub;
    if (!sub) return;
    if (m.id !== sub.id || m.klass !== sub.klass || m.scout) swarm.reseatMark();
    m.id = sub.id; m.klass = sub.klass; m.scout = false;
    m.x = sub.x; m.y = sub.y; m.z = sub.z; m.r = Math.max(2, Number(sub.radius) || 6);
    m.radius = hoopRadius(sub.radius, sub.klass);
    m.out = sub.reach === REACH_OUT;
    m.letter = sub.reach === REACH_IN && sub.fKey === true;
    m.hail = sub.klass === SIGIL_CLASS.FRIENDLY && sub.hailGlyph === true;
    // A throw that will hit what is marked: it closes tighter.
    const s = stateRef.massline2?.throw?.solution;
    m.ready = !!(sub.klass === SIGIL_CLASS.HOSTILE && F.grip.on && s && s.valid && s.onSolution && !s.decisionStale && !s.degraded);
    const marked = stateRef.entities?.get?.(sub.id);
    m.left = marked?.hullMax > 0 ? Math.min(1, Math.max(0, marked.hull / marked.hullMax)) : 1;
    m.wpp = wppAt(camera, m.x, m.z, m.y);
    ink.setHex((PALETTE[sub.klass] || PALETTE[SIGIL_CLASS.CARGO]).primary);
    m.r0 = ink.r; m.g0 = ink.g; m.b0 = ink.b;
  }

  // The first help it ever gives: two short red marks beside one scrapper, once. It changes no target and no aim.
  function scout(state, camera, step) {
    if (scoutT < 0) return;
    if (swarm.waking) return;
    scoutT += step;
    if (scoutT < 1.4) return;
    if (scoutT > 40 || F.mark.on) { scoutT = -1; return; }
    if (scoutId == null) {
      if (nearestFoe == null) return;
      scoutId = nearestFoe; scoutT = 1.4; swarm.reseatMark();
    }
    const e = state.entities?.get?.(scoutId);
    if (scoutT > 1.4 + RETICLE.scoutS || !e || e.alive === false || !presentedXZ(state, e, at)) { scoutT = -1; return; }
    toLocal(at.x, at.z, tl);
    const m = F.mark;
    m.on = m.scout = true; m.id = scoutId; m.klass = SIGIL_CLASS.HOSTILE; m.x = tl.x; m.y = at.y; m.z = tl.z;
    m.r = Math.max(2, Number(e.radius) || 6); m.radius = hoopRadius(m.r, m.klass);
    m.out = m.letter = m.hail = m.ready = false; m.wpp = wppAt(camera, m.x, m.z, m.y);
    ink.setHex(PALETTE.hostile.primary); m.r0 = ink.r; m.g0 = ink.g; m.b0 = ink.b;
  }

  let updates = 0; let lastFlightOn = false;
  function update(state, localize, opts = null) {
    stateRef = state; toLocal = localize;
    if (signs) F.lean = signs.update(state, localize, F.t);
    updates++;
    // The one frame clock (worldFrame.js frameClock): this is a UI piece, so it steps on wall time and
    // stays live while the world is held or in slow time. No private clock.
    const step = Math.min(Math.max(Number(opts && opts.wallDt) || 0, 0), 0.1);
    const flightOn = !!(typeof document !== 'undefined' && document.body
      && document.body.classList.contains('sf-flight-pointer'));
    lastFlightOn = flightOn;
    if (hitKind) hitT += step;   // ages on wall time whether or not the world pointer is drawn
    const render = state && state.render;
    if (!state || !state.player) {
      if (mesh.visible) mesh.visible = false;
      F.mark.on = F.grip.on = false; swarm.lift.end(); F.glyph.on = false; F.tick.alpha = 0;
      F.load.on = F.reach.on = false;
      swarm.body.visible = false; works.clear(); blue?.rest();
      swarm.settle(); freeNow();
      live = false; unseen = true;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
      if (render && render.friendFinger != null) render.friendFinger = null;
      if (render && render.pointerWorld) render.pointerWorld.ok = false;
      return false;
    }
    const camera = render && render.camera;
    const marks = marksFade.update(state, step);
    F.dt = step; F.fade = marks;
    if (opts && Number.isFinite(opts.wallT)) F.t = opts.wallT; else F.t += step;
    F.reduced = !!(opts && opts.reduced);
    F.calm = resolveVfxAccessibilityProfile(state.settings).flashOpacityScale < 1;
    F.asleep = pointerAsleep(state);
    F.sparse = typeof document !== 'undefined' && document.documentElement?.dataset?.sfMobileFlight === '1';
    // Match the camera's actual blend. From the stern the swarm hangs ahead, its arms trailing back to the hull.
    F.pilotView = pilotViewMix(state);
    if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) { F.width = window.innerWidth; F.height = window.innerHeight; }
    readCamera(camera);
    const toolAim = state.player.telekinesis?.phase === 'aim';

    const pilot = state.entities?.get?.(state.playerId);
    F.ship.on = !!(pilot && pilot.alive !== false && presentedXZ(state, pilot, at));
    if (F.ship.on) {
      if (blue) {
        F.firing = shooting();
        F.health = pilot.hullMax > 0 ? clamp01(pilot.hull/pilot.hullMax) : 1;
        F.energy = pilot.capMax > 0 ? clamp01(pilot.cap/pilot.capMax) : 1;
      }
      F.ship.gx = at.x; F.ship.gz = at.z; toLocal(at.x, at.z, tl);
      F.ship.x = tl.x; F.ship.y = at.y; F.ship.z = tl.z; F.ship.r = Math.max(4, Number(pilot.radius) || 8);
      F.ship.wpp = camera ? wppAt(camera, F.ship.x, F.ship.z, F.ship.y) : cursor.wpp;
    }
    const coil = F.asleep ? state.entities?.get?.(state.player.pointerBond.coilId) : null;
    F.nest.on = !!(coil && coil.alive !== false && presentedXZ(state, coil, at));
    if (F.nest.on) { toLocal(at.x, at.z, tl); F.nest.x = tl.x; F.nest.y = at.y; F.nest.z = tl.z; F.nest.r = Number(coil.radius) || 9; }

    // A pad or a touch pilot with the stick at rest has no hand on the mouse, wherever it was left.
    const mouse = flightOn && !state.input?.aimFromIdleStick;
    if (mouse) updateCursor(opts?.frame); else stickCursor(state, camera);
    F.tuck = !mouse && !state.input?.aimFromStick && !state.input?.viewAimHeld;
    const c = F.core;
    // Only what is drawn may replace the platform cursor: over the cards or a dead ship it comes back.
    c.on = cursor.ok && marks > 0.003;
    if (cursor.ok) {
      toLocal(cursor.x, cursor.z, pl);
      c.nx = cursor.nx; c.ny = cursor.ny; c.x = pl.x; c.y = cursor.y; c.z = pl.z;
      c.wpp = camera ? wppAt(camera, pl.x, pl.z, c.y) : cursor.wpp;
    } else { c.x = F.ship.x; c.y = F.ship.y; c.z = F.ship.z; }
    live = flightOn && c.on;
    if (render) {
      if (live || render.worldPointerLive) render.worldPointerLive = live;
      // The world point under the pointer, for the camera's telekinesis framing (global, wall time).
      if (flightOn || render.pointerWorld) {
        const pw = render.pointerWorld || (render.pointerWorld = { x: 0, z: 0, ok: false });
        pw.ok = mouse && cursor.ok; if (pw.ok) { pw.x = cursor.x; pw.z = cursor.z; }
      }
    }
    // Coming back from a menu, the cards or a death shows the current marks at once.
    const snap = F.reduced || unseen || marks < 1 || !c.on;
    F.snap = snap && (F.reduced || !swarm.opening);
    unseen = marks < 1 || !c.on;

    // ---- the lock ----
    const instantLock = snap || F.asleep || F.pilotView === 1;
    const sub = resolveSubject(state);
    if (sub && sub.id !== lockId) {
      adoptLock(sub);
      sweepT = instantLock ? 1 : 0;
      mode = instantLock ? 'locked' : 'sweep';
      // The sweep is the sound of it flying out; with nothing flying, the lock is heard landing instead.
      if (instantLock) landLock(); else fireLockCue('sweep');
    } else if (!sub && lockId != null) {
      const was = lockId;
      freeNow();
      fireLockCue('break', was);
    } else if (sub) lockKlass = sub.klass; // a held contact turned hostile, or stood down
    if (mode === 'free') {
      if (cursor.ok) { cx = pl.x; cz = pl.z; }
      else if (hitKind && state.input?.aimWorld && Number.isFinite(state.input.aimWorld.x) && Number.isFinite(state.input.aimWorld.z)) {
        // No lock and no sight, but a landed hit still confirms at the gunsight.
        toLocal(state.input.aimWorld.x, state.input.aimWorld.z, tl); cx = tl.x; cz = tl.z;
      }
    } else {
      if (mode === 'sweep') {
        sweepT = instantLock ? 1 : Math.min(1, sweepT + step / RETICLE.sweepS);
        if (sweepT >= 1) { mode = 'locked'; landLock(); }
      } else landLock();
      // Leash lean: the reported offset (screen px, y down) read through a short follow.
      const lp = flightOn && render && render.pointerLeash;
      let lx = 0; let lz = 0;
      if (lp && Number.isFinite(lp.x) && Number.isFinite(lp.y)) { lx = lp.x * cursor.wpp; lz = lp.y * cursor.wpp; }
      const cap = hoopRadius(lockRadius, lockKlass) * POINTER_LEASH.leanMaxRadii;
      const m = Math.hypot(lx, lz);
      if (m > cap && m > 1e-6) { lx *= cap / m; lz *= cap / m; }
      const f = F.reduced ? 1 : 1 - Math.exp(-step / POINTER_LEASH.followTauS);
      leanX += (lx - leanX) * f; leanZ += (lz - leanZ) * f;
      cx = sub.x + leanX; cz = sub.z + leanZ;
    }

    // ---- everything else it is doing ----
    readLine(state, opts?.cable || null, camera);
    readLift(state, opts?.held || null);
    readReach(state, camera, toolAim);
    if (render && (render.friendFinger ?? null) !== F.reach.id) render.friendFinger = F.reach.id;
    readArms(state, opts?.preview || null);
    readVolleys(state);
    readHauls(state);
    look(state, step);
    F.crowd = near >= RETICLE.crowd;
    setMark(sub, camera);
    readLife(state, marks);
    if (swarm.opening) {
      const root = pilot?.view?.root || pilot?.mesh || render?.meshes?.get?.(state.playerId);
      swarm.projectLaunch(F, root, camera);
    }
    scout(state, camera, step);
    if (F.mark.on && !canMarkSwarmBody(state, state.entities?.get?.(F.mark.id))) F.mark.on = false;

    // The hard lead glyph is there at full strength on the first frame of a lock and never moves with the
    // leash, because the guns do not. Hit ticks ride the same point, or the free pointer.
    const led = sub ? leadOffset(sub) : null;
    F.glyph.on = !!sub && !toolAim;
    if (sub) {
      F.glyph.x = sub.x + (led ? led.dx : 0); F.glyph.z = sub.z + (led ? led.dz : 0);
      // aimY is an absolute intercept altitude. Unled marks follow the drawn hull.
      F.glyph.y = Number.isFinite(led?.aimY) ? led.aimY : sub.y;
      F.glyph.clear = !!led && Math.hypot(led.dx, F.glyph.y - sub.y, led.dz) > F.mark.r;
    }
    const t = F.tick;
    t.alpha = 0;
    if (hitKind) {
      const span = HIT_TICK_S[hitKind];
      if (hitT < span) {
        t.alpha = F.reduced ? 1 : 1 - (hitT / span) * 0.6;
        t.x = sub ? F.glyph.x : cx; t.z = sub ? F.glyph.z : cz; t.color = HIT_COLOR[hitKind];
        const aim = state.input?.aimWorld;
        t.y = sub ? F.glyph.y : cursor.ok ? cursor.y : Number.isFinite(aim?.y) ? aim.y : 0;
      } else hitKind = null;
    }
    const pull = Math.hypot(leanX, leanZ), s = F.strand;
    s.on = mode === 'locked' && !!sub && !toolAim && !F.asleep && pull > 0.35 * cursor.wpp;
    if (s.on) { s.x = F.glyph.x; s.y = F.glyph.y; s.z = F.glyph.z; s.dx = leanX; s.dz = leanZ; s.load = Math.min(1, pull / (6 * cursor.wpp + 1e-6)); }

    F.effort = F.arms.work >= 0 || toolAim || swarm.lift.aiming ? 1 : s.on ? s.load : 0;
    readBody(state, camera, opts?.winch || null, step);
    if (bitten) { bitten = false; swarm.bite(F); }
    if (blue) { swarm.advancePowers(F); blue.update(F, camera, swarm, works); }
    else works.draw(F);
    return swarm.draw(F) || !!blue;
  }

  const markSeen = () => F.mark.on && F.fade > 0.004 && mesh.visible;
  return {
    group, mesh, swarm, works,
    update, noteDamage, noteKilled,
    /** A power answered: in this very frame its arm is on its way, to the spot or to your ship. */
    notePower(receipt) {
      if (receipt?.accepted) blue?.fired();
      // What the cast hit, nearest first. A thrown knot says "launched" and has no front of its own.
      if (receipt?.power === 'shove' && receipt.result !== 'launched' && receipt.contacts?.length && stateRef) {
        const v = swarm.volleys.find((one) => one.on && !one.free && one.tick === receipt.tick);
        if (v && blue) {
          for (const c of receipt.contacts) {
            const row = hitBody(c.targetId,c.targetGeneration);
            if (row && !v.impacts.has(c.targetId)) v.impacts.set(c.targetId, {
              id:c.targetId, gen:c.targetGeneration, r:row.radius || 5, at:null,
              side:Math.atan2(c.dz || row.pos.z-v.centre.gz, -(c.dx || row.pos.x-v.centre.gx)),
            });
          }
        } else if (v && !v.struck()) v.aim(receipt.contacts.map((c) => hitRow(c.targetId, c.targetGeneration, c.x, c.z, c.y, hitBody(c.targetId, c.targetGeneration))));
      }
      if (receipt?.power === 'pull' && receipt.contacts?.length && stateRef) {
        const v = swarm.hauls.find((one) => one.on && one.letGo < 0 && one.tick === receipt.tick);
        if (v) {
          const { gx, gz } = v.centre, off = (c) => (c.x - gx) ** 2 + (c.z - gz) ** 2;
          for (const c of [...receipt.contacts].sort((a, b) => off(a) - off(b))) {
            const body = hitBody(c.targetId, c.targetGeneration);
            if (body && c.targetId !== stateRef.playerId) v.feed(v.take(hitRow(c.targetId, c.targetGeneration, c.x, c.z, c.y, body)), Math.hypot(c.dx || 0, c.dz || 0));
          }
        }
      }
      const arm = receipt?.accepted ? ARM_OF[receipt.power] : undefined;
      if (arm === undefined || !toLocal) return;
      const p = receipt.pos, far = arm === 0; // the rest go by way of your ship
      if (far && p && Number.isFinite(p.x) && Number.isFinite(p.z)) {
        toLocal(p.x, p.z, tl);
        swarm.send(arm, false, tl.x, Number.isFinite(p.y) ? p.y : 0, tl.z);
      } else swarm.send(arm, true);
    },
    /** One of your own Shoves has gone off, or a Pull has been cast. Shove: strokes leave your hull in this very frame, whoever is there. */
    noteField(p) {
      if (p?.kind === 'well') { pulled(p); return; }
      if (p?.kind !== 'repulsor' || p.planted || !(p.radius > 0) || !p.center || !toLocal || !String(p.fieldId).startsWith('field_repulsor_')) return;
      const free = String(p.fieldId).includes('oneoff'), hx = F.core.x - F.ship.x, hz = F.core.z - F.ship.z;
      const v = swarm.shove({ gx: p.center.x, gz: p.center.z, reach: p.radius, born: worldNowFor(stateRef), fieldId: p.fieldId, free,
        axis: Math.hypot(hx, hz) > 1 ? Math.atan2(hz, hx) : 0 });
      v.tick = Number(String(p.fieldId).split('_').at(-2));
      if (blue) v.impacts = new Map();
      if (!free) swarm.send(ARM_OF.shove, true);
    },
    /** The force as it arrives: small Brood the cast could not name, and all who are hit by a Shove nobody pressed. */
    noteContacts(packet) {
      for (const c of packet?.contacts || []) {
        if (c.kind === 'well') {
          const v = haulOf(c.fieldId), body = v && c.targetId !== stateRef.playerId && hitBody(c.targetId, c.generation);
          if (body) v.feed(v.take(hitRow(c.targetId, c.generation, 0, 0, 0, body)), Math.hypot(c.dx, c.dz));
          continue;
        }
        if (c.kind !== 'repulsor') continue;
        const v = castOf(c.fieldId), body = v && hitBody(c.targetId, c.generation);
        if (body && blue && !v.impacts.has(c.targetId)) {
          v.impacts.set(c.targetId, { id: c.targetId, gen: c.generation, r: body.radius || 5,
            at: null, side: Math.atan2(c.dz, -c.dx) });
        }
        if (body && !blue) v.adopt(hitRow(c.targetId, c.generation, 0, 0, 0, body));
      }
    },
    /** What stands under the target this frame. */
    mark: {
      inspect() {
        const m = F.mark;
        return {
          schema: 'spaceface.selection-mark.v2', visible: markSeen(), klass: m.klass, hailGlyph: m.hail,
          rope: m.letter ? 'lit' : m.out ? 'out' : null, fade: F.fade, radius: m.radius, x: m.x, z: m.z,
          grains: swarm.count(POINTER_ROLE.MARK), landed: swarm.landed(POINTER_ROLE.MARK),
        };
      },
    },
    /** World rebase: the local frame moved under everything this owns. */
    reproject(dx, dz) {
      if (!dx && !dz) return;
      cx += dx; cz += dz;
      swarm.reproject(dx, dz); blue?.reproject(dx, dz);
    },
    dispose() {
      if (eventTarget && eventTarget.removeEventListener) {
        for (const [type, fn] of events) eventTarget.removeEventListener(type, fn, { capture: true });
      }
      group.removeFromParent();
      if (signs) signs.dispose();
      swarm.dispose(); works.dispose(); blue?.dispose();
    },
    _debug: {
      frame: F, screen,
      get mode() { return mode; },
      get lockId() { return lockId; },
      get updates() { return updates; },
      get holds() { const h = stateRef && stateRef.render && stateRef.render.loadSession && stateRef.render.loadSession.holds; return h ? { vfxFrozen: h.vfxFrozen === true } : null; },
      get flightOn() { return lastFlightOn; },
      get sigilOn() { return markSeen(); },
      get core() { return { x: cx, z: cz }; },
      get lean() { return { x: leanX, z: leanZ }; },
      get glyph() { return { x: F.glyph.x, z: F.glyph.z, on: F.glyph.on, alpha: F.glyph.on ? F.fade : 0 }; },
      get tick() { return { kind: hitKind, t: hitT, alpha: F.tick.alpha * F.fade }; },
      get pointerVisible() { return F.core.on; },
    },
  };
}

/** One throwaway pointer for the startup shader warm-up (vfx.js salvo) and the program table: the real material, visible. */
export function createTargetReticlePrecompile() {
  const reticle = createTargetReticle({ scene: null, eventTarget: null });
  const group = new THREE.Group();
  group.name = 'SF_Precompile_TargetReticle';
  reticle.mesh.visible = reticle.swarm.body.visible = true;
  group.add(reticle.group);
  return group;
}
