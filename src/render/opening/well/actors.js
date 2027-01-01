import * as T from 'three';
import { at, block, drum, mesh, ring, span } from './kit.js';
import { moving } from './moving.js';
import { breakerArms } from './breaker.js';
import { lightsAndContacts } from './lamps.js';
import { prisonRopes } from './ropes.js';
import { effects } from './effects.js';

function model(b) {
  if (b.kind === 'guard') return b.cutter || b.index >= 8 ? 'cutter' : 'guard';
  if (b.kind === 'fragment' && b.source === 'guard') return b.half ? 'aft' : 'bow';
  return b.kind;
}

// The operator shades his eyes. Project one resident through the curved
// Ceres windscreen, keeping the lamp and steel in the hull's own draw.
function cab(root, people) {
  const glass = root.getObjectByProperty('name', 'LOD1_CANOPY') ?? root.getObjectByName('LOD0_CANOPY');
  if (!glass || !people) return;
  glass.geometry = glass.geometry.clone();
  const { position, uv } = glass.geometry.attributes;
  glass.geometry.computeBoundingBox();
  const box = glass.geometry.boundingBox;
  for (let i = 0; i < position.count; i++) {
    const x = T.MathUtils.inverseLerp(box.min.x, box.max.x, position.getX(i));
    const y = T.MathUtils.inverseLerp(box.min.y, box.max.y, position.getY(i));
    const z = T.MathUtils.inverseLerp(box.min.z, box.max.z, position.getZ(i));
    uv.setXY(i, (2.12 + .76 * (1 - z)) / 4, (1.07 + .86 * (.74 * y + .26 * (1 - x))) / 4);
  }
  root.updateMatrixWorld(true);
  const seat = box.getCenter(new T.Vector3()).applyMatrix4(glass.matrixWorld);
  const lamp = new T.Vector3();
  const pane = people.clone();
  pane.needsUpdate = true;
  glass.material = new T.MeshBasicMaterial({ map: pane });
  return (b, pilot, dt, now, matrix, lights) => {
    lamp.copy(seat).addScalar(1.4).applyMatrix4(matrix);
    lights.cab(lamp, pilot.pos);
    const dx = pilot.pos.x - b.pos.x, dz = pilot.pos.z - b.pos.z;
    const bearing = Math.atan2(dz, dx) - b.rot;
    pane.offset.x = T.MathUtils.damp(pane.offset.x, -.023 * Math.sin(bearing), 6, dt);
    pane.offset.y = T.MathUtils.damp(pane.offset.y, .014 * Math.cos(bearing), 6, dt);
    const light = 2.18 + .08 * Math.sin(12 * now);
    glass.material.color.setRGB(light, .89 * light, .62 * light);
  };
}

function shape(kind, k) {
  const root = new T.Group();
  if (['breaker', 'head', 'guard', 'cutter', 'aft', 'bow'].includes(kind)) {
    k.hull(root, kind);
    if (kind === 'guard' || kind === 'cutter') {
      block(root, k.iron, 4.5, 1.7, 0, 2, 1.5, 3.6);
      block(root, k.white, 5.4, 2.4, 0, .65, .75, 2.8);
    }
  } else if (kind === 'pod') {
    drum(root, k.iron, 0, 0, 0, 1.1, 1.6);
    drum(root, k.white, 0, 1, 0, .65, .3);
  } else if (kind === 'stairs') {
    for (let i = -8; i <= 8; i++) block(root, k.iron, 0, i, i * 2, 14, .7, 1.8);
  } else if (kind === 'slag' || kind === 'fragment') {
    const rock = new T.IcosahedronGeometry(1, 1);
    const p = rock.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const n = .88 + .16 * Math.sin(8 * p.getX(i) + 4 * p.getZ(i));
      p.setXYZ(i, p.getX(i) * n, p.getY(i) * .84, p.getZ(i) * n);
    }
    rock.computeVertexNormals();
    mesh(root, rock, k.rock);
  } else {
    drum(root, k.wall, 0, 0, 0, 1, 1, 14);
    if (kind === 'tub') {
      // Keep the lid, bail and alternating links in the existing material batches.
      mesh(root, new T.TorusGeometry(.94, .085, 5, 20), k.yellow, 0, .54, 0).rotation.x = Math.PI / 2;
      drum(root, k.iron, 0, .57, 0, .74, .09, 16);
      block(root, k.iron, 0, .69, 0, 1.91, .18, .14);
      for (const side of [-1, 1]) {
        mesh(root, new T.TorusGeometry(.14, .065, 4, 9), k.iron, side*.84, .79, 0);
        for (let i = 0; i < 5; i++) {
          const link = new T.TorusGeometry(.09, .034, 4, 7).scale(1, 1.64, 1);
          const chain = mesh(root, link, k.iron, side*(.78-.156*i), .94+i*.166, 0);
          chain.rotation.set(0, i%2*1.34, side*.75, 'ZXY');
        }
      }
      for (let i = 0; i < 9; i++) {
        const a = .52 + i*.21;
        const crust = new T.SphereGeometry(.115, 5, 3).scale(1.34, .8+.52*Math.sin(i*4), 1);
        mesh(root, crust, k.dark, .85*Math.cos(a), .63, .85*Math.sin(a)).rotation.y = -a;
      }
    } else ring(root, k.yellow, 0, .5, 0, .95, .09);
    drum(root, kind === 'pot' ? k.amber : k.dark, 0, .51, 0, .83, .08);
    for (const side of [-1, 1]) block(root, k.iron, side, .3, 0, .3, .6, .58);
    if (kind === 'cage') for (let i = -2; i <= 2; i++) block(root, k.iron, i * .32, .7, 0, .09, .15, 1.4);
  }
  return root;
}

export function actors(scene, k, site) {
  const views = new Map();
  let operator;
  // Guard halves and the pod first enter the frustum during the collapse.
  // Their meshes must already belong to the scene when rehearsal walks it.
  function prepare(kind) {
    const template = shape(kind, k);
    if (kind === 'breaker') operator = cab(template, k.people);
    views.set(kind, moving(scene, template, 48));
  }
  if(site.nine) prepare('breaker');
  for (const kind of ['head','guard','cutter','bow','aft','pod','fragment']) prepare(kind);
  const arms = breakerArms(scene, k, site);
  const ropes = prisonRopes(scene, site);
  const fx = effects(scene, site, k.smoke);
  const lights = lightsAndContacts(scene, k);
  const pose = new T.Object3D();
  const frustum = new T.Frustum(), bounds = new T.Sphere();
  const vp = new T.Matrix4();
  const oils = Array.from({ length: 4 }, () => block(scene, k.amber, 0, 6, 0, 1, .6, .42));
  function draw(now, dt, camera) {
    lights.begin(site, now);
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of site.state.entities.values()) {
      if (b.piece || b.kind === 'slug' || b.sunk || b.kind === 'shutter' || b.type === 'projectile') continue;
      lights.shadow(b.pos, b.radius);
      if (b === site.pilot) continue;
      bounds.center.copy(b.pos);
      bounds.radius = b.kind === 'breaker' ? 60 : b.kind === 'guard' ? 58 : Math.max(b.radius * 2, 18);
      if (!frustum.intersectsSphere(bounds)) continue;
      if (b.kind === 'guard') {
        lights.search(b, now);
        // A beam may still reach the deck with its ship outside the frame.
        bounds.radius = b.index < 8 ? 16 : 9;
        if (!frustum.intersectsSphere(bounds)) continue;
      }
      const kind = model(b);
      if (!views.has(kind)) prepare(kind);
      pose.position.copy(b.pos);
      pose.rotation.set(0, -b.rot, 0);
      if (b.clipped) pose.rotation.z = (now - b.clipped) * 7.6;
      pose.scale.setScalar(['pot', 'tub', 'cage', 'fragment', 'slag'].includes(kind) ? b.radius : 1);
      if (kind === 'breaker' && site.fist.impulse) {
        const age = now - site.fist.end - .39;
        if (age > 0) pose.rotation.x = .14 * Math.sin(32 * age) * Math.exp(-4 * age);
        if (b.fixed && site.heads[0].pulls) pose.position.y += site.tornAt ? -6 : 4;
      }
      pose.updateMatrix();
      if (kind === 'breaker') operator?.(b, site.pilot, dt, now, pose.matrix, lights);
      views.get(kind).put(pose.matrix);
    }
    for (const view of views.values()) view.publish();
    const wrist = site.heads[0];
    for (const [i, oil] of oils.entries()) {
      oil.visible = wrist.pulls === 2;
      if (!oil.visible) continue;
      const a = { x: wrist.pos.x + i * 1.6 - 2.4, z: wrist.pos.z };
      span(oil, a, { x: a.x + Math.sin(now * 8 + i) * 6, z: a.z - 11 - i * 2 });
    }
    if (!site.hall) arms(now, lights.shadow);
    lights.finish();
    ropes(now, camera);
    fx.draw(dt, now, lights.spots);
  }
  return { draw, highlight: ropes.highlight, dispose: fx.dispose };
}
