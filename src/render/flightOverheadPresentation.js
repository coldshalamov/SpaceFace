/**
 * Nozzle cooldown light, and the drift slipstream state the audio hiss reads.
 *
 * The light is one warm pool under the player's bells so nearby rock and dock faces pick up the
 * cooldown.
 *
 * The drawn cold-gas slipstream ribbons that used to live here are removed. They were two white
 * eight-segment strips with a sine curl, laid off the hull along the slide, and they read as a
 * cartoon smell-line trailing the ship, not as engine gas (owner, 2026-09-22). The slipstream
 * STATE is still published every frame, because audioSystem keys its drift hiss off it.
 */

import * as THREE from 'three';
import { globalShipMicroMotion } from './shipMicroMotion.js';
import { createSceneLight } from './nocturne/bridge.js';
import { sampleBellThermal, writeSlipstreamState } from '../presentation/flightOverheadMath.js';

export function createFlightOverheadPresentation(scene) {
  const bellSample = { r: 0, g: 0, b: 0, intensity: 0 };
  // A logical light on the shared pool (src/render/dynamicLightPool.js); it never mounts a GPU light.
  const light = createSceneLight(scene, 'engine:cooldown', 'point', { color: 0xfff1e0, range: 26, priority: 1 });
  light.name = 'nozzle-cooldown-light';
  light.visible = true;
  // The Hitch's warm key light: one more logical entry on the same pool, so rocks, plates and the
  // deck near the ship flare warm as it passes. Same class as the cooldown pool, below every event flash, so explosions always win a GPU slot.
  const keyLight = createSceneLight(scene, 'player:key', 'point', { color: 0xffd9a0, range: 120, priority: 1 });
  keyLight.name = 'player-key-light';
  keyLight.visible = true;
  keyLight.intensity = 0;

  return {
    light,
    keyLight,
    sync(entity, mesh, _dt, state, a11y) {
      const flashReduce = !!(a11y && a11y.reducedFlash);
      const rec = entity && entity.id != null ? globalShipMicroMotion.peekRecord(entity.id) : null;
      const slip = rec && rec.slipstream;
      writeSlipstreamState(state, !!(slip && slip.active), slip ? slip.intensity : 0);

      if (entity && mesh && mesh.position) {
        keyLight.position.set(mesh.position.x, 2.5, mesh.position.z);
        keyLight.intensity = flashReduce ? 0.6 : 1.2;
      } else {
        keyLight.intensity = 0;
      }

      const heat = rec && Number.isFinite(rec.bellHeat) ? rec.bellHeat : 0;
      const sample = sampleBellThermal(heat, bellSample);
      const lit = sample.intensity > 0.02 && entity && mesh;
      if (!lit) {
        light.intensity = 0;
        return;
      }
      const meshYaw = mesh.rotation && Number.isFinite(mesh.rotation.y) ? mesh.rotation.y : null;
      const radius = Number.isFinite(entity.radius) && entity.radius > 0 ? entity.radius : 6;
      const aft = radius * 0.82;
      // Root yaw is minus the heading. Three.js local +X is forward, so aft is
      // (-cos yaw, +sin yaw). A bare sim heading still uses (-cos, -sin).
      let aftX;
      let aftZ;
      if (meshYaw != null) {
        aftX = -Math.cos(meshYaw) * aft;
        aftZ = Math.sin(meshYaw) * aft;
      } else {
        const heading = Number.isFinite(entity.rot) ? entity.rot : 0;
        aftX = -Math.cos(heading) * aft;
        aftZ = -Math.sin(heading) * aft;
      }
      light.position.set(mesh.position.x + aftX, 1.35, mesh.position.z + aftZ);
      light.color.setRGB(sample.r, sample.g, sample.b);
      light.intensity = sample.intensity * (flashReduce ? 0.22 : 0.85);
      light.distance = 18 + radius * 1.4;
    },

    dispose() {
      light.dispose();
      keyLight.dispose();
    },
  };
}
