import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Scene } from 'three';
import { lampGain, lampPhaseForKey } from '../src/data/lampChannels.js';
import { installLampBus, tickLampBus } from '../src/render/lampBus.js';
import { NocturneContent } from '../src/render/nocturne/content.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';

function ship(t) {
  const actor = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: { heatFraction: 1 } };
  const state = { playerId: 1, entities: new Map([[1, actor]]), entityList: [actor], simTime: 0 };
  const root = new Group();
  new Scene().add(root);
  const meshes = new Map([[1, root]]);
  const content = new NocturneContent(new NocturneRegistry());
  t.after(() => content.dispose());
  return { root, update(time, reducedFlash = false) {
    state.simTime = time;
    tickLampBus(time, reducedFlash);
    content.update(state, .25, null, { meshes, reducedFlash });
    return content.records.get(1).lights;
  } };
}

test('Kestrel wing lights follow the outboard lenses and their own lamp bus through a roll', t => {
  const { root, update } = ship(t);
  // The release kit groups the red mast and port wingtip under one material.
  const port = new BufferGeometry();
  const box = (x, y, z) => new BoxGeometry(.16, .112, .16).translate(x, y, z).toNonIndexed().attributes.position.array;
  port.setAttribute('position', new Float32BufferAttribute([...box(-7.4, 3.4, 1.1), ...box(-9.2, .75, -6.3)], 3));
  port.computeBoundingSphere();
  const red = new MeshStandardMaterial({ emissive: 0xff4057 });
  const green = new MeshStandardMaterial({ emissive: 0x57ffad });
  installLampBus(red, 'nav_port');
  installLampBus(green, 'nav_starboard');
  root.add(new Mesh(port, red), new Mesh(new BoxGeometry(.16, .112, .16).translate(-9.2, .75, 6.3), green));
  for (const [time, reduced] of [[.05, false], [.75, false], [1.3, true]]) {
    root.rotation.x = time;
    root.position.set(230, -10, 30);
    const lights = update(time, reduced);
    assert.equal(lights.length, 2, 'neither lens can be recruited as a drive');
    for (const [id, mat, side] of [['port', red, -1], ['starboard', green, 1]]) {
      const entry = lights.find(light => light.definition.id === id);
      const p = root.worldToLocal(entry.source.position.clone());
      assert.ok(Math.abs(p.x + 9.2) < .081 && Math.abs(p.y - .75) < .057 && Math.abs(p.z - side * 6.3) < .081);
      assert.ok(entry.source.color.equals(mat.emissive));
      assert.ok(entry.source.range < Math.abs(p.z), 'housing spill stops before the centreline');
      assert.equal(entry.source.intensity, entry.profile.intensity * lampGain('nav_' + id, time, lampPhaseForKey(mat.uuid), reduced));
    }
  }
});

test('a missing starboard lamp never recruits another green fitting', t => {
  const { root, update } = ship(t);
  const bulb = () => new Mesh(new BoxGeometry(.2, .2, .2), new MeshStandardMaterial({ emissive: 0x57ffad }));
  const port = bulb();
  port.name = 'GLTFKit_Nav_Lights_port';
  port.userData.damageRole = 'navLight';
  port.position.z = -3;
  root.add(bulb(), port, bulb());
  const lights = update(1);
  assert.equal(lights.find(light => light.definition.id === 'port').socket, port);
  assert.ok(!lights.some(light => light.definition.id === 'starboard'));
});
