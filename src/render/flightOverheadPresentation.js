/**
 * The Hitch's key light, nozzle cooldown light and drift slipstream state for the audio hiss.
 *
 * The drawn cold-gas slipstream ribbons that used to live here are removed. They were two white
 * eight-segment strips with a sine curl, laid off the hull along the slide, and they read as a
 * cartoon smell-line trailing the ship, not as engine gas (owner, 2026-09-22). The slipstream
 * STATE is still published every frame, because audioSystem keys its drift hiss off it.
 */

import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { globalShipMicroMotion } from './shipMicroMotion.js';
import { createSceneLight } from './nocturne/bridge.js';
import { foundryGroundEventSpec } from './arenaSets/foundryEventLight.js';
import { sampleBellThermal, writeSlipstreamState } from '../presentation/flightOverheadMath.js';

// Foundry caches the splats by spec identity. Reuse both accessibility variants across frames.
const PLAYER_KEY_GROUND = Object.freeze(foundryGroundEventSpec('player_key'));
const PLAYER_KEY_GROUND_REDUCED = Object.freeze(foundryGroundEventSpec('player_key', null, { intensityScale: 0.5 }));
const FEED_GROUND = Object.freeze(foundryGroundEventSpec('pilot_feed'));
const FEED_GROUND_REDUCED = Object.freeze(foundryGroundEventSpec('pilot_feed', null, { intensityScale: 0.5 }));
const PLAYER_KEY_INTENSITY = 580.8;

export function createFlightOverheadPresentation(scene) {
  const bellSample = { r: 0, g: 0, b: 0, intensity: 0 };
  // Both logical lights use the scene's fixed pool (src/render/dynamicLightPool.js).
  const light = createSceneLight(scene, 'engine:cooldown', 'point', { color: 0xfff1e0, range: 26, priority: 1 });
  light.name = 'nozzle-cooldown-light';
  light.visible = true;
  const playerKey = createSceneLight(scene, 'player:key', 'point', { color: PLAYER_KEY_GROUND.colorHex, range: 60, priority: 1 });
  const playerKeySource = playerKey._nocturneSource;

  return {
    light,
    sync(entity, mesh, _dt, state, a11y) {
      const flashReduce = !!(a11y && a11y.reducedFlash);
      // The Foundry floor sees pooled points as well. Use its splat alone for the Hitch's light.
      const hall = state?.run?.kind === 'survival' && state.run.arenaId === FOUNDRY_ARENA_ID;
      playerKeySource.enabled = !hall;
      playerKeySource.ground = hall ? (flashReduce ? FEED_GROUND_REDUCED : FEED_GROUND)
        : (flashReduce ? PLAYER_KEY_GROUND_REDUCED : PLAYER_KEY_GROUND);
      if (mesh) {
        playerKey.position.set(mesh.position.x, (mesh.position.y || 0) + FEED_GROUND.emitterY, mesh.position.z);
        playerKey.intensity = flashReduce ? PLAYER_KEY_INTENSITY * 0.5 : PLAYER_KEY_INTENSITY;
      } else {
        playerKey.intensity = 0;
      }
      const rec = entity && entity.id != null ? globalShipMicroMotion.peekRecord(entity.id) : null;
      const slip = rec && rec.slipstream;
      writeSlipstreamState(state, !!(slip && slip.active), slip ? slip.intensity : 0);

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
      // Use the drawn nose angle. On a climb the bells are below the
      // centre of mass, even after the pilot rolls on the forward axis.
      const pitch = mesh.userData?.hull?.rotation?.z ?? entity.pitch ?? 0;
      const run = aft * Math.cos(pitch);
      const yaw = meshYaw ?? -(entity.rot || 0);
      light.position.set(mesh.position.x - Math.cos(yaw) * run,
        (mesh.position.y || 0) + 1.35 - aft * Math.sin(pitch), mesh.position.z + Math.sin(yaw) * run);
      light.color.setRGB(sample.r, sample.g, sample.b);
      light.intensity = sample.intensity * (flashReduce ? 0.22 : 0.85);
      light.distance = 18 + radius * 1.4;
    },

    dispose() {
      light.dispose();
      playerKey.dispose();
    },
  };
}
