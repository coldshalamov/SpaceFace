import * as T from 'three';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';
import { centre, excavate, alcove, verge } from './bore.js';
import { railAt, WELL } from '../../../features/tare/ridein.js';
import { workLight } from './haulLight.js';
import { shoulder, slips } from './verge.js';
import { furnish, gallery } from './niches.js';
import { freight } from './train.js';

function services(box, side, z, pitch) {
  // Sag between the same clips as the air main, with a long loop at every splice.
  const start = centre(z), end = centre(z + 10);
  const yaw = Math.atan2(end - start, 10);
  const x = (start + end) / 2 + side * 20.44;
  box(0, x, 7.7, z + 5, .81, .84, 10.05 / Math.cos(yaw), 0, yaw);
  for (let i = 0; i < 3; i++) {
    const a = i * 3.33;
    box(i === 2 && pitch % 7 === 2 ? 7 : 1, centre(z + a) + side * 20.44, 7.7, z + a,
      .99, 1.04, .29, 0, yaw);
  }
  for (let cable = 0; cable < 3; cable++) {
    const depth = pitch % 7 === 2 && cable === 2 ? 3.6 : .9 + cable * .41;
    const height = t => 7.02 - depth * Math.sin(Math.PI * t / 8);
    for (let j = 0; j < 8; j++) {
      const y = height(j), dy = height(j + 1) - y;
      const len = 1.25 / Math.cos(yaw);
      const zz = z + 1.25 * (j + .5);
      box(cable === 1 ? 6 : 3, centre(zz) + side * (20.36 - cable * .29), y + dy / 2, zz,
        .143, .143, .07 + Math.hypot(len, dy), 0, yaw, -Math.atan2(dy, len));
    }
  }
}

function runoff(road) {
  const g = new T.PlaneGeometry(3.71, 520, 2, 104).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) - 745;
    p.setXYZ(i, p.getX(i) + centre(z) + 16.4 + .43 * Math.sin(i), -3.36, z);
  }
  const time = { value: 0 };
  const mat = new T.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      varying vec3 stream;
      void main(){
        stream = position;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 stream;
      void main(){
        vec3 v = normalize(cameraPosition-stream);
        float ripples = sin(stream.z*1.4+time*.81)+sin(stream.x*2.-stream.z*.62+time);
        vec3 ray = reflect(-v, normalize(vec3(.012*ripples,1.,.005*ripples)));
        vec3 ceiling = stream + ray*min(60.,10./max(.02,ray.y));
        float light = .42*(1.-smoothstep(.1,2.6,abs(mod(ceiling.z+15.,20.)-10.)));
        vec3 c = vec3(.028,.036,.037)+vec3(.71,.37,.105)*light + .028*ripples;
        gl_FragColor = vec4(c*exp(-.018*length(cameraPosition-stream)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  road.add(new T.Mesh(g, mat));
  return time;
}

// Ribs and track are ordered along the road. Skip those behind the eye and beyond
// the second bend without paying another draw for every ten metres of hardware.
function lengths(mesh, poses, distant = false) {
  const stock = mesh.instanceMatrix.array.slice();
  mesh.frustumCulled = false;
  let first = -1, end = -1;
  return (z, back) => {
    let a = 0, b = poses.length;
    while (a < b && poses[a][2] < z - (back ? 50 : 11)) a++;
    while (b > a && poses[b - 1][2] > z + (back ? 11 : 50)) b--;
    if (distant) {
      if (back) { b = a; a = 0; }
      else { a = b; b = poses.length; }
    }
    if (a === first && b === end) return;
    first = a;
    end = b;
    mesh.count = b - a;
    mesh.instanceMatrix.array.set(stock.subarray(16 * a, 16 * b));
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// Nine beams replace a riveted rib beyond fifty metres.
function outline(road, stone, poses, track) {
  const holder = new T.Group();
  const { box, finish } = stock(holder, stone);
  if (track) {
    for (const x of [-3, 0, 3]) box(1, x, -.16, 0, .39, .51, 10);
    for (let i = -4; i <= 4; i += 2) box(0, 0, -.7, i, 9, .54, .53);
  } else {
    box(0, 0, 15.2, 0, 18.45, .86, .69);
    for (const side of [-1, 1]) {
      const points = [[22.94,-3.5],[22.94,6],[20.5,10.4],[15,14.25],[9,15.2]];
      for (let i = 1; i < points.length; i++) {
        const [x,y] = points[i-1], [a,b] = points[i];
        box(0, side*(a+x)/2, (b+y)/2, 0, .86, Math.hypot(a-x,b-y), .69, side*Math.atan2(x-a,b-y));
      }
    }
  }
  finish();
  const mesh = at(road, new T.InstancedMesh(holder.children[0].geometry, stone, poses.length));
  const pose = new T.Object3D();
  poses.forEach(([x,y,z,yaw,scale = 1], i) => {
    pose.position.set(x,y,z);
    pose.rotation.y = yaw;
    pose.scale.z = scale;
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  });
  return lengths(mesh, poses, true);
}

export function tunnel(root, steel, cast, site, rock) {
  const road = at(root, new T.Group());
  const lamp = workLight(road), paper = slips(road);
  const stone = excavate(road, steel, rock, lamp);
  const { box, finish } = stock(road, stone);
  shoulder(road, box);
  const amber = [], pale = [], ribs = [], bays = [], rails = [];
  for (let i = 0; i < 52; i++) {
    const z = -1000 + i * 10;
    const x = centre(z);
    if (i === 7) {
      // A missing inspection cover opens onto a recessed sump.
      box(4, -11, -4, z, 32, 1, 10);
      box(4, 17.5, -4, z, 19, 1, 10);
      box(3, 6.5, -5, z, 3, .17, 3);
      box(0, 6.1, -3.42, z-3.61, 3.29, .16, 3.31, 0, .13);
      for (const d of [-1, 1]) {
        box(4, 6.5, -4, z+3.25*d, 3, 1, 3.5);
        box(0, 6.5+1.46*d, -4.21, z, .12, 1.58, 3);
        box(0, 6.5, -4.21, z+1.46*d, 3, 1.58, .12);
        box(1, 6.1+d, -3.29, z-3.61, .15, .13, 3.05, 0, .13);
      }
    } else box(4, x, -4, z, 54, 1, 10);
    ribs.push([centre(z - 5), 0, z - 5, Math.PI]);
    if (!alcove(i)) ribs.push([x, 0, z, Math.PI]);
    for (const side of [-1, 1]) {
      services(box, side, z - 5, i);
      for (const u of [6, 12, 16]) {
        const y = u < 12 ? 15.63 : u === 12 ? 14.93 : 13.96;
        box(1, x + side * u, y, z, .84, .23, 1.24, -.19 * side);
        box(3, x + side * u, y, z, .23, 1.12, .23);
      }
      if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
        const px = centre(z - 5) + side * 19.7;
        box(0, px, 7.21, z - 5, 1.74, .82, .86);
        pale.push([px - side * .31, 6.95, z - 5.46, 1.12, .31, .18]);
      }
    }
    if (alcove(i)) {
      const s = verge(i);
      if ([1, 5, 9, 21, 33, 45].includes(i)) {
        bays.push([x + s * 24.41, .05, z, -s * Math.PI / 2]);
      } else gallery(box, x, z, s, i % 3 === 1);
      box(4, x + s * 25, 5.37, z, 6, 3.53, 10);
      if (i === 1) amber.push([x + s * 22.66, 2.36, z, .52, .16, 3.2]);
    }
  }
  for (let i = 0; i < WELL; i += 10) {
    const a = railAt(i), b = railAt(i + 10);
    const yaw = Math.atan2(b.x - a.x, a.y - b.y);
    rails.push([(a.x + b.x) / 2, -2.53, -(a.y + b.y) / 2, yaw, .017 + Math.hypot(b.x-a.x,b.y-a.y)/10]);
  }
  const sleepers = lengths(cast.repeat(road, 'track', rails, stone), rails);
  const groups = { bare: [], loose: [], rib: [] };
  const patches = [];
  for (const pose of ribs) {
    const [x, , z] = pose;
    const bay = (z + 1005) / 5;
    if (bay === 6 || bay === 53) groups.loose.push(pose);
    else if (bay % 5 === 1 || bay % 7 === 3) {
      groups.bare.push(pose);
      if (bay % 11 === 3) patches.push([x + 21.9, .12, z, -Math.PI / 2]);
    } else groups.rib.push(pose);
  }
  cast.repeat(road, 'patch', patches, stone);
  const arches = Object.entries(groups).map(([key, poses]) => lengths(cast.repeat(road, key, poses, stone), poses));
  arches.push(outline(road, stone, ribs, false), outline(road, stone, rails, true));
  cast.repeat(road, 'refuge', bays, stone);
  furnish(road, cast, stone, bays);
  cast.place(road, 'signal', -11, 8.82, -956);
  finish();
  lights(road, 0xffb353, amber);
  lights(road, 0xffe9c3, pale);
  const signal = lights(road, 0xff4021, [[-11,9.75,-957.25,.92,.92,.13]]);
  const water = runoff(road);
  const train = site.beat.id === 'haulway' ? () => false : freight(road, cast.fleet, site, lamp.engine);
  return (now, visible, z, hand, spot) => {
    road.visible = visible;
    if (!visible) return;
    const back = site.beat.id === 'haulway';
    lamp.step(now, site.pilot.pos, hand, spot, back);
    sleepers(z, back);
    for (const trim of arches) trim(z, back);
    water.value = now;
    signal.material.emissiveIntensity = train(now, z) ? 4.2 + 1.6 * Math.sin(now * 14) : .38;
    paper(lamp.engine);
    return lamp.engine;
  };
}
