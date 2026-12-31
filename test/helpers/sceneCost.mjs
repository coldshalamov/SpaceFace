// Headless draw/light/instancing counter: what a frame would submit for the visible scene graph.
import * as THREE from 'three';

function visibleChain(o) { for (let n = o; n; n = n.parent) if (n.visible === false) return false; return true; }

export function countScene(scene) {
  const cost = { drawCalls: 0, pointLights: 0, instancedMeshes: 0 };
  scene.traverse(o => {
    if (o.isLight && o.isPointLight && visibleChain(o)) cost.pointLights++;
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !visibleChain(o)) return;
    if (!(o.layers.mask & 1)) return; // drawn inside another mesh, or not in view: never submitted by itself
    if (o.isInstancedMesh) { if (!(o.count > 0)) return; cost.instancedMeshes++; }
    const geo = o.geometry;
    if (geo && geo.drawRange && geo.drawRange.count === 0) return;
    cost.drawCalls += Array.isArray(o.material) && geo?.groups?.length ? geo.groups.length : 1;
  });
  return cost;
}
export { THREE };
