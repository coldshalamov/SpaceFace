// The first forty lamps on the climb. Nose +X, up +Y, glass at (1.9,.68,0).
// P9 owns the light, cone, timing and trajectory. All stock belongs to kit.steel.
import * as T from 'three';

const types = ['Drill', 'Loader', 'Tender', 'Drawer', 'Cart', 'Bus'];
const tiers = ['', 'Mid', 'Far'];
// Second set of bottles. Top of motor, canopy, gas bottle, drawer lip, roof, Bus deck.
const shoes = [
  [-.79,.45,.68], [.12,1.74,.24], [-.54,.48,.91],
  [-.63,.53,.81], [-.37,1.68,.08], [.09,.61,.81],
];
const paints = [0xffe6bd,0xfff8eb,0xc5ac9d,0xe4c3a0,0xd7d3be,0xad9488,
  0xb49681,0xbfa589,0xffebcd,0xfffaf2,0xbd8660,0xffd9a8];

export async function escapeFleet(root, kit) {
  const steel = kit.steel;
  const names = types.flatMap(name => tiers.map(tier => 'flight' + name + tier));
  const stock = await Promise.all([...names, 'flightPack'].map(name => steel.part(name)));
  const group = new T.Group();
  group.name = 'First forty';
  root.add(group);
  const packs = names.length;
  const batches = stock.map(({ geometry, material }, i) => {
    const capacity = i === packs ? 20 : 7;
    const mesh = new T.InstancedMesh(geometry, i % 3 ? steel.distant : material, capacity);
    mesh.name = names[i] || 'flightPack';
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.setColorAt(0, new T.Color());
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  });
  // Vary the beam of the machine about the lamp axis. Never move its socket.
  const fleet = Array.from({ length: 40 }, (_, i) => {
    const type = i % types.length;
    const width = .91 + .2 * (i * .618034 % 1);
    const [x,y,z] = shoes[type];
    const side = i % 4 < 2 ? 1 : -1;
    const pack = new T.Matrix4().makeScale(.8 + .33 * (i * .37 % 1), 1, 1);
    pack.setPosition(x, y, z * side);
    const color = new T.Color(paints[i % paints.length]).multiplyScalar(.88 + .19 * (i * .43 % 1));
    return { type, color, pack: Math.floor(i / 6) % 2 ? pack : null,
      scale: new T.Vector3(1, 1, width), tier: -1 };
  });
  const view = new T.Frustum(), eye = new T.Vector3(), sphere = new T.Sphere();
  const pose = new T.Matrix4(), vp = new T.Matrix4();
  function stamp(batch, color) {
    batch.setColorAt(batch.count, color);
    batch.setMatrixAt(batch.count++, pose);
  }
  return {
    begin(camera) {
      eye.setFromMatrixPosition(camera.matrixWorld);
      view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const b of batches) b.count = 0;
    },
    put(index, matrix) {
      const ship = fleet[index];
      const scale = matrix.getMaxScaleOnAxis();
      sphere.center.setFromMatrixPosition(matrix);
      sphere.radius = 3.6 * scale;
      if (!view.intersectsSphere(sphere)) return;
      const d = eye.distanceTo(sphere.center) / scale;
      ship.tier = d < (ship.tier === 0 ? 32 : 27) ? 0 : d < (ship.tier === 1 ? 74 : 65) ? 1 : 2;
      pose.copy(matrix).scale(ship.scale);
      stamp(batches[ship.type * 3 + ship.tier], ship.color);
      if (ship.pack && ship.tier < 2) {
        pose.multiply(ship.pack);
        stamp(batches[packs], ship.color);
      }
    },
    end() {
      for (const b of batches) {
        b.visible = !!b.count;
        if (b.visible) b.instanceMatrix.needsUpdate = b.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      root.remove(group);
      for (const b of batches) b.dispose();
    },
  };
}
