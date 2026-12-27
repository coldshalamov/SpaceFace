// The baked volume is in metre-space, following its world root through
// rebases. Keep exactly one active per location. No permanent GPU target.
import { Color, Data3DTexture, LinearFilter, Vector2, Vector3, Vector4 } from 'three';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { claimShadeRegion } from './shadeRegions.js';
import { WRECK_LIGHT_LAYOUTS } from './wreckLightLayout.js';
import { seatTube, tubeUniforms } from './tubeOcclusion.js';

export function emptyLightField() {
  const t = new Data3DTexture(new Uint8Array([0,0,0,255]), 1, 1, 1);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function decodeWreckLighting(bytes, spec) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  if (data.byteLength !== 4 * spec.size[0] * spec.size[1] * spec.size[2]) {
    throw new Error('Damaged wreck lighting data for '+spec.path);
  }
  return data;
}

export function mountWreckLighting(content, key, anchor, local = null) {
  const spec = WRECK_LIGHT_LAYOUTS[key];
  const texture = emptyLightField();
  texture.name = 'SF_Deadlights_' + key;
  const abort = new AbortController();
  const center = new Vector3(), extent = new Vector3(...spec.half);
  const gain = new Vector4(1,1,1,0);
  // A visiting ship should lose the sun before passing through the pools
  // from the practical lights. Distant rooms add no work to ordinary flight.
  const shade = key === 'infirmary' ? claimShadeRegion({
    id:'cryo:infirmary', halfExtents:{x:289,y:90,z:135},
    feather:50, broadFloor:.067, facetContrast:0,
  }) : null;
  // Light moving visitors from the same tubes and faulty circuit. These
  // are logical requests in the existing pool, never extra GPU lights.
  const workLights = [];
  if (shade && content?.registry) {
    for (let i=0;i<4;i++) {
      const [[x,y,z],,,,channel,power] = spec.lamps[i];
      const id = 'cryo:tube:'+i;
      const tube = content.registry.register(id,{
        type:'point', color:channel ? 0xb5ffe1 : 0xe1f9ff, range:112, decay:2,
        intensity:6140*power, priority:1, stationary:true,
      });
      if (tube) workLights.push({id,tube,x,y,z,channel,power});
    }
  }
  let lastX, lastY, lastZ, shaded;
  let loaded = false, retired = false, time = 0;
  let connected, serviceTime = 0;
  const volume = {
    id: 'nocturne-medium:' + key, center, radii:extent,
    density: key==='infirmary' ? .00082 : .00057,
    color:new Color(0xc6d3ce), anisotropy:.14, noise:.56, extinction:1,
    texture, gain, shade:tubeUniforms(),
  };
  const field = {
    texture, gain, ready:null,
    // Stable shader bindings even while the asset is decoding.
    uniforms: {
      uWreckLight:{ value:texture }, uCircuit:{ value:gain },
      uWreckCenter:{ value:center }, uWreckHalf:{ value:extent },
    },
    volume, relay:key==='vigilant' ? new Vector3() : null,
    evacuation:key==='vigilant' ? new Vector2(-90, -90) : null,
    present(dt, camera, reduced, synchronized, pilot, body) {
      if (retired) return;
      if (!anchor.parent) {
        volume.shade.sfHull.value.w = 0;
        if (shaded) {
          shade.update(center, false); shaded=false;
          for (const l of workLights) l.tube.enabled=false;
        }
        return;
      }
      anchor.getWorldPosition(center);
      center.x += spec.center[0] + (local?.x ?? 0);
      center.y += spec.center[1];
      center.z += spec.center[2] + (local?.z ?? 0);
      seatTube(volume.shade, spec, center, pilot, body);
      if (shade) {
        const active = anchor.visible && content?.probes?.enabled !== false
          && (!camera || center.distanceToSquared(camera.position)<1040*1040);
        if (active !== shaded || center.x!==lastX || center.y!==lastY || center.z!==lastZ) {
          shade.update(center, active);
          lastX=center.x; lastY=center.y; lastZ=center.z; shaded=active;
        }
      }
      if (!reduced) time += dt;
      const v = Math.max(0, Math.min(1,(Math.sin(time*.72+1.1)-.34)/.65));
      const fault = v*v*(3-2*v);
      gain.x = 1;
      gain.y = reduced || synchronized ? 1 : 1 - .93*fault*fault;
      gain.z = synchronized ? .06 : reduced ? .9 : .84 + .16*Math.sin(time*.84);
      gain.w = loaded ? 1 : 0;
      if (this.relay) {
        // The nine-hour dial follows the service bus after repair.
        // One sector per second. Reduced motion keeps a steady face.
        if (!synchronized) {
          this.relay.set(0,0,0);
          this.evacuation.set(-90,-90);
        } else {
          // Only a witnessed reconnection relights one compartment at
          // a time. A returning pilot sees a working route immediately.
          if (!connected) serviceTime = connected === false ? 0 : 9;
          if (reduced) serviceTime = Math.max(9,serviceTime);
          else serviceTime += dt;
          const phase = serviceTime * (2*Math.PI/9);
          if (reduced) this.relay.set(1,0,0);
          else this.relay.set(1,Math.cos(phase),Math.sin(phase));
          this.evacuation.set(reduced ? -90 : (serviceTime%9)*45-46, Math.min(350, serviceTime*106));
        }
        connected = !!synchronized;
      }
      for (const l of workLights) {
        l.tube.position.set(center.x+l.x,center.y+l.y-spec.center[1],center.z+l.z);
        l.tube.intensity = 6140*l.power*(l.channel ? gain.y : 1);
        l.tube.enabled = shaded;
      }
      // The overhead pilot sees the cut deck. Do not run a fog pass over
      // it, or over the empty sector when the wreck is behind the camera.
      if (!loaded || !camera || !anchor.visible || !content || content.media.length>=4) return;
      const view = camera.matrixWorldInverse.elements;
      if (Math.abs(view[6]) > .64 || center.distanceToSquared(camera.position) > 920*920) return;
      const behind = view[2]*center.x+view[6]*center.y+view[10]*center.z+view[14];
      if (behind > 370) return;
      content.media.push(volume);
    },
    dispose({disposeGpu=true}={}) {
      if (retired) return;
      retired=true;
      abort.abort();
      shade?.release();
      for (const l of workLights) {
        if (content.registry.get(l.id)===l.tube) content.registry.unregister(l.id);
      }
      gain.w=0;
      if(content?.wreck===field) content.wreck=null;
      if(disposeGpu) texture.dispose();
    },
  };
  if (content) content.wreck = field;
  field.ready=(async()=>{
    if(typeof document==='undefined' || typeof DecompressionStream!=='function') return;
    const response=await fetch(runtimeAssetUrl(spec.path.slice(1),import.meta.url),{ signal:abort.signal });
    if(!response.ok) throw Error(spec.path+' - HTTP '+response.status);
    const data=await decodeWreckLighting(await response.arrayBuffer(),spec);
    if(retired) return;
    // Replace the one-voxel neutral storage. The texture identity is retained
    // across asynchronous material compilation and GPU context restoration.
    texture.dispose();
    const [width,height,depth]=spec.size;
    texture.image={data,width,height,depth};
    texture.needsUpdate=true;
    loaded=true;
  })().catch(error=>{
    if(!retired) console.warn('[deadlights] Using local lamps only',error.message);
  });
  return field;
}
