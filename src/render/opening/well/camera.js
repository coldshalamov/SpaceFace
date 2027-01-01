import * as T from 'three';
import { createFlightPlaneProjection } from '../../flightPlaneProjection.js';

export function followDrawer(camera, site) {
  const project = createFlightPlaneProjection();
  const { pos, vel } = site.pilot;
  const focus = new T.Vector3(pos.x, 0, pos.z);
  let gapPitch=0,gapYaw=0;
  let swing = 0, cleared = 0, turnBack = 0;
  function follow(dt, now) {
    if (site.climb?.tow) {
      const b=site.climb.tow, elapsed=now-b.start;
      const swing=T.MathUtils.smoothstep(elapsed,2.3,9);
      const a=Math.PI*(1-swing);
      const close=T.MathUtils.smoothstep(elapsed,3,8);
      const radius=71-53*close+6*T.MathUtils.smoothstep(b.height,4200,4550);
      const tug=now-(b.caught??now);
      const recoil=3*Math.sin(tug*9)*Math.exp(-tug*3);
      camera.position.set(pos.x+radius*Math.sin(a),-11+19*swing,pos.z+radius*Math.cos(a)+recoil);
      camera.lookAt(pos.x-3*swing,10*(1-swing)+swing,pos.z+31*(1-swing)-13*swing);
      if(b.stand) {
        const h=b.stand;
        const f=T.MathUtils.smoothstep(now-h.start,0,1.4);
        const wide=T.MathUtils.smoothstep(now-(h.release??now),0,3);
        const turn=now-(h.cast??now);
        const bank=h.cast && !h.release ? 12*Math.sin(turn*3) : 0;
        camera.position.set(pos.x+bank,8+f*33+wide*50,pos.z+24+wide*35);
        const inspect=T.MathUtils.smoothstep(now-(h.arrival??now),4.5,8.6);
        camera.position.y=T.MathUtils.lerp(camera.position.y,12,inspect);
        camera.position.z=T.MathUtils.lerp(camera.position.z,h.z+56,inspect);
        const depart=T.MathUtils.smoothstep(now-(h.blind??now),.55,2.6);
        const ride=T.MathUtils.smoothstep(now-(h.ignition??now),0,2.5);
        camera.position.lerp(focus.set(pos.x-11*(1-ride),19-ride*7,pos.z+26-ride*4),depart);
        camera.lookAt(pos.x+4*(1-wide),-13*inspect*(1-depart),pos.z-7*ride-12*(1-wide)+41*inspect*(1-depart));
        if(h.docked) {
          const seat=now-h.docked;
          const close=1-T.MathUtils.smoothstep(seat,2.45,5.7);
          const side=9+2*Math.sin(seat*.85);
          camera.position.lerp(focus.set(pos.x-side,5.7,pos.z+4.1-seat*.36),close);
          camera.lookAt(pos.x-5.84*close,1.95*close,pos.z+1.25*close-7*ride);
        }
        // Bisect the two sight lines so both the pilot and the last tooth
        // fit inside the 50 degree frame while the barge is being weighed.
        if(h.release && !h.arrival) {
          const eye=camera.position;
          const here=Math.atan2(eye.y,eye.z-pos.z);
          const there=Math.atan2(eye.y,eye.z-h.z);
          const mid=T.MathUtils.lerp(here,there,.56);
          const aim=eye.z-eye.y/Math.tan(mid);
          const follow=T.MathUtils.smoothstep(h.travel,0,1.25);
          camera.lookAt(pos.x+4*(1-wide),0,T.MathUtils.lerp(pos.z-12*(1-wide),aim,follow));
        }
        const breath=now-h.arrival-4.8;
        if(breath>=0 && breath<3.25) {
          camera.position.set(pos.x+.18, .57,pos.z+5.36-.14*breath);
          camera.lookAt(pos.x,.27,pos.z+2.42);
        }
        if(f<1) {
          camera.rotation.x=T.MathUtils.lerp(gapPitch,camera.rotation.x,f);
          camera.rotation.y=T.MathUtils.lerp(gapYaw,camera.rotation.y,f);
        }
      } else if(b.parted) {
        // The painted gap sits just below the sun at (.758,.28) on the glass.
        const lift=T.MathUtils.smoothstep((b.end??now)-b.parted,.08,.84);
        const q=b.alder.pos;
        const dx=q.x-camera.position.x, dz=camera.position.z-q.z;
        const pitch=Math.atan2(camera.position.y-4.4,Math.hypot(dx,dz));
        const tan=Math.tan(camera.fov*Math.PI/360);
        camera.rotation.order='YXZ';
        camera.rotation.set(-T.MathUtils.lerp(Math.atan2(7,Math.hypot(3,37)),
          pitch+Math.atan(.44*tan),lift),T.MathUtils.lerp(Math.atan2(3,37),
          Math.atan(.516*tan*camera.aspect)-Math.atan2(dx,dz),lift),0);
        gapPitch=camera.rotation.x;
        gapYaw=camera.rotation.y;
      }
      camera.updateMatrixWorld();
      return camera.position.distanceTo(pos);
    }
    if (site.climb?.quiet) {
      const reverse = T.MathUtils.smoothstep(now-site.climb.quiet,0,4);
      const a = Math.PI*reverse;
      camera.position.set(pos.x+71*Math.sin(a),36-47*reverse,pos.z+71*Math.cos(a));
      camera.lookAt(pos.x,10*reverse,pos.z-31*Math.cos(a));
      camera.updateMatrixWorld();
      return camera.position.distanceTo(pos);
    }
    const turn = site.climb ? 1 : site.hall?.title ? T.MathUtils.smoothstep(now - site.hall.title, 5.1, 6.35) : 0;
    if (turn) {
      const a = (1-turn)*2.82;
      camera.position.set(pos.x + 54*Math.sin(a), -17 + 53*turn, pos.z + (54+17*turn)*Math.cos(a));
      camera.lookAt(pos.x, 6*(1-turn), pos.z-31*turn);
      camera.updateMatrixWorld();
      return camera.position.distanceTo(pos);
    }
    if (site.hall?.drift && camera.position.z < -1335) return camera.position.distanceTo(pos);
    if (site.hall) {
      // Cut on the frame filled by the daylight beyond the plate.
      if (site.hall.outside) {
        camera.position.set(pos.x + 17, -17, pos.z - 51);
        camera.lookAt(pos.x, 6, pos.z);
        camera.updateMatrixWorld();
        return camera.position.distanceTo(pos);
      }
      const sink = T.MathUtils.smoothstep(-pos.z, 1175, 1250);
      camera.position.set(pos.x * .91, 30 - sink * 9, pos.z + 42 - sink * 6);
      camera.lookAt(pos.x, 0, pos.z - 25 + sink * 10);
      camera.updateMatrixWorld();
      return camera.position.distanceTo(pos);
    }
    if (site.beat.id === 'haulway') {
      // Stay under the 16 m crown, following the pilot through the dogleg.
      camera.position.set(pos.x, 9.2, pos.z+32);
      camera.lookAt(pos.x, 1, pos.z-19);
      camera.updateMatrixWorld();
      return camera.position.distanceTo(pos);
    }
    const intro = site.beat.id === 'well' ? 1 - T.MathUtils.smoothstep(now, .45, 2.45) : 0;
    const age = now - site.fist.end;
    const hit = site.fist.impulse && age < .45 ? Math.sin(age * Math.PI / .45) : 0;
    const swinging = site.fist.start && !site.fist.end || site.lines.some(l => l.b.kind === 'head');
    swing = T.MathUtils.damp(swing, swinging ? 1 : 0, 4, dt);
    // North stays fixed. Start just over the sill, then lift clear of
    // the throat with the drawer in the lower half of the frame.
    // Lift inside the gallery lip before the chase arm passes into rock.
    // Keep the low opening shot all the way through the chain curtain.
    const rim = Math.hypot(pos.x / 190, Math.max(0, pos.z + 325) / 160);
    if (site.well?.southClosed || Math.abs(pos.x) > 15) cleared = Math.min(1, cleared + dt * 1.65);
    const lift = T.MathUtils.smoothstep(cleared, 0, 1) * T.MathUtils.smoothstep(rim, .49, .94);
    const tilt = T.MathUtils.degToRad(T.MathUtils.lerp(34 - 22 * intro, 50, lift));
    const distance = T.MathUtils.lerp(75 + 55 * swing, 72, lift) - 6 * hit;
    const gain = dt ? 1 - Math.exp(-16 * dt) : 1;
    const ahead = Math.min(12, Math.max(-12, vel.z * .12));
    focus.x += (pos.x + vel.x * .06 * (1-lift) - lift * pos.x * .074 - focus.x) * gain;
    focus.z += (pos.z - distance * .22 + ahead * (1-lift) - focus.z) * gain;
    // At forward offset u the depth is distance - u*cos(tilt). Bound
    // both axes in projected space, including the frame after a reversal.
    const span = .55 * Math.tan(T.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
    const limit = distance * span / (Math.sin(tilt) + span * Math.cos(tilt));
    focus.z = T.MathUtils.clamp(focus.z, pos.z - limit, pos.z + limit);
    const width = span * camera.aspect * (distance - (pos.z-focus.z) * Math.cos(tilt));
    focus.x = T.MathUtils.clamp(focus.x, pos.x - width, pos.x + width);
    const z = focus.z;
    camera.position.set(focus.x, distance * Math.sin(tilt), z + distance * Math.cos(tilt));
    turnBack = T.MathUtils.clamp(turnBack + dt*(site.recall ? 2.25 : -1.7),0,1);
    const pan = T.MathUtils.smoothstep(turnBack,0,1);
    // Look across both ends of the cast from inside the west gallery.
    camera.position.x += (-131-camera.position.x)*pan;
    camera.position.y += (63-camera.position.y)*pan;
    camera.position.z += (-350-camera.position.z)*pan;
    camera.lookAt(focus.x+((pos.x+70)*.5-focus.x)*pan, 0, z+((pos.z-300)*.5-z)*pan);
    camera.updateMatrixWorld();
    return distance;
  }
  follow(0, 0);
  return {
    follow,
    aim(x, y, width, height) {
      return project(camera, { x: 2 * x / width - 1, y: 1 - 2 * y / height });
    },
  };
}
