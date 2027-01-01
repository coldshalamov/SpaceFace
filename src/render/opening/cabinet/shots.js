// Who holds the camera on the way in. In the rack it is a film: your shoulder, the drawer beside you,
// the gate, the way out. The moment you fly it is behind you, and stays there to the Scale.
import * as T from 'three';
import { CARRY, YOU, place } from '../../../features/tare/cabinet.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const SHOTS = {
  rack: { at: V(118, 7.2, -1115.5), to: V(82, -3.6, -1136), fov: 48, ease: 99 },
  drawer: { at: V(108.5, 3.4, -1113.5), to: V(118.5, 0.4, -1126), fov: 46, ease: 3.4 },
  gate: { at: V(118, 1.9, -1113), to: V(54, 2.4, -1190), fov: 46, ease: 2.2 },
  way: { at: V(117, 3.1, -1137.5), to: V(92, -1.2, -1096), fov: 52, ease: 1.5 },
};

export function shots(camera, site) {
  const p = site.pilot, home = place(YOU);
  const at = SHOTS.rack.at.clone(), to = SHOTS.rack.to.clone(), spot = V(0, 0, 0), look = V(0, 0, 0);
  const eye = new T.Quaternion(), turn = new T.Matrix4();
  let fov = SHOTS.rack.fov, lean = 0, from = null, flying = false;
  function name(c, now) {
    const said = c.roll?.nods.get(CARRY), age = now - c.at;
    return c.phase === 'lid' ? age > 7.4 ? 'way' : 'gate' : said !== undefined && now - said > 0.25 ? 'drawer' : 'rack';
  }
  return (dt, now) => {
    const c = site.beat.id === 'cabinet' && site.cabinet, early = c && ['dark', 'lamps'].includes(c.phase);
    flying ||= !c || c.phase === 'file' || !early && Math.hypot(p.pos.x - home.x, p.pos.z + home.y) > 3.2;
    if (!flying) {
      const shot = SHOTS[name(c, now)], k = 1 - Math.exp(-dt * shot.ease);
      at.lerp(shot.at, k);
      to.lerp(shot.to, k);
      fov += (shot.fov - fov) * k;
      const age = now - c.at, knock = c.phase === 'vacate' ? Math.exp(-age * 2.4) * Math.sin(age * 26) * 0.22 : 0;
      const slide = Math.min(26, now) * 0.05;
      camera.position.copy(at).add(spot.set(-slide, knock, slide * 0.4));
      look.copy(to);
    } else {
      // Under the rails it has to keep its head down.
      const out = T.MathUtils.smoothstep(p.pos.z, -1128, -1108);
      lean += (p.vel.x - lean) * (1 - Math.exp(-dt * 2.6));
      spot.set(p.pos.x - lean * 0.22, 2.9 + 3 * out, p.pos.z - 11.5 - 3.5 * out);
      look.set(p.pos.x + lean * 0.5, 0.4, p.pos.z + 19);
      if (from === null) from = dt ? now : -9;
      // It turns round with you rather than cutting.
      const k = T.MathUtils.smoothstep(now - from, 0, 1.5);
      if (k < 1) {
        camera.position.lerp(spot, 1 - Math.exp(-dt * (1.5 + 9 * k)));
        to.lerp(look, 1 - Math.exp(-dt * (2 + 10 * k)));
        look.copy(to);
      } else camera.position.lerp(spot, 1 - Math.exp(-dt * 11));
      fov += (58 - fov) * (1 - Math.exp(-dt * 3));
    }
    camera.quaternion.copy(eye.setFromRotationMatrix(turn.lookAt(camera.position, look, T.Object3D.DEFAULT_UP)));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
}
