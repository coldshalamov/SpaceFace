import * as T from 'three';
import { scaleParts } from '../cabinet/scaleParts.js';
import { at } from '../well/kit.js';
import { stock } from './stock.js';

export async function balance(hall, steel, cast, site, falloff) {
  const [kit, distant] = await Promise.all([scaleParts(steel), scaleParts(steel, true)]);
  const tiers = [];
  function mount(name, x, y, z, turn = Math.PI) {
    const part = kit.part(name);
    const body = at(hall, new T.Group(), x, y, z);
    const near = at(body, new T.Mesh(part.geometry, part.material));
    if (!name.startsWith('clerk') && name !== 'dial' && name !== 'needle') {
      const low = distant.part(name);
      const far = at(body, new T.Mesh(low.geometry, low.material));
      tiers.push({ near, far, z });
    }
    body.name = name;
    body.rotation.set(0, turn, 0, 'YXZ');
    return body;
  }
  const beam = mount('beam', -5, 12, -1035);
  mount('saddle', -5, 12, -1035);
  const hoist = ['weight', 'chain'].map(k => mount(k, -21, 12, -1035));
  const deck = ['plate', 'linkage', 'shim'].map(k => mount(k, 0, -1.45, -1035));
  const dial = name => mount(name, -10.5, 5.26, -1032.3, Math.PI - .28);
  dial('dial');
  dial('glass');
  const needle = dial('needle');
  needle.children[0].material = new T.MeshStandardMaterial({
    color: 0xe93412, emissive: 0x741200, roughness: .45, metalness: .13,
  });
  const bar = mount('bar', 0, 0, -1027);
  const ballast = mount('ballast', 0, 0, -1027);
  mount('guide', 0, 0, -1027);
  const hammer = cast.place(hall, 'press', 0, 3, -1039);
  const { box, finish } = stock(hall, steel);
  for (const s of [-1, 1]) {
    box(0, -5, 9.41, -1035 + s * 1.39, 40, .75, .56);
    box(1, -5, 9.79, -1035 + s * 1.39, 40, .12, .93);
    box(0, s * 14, 4.25, -1035, .81, 10, 3.59);
    // On the instrument side the diagonal supports the outer span.
    box(6, s < 0 ? -16.1 : 11.9, 6.93, -1035, .54, 6.4, .6, -.86);
    box(1, s * 1.28, 12.95, -1038, .28, 9.76, .4);
    for (let i = 0; i < 12; i++) {
      box(1, -23 + 3.18 * i, 8.64, -1035 + 1.39 * s, .21, 3.57, .22, i % 2 ? 1.21 : -1.21);
    }
  }
  box(0, -11.05, 5.26, -1030.3, 1.11, 1.11, 3.2, 0, -.28);
  box(0, -11.37, 7.25, -1029.3, .8, 4.4, 1.4);
  box(0, -11.37, 9.46, -1031, 1.07, .66, 7.5);
  finish();
  at(hall, new T.PointLight(0xffcf89, 92, 16), -15.5, 5.2, -1035);
  at(hall, new T.PointLight(0xffa158, 280, 18), -18, 12, -1040);
  at(hall, new T.PointLight(0xffda98, 36, 8), 5.4, -2.42, -1039.8);
  const booth = k => mount(k, 9, -.25, -1047.5, -Math.PI / 2);
  booth('booth');
  const staff = ['clerk0', 'clerk1', 'clerk2'].map(booth);
  const fan = mount('fan', 9.4, 3.45, -1044, -Math.PI / 2);
  const lamp = at(hall, new T.PointLight(0xffd491, 65, 7), 10, 2, -1047);
  const shade = at(hall, new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: falloff, color: 0x0a0805, transparent: true, opacity: .94, depthWrite: false }), 4));
  const patch = new T.Matrix4();
  shade.frustumCulled = false;
  const prints = at(hall, new T.InstancedMesh(new T.SphereGeometry(1, 12, 7),
    new T.MeshStandardMaterial({ color: 0x423725, roughness: .74 }), 9));
  for (let i = 0; i < 9; i++) {
    const a = i * Math.PI * 2 / 9;
    prints.setMatrixAt(i, new T.Matrix4().makeScale(.17, .022, .17).setPosition(1.32 * Math.sin(a), .034, 1.32 * Math.cos(a)));
  }
  let last = 0, reading = 0, speed = 0, contact = -5, loaded = false;
  return (now, eyeZ) => {
    for (const tier of tiers) {
      tier.near.visible = tier.z - eyeZ < 34;
      tier.far.visible = !tier.near.visible;
    }
    const s = site.scale, amount = s?.gross ?? 0;
    if (amount > 1 && !loaded) contact = now;
    loaded = amount > 1;
    const dt = T.MathUtils.clamp(now - last, 0, .066);
    last = now;
    // Damped movement of the instrument only. The real reading belongs to stepScale.
    const k = Math.exp(-6 * dt), a = Math.cos(15 * dt), b = Math.sin(15 * dt);
    const err = reading - amount;
    reading = amount + k * (a * err + b * (speed + 6 * err) / 15);
    speed = k * (a * speed - b * (261 * err + 6 * speed) / 15);
    const travel = T.MathUtils.clamp(reading / 1.9, 0, 1.35);
    beam.rotation.z = .055 * travel;
    for (const part of hoist) part.position.y = 12 + .88 * travel;
    for (const part of deck) part.position.y = -1.45 - .49 * travel;
    shade.count = 0;
    for (const body of [site.pilot, s?.lead, s?.wick, s?.sump]) {
      if (!body || body.gone) continue;
      const { x, z } = body.pos;
      const onPan = Math.abs(x) < 6 && Math.abs(z + 1035) < 4;
      patch.makeScale(6.8, 1, 9.7).setPosition(x + .18, onPan ? deck[0].position.y + .066 : -1.62, z + .35);
      shade.setMatrixAt(shade.count++, patch);
    }
    shade.instanceMatrix.needsUpdate = true;
    const since = now - contact;
    const shim = .21 * T.MathUtils.smoothstep(since, .7, 1.18) * (1 - T.MathUtils.smoothstep(since, 1.18, 1.46));
    const kick = Math.sin(7.9 * since) * Math.exp(-2.3 * since) * 2.52 - shim;
    needle.rotation.z = -T.MathUtils.clamp(reading + (loaded ? kick : 0), 0, 6) * Math.PI / 8;
    prints.position.y = deck[0].position.y;
    prints.visible = !!s?.ghost;
    const lift = s?.bar || 0;
    bar.position.y = 4.1 * lift - .22 * Math.sin(lift * Math.PI) ** 12;
    ballast.position.y = -bar.position.y;
    bar.visible = site.pilot.pos.z < -1024;
    const age = now - (s?.stamped ?? -10);
    hammer.position.y = 3 - 2.97 * Math.max(0, 1 - age / .48) ** 2;
    hammer.visible = site.pilot.pos.z < -1033;
    fan.rotation.z = -now * 6.7;
    const bent = s?.bent != null && now - s.bent < 1 || s?.first != null && now - s.first >= 4.8;
    const pose = bent ? 2 : Math.sin(now * 5.4) > .38 ? 1 : 0;
    staff.forEach((m, i) => { m.visible = pose === i; });
    lamp.intensity = s?.lampOut ? 0 : 65;
  };
}
