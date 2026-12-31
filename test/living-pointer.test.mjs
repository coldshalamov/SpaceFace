// The living pointer's own rules (src/render/livingPointer.js): one draw, a fixed crew of grains, and what
// they turn into. The live route from the game to it is covered in target-reticle.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Line3, PerspectiveCamera, Vector3 } from 'three';
import { createLivingPointer, createPointerFrame, GRAINS, LIVING_POINTER, POINTER_ROLE as ROLE } from '../src/render/livingPointer.js';

const STEP = 1 / 60;
function rig() {
  const p = createLivingPointer(), F = createPointerFrame();
  Object.assign(F.core, { on: true, x: 80, z: 0, nx: 0.4, ny: 0, wpp: 0.5 });
  Object.assign(F.ship, { on: true, x: 0, z: 0, gx: 0, gz: 0, r: 9 });
  const run = (seconds, each) => {
    for (let t = 0; t < seconds - 1e-6; t += STEP) { F.dt = STEP; F.t += STEP; each?.(); p.draw(F); }
  };
  const away = () => { let n = 0; for (let i = 0; i < GRAINS; i++) if (p.grain(i).role !== ROLE.LOOSE) n++; return n; };
  return { p, F, run, away };
}

test('a run opens with it leaving the hull and settling on the cursor in about a second', () => {
  const { p, F, run } = rig();
  run(0.1);
  p.open(F);
  run(STEP);
  let atShip = 0;
  for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); if (Math.hypot(g.x, g.z) < 25) atShip++; }
  assert.ok(atShip > GRAINS * 0.9, `${atShip} start at the ship`);
  run(LIVING_POINTER.openS);
  for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); assert.ok(Math.hypot(g.x - 80, g.z) < 40, `grain ${i} is with the hand`); }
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
    const point = new Vector3(), closest = new Vector3(), stroke = new Vector3();
    function flight(mesh) {
      const { p, F, run } = rig();
      Object.assign(F, { width, height });
      for (const [j, key] of ['right', 'up', 'into'].entries()) {
        Object.assign(F[key], new Vector3().setFromMatrixColumn(camera.matrixWorld, j).multiplyScalar(j === 2 ? -1 : 1));
      }
      Object.assign(F.ship, { x: root.position.x, z: root.position.z, r: radius });
      Object.assign(F.core, { x: aim.x, z: aim.z, nx: sight.x, ny: sight.y, wpp: wpp(aim) });
      const { aAt, aGlass, aRun } = p.geometry.attributes;
      let hits = 0, peak = 0, total = 0;
      p.open(F);
      for (let frame = 0; frame < 60; frame++) {
        p.projectLaunch(F, mesh, camera);
        run(STEP);
        const tip = p.geometry.instanceCount - 1;
        assert.ok(Math.abs(aGlass.getX(tip) - sight.x) < 1e-6 && Math.abs(aGlass.getY(tip) - sight.y) < 1e-6);
        let n = 0;
        for (let i = 0; i < tip; i++) {
          if (aGlass.getZ(i) !== 1) continue;
          n++;
          stroke.fromBufferAttribute(aRun, i);
          for (let end = -1; end <= 1; end++) {
            screen(point.fromBufferAttribute(aAt, i).addScaledVector(stroke, end));
            if (spine.closestPointToPoint(point, true, closest).distanceTo(point) < clearance) hits++;
          }
        }
        total += n; peak = Math.max(peak, n);
      }
      p.dispose();
      return { hits, total, peak };
    }
    const fallback = flight(null);
    assert.ok(fallback.hits > 0, 'the unprojected fallback reproduces the overlap');
    assert.deepEqual(flight(root), { hits: 0, total: fallback.total, peak: GRAINS });
  }
});

test('everything it does at once is the same crew: the hand always keeps some, and nothing is drawn twice', () => {
  const { p, F, run } = rig();
  Object.assign(F.mark, { on: true, id: 1, x: 30, z: 30, r: 9, radius: 18, klass: 'hostile' });
  Object.assign(F.grip, { on: true, id: 2, x: -60, z: 0, dx: 1, dz: 0, heavy: 1 });
  F.hands.n = 6; for (let i = 0; i < 6; i++) { F.hands.x[i] = i * 20; F.hands.z[i] = 60; F.hands.r[i] = 7; }
  run(1);
  assert.ok(p.count(ROLE.LOOSE) >= LIVING_POINTER.looseMin);
  assert.equal(p.count(ROLE.MARK), 72, 'the mark is served first');
  assert.ok(p.geometry.instanceCount <= GRAINS + 4);
  F.mark.on = F.grip.on = false; F.hands.n = 0;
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
  F.hands.n = 6; for (let i = 0; i < 6; i++) { F.hands.x[i] = i * 20; F.hands.z[i] = 120; F.hands.r[i] = 7; }
  run(1);
  assert.equal(held().length, bare, 'busy hands never cost it a finger');
  assert.ok(p.count(ROLE.HAND) >= 6, 'and nothing lifted is without a hand');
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
  F.hands.n = 1;
  F.hands.r[0] = 10;
  F.hands.y[0] = -13;
  run(.5);
  let fingers = 0;
  for (let i = 0; i < GRAINS; i++) {
    const g = p.grain(i);
    if (g.role === ROLE.HAND) { assert.equal(g.y, -13); fingers++; }
  }
  assert.equal(fingers, 24);
  F.hands.n = 0;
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

test('five run after what was let go, once round it, and come home', () => {
  const { p, F, run, away } = rig();
  Object.assign(F.chase, { on: true, x: 0, z: 40, vx: 200, vz: 0, r: 10 });
  p.chase();
  run(0.4, () => { F.chase.x += 200 * STEP; });
  assert.equal(p.count(ROLE.CHASER), 5);
  for (let i = 0; i < GRAINS; i++) if (p.grain(i).role === ROLE.CHASER) assert.ok(p.grain(i).x < F.chase.x, 'behind it, never in its way');
  run(4, () => { F.chase.vx *= 0.97; F.chase.x += F.chase.vx * STEP; });
  assert.equal(away(), 0);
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

test('locking in a crowd keeps a sharp live tip on the input pixel as the filaments trail', () => {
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
      assert.ok(aRun.getW(tip) >= 26 && aRun.getW(tip) < 35);
    }
  } finally { p.dispose(); }
});

test('in a crowd it draws in and dims', () => {
  const size = (crowd, reduced = false) => {
    const { p, F, run } = rig(); F.crowd = crowd; F.reduced = reduced; run(2);
    const { aTint, aAt } = p.geometry.attributes; let far = 0, light = 0, n = 0;
    for (let i = 0; i < GRAINS; i++) { const g = p.grain(i); far += Math.hypot(g.x - 80, g.z); }
    for (let i = 0; i < p.geometry.instanceCount; i++) if (aAt.getW(i) === 0) { light += aTint.getW(i); n++; }
    p.dispose();
    return { far: far / GRAINS, light: light / n };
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
  assert.ok(p.geometry.instanceCount > GRAINS * 0.8);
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
