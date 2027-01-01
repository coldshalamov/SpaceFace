import * as T from 'three';
import { at } from './kit.js';
import { wellBanks } from '../../../features/tare/wellLayout.js';
import { deckY } from './deck.js';

export function lightsAndContacts(root, k) {
  const lamp = at(root, new T.PointLight(0xffbb64, 0, 32));
  const plane = new T.PlaneGeometry().rotateX(-Math.PI / 2);
  const shade = at(root, new T.InstancedMesh(plane,
    new T.MeshBasicMaterial({ color: 0x0d0806, map: k.map, transparent: true, depthWrite: false }), 128));
  const cone = new T.ConeGeometry(1, 1, 16, 1, true).translate(0, -.5, 0);
  const clock = { value: 0 };
  const shafts = at(root, new T.InstancedMesh(cone, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { clock },
    vertexShader: `varying float edge;
      varying vec3 p;
      void main(){
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.);
        mat3 frame = mat3(modelMatrix * instanceMatrix);
        vec3 n = normalize(frame * (normal / vec3(dot(frame[0],frame[0]),dot(frame[1],frame[1]),dot(frame[2],frame[2]))));
        edge = abs(dot(n,normalize(cameraPosition-world.xyz)));
        p = position;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `varying float edge;
      varying vec3 p;
      uniform float clock;
      void main(){
        float reach = clamp(1.+p.y,0.,1.);
        vec2 drift = p.xz*27. + vec2(clock*.81,clock*.36);
        float dust = .81 + .13*sin(drift.x+p.y*18.) + .06*cos(drift.y*3.-clock);
        float fade = smoothstep(0.,.79,edge)*reach*reach;
        gl_FragColor = vec4(1.,.81,.53, dust*fade*(.12+.29*pow(reach,5.)));
      }`,
  }), 10));
  const spots = Array.from({ length: 2 }, () => {
    const spot = at(root, new T.SpotLight(0xffe5b9, 0, 25, .28, .91));
    at(root, spot.target);
    return spot;
  });
  const pose = new T.Object3D(), axis = new T.Vector3(0, -1, 0), ray = new T.Vector3();
  const matrix = new T.Matrix4();
  const pendants = [];
  const steel = at(root, new T.InstancedMesh(new T.BoxGeometry(), k.iron, 96));
  const glass = at(root, new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 64));
  const tint = new T.Color();
  const batches = [shade, shafts, steel, glass];
  function gallery(site, now) {
    const h = site.well;
    if (!h?.mounts) return;
    if (!pendants.length) wellBanks((start, cells, place) => {
      const support = h.mounts.get('gallery/' + start + '/landing/0');
      if (support) pendants.push({ support, anchor: place(0, 16, -11) });
    });
    function put(batch, x, y, z, yaw, roll, width, height, depth) {
      pose.position.set(x, y, z);
      pose.rotation.set(0, yaw, roll, 'YXZ');
      pose.scale.set(width, height, depth);
      pose.updateMatrix();
      batch.setMatrixAt(batch.count++, pose.matrix);
    }
    const pilot = site.pilot.pos;
    let best = 65 ** 2;
    for (const { support: t, anchor: a } of pendants) {
      const age = t.failing == null ? Infinity : now - h.start - t.failing;
      const sway = .05 * Math.sin(now * 1.6 + a.x) +
        (age < 9 ? .91 * Math.sin(age * 3.6) * Math.exp(-age * .45) : 0);
      const dx = 10 * Math.sin(sway), y = a.y - 10 * Math.cos(sway);
      const x = a.x + dx * Math.cos(a.yaw), z = a.z - dx * Math.sin(a.yaw);
      put(steel, (a.x+x)/2, (a.y+y)/2, (a.z+z)/2, a.yaw, sway, .12, 10, .12);
      put(steel, x, y, z, a.yaw, sway, 4, .65, 1.35);
      put(glass, x, y-.42, z, a.yaw, sway, 3.45, .32, .96);
      glass.setColorAt(glass.count-1, tint.setRGB(2, 2.1, 2.1));
      const turn = now * 4 + a.yaw;
      const pulse = Math.max(0, Math.cos(turn)) ** 6;
      put(glass, x, y+.7, z, turn, 0, .94, .67, .41);
      glass.setColorAt(glass.count-1, tint.setRGB(.65 + 5 * pulse, .022, .009));
      const d = (pilot.x-x)**2 + (pilot.z-z)**2;
      if (d >= best) continue;
      best = d;
      lamp.position.set(x, y-1, z);
      lamp.distance = 49;
      lamp.color.setRGB(1, 1-pulse*.94, 1-pulse*.97);
      lamp.intensity = 1760 + 1400 * pulse;
    }
    if (glass.instanceColor) glass.instanceColor.needsUpdate = true;
    for (const e of site.bursts ?? []) {
      const age = now - e.at;
      if (!e.steam || age > .23 || (pilot.x-e.x)**2 + (pilot.z-e.z)**2 > 55**2) continue;
      lamp.position.set(e.x, (e.y ?? 0)+2, e.z);
      lamp.distance = 29;
      lamp.color.setHex(0xffffff);
      lamp.intensity = 5200 * (1-age/.23) * (.6+.4*Math.cos(age*93));
    }
  }
  for (const batch of batches) batch.frustumCulled = false;
  function shadow(p, r) {
    if (shade.count >= 128) return;
    const angle = Math.atan2(p.z + 300, p.x - 70);
    matrix.makeRotationY(-angle).scale(ray.set(r * 7, 1, r * 4.8));
    shade.setMatrixAt(shade.count++, matrix.setPosition(p.x + r * Math.cos(angle),
      deckY + .28, p.z + r * Math.sin(angle)));
  }
  function search(b, time) {
    const i = shafts.count;
    if (i >= spots.length) return;
    const a = b.rot + .29 * Math.sin(time * 1.3 + b.index);
    pose.position.set(b.pos.x + 5 * Math.cos(b.rot), 2, b.pos.z + 5 * Math.sin(b.rot));
    ray.set(46 * Math.cos(a), deckY - 2, 46 * Math.sin(a));
    ray.setLength(25);
    const end = pose.position.clone().add(ray);
    pose.scale.set(7, ray.length(), 7);
    pose.quaternion.setFromUnitVectors(axis, ray.normalize());
    pose.updateMatrix();
    shafts.setMatrixAt(shafts.count++, pose.matrix);
    spots[i].position.copy(pose.position);
    spots[i].target.position.copy(end);
    spots[i].intensity = 5700;
  }
  return {
    shadow, search, spots,
    cab(point, pilot) {
      if (point.distanceToSquared(pilot) > 34 ** 2) return;
      lamp.color.setHex(0xffbb64);
      lamp.position.copy(point);
      lamp.distance = 13;
      lamp.intensity = 68;
    },
    begin(site, now) {
      clock.value = now;
      lamp.color.setHex(0xffbb64);
      lamp.distance = 32;
      for (const batch of batches) batch.count = 0;
      for (const spot of spots) spot.intensity = 0;
      const source = site.hall ? site.pilot : site.pot;
      const sill = !site.hall && site.pilot.pos.z > -191;
      if (sill) lamp.position.set(5, 2, -165);
      else lamp.position.set(source.pos.x, 9, source.pos.z);
      lamp.intensity = site.hall ? 460 : site.out || site.pot.sunk ? 0 : sill ? 1320 + 120 * Math.sin(now * 2.35) : 630;
      if (!site.hall && !sill) gallery(site, now);
    },
    finish() {
      for (const batch of batches) {
        batch.visible = batch.count > 0;
        batch.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
