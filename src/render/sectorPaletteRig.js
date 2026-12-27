// The mounted key, rim and hemisphere stay in the scene across sector
// changes. Ambient and fill are authored channels folded into the hemisphere.
import { Color, DirectionalLight, FogExp2, HemisphereLight, Vector3 } from 'three';
import { SECTOR_KEY_OFFSET } from './rendererShared.js';
import { setLookKeyAngle } from './look.js';
import { easeSectorTransition, SECTOR_VISUAL_TRANSITION_SECONDS as DURATION } from './sectorVisualTransition.js';

const SECTOR_RIM_POSITION = { x: -70, y: 50, z: -60 };
const SECTOR_LIGHT_INTENSITIES = { ambient: 0.85, key: 1.7, rim: 0.7, fill: 0.35 };
const CHANNELS = ['ambient', 'key', 'rim', 'fill'];

export function mountSectorLights(scene, palette) {
  scene.fog = new FogExp2(palette.fog, palette.fogDensity);
  const ambient = { color: new Color(palette.ambient), intensity: SECTOR_LIGHT_INTENSITIES.ambient };
  const key = new DirectionalLight(palette.key, SECTOR_LIGHT_INTENSITIES.key);
  key.position.copy(SECTOR_KEY_OFFSET);
  scene.add(key);
  const rim = new DirectionalLight(palette.rim, SECTOR_LIGHT_INTENSITIES.rim);
  rim.position.copy(SECTOR_RIM_POSITION);
  scene.add(rim);
  const fill = { color: new Color(palette.fill), intensity: SECTOR_LIGHT_INTENSITIES.fill };
  const hemisphere = new HemisphereLight(0xffffff, 0xffffff, 1);
  hemisphere.name = 'SF_SectorHemisphere';
  scene.add(hemisphere);
  return { ambient, key, rim, fill, hemisphere };
}

const HEMI_FILL_SKY = 0.18;
const HEMI_FILL_GROUND = 0.82;
const HEMI_AMBIENT_GROUND = 0.55;
const HEMI_PLANET_SKY = 0.35;
function foldSectorRigHemisphere(rig) {
  const { ambient, fill, hemisphere } = rig.lights;
  if (!hemisphere) return;
  const a = ambient.intensity, f = fill.intensity;
  const planet = rig.planetLight;
  const pi = planet && planet.visible !== false ? Math.max(0, planet.intensity || 0) : 0;
  const pr = pi > 0 ? planet.color.r * pi : 0;
  const pg = pi > 0 ? planet.color.g * pi : 0;
  const pb = pi > 0 ? planet.color.b * pi : 0;
  hemisphere.color.setRGB(
    ambient.color.r * a + fill.color.r * f * HEMI_FILL_SKY + pr * HEMI_PLANET_SKY,
    ambient.color.g * a + fill.color.g * f * HEMI_FILL_SKY + pg * HEMI_PLANET_SKY,
    ambient.color.b * a + fill.color.b * f * HEMI_FILL_SKY + pb * HEMI_PLANET_SKY);
  hemisphere.groundColor.setRGB(
    ambient.color.r * a * HEMI_AMBIENT_GROUND + fill.color.r * f * HEMI_FILL_GROUND + pr,
    ambient.color.g * a * HEMI_AMBIENT_GROUND + fill.color.g * f * HEMI_FILL_GROUND + pg,
    ambient.color.b * a * HEMI_AMBIENT_GROUND + fill.color.b * f * HEMI_FILL_GROUND + pb);
  hemisphere.intensity = 1;
}

export function createSectorPaletteRig(scene, ambientLight, keyLight, rimLight, fillLight, hemisphere = null) {
  const rig = {
    scene,
    lights: { ambient: ambientLight, key: keyLight, rim: rimLight, fill: fillLight, hemisphere },
    keyOffset: keyLight.position.clone().sub(keyLight.target.position),
    rimPosition: rimLight.position.clone(),
    palette: null, lighting: null, skyAngle: null,
    blendKey: false,
    fold() { foldSectorRigHemisphere(rig); },
    start: createSectorPaletteFrame(),
    target: createSectorPaletteFrame(),
    elapsed: 0,
    active: false,
  };
  writeRigToSectorPaletteFrame(rig.start, rig);
  writeRigToSectorPaletteFrame(rig.target, rig);
  foldSectorRigHemisphere(rig);
  return rig;
}

function setDirections(rig, t = null) {
  const { start, target, keyOffset, rimPosition } = rig;
  if (t === null) {
    keyOffset.copy(target.keyOffset);
    rimPosition.copy(target.rimPosition);
  } else {
    keyOffset.lerpVectors(start.keyOffset, target.keyOffset, t);
    rimPosition.lerpVectors(start.rimPosition, target.rimPosition, t);
  }
  if (rig.lookKeyOffset) return; // Lagrange's mounted core aims the lights itself.
  const { key, rim } = rig.lights;
  key.position.copy(key.target.position).add(keyOffset);
  rim.position.copy(rimPosition);
}

function createSectorPaletteFrame() {
  return {
    keyOffset: new Vector3(),
    rimPosition: new Vector3(),
    colors: {
      ambient: new Color(), key: new Color(), rim: new Color(), fill: new Color(), fog: new Color(),
    },
    intensities: { ambient: 0, key: 0, rim: 0, fill: 0 },
    fogDensity: 0,
  };
}

function writeRigToSectorPaletteFrame(frame, rig) {
  frame.keyOffset.copy(rig.keyOffset);
  frame.rimPosition.copy(rig.rimPosition);
  for (const channel of CHANNELS) {
    const light = rig.lights[channel];
    frame.colors[channel].copy(light.color);
    frame.intensities[channel] = light.intensity;
  }
  frame.colors.fog.copy(rig.scene.fog.color);
  frame.fogDensity = rig.scene.fog.density;
}

// Palette identity alone cannot identify a rig. Two sectors may share a
// palette and author completely different key/fill ratios and sky directions.
export function retargetSectorPalette(rig, palette, lighting, skyAngle, blend) {
  if (palette === rig.palette && lighting === rig.lighting && skyAngle === rig.skyAngle) return false;
  rig.palette = palette;
  rig.lighting = lighting;
  rig.blendKey = blend && (skyAngle != null || rig.skyAngle != null || (rig.active && rig.blendKey));
  rig.skyAngle = skyAngle;
  writeRigToSectorPaletteFrame(rig.start, rig);
  const target = rig.target;
  for (const channel of CHANNELS) {
    const hex = lighting && Number(lighting[channel + 'Color']);
    const intensity = lighting && Number(lighting[channel]);
    target.colors[channel].setHex(Number.isFinite(hex) ? Math.floor(hex) & 0xffffff : palette[channel]);
    target.intensities[channel] = Number.isFinite(intensity) && intensity >= 0
      ? intensity : SECTOR_LIGHT_INTENSITIES[channel];
  }
  target.colors.fog.setHex(palette.fog);
  target.fogDensity = palette.fogDensity;
  rig.elapsed = 0;
  rig.active = true;
  return true;
}

export function aimSectorPalette(rig, ndc, tilt, snap, skyFill = true) {
  const { target, skyAngle } = rig;
  target.keyOffset.copy(SECTOR_KEY_OFFSET);
  target.rimPosition.copy(SECTOR_RIM_POSITION);
  if (ndc) {
    const x = ndc[0] * 160, z = -ndc[1] * 160;
    const reach = Math.hypot(x, z);
    target.keyOffset.set(x, reach > 40 ? reach : 96, z);
  }
  setLookKeyAngle(target, skyAngle, skyFill ? rig.palette.nebulaTint : null, tilt);
  if (ndc || skyAngle != null) {
    target.rimPosition.set(-target.keyOffset.x * 0.9, 96 * 0.45, -target.keyOffset.z * 0.9);
  }
  if (!rig.blendKey) setDirections(rig);
  if (skyAngle != null && snap) {
    rig.active = false;
    applyPalette(rig, null);
  }
}

function applyPalette(rig, t) {
  const { start, target, lights } = rig;
  const fog = rig.scene.fog;
  // Land exactly on the target, even when the interpolation would round away.
  for (let i = 0; i < CHANNELS.length; i++) {
    const c = CHANNELS[i];
    const light = lights[c];
    if (t === null) {
      light.color.copy(target.colors[c]);
      light.intensity = target.intensities[c];
    } else {
      light.color.lerpColors(start.colors[c], target.colors[c], t);
      const initial = start.intensities[c];
      light.intensity = initial + (target.intensities[c] - initial) * t;
    }
  }
  if (t === null) {
    fog.color.copy(target.colors.fog);
    fog.density = target.fogDensity;
  } else {
    fog.color.lerpColors(start.colors.fog, target.colors.fog, t);
    fog.density = start.fogDensity + (target.fogDensity - start.fogDensity) * t;
  }
  foldSectorRigHemisphere(rig);
}

export function advanceSectorPalette(rig, planetLight, frameDt) {
  rig.planetLight = planetLight;
  if (!rig.active) return foldSectorRigHemisphere(rig);
  const dt = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
  rig.elapsed = Math.min(DURATION, rig.elapsed + dt);
  // A final copy is distinct from a blend that rounds up to one.
  const done = rig.elapsed >= DURATION;
  const t = done ? null : easeSectorTransition(rig.elapsed / DURATION);
  if (rig.blendKey) setDirections(rig, t);
  rig.active = !done;
  applyPalette(rig, t);
}
