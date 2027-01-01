// The creature in ordinary flight. It IS the pointer: a small round ring that lives on your hand and leaves a few of
// itself behind when you move. What you choose, it goes and closes round. What is on your Rope, it holds. What you throw
// out of your hull is a part of it. The rest of it sleeps on your ship.
// Nothing here decides anything: targetReticle.js fills one record a frame (createPointerFrame in livingPointer.js).
import { PointLight, Vector3 } from 'three';
import { createPowers } from './powers.js';
import { AT_HAND, AT_HULL, createBell, FLIGHT_SLOTS } from './bell.js';
import { roundOnGlass } from './aboard.js';

const HAND = 0, HULL = 1, MARK = 2, LOAD = 3, REACH = 5, ASLEEP = 6, MARK_2 = 7;
const near = (v, to, k, dt) => v + (to - v) * (1 - Math.exp(-k * dt));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createEverywhere() {
  const bell = createBell(true);
  const rings = Array.from({ length: 8 }, () => ({ x: 0, y: 0, r: 1, hole: 0.85, at: 0, light: 0, draw: 0, ripple: 1, sx: 0, sy: 0, whole: 1, spin: 0.2, grow: 0, rise: 0, high: 0 }));
  const wants = new Array(FLIGHT_SLOTS).fill(0), hand = { x: 0, y: 0, nx: 0, ny: 0 }, hull = { x: 0, y: 0 };
  // Keep one lamp in the pass from warm-up. Changing the number of lamps recompiles ship materials.
  const lamp = new PointLight(0x267fff,0,80,1.65);
  bell.mesh.add(lamp);
  // Keep the real blast edge in world space. A small echo of the core
  // follows the nearest visible edge when the seated plate leaves view.
  const projected = new Vector3();
  function edgeEcho(works,camera,F) {
    const plate = works.bursts?.find(b=>b.on && b.age<.36)
      || works.charges?.find(c=>c.on && c.held && c.gone<0 && c.boom<0);
    if (!plate) return;
    const pos = projected.set(plate.x,plate.y || 0,plate.z).project(camera);
    const scale = Math.max(Math.abs(pos.x)/.92, Math.abs(pos.y)/.86);
    if (scale<=1 || pos.z>1 || pos.z< -1) return;
    pos.x /= scale; pos.y /= scale;
    pos.unproject(camera);
    const burst = plate.boom == null || plate.boom>=0;
    const k = burst ? Math.min(1,plate.age/.36) : 0;
    Object.assign(rings[4], {x:pos.x,y:-pos.z,high:pos.y,r:F.ship.wpp*(14+37*k),
      light:F.fade*(burst ? 1.85*(1-k) : .92), hole:.75, ripple:1.4, spin:1.3, arrive:.05});
    wants[4] = 5;
  }
  const powers = createPowers(rings, wants, bell.crew);
  const lens = { x: 0, z: 0, on: false }, wave = { on: false, centre: {x:0,z:0}, fieldId:'demo', age:9 };
  let recoil = 0, firing = 0;
  let fatigue = 0, beat = 0, cooling = false;
  let marked = null, seat = MARK, closing = 1, grip = 0, left = 1, hurt = 0, touch = 0, t = 0;
  const groups = px => clamp(Math.round(px / 9), 2, 9);
  return {
    mesh: bell.mesh, rings, wants,
    flinch() { if (firing<=0 && recoil<=0) recoil = .2; },
    fired() { firing = .2; recoil = 0; },
    rest() { firing = recoil = 0; bell.mesh.visible = false; lens.on = false; },
    wave(x, z, r) { wave.on = true; wave.centre.x = x; wave.centre.z = z; wave.reach = r; wave.age = 0; },
    reproject(dx, dz) { powers.shift(dx,dz); bell.shift(dx, -dz); lens.x += dx; lens.z += dz; wave.centre.x += dx; wave.centre.z += dz; },
    update(F, camera, swarm, works) {
      const dt = F.dt, c = F.core, m = F.mark, s = F.ship, q = F.load, on = c.on && !F.asleep;
      bell.mesh.visible = F.fade > 0.003 && !F.asleep && !!camera;
      if (!bell.mesh.visible) { lens.on = false; return; }
      t += F.reduced ? dt * 0.3 : dt;
      // Its tail follows your hand. The camera flying along is not your hand moving.
      if (lens.on) bell.shift(F.lens.x - lens.x, lens.z - F.lens.z, 0, 0);
      lens.x = F.lens.x; lens.z = F.lens.z; lens.on = true;
      hand.x = c.x; hand.y = -c.z; hand.nx = c.nx; hand.ny = c.ny;
      hull.x = s.x; hull.y = -s.z;

      const H = rings[HAND], px = c.wpp || 0.3;
      touch = near(touch, F.reach.on ? 1 : 0, 14, dt);
      H.x = hand.x; H.y = hand.y; H.high = c.y; H.at = F.reduced ? 0 : AT_HAND; H.spin = 0.5; H.hole = 0.8;
      H.sx = H.sy = 0; H.light = on ? F.fade * 1.25 : 0; H.draw = touch * 0.35;
      Object.assign(H, roundOnGlass(camera, hand, 15 * px, c.y));

      // Your own ship: asleep in the seams of it, until it has to work.
      const B = rings[HULL];
      B.x = hull.x; B.y = hull.y; B.high = s.y; B.at = AT_HULL; B.r = s.r * 1.75; B.hole = 0.86; B.spin = 0.09; B.ripple = 1.5;
      B.light = s.on ? F.fade * 0.75 * clamp(F.effort * 1.6, 0, 1) : 0;

      // Round what you chose. It comes from wider than the thing and closes on it. What it has lost of its hull is open.
      // Two places for it, turn about: choose another and it swims from the one to the other.
      if (m.on && m.id !== marked) {
        if (rings[seat].light > 0.05) seat = seat === MARK ? MARK_2 : MARK;
        marked = m.id; closing = F.snap ? 0 : 1; left = m.left; hurt = 0; }
      const M = rings[seat], old = rings[seat === MARK ? MARK_2 : MARK];
      old.light = near(old.light, 0, 9, dt);
      if (!m.on) marked = null;
      closing = near(closing, 0, 13, dt);
      if (m.left < left - 0.001) hurt = 1;
      hurt = near(hurt, 0, 7, dt);
      left = near(left, m.left, 9, dt);
      if (m.on) {
        const foe = m.klass === 'hostile', span = Math.max(m.radius, 15 * m.wpp);
        M.x = m.x; M.y = -m.z; M.high = m.y; M.r = span * (1 + 0.9 * closing) * (m.ready ? 0.92 : 1) * (1 + 0.12 * hurt);
        M.hole = foe ? 0.88 : 0.93; M.ripple = (foe ? 1.1 : 0.35) + 2.5 * hurt; M.spin = foe ? 0.45 : 0.12; M.draw = m.ready ? 0.25 : 0;
        M.whole = left >= 0.999 ? 1 : Math.max(0.04, left);
      }
      M.light = near(M.light, m.on && !m.scout ? F.fade * ((m.out ? 0.55 : 1) + 0.5 * hurt) : 0, 16, dt);
      const markPx = M.r / Math.max(0.01, m.wpp);

      // Round what is on the line: tighter and brighter the harder it pulls.
      const L = rings[LOAD], g = F.grip;
      grip = near(grip, q.on && g.on ? 1 : 0, q.on ? 12 : 6, dt);
      if (q.on) { L.x = q.x; L.y = -q.z; L.high = q.y; }
      L.r = (q.r || 6) * (1.25 - 0.13 * g.load) + 8 * (1 - grip); L.hole = 0.87; L.spin = -0.35; L.ripple = 0.6 + 1.8 * g.load;
      L.light = F.fade * grip * (0.8 + 0.6 * g.load);

      // What F would take: a few go and lie against it.
      const R = rings[REACH], ask = F.reach.on && F.reach.id !== m.id && !g.on;
      if (F.reach.on) { R.x = F.reach.x; R.y = -F.reach.z; R.high = F.reach.y; }
      R.r = 6 * px; R.hole = 0.5; R.spin = 0.8; R.light = near(R.light, ask ? F.fade * 0.8 : 0, 14, dt);

      wants[HAND] = 10;
      wants[HULL] = s.on ? 12 : 0;
      wants[MARK] = wants[MARK_2] = 0;
      wants[seat] = m.on && !m.scout ? 3 * groups(markPx) : 0;
      wants[LOAD] = grip > 0.3 && q.on ? 3 * groups(L.r / px) : 0;
      wants[REACH] = ask ? 3 : 0;
      if (F.lean && (!ask || F.lean.inside)) {
        const dx = F.lean.x - c.x, dz = F.lean.z - c.z;
        const k = F.lean.inside ? 1 : Math.min(1, 26 * px / Math.max(0.01, Math.hypot(dx, dz)));
        R.x = c.x + dx * k; R.y = -c.z - dz * k; R.high = c.y;
        R.light = F.fade; wants[REACH] = F.lean.inside ? 12 : 5;
      }
      if (!swarm && wave.on) { wave.age += dt; swarm = { volleys:[wave] }; }
      wants[4] = 0;
      rings[4].light = 0;
      if (works) edgeEcho(works,camera,F);
      wants[ASLEEP] = 0;
      const Z = rings[ASLEEP];
      Z.x = hull.x; Z.y = hull.y; Z.high = s.y; Z.r = s.r; Z.light = 0;
      const { press, spare } = powers.update(F, swarm, works);
      let source = B, strength = 0;
      for (let i=8;i<rings.length;i++) if (wants[i]) {
        const q = rings[i], power = q.lamp ?? q.light*Math.min(1,wants[i]/6);
        if (power>strength) { source = q; strength = power; }
      }
      lamp.position.set(source.x,source.high + (source.flash ? 31 : 14),-source.y);
      lamp.distance = source.flash ? 285 : Math.min(225,55+source.r*1.4);
      lamp.intensity = F.calm ? 0 : 740*strength*F.fade;
      const working = strength>0;
      if (working) {
        wants[HAND] -= 4;
        wants[HULL] = Math.max(0, wants[HULL] - 7);
      }
      wants[ASLEEP] = spare + (working ? 4 + (s.on ? 7 : 0) : 0);
      B.draw = press*1.42;
      B.r *= 1-.36*press;
      B.light = s.on ? F.fade * (.42 + press*1.6 + .22*F.effort) * (working ? .64 : 1) : 0;
      if (rings.some((q,i)=>q.fromHand && wants[i])) {
        wants[HAND] -= 3;
        wants[ASLEEP] += 3;
        H.light *= .63;
        H.r *= .84;
      } else H.light *= working ? .78 : 1;
      const delay = Math.max(1-F.charge, ...F.arms.left);
      const spent = delay > .001;
      if (cooling && !spent && !F.reduced) beat = 1;
      else beat = near(beat, 0, 16, dt);
      cooling = spent;
      const weakness = Math.max(1-(F.health ?? 1), clamp(1-(F.energy ?? 1)*3,0,1));
      fatigue = near(fatigue, Math.max(weakness, Math.min(1,delay*2)), 17, dt);
      const uneven = F.reduced ? 0 : fatigue*(.06*Math.sin(7*t)+.045*Math.sin(17*t));
      H.whole = B.whole = clamp(1-.34*fatigue+uneven+beat, .45, 1);
      H.r *= 1 + uneven + beat*.14;
      firing = Math.max(0,firing-dt);
      if (F.firing || F.reduced) recoil = 0;
      if (recoil>0) {
        const phase = 1-recoil/.2;
        const kick = Math.cos(phase*Math.PI*2)*(1-phase)**2;
        H.r *= 1-.39*kick;
        H.whole *= 1-.36*(1-phase);
        H.light *= 1+.36*kick;
        recoil = Math.max(0,recoil-dt);
      }
      B.draw += uneven;
      H.light *= 1 + beat*.32 + uneven;
      B.light *= 1 + beat*.55 + uneven;

      bell.update({ t, dt, hand, hull, rings, wants, ppm: 1 / Math.max(0.01, s.wpp), size: 1.05, heart: on ? F.fade : 0, swim: F.snap ? 0.01 : 0.28 }, F.width, F.height);
    },
    dispose() { bell.mesh.removeFromParent(); bell.dispose(); },
  };
}
