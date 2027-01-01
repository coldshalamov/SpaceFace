// The living pointer's own rules (src/render/livingPointer.js): two draws, a fixed crew of grains, and what
// they turn into. The live route from the game to it is covered in target-reticle.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Line3, PerspectiveCamera, Vector3 } from 'three';
import { createLivingPointer, createPointerFrame, GRAINS, LIVING_POINTER, POINTER_ROLE as ROLE, SEATS } from '../src/render/livingPointer.js';

const STEP = 1 / 60;
function rig() {
  const p = createLivingPointer(), F = createPointerFrame();
  Object.assign(F.core, { on: true, x: 80, z: 0, nx: 0.4, ny: 0, wpp: 0.5 });
  Object.assign(F.body, { x: 80, z: 0, wpp: 0.5 });
  Object.assign(F.ship, { on: true, x: 0, z: 0, gx: 0, gz: 0, r: 9 });
  Object.assign(F.winch, { on: true });
  const run = (seconds, each) => {
    for (let t = 0; t < seconds - 1e-6; t += STEP) { F.dt = STEP; F.t += STEP; each?.(); p.draw(F); }
  };
  const away = () => { let n = 0; for (let i = 0; i < GRAINS; i++) if (p.grain(i).role !== ROLE.LOOSE) n++; return n; };
  return { p, F, run, away };
}
/** Every stroke in both draws: shape, place, mode, tint alpha, half length and width. */
function strokes(p) {
  const out = [];
  for (const mesh of [p.body, p.mesh]) {
    const { aAt, aGlass, aTint, aRun } = mesh.geometry.attributes;
    for (let i = 0; i < mesh.geometry.instanceCount; i++) {
      out.push({ shape: aAt.getW(i), at: new Vector3().fromBufferAttribute(aAt, i), run: new Vector3().fromBufferAttribute(aRun, i),
        mode: aGlass.getZ(i), red: aTint.getX(i), blue: aTint.getZ(i), alpha: aTint.getW(i), wide: aRun.getW(i), body: mesh === p.body });
    }
  }
  return out;
}
const atWinch = (i) => i >= SEATS.winch[0] && i < SEATS.winch[1];

test('a run opens with it leaving the hull and settling on the cursor in about a second', () => {
  const { p, F, run } = rig();
  run(0.1);
  p.open(F);
  run(STEP);
  let atShip = 0;
  for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); if (Math.hypot(g.x, g.z) < 25) atShip++; }
  assert.ok(atShip > GRAINS * 0.9, `${atShip} start at the ship`);
  run(LIVING_POINTER.openS);
  for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); assert.ok(Math.hypot(g.x - (atWinch(i) ? 0 : 80), g.z) < 50, `grain ${i} is with the hand, or at the winch`); }
  p.dispose();
});

test('the launch holds a pair of blue shoulders steady when the sight crosses the hull', () => {
  const { p, F, run } = rig();
  const camera = new PerspectiveCamera(50, F.width / F.height, 0.3, 1600);
  camera.position.set(0, 270, 150); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const root = new Group();
  for (const [j, key] of ['right', 'up', 'into'].entries()) {
    Object.assign(F[key], new Vector3().setFromMatrixColumn(camera.matrixWorld, j).multiplyScalar(j === 2 ? -1 : 1));
  }
  p.open(F);
  function shoulders(x) {
    F.core.x = x;
    F.core.nx = new Vector3(x, 0, 0).project(camera).x;
    p.projectLaunch(F, root, camera);
    run(STEP);
    const positions = [];
    for (let i = GRAINS - 20; i < GRAINS; i++) {
      const g = p.grain(i);
      assert.ok(g.drawn && g.role === ROLE.LOOSE);
      positions.push(new Vector3(g.x, g.y, g.z));
    }
    return positions;
  }
  const before = shoulders(-.35);
  for (let j = 1; j <= 20; j++) {
    const live = shoulders(j % 2 ? .35 : -.35);
    for (let i = 0; i < live.length; i++) {
      assert.ok(live[i].distanceTo(before[i]) < .01, 'a subpixel hand movement cannot reverse the arch');
      assert.ok(live[i].length() > .6 * F.ship.r, 'the shoulder leaves the hull visible');
      if (i % 2) assert.ok(live[i].distanceTo(live[i - 1]) > F.ship.r, 'one grain on each side');
    }
  }
  p.dispose();
});

test('both launch streams clear the projected nose and shoulders without losing grains or moving the sight', () => {
  // A 33px-wide ship in the Foundry, a low rotated portrait view, and overhead.
  for (const [width, height, x, y, z, yaw] of [
    [1280, 720, 0, 296, 457, 0], [480, 900, 325, 180, 255, -0.8], [1280, 720, 0, 486, 0, Math.PI / 2],
  ]) {
    const camera = new PerspectiveCamera(50, width / height, 0.3, 2700);
    camera.position.set(x, y, z); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    const root = new Group();
    root.position.set(-38, 2, -124); root.rotation.y = yaw;
    const radius = 14;
    const halfScreen = new Vector3(width / 2, height / 2, 0);
    const screen = (v) => v.project(camera).multiply(halfScreen);
    const wpp = (v) => -2 * v.clone().applyMatrix4(camera.matrixWorldInverse).z / (camera.projectionMatrix.elements[5] * height);
    const fore = (t) => screen(new Vector3(radius * t, 0, 0).applyQuaternion(root.quaternion).add(root.position));
    const spine = new Line3(fore(-0.6), fore(0.55)), clearance = 0.55 * radius / wpp(root.position) + 1.5;
    const aim = new Vector3(130, 0, 110), sight = aim.clone().project(camera);
    const point = new Vector3(), closest = new Vector3();
    function flight(mesh) {
      const { p, F, run } = rig();
      Object.assign(F, { width, height });
      for (const [j, key] of ['right', 'up', 'into'].entries()) {
        Object.assign(F[key], new Vector3().setFromMatrixColumn(camera.matrixWorld, j).multiplyScalar(j === 2 ? -1 : 1));
      }
      Object.assign(F.ship, { x: root.position.x, z: root.position.z, r: radius });
      Object.assign(F.core, { x: aim.x, z: aim.z, nx: sight.x, ny: sight.y, wpp: wpp(aim) });
      const { aGlass } = p.geometry.attributes;
      Object.assign(F.body, { x: aim.x, z: aim.z, wpp: wpp(aim) });
      let hits = 0, peak = 0;
      p.open(F);
      for (let frame = 0; frame < 60; frame++) {
        p.projectLaunch(F, mesh, camera);
        run(STEP);
        const tip = p.geometry.instanceCount - 1;
        assert.ok(Math.abs(aGlass.getX(tip) - sight.x) < 1e-6 && Math.abs(aGlass.getY(tip) - sight.y) < 1e-6);
        let n = 0;
        for (const s of strokes(p)) {
          if (s.mode !== 1) continue;
          n++;
          for (let end = -1; end <= 1; end++) {
            screen(point.copy(s.at).addScaledVector(s.run, end));
            if (spine.closestPointToPoint(point, true, closest).distanceTo(point) < clearance) hits++;
          }
        }
        peak = Math.max(peak, n);
      }
      p.dispose();
      return { hits, peak };
    }
    const fallback = flight(null);
    assert.ok(fallback.hits > 0, 'the unprojected fallback reproduces the overlap');
    const real = flight(root);
    assert.equal(real.hits, 0);
    assert.ok(real.peak > GRAINS * 0.9 && real.peak <= GRAINS, `${real.peak} take off`);
  }
});

test('everything it does at once is the same crew: the hand always keeps some, and nothing is drawn twice', () => {
  const { p, F, run } = rig();
  Object.assign(F.mark, { on: true, id: 1, x: 30, z: 30, r: 9, radius: 18, klass: 'hostile' });
  Object.assign(F.grip, { on: true, id: 2, x: -60, z: 0, dx: 1, dz: 0, heavy: 1 });
  run(1);
  assert.ok(p.count(ROLE.LOOSE) >= LIVING_POINTER.body);
  for (let i = 0; i < GRAINS; i++) if (i < SEATS.arms[1] || (i >= SEATS.tail[0] && i < SEATS.winch[1])) assert.equal(p.grain(i).role, ROLE.LOOSE, 'the arms and the tail are never lent out');
  assert.equal(p.count(ROLE.MARK), 72, 'the mark is served first');
  assert.ok(p.geometry.instanceCount + p.body.geometry.instanceCount <= GRAINS + 4);
  F.mark.on = F.grip.on = false;
  run(1);
  assert.equal(p.count(ROLE.LOOSE), GRAINS, 'and they all come home');
  p.dispose();
});

test('the claw sits on the Rope, never over the ball', () => {
  const { p, F, run } = rig();
  Object.assign(F.mark, { on: true, id: 1, x: 30, z: 30, r: 9, radius: 18, klass: 'hostile' });
  // Held at x -60, with the pilot to its right and everything aboard to its left.
  Object.assign(F.grip, { on: true, id: 2, x: -60, z: 0, dx: 1, dz: 0, heavy: 1 });
  const held = () => { const at = []; for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); if (g.role === ROLE.GRIP) at.push(g); } return at; };
  run(0.6);
  const bare = held().length;
  assert.ok(bare <= 10, `${bare} is a claw, not a cage`);
  for (const load of [0, 1]) {
    F.grip.load = load;
    run(0.6);
    for (const g of held()) assert.ok(g.x > -68 && g.x < -12 && Math.abs(g.z) < 9, `a grain at ${g.x.toFixed(1)}, ${g.z.toFixed(1)}`);
  }
  p.lift.aim(); p.lift.seat(0, 0, 100, 60, 150); p.lift.hold(9, null, 20, 0, 120, 7, false, 40); p.lift.sealed(1);
  run(1);
  assert.equal(held().length, bare, 'busy hands never cost it a finger');
  p.dispose();
});

test('the grip borrows paired braces for weight and folds them under tension without covering the load', () => {
  const { p, F, run } = rig();
  F.reduced = true;
  Object.assign(F.grip, { on: true, id: 2, x: -60, z: 0, dx: 1, dz: 0, heavy: 0.06 });
  const braces = () => {
    const out = [];
    for (let i = 0; i < GRAINS; ++i) {
      const g = p.grain(i);
      if (g.role === ROLE.BRACE) out.push(g);
    }
    return out;
  };
  run(STEP);
  assert.equal(p.count(ROLE.BRACE), 0);
  F.grip.heavy = 0.8;
  run(STEP);
  const open = braces();
  assert.equal(open.length, 6);
  assert.ok(open.every(g => g.drawn && g.x > F.grip.x));
  F.grip.load = F.grip.hot = 1;
  run(STEP);
  assert.ok(braces().every((g, i) => Math.abs(g.z) < Math.abs(open[i].z)));
  F.grip.on = false;
  run(STEP);
  assert.equal(p.count(ROLE.LOOSE), GRAINS);
  p.dispose();
});

test('the claw and its braces redden with the Rope, by degrees', () => {
  const { p, F, run } = rig();
  F.reduced = true;
  Object.assign(F.grip, { on: true, id: 2, x: -60, z: 0, dx: 1, dz: 0, heavy: 0.8, load: 1 });
  const { aTint } = p.geometry.attributes;
  const red = hot => {
    F.grip.hot = hot;
    run(STEP);
    let sum = 0;
    for (let i = 0; i < p.geometry.instanceCount; i++) sum += aTint.getX(i);
    return sum;
  };
  run(1);
  const cold = red(0), whole = red(1) - cold;
  assert.ok(whole > 8, `most of the grains on the Rope turn (${whole.toFixed(1)})`);
  for (let hot = 0.1; hot < 1; hot += 0.1) {
    const share = (red(hot) - cold) / whole;
    assert.ok(Math.abs(share - hot) < 0.02, `${hot.toFixed(1)} of the way shows ${share.toFixed(2)}`);
  }
  p.dispose();
});

test('telekinetic hands and returning visitors ride the actual flight height', () => {
  const { p, F, run } = rig();
  F.ship.y = 34;
  const body = () => p.body.geometry.attributes.aAt, n = () => p.body.geometry.instanceCount;
  const bare = (run(.5), n());
  p.lift.aim(); p.lift.seat(0, 30, 30, 90, 90); p.lift.hold(9, null, 60, -13, 60, 10, false, 40); p.lift.sealed(1);
  run(.3);
  let fingers = 0;
  for (let i = 0; i < n(); i++) if (Math.hypot(body().getX(i) - 60, body().getZ(i) - 60) < 12 && body().getW(i) === 0) { if (Math.abs(body().getY(i) + 7) < 8) fingers++; }
  assert.ok(fingers >= 20, `${fingers}`);
  assert.ok(bare > 0);
  p.lift.end();
  p.visit();
  run(.94);
  let visitors = 0;
  for (let i = 0; i < GRAINS; i++) {
    const g = p.grain(i);
    if (g.role === ROLE.VISIT) { assert.ok(Math.abs(g.y - 34) < F.ship.r); visitors++; }
  }
  assert.equal(visitors, LIVING_POINTER.visitors);
  p.dispose();
});

test('a point-blank pilot lock stays compact through a flyby and opens back out overhead', () => {
  const { p, F, run } = rig();
  Object.assign(F.mark, { on: true, id: 9, x: 20, z: 10, radius: 44, r: 35, klass: 'hostile', wpp: 0.03 });
  F.pilotView = 1;
  run(0.5);
  const { aAt, aGlass, aRun } = p.geometry.attributes;
  let brackets = 0;
  for (let i = 0; i < p.geometry.instanceCount; i++) {
    assert.notEqual(aAt.getW(i), 4);
    if (aAt.getW(i) !== 0) continue;
    assert.equal(aGlass.getZ(i), 1);
    assert.ok(Math.abs(aAt.getX(i) - F.mark.x) + Math.abs(aRun.getX(i)) <= F.mark.wpp * 78.01);
    brackets++;
  }
  assert.equal(brackets, 12);
  F.pilotView = 0;
  run(0.5);
  assert.equal(p.count(ROLE.MARK), 72);
  p.dispose();
});

test('the hostile rosette keeps an open throat and sheds fine facets at a distance', () => {
  const { p, F, run } = rig();
  Object.assign(F.mark, { on: true, x: 20, z: 10, radius: 24, r: 12, klass: 'hostile', wpp: 0.25 });
  const { aAt, aGlass, aRun } = p.geometry.attributes;
  const orbits = (scale = 1) => {
    let count = 0;
    for (let i = 0; i < p.geometry.instanceCount; i++) if (aAt.getW(i) === 4) {
      count++;
      assert.equal(aGlass.getZ(i), 2, 'light lies in depth beneath the marked body');
      assert.equal(aAt.getX(i), F.mark.x);
      assert.equal(aAt.getZ(i), F.mark.z);
      assert.ok(Math.abs(aRun.getX(i) - F.mark.radius * scale) < 1e-4);
      assert.equal(aGlass.getX(i), F.mark.ready ? 1 : 0);
    }
    return count;
  };
  const strokes = (scale = 1) => {
    let count = 0;
    for (let i = 0; i < p.geometry.instanceCount; i++) {
      if (aGlass.getZ(i) !== 2 || aAt.getW(i) !== 0) continue;
      count++;
      // Both ends of each stroke stay on one flank, even on a good throw.
      const left = Math.abs(aAt.getX(i) - F.mark.x) - Math.abs(aRun.getX(i));
      assert.ok(left >= F.mark.radius * scale * 0.18);
    }
    return count;
  };
  run(STEP);
  assert.equal(orbits(), 0, 'the light waits for the grains');
  run(0.3);
  assert.equal(orbits(0.81), 1, 'a close lock contracts around this hull');
  const near = strokes(0.81);
  assert.equal(F.mark.radius, 24, 'lean and pick reach stay unchanged');
  F.mark.ready = true;
  run(STEP);
  assert.equal(orbits(0.81 * 0.88), 1, 'a throw on solution winds the collet in');
  assert.equal(strokes(0.81 * 0.88), near);
  F.mark.ready = false; F.mark.wpp = 24 / 38;
  run(STEP);
  assert.equal(orbits(), 1, 'a smaller hull still gets the full size');
  F.mark.r = 20; F.mark.wpp = 0.18;
  run(STEP);
  assert.equal(orbits(), 1, 'a radius already capped against a large hull stays put');
  F.mark.r = 12; F.mark.ready = true; F.mark.wpp = 2;
  run(STEP);
  const distant = strokes(0.88);
  assert.equal(orbits(), 0, 'the orbit vanishes along with the fine facets');
  assert.ok(distant > 0 && distant < near);
  assert.equal(p.landed(ROLE.MARK), 1, 'no new sweep when the camera moves');
  p.dispose();
});

test('waking never takes the grip or the mark away', () => {
  const { p, F, run } = rig();
  Object.assign(F.mark, { on: true, id: 2, x: -60, z: 0, r: 9, radius: 14, klass: 'cargo', letter: true });
  Object.assign(F.grip, { on: true, id: 2, x: -60, z: 0, dx: 1, dz: 0, heavy: 0.5 });
  run(0.5);
  const mark = p.count(ROLE.MARK), grip = p.count(ROLE.GRIP);
  p.wake(-60, 0); run(0.5);
  assert.equal(p.count(ROLE.MARK), mark); assert.equal(p.count(ROLE.GRIP), grip);
  assert.ok(p.count(ROLE.POUR) > 60);
  p.dispose();
});

test('let go, the claw swings past its hold, runs on with the load, and is home in six tenths of a second', () => {
  const { p, F, run, away } = rig();
  Object.assign(F.grip, { on: true, id: 2, x: 40, z: 40, dx: -1, dz: 0, heavy: 0.3 });
  Object.assign(F.load, { on: true, x: 56, z: 40, r: 9 });
  run(0.6);
  const claw = () => { let x = 0, n = 0; for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); if (g.role === ROLE.GRIP) { x += g.x; n++; } } return x / n; };
  assert.ok(claw() < 48, 'on the near side of the load');
  F.grip.on = false;
  run(0.2, () => { F.load.x += 120 * STEP; });
  assert.ok(p.count(ROLE.GRIP) > 0, 'still with it');
  assert.ok(claw() > F.load.x, 'and swung past');
  run(0.4, () => { F.load.x += 120 * STEP; });
  assert.equal(away(), 0);
  // A load that died, or a line that is only hidden, is nothing to run after.
  F.grip.on = true; run(0.3);
  F.grip.on = F.load.on = false; run(STEP);
  assert.equal(p.count(ROLE.GRIP), 0);
  p.dispose();
});

test('on a catch the claw goes first, everything loose goes after it and round the load, and is back', () => {
  const { p, F, run } = rig();
  run(1);
  const load = { on: true, x: 140, z: 10, r: 9 };
  Object.assign(F.load, load);
  Object.assign(F.reach, { on: true, id: 2, x: 132, z: 9, px: -104, py: 18 });
  run(0.2);
  F.reach.on = false;
  Object.assign(F.grip, { on: true, id: 2, x: 124, z: 8, dx: -1, dz: 0 });
  p.bite(F);
  const eye = () => { const { aGlass, aAt } = p.geometry.attributes, i = p.geometry.instanceCount - 1; return [aAt.getW(i), aGlass.getX(i), aGlass.getY(i)]; };
  const around = () => { const bins = new Set(); for (let i = 0; i < GRAINS; i++) {
    const g = p.grain(i), d = Math.hypot(g.x - 140, g.z - 10);
    if (g.role === ROLE.LOOSE && d < 30) bins.add(Math.floor((Math.atan2(g.z - 10, g.x - 140) + Math.PI) / (Math.PI / 4)));
  } return bins.size; };
  const at = [];
  let wrapped = 0, tailStays = true;
  run(0.5, () => { at.push(eye()); wrapped = Math.max(wrapped, around());
    for (let i = SEATS.tail[0]; i < SEATS.tail[1]; i++) { const g = p.grain(i); if (Math.hypot(g.x - 80, g.z) > 45) tailStays = false; } });
  assert.ok(wrapped >= 7, `they close round it (${wrapped} of 8 sides)`);
  assert.ok(tailStays, 'the tail never leaves your hand');
  assert.ok(at.slice(1).every((e) => e[0] === 1 && e[1] === Math.fround(F.core.nx) && e[2] === F.core.ny), 'and nor does the eye');
  for (let i = 0; i < SEATS.arms[1]; i++) { const g = p.grain(i); assert.ok(Math.hypot(g.x - 80, g.z) < 55, 'the arms are home, and the claw is not'); }
  assert.ok(p.count(ROLE.GRIP) > 0);
  p.dispose();
});

test('a power sends its own arm out at once, and it is at the hand again on the frame the power is', () => {
  const { p, F, run } = rig();
  run(1);
  const arm = (j) => { let far = 0; for (let i = j * 16; i < j * 16 + 16; i++) { const g = p.grain(i); far = Math.max(far, Math.hypot(g.x - 80, g.z)); } return far; };
  const drawn = (j) => { let n = 0; for (let i = j * 16; i < j * 16 + 16; i++) n += p.grain(i).drawn; return n; };
  const home = arm(2);
  p.send(2, false, 200, 0, 60);
  F.arms.away[2] = 1; F.arms.left[2] = 2;
  const wait = () => { F.arms.left[2] = Math.max(0, F.arms.left[2] - STEP); if (!F.arms.left[2]) F.arms.away[2] = 0; };
  run(0.1, wait);
  assert.ok(arm(2) > home + 20, 'on its way');
  assert.ok(arm(1) < 50, 'and only that one');
  run(1, wait);
  assert.equal(drawn(2), 0, 'away');
  run(0.7, wait);
  assert.ok(p.trip(2) > 0 && p.trip(2) < 1, 'swimming back');
  while (F.arms.left[2] > 0) run(STEP, wait);
  assert.equal(p.trip(2), 0, 'there, in the frame it can be used');
  F.arms.shown[4] = 0; run(0.5);
  assert.equal(drawn(4), 0, 'a power that is not on the bar has no arm');
  p.dispose();
});

test('before the first power it is already a whole body, and each power adds its bright arm', () => {
  const light = (powers) => {
    const { p, F, run } = rig();
    F.arms.shown.fill(0); for (let j = 0; j < powers; j++) F.arms.shown[j] = 1;
    run(1.5);
    const body = strokes(p).filter((s) => s.body && Math.hypot(s.at.x - 80, s.at.z) > 15 && Math.hypot(s.at.x - 80, s.at.z) < 60);
    const armed = [0, 1, 2, 3, 4].map((j) => { let n = 0; for (let i = j * 16; i < j * 16 + 16; i++) n += p.grain(i).drawn; return n > 8; });
    p.dispose();
    return { n: body.length, armed };
  };
  for (const powers of [0, 1, 3, 5]) {
    const { n, armed } = light(powers);
    assert.ok(n > 80, `${n} of them with ${powers} powers`);
    assert.deepEqual(armed, [0, 1, 2, 3, 4].map((j) => j < powers));
  }
});

test('the finger touches what F would take in the same frame, and never reaches past two hulls', () => {
  const { p, F, run } = rig();
  run(0.5);
  const touch = () => p.grain(SEATS.finger[1] - 4), elbow = () => { let far = 0; for (let i = SEATS.finger[0]; i < SEATS.finger[1] - 4; i++) { const g = p.grain(i); far = Math.max(far, Math.hypot(g.x - 80, g.z)); } return far; };
  Object.assign(F.reach, { on: true, id: 4, x: 150, y: 3, z: -30, px: -140, py: -60 });
  run(STEP);
  assert.deepEqual([touch().x, touch().y, touch().z], [150, 3, -30]);
  Object.assign(F.reach, { id: 5, x: 80, z: 190, px: 0, py: 380 });
  run(STEP);
  assert.deepEqual([touch().x, touch().z], [80, 190], 'the next one, at once');
  run(0.4);
  assert.ok(elbow() < 80 * 0.5, `${elbow()} that far off it only points`);
  F.reach.on = false;
  run(0.5);
  assert.ok(elbow() < 30, 'folded away');
  p.dispose();
});

test('left alone, a few pass round your own hull; in a crowd or at rest settings they stay', () => {
  const { p, F, run } = rig();
  let seen = 0;
  run(LIVING_POINTER.visitEveryS + 2.5, () => { seen = Math.max(seen, p.count(ROLE.VISIT)); });
  assert.equal(seen, LIVING_POINTER.visitors);
  for (const calm of ['crowd', 'reduced']) {
    const q = rig(); q.F[calm] = true; let any = 0;
    q.run(LIVING_POINTER.visitEveryS + 2.5, () => { any = Math.max(any, q.p.count(ROLE.VISIT)); });
    assert.equal(any, 0, calm);
    q.p.dispose();
  }
  p.dispose();
});

test('locking in a crowd keeps the eye on the input pixel, the same size, as the body trails', () => {
  const { p, F, run } = rig();
  try {
    Object.assign(F.mark, { on: true, id: 44, x: 35, z: -55, radius: 20, klass: 'hostile' });
    F.crowd = true;
    run(1.2);
    for (const x of [0.5, -0.625, 0.875]) {
      F.core.nx = x;
      F.core.ny = -x / 2;
      run(STEP);
      const { aAt, aRun, aGlass } = p.geometry.attributes;
      const tip = p.geometry.instanceCount - 1;
      assert.equal(aAt.getW(tip), 1);
      assert.equal(aGlass.getX(tip), x);
      assert.equal(aGlass.getY(tip), -x / 2);
      assert.equal(aGlass.getZ(tip), 0);
      assert.ok(aRun.getW(tip) >= 8 && aRun.getW(tip) < 16, 'a point, not an arrow');
      assert.equal(aGlass.getW(tip), LIVING_POINTER.eyePx, 'the same size in a fight');
    }
  } finally { p.dispose(); }
});

test('in a crowd it draws in and dims', () => {
  const size = (crowd, reduced = false) => {
    const { p, F, run } = rig(); F.crowd = crowd; F.reduced = reduced; run(2);
    let far = 0, light = 0, n = 0;
    for (let i = 0; i < SEATS.arms[1]; i++) { const g = p.grain(i); far += Math.hypot(g.x - 80, g.z); }
    for (const s of strokes(p)) if (s.shape === 0) { light += s.alpha; n++; }
    p.dispose();
    return { far: far / SEATS.arms[1], light: light / n };
  };
  const open = size(false), packed = size(true);
  assert.ok(packed.far < open.far * 0.75, `${packed.far} against ${open.far}`);
  assert.ok(packed.light < open.light * 0.85, `${packed.light} against ${open.light}`);
  assert.ok(size(true, true).far < size(false, true).far * 0.75, 'with motion reduced too');
});

test('asleep it is a dot and a coil with something going round in it; found, it comes up out of the dot', () => {
  const { p, F, run, away } = rig();
  F.asleep = true; Object.assign(F.nest, { on: true, x: -100, z: 20, r: 9 });
  run(1);
  const at = [];
  for (let i = 0; i < GRAINS; i++) if (p.grain(i).drawn) at.push(p.grain(i));
  assert.ok(at.length >= 30 && at.every((g) => Math.hypot(g.x + 100, g.z - 20) < 20), 'only the coil has any');
  assert.equal(p.geometry.instanceCount, at.length + 1, 'and the dot');
  F.asleep = false; F.nest.on = false;
  p.wake(-100, 20);
  run(LIVING_POINTER.pourS + 0.3);
  assert.equal(p.geometry.instanceCount, 1, 'for a moment there is only the plain dot');
  run(2);
  assert.equal(p.waking, false); assert.equal(away(), 0);
  assert.ok(strokes(p).length > GRAINS * 0.8);
  p.dispose();
});

test('the living iris sits inside the claw, tightens with the cable, and sleeps with its owner', () => {
  const { p, F, run } = rig();
  Object.assign(F.grip, { on: true, id: 2, x: 13, y: -1.75, z: 21, dx: 1, dz: 0, wpp: 0.18, heavy: 0.8 });
  F.reduced = true;
  const { aAt, aGlass, aRun } = p.geometry.attributes;
  const iris = () => {
    for (let i = 0; i < p.geometry.instanceCount; i++) if (aAt.getW(i) === 5) return i;
    return -1;
  };
  run(0.25);
  let i = iris();
  assert.ok(i >= 0);
  assert.deepEqual([aAt.getX(i), aAt.getY(i), aAt.getZ(i)], [13, -1.75, 21]);
  assert.equal(aGlass.getX(i), 0);
  const steady = aGlass.getW(i);
  const width = aRun.getX(i);
  F.grip.load = 1; F.pilotView = 1;
  run(0.25); i = iris();
  assert.equal(aGlass.getX(i), 1);
  assert.equal(aGlass.getW(i), steady);
  assert.ok(aRun.getX(i) < width && aRun.getX(i) > 0, 'smaller in chase');
  F.asleep = true; run(0.25);
  assert.equal(iris(), -1);
  assert.equal(p.count(ROLE.GRIP), 8, 'the plain clasp remains');
  p.dispose();
});

test('Telekinesis: the eye is bare while its arms are out, and the light comes back to it as the power does', () => {
  const { p, F, run } = rig();
  const near = () => { const { aAt, aTint } = p.body.geometry.attributes, px = F.body.wpp; let sum = 0; for (let i = 0; i < p.body.geometry.instanceCount; i++) if (Math.hypot(aAt.getX(i) - F.body.x, aAt.getZ(i) - F.body.z) < 90 * px) sum += aTint.getW(i); return sum; };
  run(1);
  const whole = near();
  const box = () => { p.lift.aim(); p.lift.seat(0, F.body.x + 200, 200, F.body.x + 260, 260); p.lift.sealed(1); };
  box(); run(0.3);
  assert.ok(near() < whole * 0.5, `${near()} of ${whole}`);
  p.lift.release(false); F.charge = 0; run(1.5);
  const spent = near();
  assert.ok(spent < whole * 0.85, `${spent} of ${whole}`);
  F.charge = 0.5; run(0.1); const half = near();
  F.charge = 1; run(0.1);
  assert.ok(half > spent && near() > half, `${spent} ${half} ${near()}`);
  assert.equal(p.lift.on, false);
  p.dispose();
});
