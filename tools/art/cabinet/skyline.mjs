// Low polygon profiles traced from foundry.py's second suspension.
// The hose must survive a collapse even though it has almost no area.
import * as T from 'three';

export function skyline(far) {
  const parts = {};
  let vertices = [];
  function finish(key) {
    parts[key] = vertices;
    vertices = [];
  }
  function add(tile, geometry) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const { position: p, normal: n } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const side = Math.abs(n.getX(i)) > .7, top = Math.abs(n.getY(i)) > .7;
      vertices.push(x,y,z,n.getX(i),n.getY(i),n.getZ(i),
        tile*128 + 40 + (side ? z : x)*.25, (top ? z : y)*.5);
    }
  }
  const box = (tile,x,y,z,w,h,d) => add(tile,new T.BoxGeometry(w,h,d).translate(x,y,z));
  box(0,0,5.2,0,8,.78,.28);
  box(1,0,5.6,0,8,.17,1.02);
  box(3,0,5.97,-.69,8,.24,.69);
  box(6,0,4.57,0,2.52,.29,1.37);
  box(0,0,5,0,2.61,.75,1.42);
  if (!far) {
    box(1,0,4.82,0,8,.16,.89);
    box(6,0,5.92,.37,8,.28,.28);
    for (const x of [-.79,.79]) add(1,new T.CylinderGeometry(.21,.21,1.62,7).rotateX(Math.PI/2).translate(x,5.14,0));
  }
  finish('rail');
  box(7,4,4.69,0,3.94,.095,.69);
  if (!far) {
    for (const x of [2.2,5.8]) box(0,x,4.48,0,.22,.48,.68);
    box(1,4,4.31,.22,3.55,.06,.06);
  }
  finish('cage');
  for (const s of [-1,1]) {
    const profile = [[.61,4.52],[.76,4.83],[1.22,4.73],[2.15,3.22],[2.13,2.81],
      [1.43,.79],[1.11,.49],[.66,.49],[.69,.75],[1.04,.96],[1.65,3.02]];
    const shape = new T.Shape(profile.map(([x,y]) => new T.Vector2(s*x,y)));
    add(2,new T.ExtrudeGeometry(shape,{depth:.4,bevelEnabled:false}).translate(0,0,-.2));
    if (!far) {
      for (const [x,y] of [[1,4.54],[1.92,3.01]]) {
        add(5,new T.CylinderGeometry(.29,.29,.77,7).rotateX(Math.PI/2).translate(s*x,y,0));
      }
      box(1,s*.989,.628,0,.51,.19,.51);
    }
    finish(s < 0 ? 'jawL' : 'jawR');
  }
  const curve = new T.CatmullRomCurve3([[.33,4.58,-.31],[.62,3.86,-.87],[1.28,2.99,-1.59],
    [1,2.16,-1.47],[.23,1.19,-.68],[.17,.65,-.49]].map(v => new T.Vector3(...v)));
  add(3,new T.TubeGeometry(curve,far ? 3 : 6,.094,3));
  finish('hose');
  return parts;
}
