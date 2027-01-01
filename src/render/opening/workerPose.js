import * as T from 'three';

// Local bind coordinates in metres. Shoulders are children of the ribs,
// legs of the pelvis. All rotations below are relative to the parent.
const turn = new T.Euler();
const offset = new T.Matrix4();
const eye = new T.Vector3();
const variants = [
  [1.19,.91,1.1], [.97,1.09,.96], [1,1,1], [.96,.94,1], [.87,.81,.93],
  [1.11,1.04,1.09], [.94,1.03,.98], [1.04,.98,1.06],
];
// Shoulder pitch, spread, elbow, hip pitch and knee, left then right.
const floaters = [
  [[-.24,.72,-.35,.24,.28],[-1,.64,-1.22,-.48,.81]],
  [[-1.89,.53,-.48,-.55,.68],[-.32,1.21,-.22,.13,.16]],
  [[-.42,.21,-1.43,-1.1,1.41],[-.45,.33,-1.22,-.78,.81]],
  [[.36,1.33,-.53,.32,.46],[-2.32,.23,-.28,-.05,.31]],
  [[-2.09,.64,-.76,-.42,.88],[-1.94,.89,-.81,.25,.21]],
];

export function skeleton() {
  const joints = {};
  const bone = name => joints[name] ??= new T.Matrix4();
  function bend(name, parent, x,y,z, pitch, yaw=0, roll=0) {
    const m = bone(name).copy(parent);
    m.multiply(offset.makeTranslation(x,y,z));
    m.multiply(offset.makeRotationFromEuler(turn.set(pitch,yaw,roll,'YXZ')));
    return m.multiply(offset.makeTranslation(-x,-y,-z));
  }
  return function poseBody(base, kind, pose, t, target) {
    const idle = Math.sin(t * 1.65 + kind * 2.2);
    const reach = Math.sin(t * 3.3);
    const drift = pose.startsWith('drift');
    const floating = floaters[Number(pose[5] ?? kind) % 5];
    const riding = pose === 'rider';
    const carrying = pose === 'carry' || kind === 5 && pose === 'stand';
    const sit = pose === 'sit', climb = pose === 'climb';
    const shape = riding ? [.88,.87,.88] : variants[kind];
    const hips = bone('hips').copy(base).multiply(offset.makeScale(...shape));
    const stoop = riding ? .51 : carrying ? .34 : sit ? -.19 : climb ? .32 :
      kind === 1 ? .29 : kind === 3 ? .38 : .092;
    const watching=target && pose==='lamp';
    if (watching) {
      eye.copy(target).applyMatrix4(offset.copy(hips).invert());
      // Turn the drifting body too when the camera is behind the shoulder.
      const bearing=Math.atan2(eye.x,eye.z);
      hips.multiply(offset.makeRotationY(bearing-T.MathUtils.clamp(bearing,-.82,.82)));
    }
    const chest = bend('chest', hips, 0,0,0, stoop+.012*idle, pose==='point' ? -.25 : 0, -.031*idle);
    joints.roll = chest;
    let pitch = -.51*stoop+.061+.032*idle, yaw = .09*idle;
    if (watching) {
      eye.copy(target).applyMatrix4(offset.copy(chest).invert());
      eye.y-=.548;
      const lift=Math.asin(.283/Math.max(.283,eye.length()));
      pitch = T.MathUtils.clamp(lift-Math.atan2(eye.y,Math.hypot(eye.x,eye.z)), -.76,.66);
      yaw = Math.atan2(eye.x,eye.z);
    }
    bend('head',chest,0,.548,0,pitch,yaw,riding ? .49 : -.047);
    for (const s of [1,-1]) {
      const side = s===1 ? 'L' : 'R';
      let a=-.07-stoop, spread=.08, e=-.28, thigh=-.05+s*.078, knee=.14, wrist=0;
      if (drift) {
        [a,spread,e,thigh,knee] = floating[Number(s<0)];
        a += .16*idle*s;
        thigh += .14*idle;
      } else if (sit) {
        thigh=-1.51; knee=.49+.37*s; a=-.64; e=-.43;
      } else if (pose==='bars') {
        a=-1.12; e=-1.06-.19*s; wrist=.48;
      } else if (pose==='line') {
        a=s>0 ? -2.56 : -.82; e=s>0 ? -.44 : -1.12; spread=.32;
      } else if (pose==='point' && s<0) {
        a=-1.79; e=-.07; spread=.24;
      } else if (climb) {
        a=-1.95-.53*s*reach; e=-.65+.39*s*reach;
        thigh=-.99+.57*s*reach; knee=1.14-.58*s*reach;
      } else if (carrying) {
        a=.53; e=-1.37; spread=.34; thigh+=.23*reach*s; knee+=.16;
      } else if (riding) {
        a=-1.66; e=-.4; spread=.05; thigh=-1.46; knee=1.47;
      } else if (kind===3 && s>0) {
        a=-.29; e=-.92;
      }
      const arm=bend('arm'+side,chest,s*.241,.424,0,a,0,s*spread);
      const fore=bend('fore'+side,arm,s*.276,.122,.016,e);
      const hand=bend('hand'+side,fore,s*.276,-.099,.04,wrist);
      joints['rolled'+side]=fore;
      if (s>0) {
        joints.stump=arm;
        // The cane stays upright even while the hand rolls.
        eye.set(.276,-.17,.07).applyMatrix4(hand);
        bone('stick').copy(hips).setPosition(eye).multiply(offset.makeTranslation(-.279,.21,-.144));
      }
      const leg=bend('leg'+side,hips,s*.112,-.117,0,thigh,0,s*(riding ? .44 : .055));
      const shin=bend('shin'+side,leg,s*.112,-.466,.019,knee);
      const foot=bend('foot'+side,shin,s*.112,-.802,.014,drift ? .19 : sit ? .12 : -knee*.42,-s*.1);
      if (s>0) joints.sock=foot;
    }
    return joints;
  };
}
