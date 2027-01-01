// Stand-in casting for the opening camera and lighting pass.
import * as T from 'three';
import { block, drum, mesh, span } from './kit.js';
import { moving } from './moving.js';

export function breakerArms(root, k, site) {
  const boom = new T.Group(), pin = new T.Group(), hose = new T.Group();
  block(boom, k.yellow, 0, 0, 0, .94, 4.5, 7);
  block(boom, k.dark, 0, 2.5, 0, .82, 1, 4.8);
  for (const side of [-1, 1]) {
    for (const [x, width, radius, mat] of [[-.19, .56, 1.1, k.dark], [.23, .45, .67, k.wall]]) {
      drum(boom, mat, x, 2, side * 3.3, radius, width, 10).rotation.z = Math.PI / 2;
    }
    block(boom, k.iron, -.28, 2.8, side * 3.3, .085, 1, 2.5);
  }
  drum(pin, k.dark, 0, 0, 0, 5.6, 7, 14);
  drum(pin, k.wall, 0, 4, 0, 4, 2, 12);
  drum(pin, k.yellow, 0, 5, 0, 2.8, 1, 6);
  drum(pin, k.dark, 0, 5.6, 0, 1.2, .6, 6);
  const curve = new T.CatmullRomCurve3([
    new T.Vector3(-.46, 0, 0), new T.Vector3(-.17, -5, 6),
    new T.Vector3(.16, -6, 7), new T.Vector3(.46, 0, 0),
  ]);
  // Build the hose at working length so its section stays round.
  for (const p of curve.points) p.x *= 15;
  mesh(hose, new T.TubeGeometry(curve, 12, .51, 6).scale(1 / 15, 1, 1), k.dark);
  const links = moving(root, boom, 12);
  const joints = moving(root, pin, 12);
  const cables = moving(root, hose, 12);
  const pose = new T.Object3D();
  const pivot = new T.Matrix4();
  return (now, shade) => {
    for (const head of site.heads) {
      const side = -head.side, shoulder = site.breaker.pos;
      const start = { x: shoulder.x + side * 21, z: shoulder.z + 9 };
      const end = head.fixed ? head.pos : { x: start.x + side * 43, z: start.z + 25 };
      const elbow = { x: start.x + side * 32, z: (start.z + end.z) / 2 + 33 };
      const give = head.fixed ? head.give ?? 0 : 0;
      elbow.x += side*give*17;
      elbow.z -= give*26;
      let prev = start;
      for (let i = 0; i < 6; i++) {
        const t = (i % 3 + 1) / 3;
        const a = i < 3 ? start : elbow, b = i < 3 ? elbow : end;
        const age = now - site.fist.end - (5 - i) * .065;
        const shock = !head.index && age > 0 ? Math.exp(-5 * age) : 0;
        const shake = shock ? 5 * Math.sin(35 * age) * shock : 0;
        const point = { x: T.MathUtils.lerp(a.x, b.x, t) + shake, z: T.MathUtils.lerp(a.z, b.z, t) };
        pose.rotation.set(0, 0, 0, 'YXZ');
        span(pose, prev, point);
        const dip = give*16*Math.sin(Math.PI*i/6);
        const next = give*16*Math.sin(Math.PI*(i+1)/6);
        pose.position.y = -2-(dip+next)/2;
        pose.rotation.z = Math.atan2(dip-next,pose.scale.x);
        pose.scale.x = Math.hypot(pose.scale.x,dip-next);
        pose.updateMatrix();
        links.put(pose.matrix);
        joints.put(pivot.makeTranslation(prev.x, -1-dip, prev.z));
        pose.rotation.order = 'YZX';
        pose.rotation.x = .16 * Math.sin(now * 1.65 - i * .7) + (shock ? Math.cos(13 * age) * shock : 0);
        pose.updateMatrix();
        cables.put(pose.matrix);
        shade(pose.position, 6);
        prev = point;
      }
    }
    links.publish();
    joints.publish();
    cables.publish();
  };
}
