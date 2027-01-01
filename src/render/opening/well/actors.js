import * as T from 'three';
import { at, block, drum, mesh, ring, span } from './kit.js';
import { moving } from './moving.js';
import { breakerArms } from './breaker.js';
import { lightsAndContacts } from './lamps.js';
import { prisonRopes } from './ropes.js';
import { effects } from './effects.js';

function model(b) {
  if (b.kind === 'guard') return b.index < 8 ? 'guard' : 'cutter';
  if (b.kind === 'fragment' && b.source === 'guard') return b.half ? 'aft' : 'bow';
  return b.kind;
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
    ring(root, k.yellow, 0, .5, 0, .95, .09);
    drum(root, kind === 'pot' ? k.amber : k.dark, 0, .51, 0, .83, .08);
    for (const side of [-1, 1]) block(root, k.iron, side, .3, 0, .3, .6, .58);
    if (kind === 'cage') for (let i = -2; i <= 2; i++) block(root, k.iron, i * .32, .7, 0, .09, .15, 1.4);
  }
  return root;
}

export function actors(scene, k, site) {
  const views = new Map();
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
      if (b.kind === 'guard') lights.search(b, now);
      const kind = model(b);
      if (!views.has(kind)) views.set(kind, moving(scene, shape(kind, k), 48));
      pose.position.copy(b.pos);
      pose.rotation.set(0, -b.rot, 0);
      pose.scale.setScalar(['pot', 'tub', 'cage', 'fragment', 'slag'].includes(kind) ? b.radius : 1);
      if (kind === 'breaker' && site.fist.impulse) {
        const age = now - site.fist.end - .39;
        if (age > 0) pose.rotation.x = .14 * Math.sin(32 * age) * Math.exp(-4 * age);
        if (b.fixed && site.heads[0].pulls) pose.position.y += site.tornAt ? -6 : 4;
      }
      pose.updateMatrix();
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
