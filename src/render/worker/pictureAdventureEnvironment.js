import * as THREE from 'three';
import { resolveLookLighting, resolveLookMoodId, resolveLookPost } from '../../data/lookMoods.js';
import { SECTOR_PALETTE_CLASSES, SECTORS } from '../../data/sectors.js';
import { resolveBackgroundComposition, resolveSectorVisualProfile } from '../../data/sectorVisualProfiles.js';
import { beginLookMood, updateLook } from '../look.js';
import { SHADOW_MAP_SIZE, SHADOW_ORTHO_EXTENT, shadowTexelWorldSize } from '../shadowCasterPolicy.js';
import { buildSignatureHeroAnchor, createSpaceBackground } from '../spaceBackground.js';
import { DEFAULT_ZOOM, tableShadowCasterRadius } from '../tabletopPolicy.js';
import { preparePictureFoundryEnvironment } from './pictureFoundryEnvironment.js';
import { createPictureSkyAdapters } from './pictureSkyAdapters.js';

const SKY_UPLOAD_BUDGET_MS = 4000;
const SKY_UPLOAD_POLL_MS = 16;
const sectorsById = new Map(SECTORS.map(sector => [sector.id, sector]));

/** One worker's Adventure sky, environmental reflection, and sector light rig. */
export function createPictureAdventureEnvironment({ scene, camera, renderer, settings, gpuTier, signal }) {
  const initialFog = scene.fog;
  const fog = new THREE.FogExp2(SECTOR_PALETTE_CLASSES.core.fog, SECTOR_PALETTE_CLASSES.core.fogDensity);
  const ambient = new THREE.AmbientLight();
  const key = new THREE.DirectionalLight();
  const rim = new THREE.DirectionalLight();
  const fill = new THREE.DirectionalLight();
  const lights = { ambient, key, rim, fill };
  const roots = [ambient, key, key.target, rim, fill];
  const lightOffset = new THREE.Vector3(60, 140, 40);
  const shadowX = new THREE.Vector3();
  const shadowY = new THREE.Vector3();
  const shadowZ = new THREE.Vector3();
  const shadowAxes = [shadowX, shadowY, shadowZ];
  const focus = new THREE.Vector3();
  const initialShadowEnabled = renderer.shadowMap.enabled;
  const initialShadowType = renderer.shadowMap.type;
  const context = renderer.getContext();
  const load = new AbortController();
  let shadowExtent;
  let selected;
  let status = 'pending';
  let sky;
  let skyLoad;
  let skyTimer;
  let skyReady = false;
  let ibl;
  let postProfile;
  let failureReason = null;
  let disposed = false;
  const opening = Promise.withResolvers();

  scene.fog = fog;
  scene.add(...roots);
  key.castShadow = settings?.video?.shadows !== false;
  renderer.shadowMap.enabled = key.castShadow;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  key.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  key.shadow.camera.near = 10;
  key.shadow.camera.far = 600;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.5;

  function fail(reason) {
    clearTimeout(skyTimer);
    failureReason = reason;
    status = 'failed';
    opening.resolve(false);
    return false;
  }

  function acceptPreparedEnvironment() {
    if (status === 'pending' && skyReady && ibl) {
      status = 'ready';
      opening.resolve(true);
    }
  }

  function configureSectorLighting(sector, profile) {
    const palette = sector.palette ?? SECTOR_PALETTE_CLASSES.core;
    const rig = resolveLookLighting(profile);
    for (const [channel, light] of Object.entries(lights)) {
      light.color.setHex(rig[`${channel}Color`] ?? palette[channel]);
      light.intensity = rig[channel];
    }
    fog.color.setHex(palette.fog);
    fog.density = palette.fogDensity;
    beginLookMood(resolveLookMoodId(profile), 0);
    postProfile = resolveLookPost(profile);

    lightOffset.set(60, 140, 40);
    key.target.position.set(0, 0, 0);
    rim.position.set(-70, 50, -60);
    fill.position.set(20, 30, 120);
    const ndc = profile.background?.composition?.signatureHero?.screenNdc;
    if (ndc) {
      const x = ndc[0] * 160;
      const z = -ndc[1] * 160;
      const reach = Math.hypot(x, z);
      lightOffset.set(x, reach > 40 ? reach * Math.tan(Math.PI / 4) : 96, z);
      rim.position.set(-x * 0.9, 96 * 0.45, -z * 0.9);
      fill.position.set(x * 0.7, -96 * 0.18, z * 0.7);
    }
    key.position.copy(lightOffset);
    shadowZ.copy(lightOffset).normalize();
    shadowX.set(shadowZ.z, 0, -shadowZ.x).normalize();
    // The ordinary chase shadow basis is degenerate for a directly overhead key.
    shadowY.crossVectors(shadowZ, shadowX);
  }

  function followShadow(playerLocal, cameraFrame) {
    if (!key.castShadow || !Number.isFinite(playerLocal?.x) || !Number.isFinite(playerLocal?.z)) return;
    const radius = cameraFrame && tableShadowCasterRadius(
      cameraFrame.displayedZoom ?? cameraFrame.zoom, camera.fov, camera.aspect, cameraFrame.tilt, SHADOW_ORTHO_EXTENT,
    );
    const extent = Math.max(80, Math.min(SHADOW_ORTHO_EXTENT, Math.round(radius ?? SHADOW_ORTHO_EXTENT)));
    if (extent !== shadowExtent) {
      const shadowCamera = key.shadow.camera;
      shadowCamera.left = shadowCamera.bottom = -extent;
      shadowCamera.right = shadowCamera.top = extent;
      shadowCamera.updateProjectionMatrix();
      shadowExtent = extent;
    }
    const texel = shadowTexelWorldSize(extent, key.shadow.mapSize.x);
    focus.set(playerLocal.x, 0, playerLocal.z);
    key.target.position.copy(focus);
    for (const axis of shadowAxes) {
      const projection = focus.dot(axis);
      key.target.position.addScaledVector(axis, Math.round(projection / texel) * texel - projection);
    }
    key.position.copy(key.target.position).add(lightOffset);
  }

  function prepareIbl() {
    preparePictureFoundryEnvironment(renderer, scene, load.signal).then(prepared => {
      if (disposed) prepared.dispose();
      else {
        ibl = prepared;
        acceptPreparedEnvironment();
      }
    }, error => {
      if (!disposed) fail(error?.message ?? 'Adventure reflection environment failed');
    });
  }

  function retireSky() {
    clearTimeout(skyTimer);
    skyLoad?.abort();
    skyLoad = null;
    const oldSky = sky;
    sky = null;
    oldSky?.dispose();
  }

  function prepareSky(sector, profile, seed) {
    const skyState = {
      meta: { seed }, settings, camera: { zoom: DEFAULT_ZOOM }, mode: 'loading',
      render: { gpu: { tier: gpuTier || 'integrated' } },
    };
    skyLoad = new AbortController();
    const composition = resolveBackgroundComposition(profile);
    const fixedRingedPlanet = composition.planetChance === 0
      && composition.signatureHero?.kind === 'planet' && composition.signatureHero.ring === true;
    sky = createSpaceBackground(scene, skyState, {
      renderer, camera, fixedRingedPlanet, ...createPictureSkyAdapters(skyLoad.signal),
    });
    // The signature hero can start off camera. Its texture must still be
    // resident before a flight pan or zoom first admits the sprite.
    const fixedPlanetMap = fixedRingedPlanet
      ? sky.paintedPlanets.get(buildSignatureHeroAnchor(composition, null, null, seed, sector.id))
      : null;
    if (fixedRingedPlanet && !fixedPlanetMap?.userData.paintedPlanet) {
      return fail('Adventure signature planet has no authored texture');
    }
    sky.camX = camera.position.x;
    sky.camZ = camera.position.z;
    sky.onSectorEnter(sector, profile);
    const lanes = [sky.deepSkyPlates, sky.deepSkyBases];
    const uploadedPlanets = new Set();
    const started = performance.now();

    function step() {
      if (disposed || status === 'failed') return;
      try {
        if (context.isContextLost()) return fail('Adventure sky context lost');
        if (performance.now() - started >= SKY_UPLOAD_BUDGET_MS) return fail('Adventure sky upload timed out');
        const result = sky.completeOpeningSky();
        if (result === 'failed') return fail('Adventure sector plate or sky base failed');
        const lane = lanes.find(item => item?.transitioning);
        if (result === 'pending') {
          if (lane?.pump({ beforeFlight: true })) context.flush();
        } else {
          // The shared plate gate does not cover the painted planet actually selected by
          // Adventure. Its atlas view exists before its shared image Source has decoded.
          const planets = sky.planets;
          const painted = sky.paintedPlanets;
          if ((fixedRingedPlanet || planets.length) && painted?.failed) return fail('Adventure painted planet atlas failed');
          const needsFixedPlanet = fixedPlanetMap && !uploadedPlanets.has(fixedPlanetMap);
          const missing = planets.find(planet => !uploadedPlanets.has(planet.mat.map));
          if (!needsFixedPlanet && !missing) {
            skyState.mode = 'flight';
            skyReady = true;
            acceptPreparedEnvironment();
            return;
          }
          const texture = needsFixedPlanet ? fixedPlanetMap : missing.mat.map;
          if (!texture?.userData.paintedPlanet) return fail('Adventure planet has no authored texture');
          if (texture.image?.width > 0 && texture.image?.height > 0) {
            renderer.initTexture(texture);
            const upload = renderer.properties.get(texture);
            if (!upload.__webglTexture || upload.__version !== texture.version) {
              return fail('Adventure painted planet upload failed');
            }
            context.flush();
            uploadedPlanets.add(texture);
          }
        }
        skyTimer = setTimeout(step, SKY_UPLOAD_POLL_MS);
      } catch (error) {
        fail(error?.message ?? 'Adventure authored sky failed');
      }
    }
    step();
  }

  async function prepare(adventureScene) {
    if (disposed || signal.aborted || context.isContextLost()) return fail('Adventure environment inactive');
    const { sectorId, enterSerial, seed } = adventureScene ?? {};
    const sector = sectorsById.get(sectorId);
    if (!sector || !Number.isSafeInteger(enterSerial) || enterSerial < 0 || !Number.isSafeInteger(seed)) {
      return fail('Invalid Adventure sector identity');
    }
    if (selected) {
      if (selected.sectorId !== sectorId || selected.enterSerial !== enterSerial || selected.seed !== seed) return false;
      return opening.promise;
    }
    if (status === 'failed') return false;
    try {
      selected = { sectorId, enterSerial, seed };
      const profile = resolveSectorVisualProfile(sector);
      configureSectorLighting(sector, profile);
      if (key.castShadow) followShadow({ x: 0, z: 0 });
      prepareIbl();
      prepareSky(sector, profile, seed);
    } catch (error) {
      return fail(error?.message ?? 'Adventure environment setup failed');
    }
    return opening.promise;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    opening.resolve(false);
    signal.removeEventListener('abort', dispose);
    load.abort();
    try { retireSky(); }
    finally {
      try { ibl?.dispose(); }
      finally {
        scene.remove(...roots);
        for (const light of Object.values(lights)) light.dispose();
        if (scene.fog === fog) scene.fog = initialFog;
        renderer.shadowMap.enabled = initialShadowEnabled;
        renderer.shadowMap.type = initialShadowType;
      }
    }
  }

  signal.addEventListener('abort', dispose, { once: true });
  if (signal.aborted) dispose();
  return {
    prepare,
    update(dt, time, playerLocal, cameraFrame) {
      if (disposed || status !== 'ready' || context.isContextLost()) return false;
      // A later atlas fault must not be presented as authored sky if the ordinary
      // background tries to replace a painted planet with its baked fallback.
      if (sky.planets.length && sky.paintedPlanets?.failed) {
        fail('Adventure painted planet atlas failed');
        return false;
      }
      followShadow(playerLocal, cameraFrame);
      updateLook(dt);
      sky.update(dt, time, camera.position);
      if (sky.planets.some(planet => !planet.mat.map?.userData.paintedPlanet
        || !(planet.mat.map.image?.width > 0 && planet.mat.map.image?.height > 0))) {
        fail('Adventure painted planet texture is unavailable');
        return false;
      }
      return true;
    },
    resize() { sky?.onResize(); },
    get postProfile() { return postProfile; },
    get failureReason() { return failureReason; },
    dispose,
  };
}
