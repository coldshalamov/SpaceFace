// A strip of daylight at the fracture separates the two surviving vaults.
// The ship is fixed at zero yaw, scale one. Centres are in the same local
// flight coordinates as its collision corridor. The site owns the lamps
// only while its model and presentation sockets are actually on the scene.
import { Vector3 } from 'three';
import { claimShadeRegion } from './shadeRegions.js';

export const VIGIL = Object.freeze({
  profile:'derelict',
  lights:[
    { id:'hangar', profile:'vigil_work', offset:[-251,46,-64], aim:[-210,-46,-10] },
    { id:'sickbay', profile:'vigil_work', offset:[-187,36,18], aim:[-155,-43,-89] },
    { id:'evacuation', profile:'emergency', offset:[-59,-6,13], range:118, intensity:6400, priority:2 },
    { id:'records', profile:'vigil_work', offset:[97,34,-95], aim:[133,-42,12] },
    { id:'relay', profile:'work_cyan', offset:[214,39,18], range:141, intensity:4300 },
  ],
  medium:false,
});

export function vigilFor(root, data) {
  if (data?.worldSiteId !== 'world_site_wreck_cathedral' || data.placeId !== 'place_landmark_wreck_cathedral'
      || data.nocturne != null || data.lightFixture === false || !root) return null;
  for (const child of root.children) {
    if (child.visible && child.userData.worldSitePresentationController) return VIGIL;
  }
  return null;
}

export function vigilShadow() {
  const pockets = [[-155,140],[142,152]].map(([x,half])=>({
    center: new Vector3(), offset:x,
    region: claimShadeRegion({ id:'vigil:'+x, halfExtents:{x:half,y:104,z:121},
      feather:43, broadFloor:.038, facetContrast:0 }),
  }));
  let lastX, lastY, lastZ, live;
  return {
    update({x,y,z}, enabled) {
      if(x===lastX && y===lastY && z===lastZ && enabled===live) return;
      lastX=x; lastY=y; lastZ=z; live=enabled;
      for(const item of pockets) item.region.update(item.center.set(x+item.offset,y-7,z-37),enabled);
    },
    release() { for (const item of pockets) item.region.release(); },
  };
}
