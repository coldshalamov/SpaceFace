// Vesta's two-year cutter, patched for thirty-one years. Local +X is the bit.
// Pass a dedicated place_mining_drone scene. No changes to the parts library.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { freeWear, wearDown } from './wear.js';

function docket(number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#251e19';
  g.fillRect(0,0,512,256);
  g.fillStyle = '#c4501b';
  g.fillRect(5,5,502,246);
  g.fillStyle = '#efdebc';
  g.font = '900 190px monospace';
  g.textAlign = 'center';
  g.fillText(number,256,167);
  g.fillStyle = '#201c1a';
  g.font = 'bold 31px monospace';
  g.fillText('TARE 1.9    DAYS 0',256,222);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = i % 3 ? '#271c1545' : '#fff4d043';
    g.fillRect(i*137.3%512,i*i*83.23%256,1+i%12,1+i%4);
  }
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function fitDrawer(model, number = '612') {
  const root = new T.Group();
  const anchor = new T.Group();
  anchor.position.set(-2.035,-.6,0);
  root.add(anchor);
  anchor.add(model);
  const paint = [];
  model.traverse(m => {
    if (!m.isMesh) return;
    m.visible = m.name.startsWith('LOD0_');
    if (!m.visible) return;
    if (m.name.endsWith('_Hull')) paint.push(m.material);
    if (m.material.map) wearDown(m.material);
    if (m.material.emissiveIntensity) m.material.emissiveIntensity = .7;
    // Crushed edge on the back port pod. Fold the lip in as well.
    const pos = m.geometry.attributes.position;
    if (!m.name.includes('MOTION')) {
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i)-.06,pos.getY(i)-.71,pos.getZ(i)+1.13);
        if (r < .24) pos.setZ(i,pos.getZ(i)+.11*(1-r/.24));
      }
    }
  });
  const iron = 0x343237, bright = 0xb8c0bd, yellow = 0xffb819;
  const pieces = [];
  function weld(geometry, color, x, y, z) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.translate(x,y,z);
    const rgb = new T.Color(color);
    const count = g.attributes.position.count;
    const colors = new T.BufferAttribute(new Float32Array(3*count),3);
    for (let i=0; i<count; i++) colors.setXYZ(i,rgb.r,rgb.g,rgb.b);
    g.setAttribute('color', colors);
    pieces.push(g);
  }
  function box(x,y,z,l,h,w,color) {
    weld(new T.BoxGeometry(l,h,w),color,x,y,z);
  }
  function wire(color,r,...points) {
    const curve = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
    weld(new T.TubeGeometry(curve,points.length*3,r,6),color,0,0,0);
  }
  // Tow eye, belly reel, runners and mismatched shut-off valves.
  weld(new T.TorusGeometry(.28,.065,8,28).rotateX(Math.PI/2),bright,-.72,.46,0);
  box(-.38,.46,0,.45,.14,.21,iron);
  weld(new T.CylinderGeometry(.4,.4,.34,24),iron,1.2,.01,0);
  for (const side of [-1,1]) {
    wire(bright,.045,[-.22,.2,.52*side],[.12,-.17,.52*side],[2.26,-.17,.52*side],[2.62,.25,.52*side]);
    box(1.28,.47,side, .17,.15,1.28,iron);
    box(1.28,.47,1.66*side,.2,.18,.08,bright);
    box(1.28,.54,1.5*side,.11,.05,.07,yellow);
  }
  wire(iron,.035,[.6,.88,-.62],[.54,1.15,-.95],[.44,1.18,-1.39]);
  weld(new T.CylinderGeometry(.14,.14,.05,20).rotateZ(.7),bright,.44,1.18,-1.4);
  box(-.31,.61,0,.09,.35,1.13,0xc4501b);
  box(-.36,.61,0,.02,.14,.9,0x080e16);
  for (let k=0; k<9; k++) {
    box(.18,1.22,(k-4)*.1,.31,.04,.077,iron);
    box(.19,1.247,(k-4)*.1,.22,.016,.043,0x090c10);
  }
  // Extend the spike, leave one six-sided bolt high on the drum.
  weld(new T.ConeGeometry(.15,.74,8).rotateZ(-Math.PI/2),bright,4.765,.45,0);
  weld(new T.CylinderGeometry(.087,.087,.21,6).rotateZ(Math.PI/2),iron,4.24,1.03,0);
  box(2.67,1.28,0,.29,.42,.21,iron);
  for (let i=0; i<3; i++) {
    weld(new T.TorusGeometry(.19,.023,6,28).rotateX(Math.PI/2+i*.05),yellow,2.67,1.25+i*.06,0);
  }
  wire(yellow,.022,[2.65,1.33,-.18],[2.45,1.35,-.32],[2.34,1.04,-.48],[2.52,.83,-.65]);
  const metal = new T.MeshStandardMaterial({vertexColors:true,metalness:.42,roughness:.47});
  anchor.add(new T.Mesh(mergeGeometries(pieces),metal));
  const plate = new T.Mesh(new T.PlaneGeometry(1.03,.52),new T.MeshStandardMaterial({map:docket(number)}));
  plate.rotation.order = 'YXZ';
  plate.rotation.y = -Math.PI/2;
  plate.rotation.x = -Math.PI/2;
  plate.position.set(1.79,1.16,0);
  anchor.add(plate);
  const lamp = new T.Group();
  lamp.position.set(2.67,1.461,0);
  anchor.add(lamp);
  const bezel = new T.Mesh(new T.CylinderGeometry(.294,.266,.19,24),
    new T.MeshStandardMaterial({color:iron,metalness:.6}));
  const glass = new T.Mesh(new T.CircleGeometry(.237,48,4.27,6.12),
    new T.MeshBasicMaterial({color:0xa9e4ff,toneMapped:false}));
  glass.rotation.x = -Math.PI/2;
  glass.position.y = .097;
  lamp.add(bezel,glass);
  // Cold glass is a real lamp. The splinters never borrow its additive halo.
  const bulb = document.createElement('canvas');
  bulb.width = bulb.height = 64;
  const lens = bulb.getContext('2d');
  const falloff = lens.createRadialGradient(32,32,0,32,32,32);
  falloff.addColorStop(0,'#edfcff');
  falloff.addColorStop(.14,'#a9e4ffea');
  falloff.addColorStop(.36,'#6bbaff52');
  falloff.addColorStop(1,'#318aff00');
  lens.fillStyle = falloff;
  lens.fillRect(0,0,64,64);
  const map = new T.CanvasTexture(bulb);
  map.colorSpace = T.SRGBColorSpace;
  const pool = new T.Sprite(new T.SpriteMaterial({map, blending:T.AdditiveBlending,
    depthWrite:false, toneMapped:false}));
  pool.position.y = .105;
  lamp.add(pool);
  const drum = model.getObjectByName('MOTION_DRONE_DRUM');
  const orange = new T.Color(0xc4501b), spent = new T.Color(0x6e7073);
  return {
    root, lamp, drum,
    update(time, pressure, tilt = 0, drilling = false, pxPerM = 14) {
      pool.scale.setScalar(Math.max(1.2, 20 / pxPerM));
      lamp.rotation.z = Math.min(1,Math.max(-1,tilt)) * Math.PI/6;
      if (drum) drum.rotation.x = drilling ? time * 7 : 0;
      for (const m of paint) m.color.copy(orange).lerp(spent,pressure*.88);
    },
    dispose() {
      const owned = new Set();
      root.traverse(m => {
        if (m === pool) {
          owned.add(pool.material);
          owned.add(map);
        }
        if (!m.isMesh) return;
        owned.add(m.geometry);
        owned.add(m.material);
        for (const value of Object.values(m.material)) if (value?.isTexture) owned.add(value);
      });
      for (const item of owned) item.dispose();
      root.removeFromParent();
      freeWear();
    },
  };
}
