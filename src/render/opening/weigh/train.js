import * as T from 'three';
import { railAt, WELL } from '../../../features/tare/ridein.js';
import { at } from '../well/kit.js';
import { stock, lights } from './stock.js';

// Wagons share one casting of the loaded cradle. The two confiscation cages act as end stops.
function wagon(steel, cast) {
  const root = new T.Group();
  const { box, finish } = stock(root, steel);
  box(0, 0, -1, 0, 8.08, .93, 21.85);
  for (const s of [-1, 1]) {
    cast.place(root, 'cage', 0, 1.72, s * 9, s > 0 ? 0 : Math.PI);
    box(1, 0, -.87, s * 11.4, 1.24, .61, 2.1);
    for (const z of [-8, -6, 6, 8]) {
      box(3, s * 3, -1.92, z, .61, 1.05, 1.65);
      box(6, s * 3.72, -1, z, .33, 1.42, 1.21, .15);
    }
    for (let i = 0; i < 5; i++) {
      box(0, s * 3.47, 1.66, -7 + i * 3.5, .32, 4.86, .37, -.12 * s);
      box(1, s * 3.52, 3.65, -7 + i * 3.5, .49, .43, .64);
    }
    box(6, s * 3.33, 1.3, 0, .26, 3.71, 15.66, -.12 * s);
    box(1, s * 3.76, 3.83, 0, .42, .42, 16.44);
  }
  for (let i = 0; i < 21; i++) {
    box(4, (i % 3 - 1) * 1.85, 2.52 + .41 * Math.sin(4.18 * i), Math.floor(i / 3) * 2 - 6,
      2.81, 2.8, 2.84, i * 3.3, i, i * 7.51);
  }
  finish();
  lights(root, 0xffb753, [-1, 1].flatMap(s => [-8, 0, 8].map(z => [s * 3.98, .52, z, .13, .28, .74])));
  return root;
}

export function freight(road, steel, cast, site, engine) {
  const cars = [], model = wagon(steel, cast);
  for (let i = 0; i < 6; i++) cars.push(at(road, i ? model.clone() : model));
  const nose = at(cars[0], new T.PointLight(0xffe5b8, 800, 29), 0, 1, 13);
  lights(cars[0], 0xffe5b8, [[-2,1.3,10.84,.92,.7,.34],[2,1.3,10.84,.92,.7,.34]]);
  let start;
  return now => {
    // The standalone inbound preview currently opens the shutter without building the ride.
    // Keep the preview on the same line and relinquish it as soon as there are real wagons.
    start ??= now;
    const preview = site.beat.id === 'haulway-in' ? (now - start - 6.2) * 50 : -300;
    const head = site.ride ? site.ride.s : preview;
    const front = railAt(head);
    const strength = site.ride ? T.MathUtils.smoothstep(now - site.ride.called, 0, 3)
      : T.MathUtils.smoothstep(head, -106, -26);
    engine.set(front.x, 1.3, -front.y + 11 + Math.min(0, head),
      strength * (1 - T.MathUtils.smoothstep(head, WELL, WELL + 140)));
    for (let i = 0; i < cars.length; i++) {
      const body = site.ride?.wagons[i];
      const s = site.ride ? body?.s : preview - 24 * i;
      const car = cars[i];
      car.visible = s != null && s >= 0 && s < WELL + 11;
      if (!car.visible) continue;
      const p = railAt(s);
      car.position.set(body?.pos.x ?? p.x, 0, body?.pos.z ?? -p.y);
      car.rotation.y = Math.atan2(p.dx, -p.dy);
    }
    nose.intensity = 790 + 45 * Math.sin(now * 22);
    return site.ride ? now >= site.ride.called && site.ride.s < 220 : preview > -220 && preview < 220;
  };
}
