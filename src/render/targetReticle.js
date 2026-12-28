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

import * as THREE from 'three';
import { resolveVfxAccessibilityProfile } from './vfxAccessibility.js';
import { createPointerRay } from '../core/pointerRay.js';
import { isSwarmRun } from '../core/runState.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { POINTER_LEASH, leashBreakPx } from '../ui/pointerLeash.js';
import { presentedXZ } from './frameView.js';
import { createMarksFade } from './frameMarks.js';
import { wreckIsSeated } from './haulPresentation.js';
import { createLivingPointer, createPointerFrame, POINTER_ROLE } from './livingPointer.js';
import { pilotViewMix, pointerAsleep } from '../presentation/flightOptics.js';
import { canMarkSwarmBody } from '../presentation/shipMarker.js';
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
  const swarm = createLivingPointer();
  const F = createPointerFrame();
  const { mesh } = swarm;
  mesh.renderOrder = RETICLE.renderOrder;
  const group = new THREE.Group();
  group.name = 'sf-target-reticle-group';
  group.add(mesh);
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
  function noteDamage(p) {
    const me = stateRef && stateRef.playerId;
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
  let handsCast = null;
  function readHands(held) {
    const h = F.hands;
    const n = held && held.n > 0 ? Math.min(held.n, h.x.length) : 0;
    let kept = 0;
    for (let i = 0; i < n; i++) {
      if (!held.free(i)) continue;
      toLocal(held.x[i], held.z[i], tl);
      h.x[kept] = tl.x; h.y[kept] = held.y?.[i] ?? 0; h.z[kept] = tl.z; h.r[kept] = held.r[i]; h.heavy[kept] = held.heavy(i) ? 1 : 0;
      kept++;
    }
    h.n = kept;
    const cast = held ? held.cast : null;
    if (cast && handsCast !== null && cast.tick !== handsCast && cast.dir) {
      h.thrown = true; h.ux = cast.dir.x; h.uz = cast.dir.z;
      if (cast.ids && cast.ids.length) follow(cast.ids[0]);
    }
    if (held) handsCast = cast ? cast.tick : -1;
  }

  // ---- the grip and the five that chase what was let go ----
  let chaseId = null, chaseLife = null, gripLife = null, atLatch = null, awaitingFling = 0;
  function follow(id) {
    const e = stateRef?.entities?.get?.(id);
    if (!e || e.alive === false || !e.pos || F.reduced || F.asleep) return;
    chaseId = id; chaseLife = e.occupantGeneration ?? null;
    swarm.chase();
  }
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
      g.hot = Math.max(0, Math.min(1, cable.overloadMix || 0));
      const mass = Number(body.mass) || 0;
      g.heavy = mass / (mass + 60);
      if (id !== was || gripLife !== (body.occupantGeneration ?? null)) {
        swarm.reseatGrip();
        gripLife = body.occupantGeneration ?? null;
        atLatch = state.massline2?.throw?.lastThrow?.releaseId;
      }
      g.id = id;
      awaitingFling = 0;
      if (id === chaseId) chaseId = null;
    } else if (was != null || awaitingFling > 0) {
      // A hidden or severed line and a quiet drop have no fling receipt.
      // The worker mirror can deliver the receipt after the cable retires.
      awaitingFling = was != null ? .12 : awaitingFling - F.dt;
      const fling = state.massline2?.throw?.lastThrow;
      if (fling?.releaseId && fling.releaseId !== atLatch && fling.payloadId === g.id
        && (fling.payloadGeneration === undefined || fling.payloadGeneration === gripLife)
        && (state.entities?.get?.(g.id)?.occupantGeneration ?? null) === gripLife) {
        follow(g.id);
        awaitingFling = 0;
      }
    }
    const c = F.chase, prey = chaseId != null && swarm.chasing ? state.entities?.get?.(chaseId) : null;
    c.on = !!(prey && prey.alive !== false && (prey.occupantGeneration ?? null) === chaseLife && presentedXZ(state, prey, at)
      && Math.hypot(at.x - F.ship.gx, at.z - F.ship.gz) < 1100);
    if (c.on) {
      toLocal(at.x, at.z, tl);
      c.x = tl.x; c.y = at.y; c.z = tl.z; c.vx = Number(prey.vel?.x) || 0; c.vz = Number(prey.vel?.z) || 0; c.r = Math.max(3, Number(prey.radius) || 6);
    }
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
      F.mark.on = F.grip.on = false; F.hands.n = 0; F.glyph.on = false; F.tick.alpha = 0;
      awaitingFling = 0;
      F.cast.clear();
      swarm.settle(); freeNow();
      live = false; unseen = true;
      if (render && render.worldPointerLive) render.worldPointerLive = false;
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
    // Match the camera's actual blend. Flying from the stern retracts the
    // companion into a pilot sight; grip, powers and exact aim still work.
    F.pilotView = pilotViewMix(state);
    if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) { F.width = window.innerWidth; F.height = window.innerHeight; }
    readCamera(camera);
    const toolAim = state.player.telekinesis?.phase === 'aim';

    const pilot = state.entities?.get?.(state.playerId);
    F.ship.on = !!(pilot && pilot.alive !== false && presentedXZ(state, pilot, at));
    F.ship.stowing = false;
    if (F.ship.on) {
      F.ship.gx = at.x; F.ship.gz = at.z; toLocal(at.x, at.z, tl);
      F.ship.x = tl.x; F.ship.y = at.y; F.ship.z = tl.z; F.ship.r = Math.max(4, Number(pilot.radius) || 8);
      if (F.pilotView > 0 && F.pilotView < 1 && !F.reduced && !F.asleep
        && camera?.matrixWorldInverse && camera.projectionMatrix) {
        eye.set(tl.x, F.ship.y, tl.z).applyMatrix4(camera.matrixWorldInverse);
        if (eye.z < 0) {
          eye.applyMatrix4(camera.projectionMatrix);
          F.ship.nx = eye.x; F.ship.ny = eye.y;
          F.ship.stowing = Math.abs(eye.x) <= 1 && Math.abs(eye.y) <= 1;
        }
      }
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
    readHands(opts?.held || null);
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

    F.cast.pose(opts?.preview?.blocked ? null : opts?.preview?.power, F);
    swarm.draw(F);
    return mesh.visible;
  }

  const markSeen = () => F.mark.on && F.fade > 0.004 && mesh.visible;
  return {
    group, mesh, swarm,
    update, noteDamage, noteKilled,
    notePower(receipt) {
      if (receipt.accepted) F.cast.answer(receipt.power);
      else F.cast.clear();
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
      swarm.reproject(dx, dz);
    },
    dispose() {
      if (eventTarget && eventTarget.removeEventListener) {
        for (const [type, fn] of events) eventTarget.removeEventListener(type, fn, { capture: true });
      }
      group.removeFromParent();
      swarm.dispose();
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
  reticle.mesh.visible = true;
  group.add(reticle.group);
  return group;
}
