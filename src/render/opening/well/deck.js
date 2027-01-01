// Stand-in casting for the opening camera and lighting pass.
import * as T from 'three';
import { buildFoundryStencilGeometry, STENCIL_CELL } from '../../arenaSets/foundryStencils.js';
import { createFoundryHeatGeometry, heatFan, heatLane } from '../../arenaSets/foundryHeatGeometry.js';
import { CRANE_FIXED_ROWS, CRANE_TROLLEY_ROWS, useLampTint } from '../../arenaSets/foundrySet.js';
import { STEEL } from '../../arenaSets/foundrySteelSheet.js';
import { hearth } from '../../../features/tare/well.js';
import { at, mesh } from './kit.js';
import { works } from './works.js';

const iron = 0x989389, soot = 0x47423e, brass = 0xd48c35;
export const deckY = -31;

function rockBed(root, k, room) {
  const shape = new T.Shape(room.outline.map(([x, y]) => new T.Vector2(x, y)));
  const bed = new T.ShapeGeometry(shape);
  const uv = bed.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 71, uv.getY(i) / 71);
  mesh(root, bed, k.rock, 0, room.floor, 0).rotation.x = -Math.PI / 2;
}

function markings(root, k) {
  const rows = [];
  function print(cell, x, z, size, height, hex, angle = 0) {
    rows.push({ cell, x, y: deckY + .14, z, size, height, hex, ux: Math.sin(angle), uz: -Math.cos(angle) });
  }
  for (let j = 0; j < 11; j++) {
    if (j % 4 !== 1) print(STENCIL_CELL.band, -117 + 15 * j, -320, 14, 6, 0x865221);
    for (const side of [-1, 1]) {
      const x = -103 + j * 11;
      print(STENCIL_CELL.solid, x, -345 + side * 5 + j * .42, 2.3, 11.5, 0x160e0b, 1.61);
      print(STENCIL_CELL.solid, x, -345 + side * 7 + j * .42, .52, 6 + j % 5, 0x968672, 1.61);
    }
  }
  for (let j=0; j<7; j++) {
    const x = -102 + j*19;
    const lost = [.08,.19,.54,.41,.07,.3,.63][j];
    for (const [offset, digit] of [[-2.1, 4],[2.1, j+1]]) {
      print(digit, x+offset, -280-lost*4, 5, 8*(1-lost), 0xffdba0);
      rows[rows.length-1].crop = [0, lost, 1, 1-lost];
    }
    // Half-worn chalk corners and the scuffs inside the toe line.
    print(STENCIL_CELL.solid, x-3, -267, .32, 4, 0xffeacc);
    print(STENCIL_CELL.solid, x-1, -265, .4, 4.25, 0xffeacc, Math.PI/2);
    for (const side of [-1,1]) print(STENCIL_CELL.solid, x+side*.69, -267, .79, 2.36, 0x170e0b, side*.18);
  }
  mesh(root, buildFoundryStencilGeometry(rows), new T.MeshStandardMaterial({
    map: k.stencil, vertexColors: true, transparent: true, opacity: .32, depthWrite: false, roughness: .86,
  }));
}

function bridge(root, k) {
  const bridge = works(root, k);
  const trolley = at(root, new T.Group(), -78, -38, -300);
  const truck = works(trolley, k);
  bridge.origin(-78, -38, -300);
  for (const [batch, rows] of [[bridge, CRANE_FIXED_ROWS], [truck, CRANE_TROLLEY_ROWS]]) {
    let index = 0;
    for (const [x, y, z, w, h, d, color, yaw, top] of rows) {
      batch.fitting('crane/' + (batch === truck ? 'truck/' : 'bridge/') + index++);
      batch.beam(new T.Color(color).multiplyScalar(2), x * .32, y * .32, z * .32, w * .32, h * .32, d * .32, yaw, top);
    }
    batch.finish();
  }
  return time => { trolley.position.z = -300 + 23 * Math.sin(time * .27); };
}

function melt(parent, k, rows, tint) {
  const fire = createFoundryHeatGeometry(rows, 'Tare cast bed');
  const color = new T.Color(tint);
  rows.forEach((_, i) => fire.setRow(i, color));
  const material = new T.MeshBasicMaterial();
  const clock = new T.Vector2(0, 1);
  useLampTint(material, { value: new T.Color(0xffffff) }, {
    foundrySinter: { value: k.sinter }, foundryHeatClock: { value: clock },
  });
  const bed = mesh(parent, fire.geometry, material);
  return { bed, clock };
}

// The ladle travels with the simulation. Its original cap sits just below
// the liquid, with three staggered courses of firebrick above it.
function ladle(root, k) {
  const bowl = at(root, new T.Group());
  const lining = works(bowl, k);
  for (let tier=0; tier<3; tier++) for (let j=0; j<24; j++) {
    if (tier === 2 && [2,3,11,19].includes(j)) continue;
    const a = (j + .5*(tier%2))*Math.PI/12;
    lining.origin(7.87*Math.sin(a), 5.84 + tier*1.68, 7.87*Math.cos(a), a);
    lining.beam([0xbd7848,0x90432a,0x643c30][tier], 0, 0, 0, 1.99, 1.58, 1.85);
    if (tier === 2 && j%3) {
      const h = 1.5 + 1.24*Math.sin(j*5);
      lining.rubble(.32, .53, 1, 1.37, j);
      lining.pipe(soot, .32, .34-h/2, 1.04, h, .48, Math.PI/2);
      lining.pipe(soot, .32, .28-h, 1.04, .71, .25, Math.PI/2);
    }
  }
  lining.finish();
  const time = { value: 0 };
  const surface = mesh(bowl, new T.CircleGeometry(7.65, 36), new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `varying vec2 p;
      void main(){
        p = uv*2.-1.;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec2 p;
      uniform float time;
      void main(){
        vec2 q = p + .04*sin(p.yx*21.+time*2.) + .014*sin(p*39.-time*4.);
        float r = length(q);
        float streak = sin(19.*r + 3.*sin(q.x*7.+time) - time*1.6);
        float heat = 1.-smoothstep(.12,.94,r+.067*streak);
        vec3 iron = mix(vec3(.32,.019,.004),vec3(3.1,.92,.13),heat);
        gl_FragColor = vec4(iron*(.88+.12*streak),1.);
      }`,
  }), 0, 5.08, 0);
  surface.rotation.x = -Math.PI/2;
  const spill = mesh(root, new T.PlaneGeometry(52, 36),
    new T.MeshBasicMaterial({ map:k.map ?? null, color:0xff5715, transparent:true, depthWrite:false, blending:T.AdditiveBlending }));
  spill.rotation.x = -Math.PI/2;
  return (site, now) => {
    const pot = site.pot;
    bowl.visible = spill.visible = !!pot && !pot.sunk;
    if (!bowl.visible) return;
    bowl.position.copy(pot.pos);
    bowl.rotation.y = -pot.rot;
    time.value = now;
    spill.position.set(pot.pos.x, deckY+.23, pot.pos.z);
    spill.rotation.z = bowl.rotation.y;
    spill.material.opacity = site.out ? 0 : .53+.11*Math.sin(now*9)+.07*Math.sin(now*23);
  };
}

function furnace(root, k, w) {
  const pour = ladle(root, k);
  const shard = new T.DodecahedronGeometry(1,1);
  const points = shard.attributes.position;
  for (let i=0;i<points.count;i++) {
    const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
    const r=.91+.11*Math.sin(13*x+17*z+3*y);
    points.setXYZ(i,x*r,y*r,z*r);
  }
  shard.computeVertexNormals();
  const crust = new T.MeshStandardMaterial({color:0x191512, map:k.rock.map, roughness:.97});
  const plug = at(root, new T.InstancedMesh(shard, crust, 167));
  const fissures = mesh(root,new T.CircleGeometry(27,40),new T.MeshBasicMaterial({color:0xed4006}));
  fissures.rotation.x=-Math.PI/2;
  const chunk = new T.Object3D();
  for (let i=0; i<plug.count; i++) {
    const r = 27*Math.sqrt(i/plug.count), a = i*2.4;
    const size = 1.35+2.9*Math.abs(Math.cos(i*1.43));
    chunk.position.set(r*Math.cos(a), 1.1+.61*Math.sin(i), r*Math.sin(a));
    chunk.scale.set(size, .75+size*.29, size*.78);
    chunk.rotation.set(.19*Math.sin(i), a, i*.013% .31);
    chunk.updateMatrix();
    plug.setMatrixAt(i,chunk.matrix);
  }
  plug.visible = false;
  const { x, z, radius } = hearth;
  const slices = Array.from({ length: 16 }, (_, i) => ({
    ...heatFan(i * Math.PI / 8, Math.PI / 8, 0, radius, 0), melt: true,
  }));
  const { bed, clock } = melt(root, k, slices, 0xd6561a);
  bed.position.set(x, -14, z);
  const lamp = at(root, new T.PointLight(0xff6a1c, 0, 208), x, -5, z);
  // The draft leans across the cutter. One shadow frustum covers the
  // west face of the shaft rather than a cube map around the molten bed.
  const thrower = at(root, new T.SpotLight(0xff8b3d, 0, 285, .59, .74), x - 12, 4, z);
  at(root, thrower.target, -62, -3, -360);
  thrower.castShadow = true;
  thrower.shadow.mapSize.set(512, 512);
  thrower.shadow.camera.near = 14;
  thrower.shadow.normalBias = .28;
  for (let j = 0; j < 24; j++) {
    const a = j * Math.PI / 12;
    w.fitting('hearth/shoe/' + j);
    w.origin(x + 33 * Math.sin(a), -12, z + 33 * Math.cos(a), a);
    w.beam(j % 3 ? iron : brass, 0, -9, 0, 8.45, 22, 7, 0, STEEL.cheek);
    w.beam(soot, 0, 2, 1, 7.7, 1.3, 4);
    w.beam(0xc48849, 0, 1, -3.3, 7.95, 2.6, 1.1);
    if (!(j % 3)) w.pipe(iron, 0, -6, 7, 18, 3, 1.2);
  }
  w.origin(0, 0, 0);
  for (let i = -5; i <= 5; i++) {
    w.fitting('hearth/grate/' + (i + 5));
    const length = Math.sqrt(900 - i * i * 25);
    w.beam(i % 2 ? soot : iron, x + 5 * i, -10, z, 1.4, 3, 2 * length + 2);
  }
  for (const dz of [-13, 13]) {
    w.fitting('hearth/support/' + dz);
    w.beam(soot, x, -12, z + dz, 55, 2, 2.8);
  }
  w.fitting();
  return (site, t) => {
    pour(site, t);
    const age = site.out ? t - site.out : 0;
    const gain = Math.max(0, 1 - age);
    const boil = site.method === 'boil';
    clock.x = t;
    bed.visible = gain > 0;
    plug.visible = site.method === 'bury';
    fissures.visible = plug.visible && age < 5;
    fissures.position.set(x,-10.16,z);
    fissures.material.color.setRGB(Math.max(0,1-age/5),.065*gain,.001);
    if (plug.visible) plug.position.set(x, -10 + Math.max(0, 1-age*2)**2*19, z);
    const drain = site.method === 'drain';
    bed.rotation.y = drain ? age*5 : 0;
    bed.position.y = -14 - age * (drain ? 32 : 14);
    bed.scale.set(site.method === 'bury' ? gain : 1, 1, site.method === 'drain' ? gain : 1);
    if (site.breaker) thrower.target.position.copy(site.breaker.pos);
    lamp.color.setHex(boil ? 0xffddb1 : 0xff661c);
    lamp.intensity = gain * (boil ? 74500 : 37900) * (1 + .065 * Math.sin(t * 7) + .04 * Math.sin(t * 17.7));
    const pull = site.recall ? T.MathUtils.smoothstep(t-site.recall.at,0,.86) : 0;
    bed.material.color.setScalar(1+pull*2);
    lamp.intensity *= 1+pull*1.65;
    if (site.well?.openGrate) lamp.intensity *= 2;
    thrower.intensity = lamp.intensity * 1.46;
  };
}

function quarry(root, k) {
  const bed = new T.PlaneGeometry(380, 320, 76, 64).rotateX(-Math.PI / 2);
  const { position: p, uv } = bed.attributes;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const fault = 1.7 * Math.sin(x * .08 + z * .11) + Math.sin(x * .28 - z * .17);
    const cut = Math.sin(z * .5 + .08 * x) + Math.cos(i * 35.4) * .9;
    const rim = Math.min(1, (x / 183) ** 2 + (z / 150) ** 2);
    p.setY(i, deckY - 7 + fault + cut + rim ** 4 * 4);
    uv.setXY(i, x / 46, z / 46);
  }
  const indices = [];
  for (let i = 0; i < bed.index.count; i += 3) {
    const a = bed.index.getX(i), b = bed.index.getX(i + 1), c = bed.index.getX(i + 2);
    const x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3;
    const z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
    if ((x / 188) ** 2 + (z / 157) ** 2 < 1) indices.push(a, b, c);
  }
  bed.setIndex(indices);
  bed.computeVertexNormals();
  mesh(root, bed, k.rock, 0, 0, -325).receiveShadow = true;
}

function ladleRun(root, w) {
  // Wheels polish the inner flange. Both tracks end on the casting apron.
  for (const z of [-274,-270]) {
    w.beam(soot, -39, deckY-.14, z, 152, .54, 1.7, 0, STEEL.rail);
    w.beam(iron, -39, deckY+.16, z+.34, 152, .17, .44, 0, STEEL.rail);
    for (let j=0; j<12; j++) w.beam(soot, -110+j*13, deckY+.14, z-.53, 1.7, .16, .65);
  }
  // Gauntlet left beside the last standing mark.
  w.origin(9,deckY+.24,-267,.58);
  w.beam(0x643d23, 0, 0, .69, 1.32,.39,1);
  w.beam(0xba824a, 0, 0, 0, 1.13,.47,1);
  w.beam(0xab7646, -.69, 0, -.21, .34,.35,.86,.6);
  for (let i=0; i<4; i++) w.beam(0x90623a, i*.29-.43, 0,-.76, .24,.32,.87-.12*Math.abs(i-1),.09*(1-i));
  w.origin(0,0,0);
}

function castingFloor(root, k, w) {
  quarry(root, k);
  for (let i = -6; i < 6; i++) {
    k.lamps.push({ layer: 1, x: i * 26, z: -300, radius: 32, strength: .84 });
  }
  for (const x of [-93, -63]) k.feet.push({ x, z: -300, halfX: 1.6, halfZ: 74, height: 4 });
  for (const x of [-136, -108, 102, 130]) {
    for (let j = 0; j < 19; j++) {
      w.rubble(x + Math.sin(j * 1.8) * 9, deckY - 4 + 2 * Math.cos(j), -265 - j * 6, 3 + (j * 7 % 8), j);
    }
  }
  // Broken runs expose the mine floor 53 metres below the walkways.
  for (let i = -6; i <= 6; i++) for (let j = -4; j <= 5; j++) {
    const x = 26 * i, z = -300 + j * 26;
    if (!j || (x / 165) ** 2 + ((z + 325) / 136) ** 2 > 1) continue;
    if (Math.hypot(x - 70, z + 300) < 31) continue;
    const apron = (j === -1 || j === 1) && i > -5 && i < 4;
    const crane = i === -3 && j <= 3;
    const breakLine = (j === -2 || j === -3) && i > -5 && i < 2;
    if (!apron && !crane && !breakLine) continue;
    w.slab(k.hatch, (i + j) % 4 ? 0xb5aa9a : 0x918675, x, deckY - 2, z, 25.45, 4, 25.45, (i - j) * Math.PI / 2);
    w.beam(soot, x, deckY - 5, z - 12, 27, 6, 4);
    if (!(i % 3)) w.pipe(iron, x, deckY - 8, z, 28, 2.2, 0, 1.57);
  }
  const lanes = [];
  for (let i = -6; i <= 5; i++) {
    if (i >= 2 && i <= 4) continue;
    const x = 26 * i;
    w.fitting('trench/' + i);
    for (const sign of [-1, 1]) w.beam(iron, x, -33, -300 + sign * 11, 26, 6, 3);
    for (let j = 0; j < 8; j++) {
      const u = x - 11.375 + j * 3.25;
      w.beam(iron, u, -32, -300, 1.12, 2, 20);
      lanes.push(heatLane(u, -36, 3.3, 20, (j + i + 11) % 11));
    }
  }
  w.fitting();
  const trench = melt(root, k, lanes, 0xa43b10);
  trench.bed.position.z = -300;
  for (const z of [-367, -356]) {
    w.beam(soot, 0, -31, z, 300, 2, 5);
    w.pipe(iron, 0, -30, z, 300, 1.8);
    for (let x = -140; x <= 140; x += 10) w.beam(iron, x, -30, z, 1.1, 1.7, 5.4);
  }
  ladleRun(root, w);
  markings(root, k);
  const move = bridge(root, k);
  const burn = furnace(root, k, w);
  return (site, now) => {
    trench.clock.x = now;
    trench.bed.material.color.setScalar(site.out ? Math.max(.035, 1 - (now - site.out)) : site.well?.openGrate ? 2 : 1);
    move(now);
    burn(site, now);
  };
}

export function deck(root, k, room, w) {
  rockBed(root, k, room);
  if (room.id === 'well') return castingFloor(root, k, w);
  if (room.id === 'cabinet' || room.id === 'scale') return;
  const [[, start], , [, end]] = room.outline;
  const far = room.id === 'haulway' ? 1005 : end;
  const count = Math.ceil((far - start) / 22);
  const d = (far - start) / count;
  for (let i = 0; i < count; i++) {
    const y = start + (i + .5) * d;
    const bend = room.id === 'haulway' ? 30 * Math.max(0, 1 - Math.abs(y - 745) / 85) : 0;
    if (room.id !== 'nine' && room.id !== 'collar') {
      w.slab(k.hatch, 0xb5a48e, bend, deckY - 2, -y, 21, 4, d - .6);
    }
    for (let j = 0; j < 7; j++) {
      const side = j % 2 ? -1 : 1;
      w.rubble(bend + side * (17 + j * 1.8), deckY - 9, -y + j * 2, 6 + j, i * 7 + j);
    }
    for (const side of [-1, 1]) {
      w.beam(iron, bend + side * 11, deckY, -y, 2, 2, d);
      w.pipe(brass, bend + side * 13, deckY - 5, -y, d, 2, 0, 1.57);
    }
  }
}
