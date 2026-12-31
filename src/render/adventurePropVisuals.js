import * as THREE from 'three';
import { adventureGeometry } from './adventurePropGeometry.js';
import { storyProps } from './adventurePropStories.js';
import { missionProps, clueDebris, numberedMascot } from './adventurePropFreight.js';

// Only physical, explicitly identified finds belong here. Leave authored
// packages, scenery, room toys and invisible encounter logic to their owners.
const bodies = {
  prop: Object.entries({ ...storyProps, ...missionProps }),
  debris: Object.entries(clueDebris),
};

export function buildAdventureProp(entity, enamel, hotSurface, nowSec = () => 0) {
  const data = entity?.data;
  if (!data || (entity.type !== 'prop' && entity.type !== 'debris')
    || data.packagedPropFile || data.assetRef || data.placeId || data.closedRefineryProp
    || data.everydaySpaceKit || data.roomOwner || data.hazardTotem || data.volatileBarrel
    || data.yardSlag || data.precompileProbe) return null;
  const mascot = entity.type === 'debris' && data.plants?.pl332 && numberedMascot(data);
  const match = mascot ? ['pl332Mascot', mascot] : bodies[entity.type].find(([flag, model]) => model.byKind
    ? data.parentType === 'story_prop' && data.storyPropKind === flag
    : data[flag] === true);
  if (!match) return null;
  const [flag, model] = match;
  const root = new THREE.Group();
  root.name = model.name;
  root.userData.kind = entity.type;
  root.userData.adventureProp = flag;
  const frame = new THREE.Group();
  const radius = entity.radius > 0 ? entity.radius : 1;
  frame.scale.setScalar(radius);
  frame.rotation.x = model.pitch || 0;
  frame.position.y = (model.depth || 0) * radius;
  root.add(frame);
  const paint = enamel(true);
  const body = new THREE.Mesh(adventureGeometry(flag, model.body), paint);
  body.name = model.name + ' body';
  body.castShadow = !model.depth;
  body.receiveShadow = true;
  frame.add(body);
  if (model.detail) {
    const fitting = new THREE.Mesh(adventureGeometry(flag + ':fitting' + (model.fittingKey ?? ''), model.detail),
      model.glow ? hotSurface(model.glow, .86) : paint);
    fitting.name = model.name + (model.glow ? ' light' : ' fitting');
    frame.add(fitting);
    if (model.pose) {
      root.userData.animated = true;
      fitting.userData.animated = true;
      // The data comes from the simulation. Shared meshes and materials
      // never store a lamp state, inscription, heat or latch position.
      const update = () => {
        model.pose(fitting, entity.data, nowSec());
        fitting.updateMatrixWorld(true);
      };
      update();
      fitting.onBeforeRender = update;
    }
  }
  return root;
}
