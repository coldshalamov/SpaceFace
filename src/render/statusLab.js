// Standalone presentation fixtures. The game never imports this module.
// URL: status-lab.html?preset=burning-ship-1&t=1.2
// A supplied t advances the fixture at exactly 60 Hz and then holds the image.

export const STATUS_LAB_HZ = 60;
import { ENEMY_BY_ID } from '../data/enemies.js';
export const STATUS_LAB_PRESETS = Object.freeze([
  'burning-ship-1', 'burning-ship-3', 'burning-rock-thrown', 'ionized-ship',
  'cryo-ship', 'brazier-rest', 'brazier-towed', 'arc-coil-towed',
]);

export const POWER_LAB_PRESETS = Object.freeze([
  'pull-yank', 'pull-hold', 'shove-punch', 'pin-land', 'pin-hold',
  'bomb-stuck', 'bomb-detonate', 'plow-capture', 'plow-turn', 'plow-launch',
]);
export const ALL_STATUS_LAB_PRESETS = Object.freeze([...STATUS_LAB_PRESETS, ...POWER_LAB_PRESETS]);
export const POWER_FILMSTRIP_OFFSETS = Object.freeze([0, 0.1, 0.2, 0.35, 0.5, 0.8]);

const PRESETS = Object.freeze({
  'pull-yank': Object.freeze({ name: 'pull-yank', label: '1 Pull · yank', kind: 'power', power: 'pull', time: 0.05 }),
  'pull-hold': Object.freeze({ name: 'pull-hold', label: '1 Pull · hold', kind: 'power', power: 'pull', time: 1.25 }),
  'shove-punch': Object.freeze({ name: 'shove-punch', label: '2 Shove · punch', kind: 'power', power: 'shove', time: 1 / 60 }),
  'pin-land': Object.freeze({ name: 'pin-land', label: '3 Pin · bolt and landing', kind: 'power', power: 'pin', time: 1 / 60 }),
  'pin-hold': Object.freeze({ name: 'pin-hold', label: '3 Pin · hold', kind: 'power', power: 'pin', time: 0.5 }),
  'bomb-stuck': Object.freeze({ name: 'bomb-stuck', label: '4 Bomb · stuck charge', kind: 'power', power: 'bomb', time: 1.3 }),
  'bomb-detonate': Object.freeze({ name: 'bomb-detonate', label: '4 Bomb · detonation', kind: 'power', power: 'bomb', time: 1.6 }),
  'plow-capture': Object.freeze({ name: 'plow-capture', label: '5 Plow · 25 rocks', kind: 'power', power: 'plow', time: 0.05 }),
  'plow-turn': Object.freeze({ name: 'plow-turn', label: '5 Plow · 90° turn', kind: 'power', power: 'plow', time: 1.0 }),
  'plow-launch': Object.freeze({ name: 'plow-launch', label: '5 Plow · launch', kind: 'power', power: 'plow', time: 5 }),
  'burning-ship-1': Object.freeze({ name: 'burning-ship-1', label: 'Burning · 1 stack', kind: 'ships', statusId: 'status_burning', stacks: 1, time: 1.2 }),
  'burning-ship-3': Object.freeze({ name: 'burning-ship-3', label: 'Burning · 3 stacks', kind: 'ships', statusId: 'status_burning', stacks: 3, time: 1.2 }),
  'burning-rock-thrown': Object.freeze({ name: 'burning-rock-thrown', label: 'Thrown burning rock · 300 WU/s', kind: 'rock', statusId: 'status_burning', stacks: 1, time: 1.2 }),
  'ionized-ship': Object.freeze({ name: 'ionized-ship', label: 'Ionized · 0.4 s', kind: 'ships', statusId: 'status_ionized', stacks: 1, time: 0.2 }),
  'cryo-ship': Object.freeze({ name: 'cryo-ship', label: 'Cryo lock', kind: 'ships', statusId: 'status_cryo_lock', stacks: 1, time: 0.8 }),
  'brazier-rest': Object.freeze({ name: 'brazier-rest', label: 'Fire Brazier · at rest', kind: 'fire', towed: false, time: 1.2 }),
  'brazier-towed': Object.freeze({ name: 'brazier-towed', label: 'Fire Brazier · towed wake', kind: 'fire', towed: true, time: 3 }),
  'arc-coil-towed': Object.freeze({ name: 'arc-coil-towed', label: 'Arc Coil · towed', kind: 'arc', towed: true, time: 3 }),
});

export function resolveStatusLabPreset(name = STATUS_LAB_PRESETS[0]) {
  const preset = PRESETS[name];
  if (!preset) throw new RangeError(`Unknown status-lab preset: ${name}`);
  return preset;
}

export function statusLabTickAt(seconds) {
  const time = Number(seconds);
  if (!Number.isFinite(time) || time < 0 || time > 60) throw new RangeError('Status lab time must be between 0 and 60 seconds');
  return Math.round(time * STATUS_LAB_HZ);
}

/** A 400 WU circular arc over six seconds, sampled by the fixture's tick clock. */
export function statusLabTowPosition(tick) {
  const angle = Math.min(1, Math.max(0, tick / (6 * STATUS_LAB_HZ))) * 2;
  return { x: 200 * Math.sin(angle), z: 200 * (1 - Math.cos(angle)) };
}

/** The live factory freezes loose-body roots; a lab pose write must commit that matrix too. */
export function updateStatusLabBodyPose(root, entity) {
  root.position.set(entity.pos.x, Number.isFinite(entity.pos.y) ? entity.pos.y : 0, entity.pos.z);
  root.rotation.y = -entity.rot;
  root.updateMatrix();
  root.updateMatrixWorld(true);
}

/** Measure the built visual before placing it, using the caller's real Three.js bounds scratch. */
export function statusLabVisualBounds(root, bounds, size, center) {
  root.updateMatrixWorld(true);
  bounds.setFromObject(root);
  bounds.getSize(size);
  bounds.getCenter(center);
  return { size: size.toArray(), center: center.toArray() };
}

export async function bootStatusLab() {
  // Literal real-module imports remain visible to the lab's contract test. Loading them here
  // keeps the preset resolver useful to Node capture tooling without a DOM or a GPU.
  const [THREE, shipData, enemyData, combatData, hazardData, events, bloomModule, materialLibrary,
    textures, assets, factory, shipAssets, truth, mounts, environment, look, foundry, cameraOwner,
    cameraPolicy, attached, matterModule, arcModule, clock] = await Promise.all([
    import('three'),
    import('../data/ships.js'),
    import('../data/enemies.js'),
    import('../data/combatDefs.js'),
    import('../data/hazardTotems.js'),
    import('../core/eventBus.js'),
    import('./bloom.js'),
    import('./materialLibrary.js'),
    import('./canvasTextures.js'),
    import('./assetLoader.js'),
    import('./visualFactory.js'),
    import('./partsLibrary.js'),
    import('../data/modelTruth.js'),
    import('../data/modelTruthMounts.js'),
    import('./foundryEnvironment.js'),
    import('../data/lookMoods.js'),
    import('../data/foundryHall.js'),
    import('./camera.js'),
    import('./tabletopPolicy.js'),
    import('./statusAttachedVfx.js'),
    import('./vfx/statusMatterVfx.js'),
    import('./vfx/hazardArcVfx.js'),
    import('./worldFrame.js'),
  ]);
  const fireModule = await import('./vfx/hazardFireVfx.js');
  const [powerScenario, powerModule, weaponModule, powerShared, rockPool, foundrySet, plumeModule, plumeRecipes, pinLook] = await Promise.all([
    import('../testing/powersScenario.js'), import('./vfx/kit/powerFx.js'), import('./weapons/presenter.js'),
    import('./vfx/kit/powerVisualShared.js'), import('./asteroidInstancePool.js'), import('./arenaSets/foundrySet.js'),
    import('./thruster/systems/continuousPlume.js'), import('./thruster/recipes/registry.js'), import('./vfx/kit/powerPinBomb.js'),
  ]);
  // These are the same input and force owners used by the shared simulation fixture.
  await Promise.all([import('../systems/powerVerbs.js'), import('../systems/plow.js'), import('../systems/fields.js')]);
  const canvas = document.getElementById('status-lab-canvas');
  const loading = document.getElementById('lab-loading');
  const select = document.getElementById('lab-preset');
  const caption = document.getElementById('lab-caption');
  const clockLabel = document.getElementById('lab-clock');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(1);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080b10);
  scene.environmentIntensity = look.LOOK_BASE.surface.sceneEnv;
  const bus = events.createBus();
  // These synthetic statuses belong only to the stand-alone status fixtures.
  const fixtureCombat = { entities: Object.create(null) };
  const statusState = {
    tick: 0, simTime: 0, playerId: 1, entities: new Map(), entityList: [],
    combat: fixtureCombat,
    camera: { zoom: cameraPolicy.CHASE_ZOOM_DEFAULT, tilt: 60 },
    settings: { video: { fov: 50 }, accessibility: {} },
    render: { meshes: new Map(), interpolationAlpha: 1 },
  };
  let state = statusState;
  const camera = cameraOwner.createChaseCamera(state, window).obj;
  const baseCameraOffset = camera.position.clone();
  const bloom = bloomModule.createBloom(renderer, window.innerWidth, window.innerHeight);
  bloom.setOptions({ enabled: true, strength: bloomModule.DEFAULT_BLOOM_STRENGTH, threshold: 1, exposure: 1, aces: 1, grain: 0 });
  const textureCache = new Map();
  materialLibrary.configureMaterialLibrary({
    cache: (key, make) => {
      if (!textureCache.has(key)) textureCache.set(key, make());
      return textureCache.get(key);
    },
    hullPanel: textures.makeHullPanelTexture,
    hullNormal: textures.makeHullNormalMap,
    greeble: textures.makeGreebleTexture,
    noise: textures.makeNoiseTexture,
    decal: textures.makeDecalSheet,
  });
  // The set and the standalone tool read one Foundry light definition. The full hall is
  // intentionally not instantiated: the effects need its light and a readable steel deck.
  const rig = look.resolveLookLighting({ lighting: look.FOUNDRY_LIGHT.rig });
  const ambient = new THREE.AmbientLight(rig.ambientColor, rig.ambient);
  const key = new THREE.DirectionalLight(rig.keyColor, rig.key);
  key.position.copy(look.FOUNDRY_LIGHT.keyOffset);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  const extent = look.FOUNDRY_LIGHT.shadowExtent;
  Object.assign(key.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: look.FOUNDRY_LIGHT.shadowFar });
  key.shadow.bias = -0.0001;
  const rim = new THREE.DirectionalLight(rig.rimColor, rig.rim);
  rim.position.set(160, 100, 180);
  const fill = new THREE.DirectionalLight(rig.fillColor, rig.fill);
  fill.position.set(-140, 80, -120);
  scene.add(ambient, key, key.target, rim, fill);
  const foundryDeck = await foundrySet.createFoundryDeck(scene);
  const [ibl] = await Promise.all([environment.loadFoundryIblTexture(THREE), truth.loadModelTruthCensus()]);
  if (!ibl) throw new Error('The Foundry environment did not load');
  const iblScene = new THREE.Scene();
  iblScene.background = ibl;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environmentTarget = pmrem.fromScene(iblScene, 0.02, 1, 1000, { size: environment.IBL_PMREM_CUBE_SIZE });
  scene.environment = environmentTarget.texture;
  factory.setEnvMapForShips(scene.environment);

  const byShipId = new Map(shipData.SHIPS.map(row => [row.id, row]));
  const statusById = new Map(combatData.STATUS_DEFS.map(row => [row.id, row]));
  const enemy = ENEMY_BY_ID.get('wasp_swarmer');
  const shipSeats = [
    { id: 1, defId: 'ship_kestrel', x: -37, z: -26, team: 0 },
    { id: 2, defId: 'ship_wasp', x: 37, z: -26, team: 0 },
    { id: 3, defId: 'ship_mule', x: -37, z: 26, team: 0 },
    { id: 4, defId: enemy.shipId, x: 37, z: 26, team: 1, enemy },
  ];
  const bodies = new Map();
  const boundsScratch = new THREE.Box3(), sizeScratch = new THREE.Vector3(), centerScratch = new THREE.Vector3();
  function retainBody(entity, root) {
    root.name = root.name || `status-lab-body-${entity.id}`;
    root.userData.labEntityId = entity.id;
    root.visible = false;
    scene.add(root);
    bodies.set(entity.id, { entity, root });
    state.render.meshes.set(entity.id, root);
  }
  await Promise.all(shipSeats.map(async seat => {
    const def = byShipId.get(seat.defId);
    const entity = {
      id: seat.id, type: 'ship', alive: true, team: seat.team, isPlayer: seat.id === 1,
      radius: def.collisionRadius, mass: def.mass, hull: def.hull, hullMax: def.hull,
      pos: { x: seat.x, y: 0, z: seat.z }, vel: { x: 0, y: 0, z: 0 }, rot: Math.PI / 8,
      data: { defId: seat.defId, ...(seat.enemy ? { lootTableId: seat.enemy.id, silhouette: seat.enemy.silhouette } : {}) },
    };
    const selection = shipAssets.wholeShipVisualForEntity(entity, { requiredWholeShip: true });
    if (!selection?.file) throw new Error(`No live ship visual for ${seat.defId}`);
    const url = `assets/ships/release/parts/${selection.file}`;
    const record = await assets.loadAuthoredPart(url, { renderer, slot: 'hull', admissionVisible: true });
    if (!record?.primitives?.length) throw new Error(`The live ship loader could not load ${url}`);
    const root = new THREE.Group();
    const hull = new THREE.Group();
    root.add(hull);
    factory.instantiatePackagedPrimitives(record, hull);
    const row = truth.modelTruthRowForEntity(entity);
    if (!row) throw new Error(`No measured ship bounds for ${seat.defId}`);
    hull.scale.setScalar(mounts.mountDrawScale(row, entity));
    hull.position.fromArray(row.drawOffset || [0, 0, 0]);
    root.userData.visualBounds = statusLabVisualBounds(root, boundsScratch, sizeScratch, centerScratch);
    root.userData.hull = hull;
    root.userData.labAsset = { file: selection.file, assetId: record.assetId };
    retainBody(entity, root);
  }));
  const rock = { id: 5, type: 'asteroid', alive: true, radius: 13, mass: 25,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 300, y: 0, z: 0 }, rot: 0,
    data: { typeId: 'ast_common_rock', material: 'rock', seed: 19 } };
  const vf = factory.createVisualFactory({ renderer });
  const rockRoot = vf.build(rock);
  if (!rockRoot) throw new Error('The live asteroid builder did not return a body');
  rockRoot.userData.visualBounds = statusLabVisualBounds(rockRoot, boundsScratch, sizeScratch, centerScratch);
  retainBody(rock, rockRoot);
  const arc = { id: 6, type: 'prop', alive: true, radius: hazardData.ARC_COIL.radius, mass: hazardData.ARC_COIL.mass,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, data: { hazardTotem: 'arc' } };
  retainBody(arc, arcModule.buildArcCoilVisual(arc));
  let fire = null;
  if (fireModule && hazardData.hazardTotemKind('fire')) {
    const def = hazardData.hazardTotemKind('fire');
    fire = { id: 7, type: 'prop', alive: true, radius: def.radius, mass: def.mass,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, rot: 0, data: { hazardTotem: 'fire' } };
    retainBody(fire, fireModule.buildFireBrazierVisual(fire));
  }
  const matter = new matterModule.StatusMatterVfx(scene);
  const host = { scene, state, bus, _frameMembrane: { origin: { x: 0, z: 0 } } };
  const powerGroup = new THREE.Group();
  powerGroup.name = 'status-lab-production-powers'; scene.add(powerGroup);
  const weaponPresenter = new weaponModule.WeaponVfxPresenter({ scene: powerGroup, state });
  const pinRecipe = plumeRecipes.resolveThrusterRecipes('engine_ion_small').main;
  const pinTextures = {};
  const textureIds = [...new Set(pinRecipe.layers.map(layer => layer.texture?.id).filter(Boolean))];
  await Promise.all(textureIds.map(async id => {
    const texture = await new THREE.TextureLoader().loadAsync(`assets/fx/thruster/${id}.png`);
    texture.colorSpace = THREE.NoColorSpace; texture.anisotropy = 4;
    texture.userData.spacefaceThrusterTexture = true; pinTextures[id] = texture;
  }));
  const pinPlume = new plumeModule.ContinuousPlumeSystem(THREE, pinRecipe, {
    textures: pinTextures, maxSockets: 2, distortionEnabled: false,
  });
  scene.add(pinPlume.group);
  const pinSockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
  function updatePinEngine() {
    if (current?.power !== 'pin') { pinPlume.group.visible = false; return; }
    const target = powerScenarioHost?.targets.find(entity => entity.type === 'ship' && entity.alive !== false);
    const row = target && truth.modelTruthRowForEntity(target);
    const nozzle = target && row && mounts.nozzleWorldFromRow(row, target);
    if (!nozzle) { pinPlume.group.visible = false; return; }
    const socket = pinSockets[0];
    socket.x = nozzle.x; socket.y = nozzle.y + (target.pos.y || 0); socket.z = nozzle.z;
    socket.ax = Math.cos(target.rot || 0); socket.ay = 0; socket.az = Math.sin(target.rot || 0);
    const drive = pinLook.pinEngineDrive(state, target, 0.18, powerFx.activeStakes);
    pinPlume.update(1 / STATUS_LAB_HZ, drive, pinSockets, { boost: 0,
      a11y: { reducedMotion: false, reducedFlash: false, lowQuality: false, qualityTier: 'high' } });
    pinPlume.group.visible = true;
  }
  const powerLightSlots = new Map();
  const powerRockPool = rockPool.createAsteroidInstancePool(scene);
  const powerFx = new powerModule.PowerFx(powerGroup, {
    foundryDeck: true,
    setPowerLight(key, spec) {
      let slot = powerLightSlots.get(key);
      if (!slot) {
        slot = weaponPresenter.lights.slots.find(candidate => ![...powerLightSlots.values()].includes(candidate));
        if (!slot) return false;
        powerLightSlots.set(key, slot);
      }
      return powerShared.applyPowerLight(slot.light, spec, null, 484);
    },
    releasePowerLight(key) {
      const slot = powerLightSlots.get(key);
      if (slot) { slot.light.intensity = 0; powerLightSlots.delete(key); }
    },
    toLocal(x, z, out) { out.x = x; out.z = z; return out; },
    flashLight(pos, color, peak, decay, radius, priority) {
      return weaponPresenter.lights.spawn({ x: pos.x, y: 12, z: pos.z, color,
        intensity: peak, life: 1 / Math.max(1, decay), distance: radius, priority });
    },
    distortion(spec) { return weaponPresenter.distortion.spawn(spec); },
  });
  const powerRoots = new Map();
  let powerScenarioHost = null;
  let effectsEnabled = true;
  let powerDensity = null;
  let renderCounts = null;
  let cameraDistance = baseCameraOffset.length();
  function powerReceipt(name, payload, simState) {
    if (name === 'fields:deployed') powerFx.onFieldDeployed(payload, simState);
    else if (name === 'massSeed:stakeCast') powerFx.stakeCast(payload, simState);
    else if (name === 'massSeed:staked') powerFx.staked(payload, simState);
    else if (name === 'massSeed:stakeReleased') powerFx.stakeReleased(payload, simState);
    else if (name === 'massSeed:deployed') powerFx.pinFired(payload);
    else if (name === 'massSeed:locking') powerFx.pinLanding(payload, false);
    else if (name === 'massSeed:locked') powerFx.pinLanding(payload, true);
    else if (name === 'fields:plowLaunched') powerFx.plowLaunched(payload, simState);
    else if (name === 'charge:detonated' || name === 'bombs:detonated') {
      const pos = payload.pos || payload.center;
      if (pos) powerFx.bomb(pos.x, pos.z, payload.radius, payload.id, { ...payload, shoves: payload.shoves, state: simState });
    }
  }
  function syncPowerBodies() {
    for (const root of powerRoots.values()) root.visible = false;
    for (const entity of state.entityList) {
      if (!entity || entity.alive === false) continue;
      let root = powerRoots.get(entity.id);
      if (!root) {
        if (entity.type === 'ship') root = bodies.get(entity.id === state.playerId ? 1 : 4).root.clone(true);
        else if (entity.type === 'asteroid') root = vf.build(entity);
        else continue;
        root.name = `power-lab-body-${entity.id}`;
        root.userData.labEntityId = entity.id;
        powerRoots.set(entity.id, root); scene.add(root);
        state.render.meshes.set(entity.id, root);
        if (entity.type === 'asteroid') rockPool.registerAsteroidBaseLeaf(powerRockPool, entity, root);
      }
      root.visible = true;
      updateStatusLabBodyPose(root, entity);
    }
  }
  const victims = [];
  const wake = [];
  let current = resolveStatusLabPreset();
  const labDistortionProducers = weaponPresenter.distortionProducers.map(producer => ({
    scene: producer.scene, get hasLive() { return current.kind === 'power' && effectsEnabled && producer.hasLive; },
  }));
  bloom.attachDistortionProducers(labDistortionProducers);
  let focusId = null;
  let held = true;
  let raf = null;
  let accumulator = 0;
  let lastWall = 0;
  let disposed = false;
  const catalogueText = 'Hitch · Wasp · Mule · Swarm Wasp';

  function activate(entity) {
    statusState.entities.set(entity.id, entity);
    statusState.entityList.push(entity);
    fixtureCombat.entities[entity.id] = { statuses: Object.create(null) };
    bodies.get(entity.id).root.visible = true;
  }
  function poseBodies() {
    if (current.kind === 'power') syncPowerBodies();
    for (const entity of current.kind === 'power' ? [] : state.entityList) {
      const root = bodies.get(entity.id).root;
      updateStatusLabBodyPose(root, entity);
    }
    const focus = focusId == null ? null : state.entities.get(focusId)?.pos;
    let fx = focus?.x || 0, fz = focus?.z || 0;
    if (current.kind === 'fire' && current.towed && wake.length) {
      fx = (fx + wake[0].x) / 2;
      fz = (fz + wake[0].z) / 2;
    }
    let distanceScale = 1;
    if (current.kind === 'power') {
      const player = state.entities.get(state.playerId);
      if (current.power === 'pull') { fx = -30; fz = 0; distanceScale = 3.7; }
      else if (current.power === 'plow') {
        fx = player.pos.x + Math.cos(player.rot) * 110;
        fz = player.pos.z + Math.sin(player.rot) * 110; distanceScale = 3.3;
        if (current.name === 'plow-launch' && state.tick > 300 && powerScenarioHost.rocks.length) {
          fx = powerScenarioHost.rocks.reduce((sum, e) => sum + e.pos.x, 0) / powerScenarioHost.rocks.length;
          fz = powerScenarioHost.rocks.reduce((sum, e) => sum + e.pos.z, 0) / powerScenarioHost.rocks.length;
        }
      } else { fx = current.power === 'shove' ? player.pos.x : 0; fz = 0; distanceScale = 2.3; }
    }
    cameraDistance = baseCameraOffset.length() * distanceScale;
    camera.position.copy(baseCameraOffset).multiplyScalar(distanceScale).add(new THREE.Vector3(fx, 0, fz));
    camera.lookAt(fx, 0, fz);
    key.position.set(fx + look.FOUNDRY_LIGHT.keyOffset.x, look.FOUNDRY_LIGHT.keyOffset.y, fz + look.FOUNDRY_LIGHT.keyOffset.z);
    key.target.position.set(fx, 0, fz);
    key.target.updateMatrixWorld(true);
  }
  function presentEffects() {
    poseBodies();
    clock.beginWorldFrame({ wallDt: 1 / STATUS_LAB_HZ, presentedS: state.simTime, leadS: state.simTime });
    if (current.kind === 'power') {
      weaponPresenter.state = state;
      powerFx.update(1 / STATUS_LAB_HZ, state);
      weaponPresenter.update(1 / STATUS_LAB_HZ, { state, camera, interpolationAlpha: 1,
        viewportHeight: window.innerHeight });
      updatePinEngine();
    }
    attached.collectStatusAttachedVictims(state, victims);
    for (const victim of victims) matter.touchStatus(victim, state);
    matter.update(state);
    arcModule.updateHazardTotemVisuals(host, state.simTime, 1 / STATUS_LAB_HZ, {});
    clockLabel.textContent = `${state.tick} ticks · ${state.simTime.toFixed(2)} s · 60° · ${cameraDistance.toFixed(1)} WU`;
  }
  function tick() {
    if (current.kind === 'power') { powerScenarioHost.step(); presentEffects(); return; }
    state.tick += 1;
    state.simTime = state.tick / STATUS_LAB_HZ;
    if (current.kind === 'rock') {
      rock.pos.x = state.simTime * 300;
      rock.rot = state.simTime * 0.45;
    }
    if (current.towed) {
      const body = current.kind === 'fire' ? fire : arc;
      const p = statusLabTowPosition(state.tick);
      body.vel.x = (p.x - body.pos.x) * STATUS_LAB_HZ;
      body.vel.z = (p.z - body.pos.z) * STATUS_LAB_HZ;
      body.pos.x = p.x; body.pos.z = p.z;
      if (state.tick % 6 === 0) {
        wake.push({ x: p.x, z: p.z, tick: state.tick });
        if (wake.length > 15) wake.shift();
        if (current.kind === 'fire') bus.emit('hazard:fireWake', { entityId: body.id, kind: 'fire', tick: state.tick, points: wake });
      }
      if (current.kind === 'arc' && state.tick % 30 === 0) {
        bus.emit('hazard:arcDischarge', { coilId: arc.id, serial: state.tick / 30, charged: true,
          segments: [{ ax: p.x, az: p.z, bx: p.x + 44, bz: p.z + 18, hop: 0 }] });
      }
    }
    presentEffects();
  }
  function flushHeldPowerBuffers() {
    // A fixed-time seek may run hundreds of updates without a GPU submission. Owners replace
    // per-tick upload ranges, so commit the full final buffers once to prevent stale preset slots.
    for (const pool of [powerFx.sparks, powerFx.sheets, powerFx.shells]) {
      for (const attribute of pool.attrs || Object.values(pool.geometry?.attributes || {})) {
        if (!attribute.isInstancedBufferAttribute) continue;
        attribute.clearUpdateRanges(); attribute.addUpdateRange(0, attribute.array.length);
        attribute.needsUpdate = true;
      }
    }
  }
  function draw() {
    rockPool.syncAsteroidInstancePool(powerRockPool, { camera, recordsDirty: true });
    powerGroup.visible = current.kind === 'power' && effectsEnabled;
    renderer.info.autoReset = false;
    renderer.info.reset();
    bloom.render(scene, camera);
    renderCounts = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      lines: renderer.info.render.lines, points: renderer.info.render.points,
      programs: renderer.info.programs?.length || 0 };
  }
  async function reset(preset) {
    if (powerScenarioHost) { powerScenarioHost.dispose(); powerScenarioHost = null; }
    rockPool.clearAsteroidInstancePool(powerRockPool);
    for (const root of powerRoots.values()) scene.remove(root);
    powerRoots.clear();
    pinPlume.reset(); pinPlume.group.visible = false;
    powerFx.clear(); weaponPresenter.distortion.clear(); weaponPresenter.wellDistortion.clear();
    weaponPresenter.lights.clear();
    state = statusState; host.state = state;
    powerGroup.visible = false;
    bus.emit('game:started', {});
    matter.clear();
    statusState.entities.clear();
    statusState.entityList.length = 0;
    fixtureCombat.entities = Object.create(null);
    for (const { root } of bodies.values()) root.visible = false;
    statusState.tick = 0; statusState.simTime = 0; wake.length = 0; focusId = null;
    current = preset;
    if (preset.kind === 'power') {
      powerScenarioHost = await powerScenario.createPowerScenario({ preset: preset.name, density: powerDensity,
        onEvent: powerReceipt });
      state = powerScenarioHost.state; host.state = state;
      state.render = { meshes: new Map(), interpolationAlpha: 1 };
      state.settings.video = { ...state.settings.video, fov: 50 };
      powerGroup.visible = effectsEnabled;
    } else if (preset.kind === 'ships') {
      for (const seat of shipSeats) activate(bodies.get(seat.id).entity);
    } else {
      const body = preset.kind === 'rock' ? rock : preset.kind === 'fire' ? fire : arc;
      if (!body) throw new Error('The Fire Brazier effect has not landed yet');
      body.pos.x = 0; body.pos.z = 0; body.rot = 0;
      activate(body); focusId = body.id;
    }
    if (preset.statusId) {
      const def = statusById.get(preset.statusId);
      for (const entity of statusState.entityList) fixtureCombat.entities[entity.id].statuses[preset.statusId] = {
        statusId: preset.statusId, stacks: preset.stacks, expiresTick: def.durationTicks,
      };
    }
    // Bind the actual event-driven modules before publishing this fixture's mode edge.
    presentEffects();
    if (preset.kind === 'arc') bus.emit('hazard:totemMode', { coilId: arc.id, mode: 'charged', latched: true, reachWu: hazardData.ARC_COIL.charged.reachWu });
    if (preset.kind === 'fire') bus.emit('hazard:totemMode', { coilId: fire.id, entityId: fire.id, kind: 'fire', mode: preset.towed ? 'charged' : 'dormant', latched: !!preset.towed });
    caption.textContent = `${preset.label}${preset.kind === 'ships' ? ` — ${catalogueText}` : ''}`;
    select.value = preset.name;
  }
  async function selectPreset(name, seconds = null, { updateUrl = true, density = null, effects = true, reuse = false } = {}) {
    held = true;
    const preset = resolveStatusLabPreset(name);
    const ticks = seconds == null ? 0 : statusLabTickAt(seconds);
    const canSeekForward = reuse && current.name === name && powerDensity === density && ticks >= state.tick;
    effectsEnabled = effects; powerDensity = density;
    if (!canSeekForward) await reset(preset);
    while (state.tick < ticks) tick();
    presentEffects();
    if (updateUrl) {
      const url = new URL(location.href);
      url.searchParams.set('preset', name);
      if (seconds == null) url.searchParams.delete('t'); else url.searchParams.set('t', String(seconds));
      history.replaceState(null, '', url);
    }
    flushHeldPowerBuffers();
    draw();
    held = seconds != null;
    return { preset: name, tick: state.tick, time: state.simTime, held };
  }

  for (const name of ALL_STATUS_LAB_PRESETS) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = resolveStatusLabPreset(name).label;
    select.appendChild(option);
  }
  // Warm every body and status family on the compositor's actual HDR target behind the cover.
  // The first visible frame therefore takes the same program path as all later captures.
  for (const { root } of bodies.values()) root.visible = true;
  await bloom.prepareResources();
  await bloom.compileScenePipelines(scene, camera);
  // Powers install the shared rock rim material hook. Warm the original status fixtures
  // afterwards so their ordinary-rock variants already include that same hook.
  for (const name of [...POWER_LAB_PRESETS, ...STATUS_LAB_PRESETS]) {
    const preset = resolveStatusLabPreset(name);
    if (preset.kind === 'fire' && !fire) continue;
    powerDensity = preset.kind === 'power' ? 50 : null;
    await reset(preset);
    for (let i = 0; i < 12; i++) tick();
    if (preset.power === 'pin') {
      for (let i = 0; i < 36; i++) pinPlume.update(1 / STATUS_LAB_HZ, 1.18, pinSockets, {
        boost: 0, a11y: { reducedMotion: false, reducedFlash: false, lowQuality: false, qualityTier: 'high' },
      });
    }
    rockPool.syncAsteroidInstancePool(powerRockPool, { camera, recordsDirty: true });
    await bloom.compileScenePipelines(scene, camera);
    if (preset.kind === 'power') {
      // Refraction producers own separate scenes; a main-scene compile cannot visit them.
      for (const producer of weaponPresenter.distortionProducers) {
        if (producer.hasLive) await bloom.compileScenePipelines(producer.scene, camera);
      }
      // The density census removes the power light group. Admit that exact mapped,
      // instanced rock variant before the first effects-off comparison too.
      powerGroup.visible = false;
      await bloom.compileScenePipelines(scene, camera);
      powerGroup.visible = true;
    }
  }
  powerDensity = null;
  const params = new URLSearchParams(location.search);
  const initialName = params.get('preset') || STATUS_LAB_PRESETS[0];
  const initialTime = params.has('t') ? Number(params.get('t')) : null;
  await selectPreset(initialName, initialTime, { updateUrl: false });
  const prewarmedPrograms = renderer.info.programs?.length || 0;
  loading.hidden = true;
  const api = {
    ready: true, presets: ALL_STATUS_LAB_PRESETS, select: selectPreset,
    get state() { return state; }, scene, camera, renderer, bloom,
    measure({ restoreFrame = true } = {}) {
      const enabled = effectsEnabled;
      // select() has just rendered the identical frozen enabled scene. Its real renderer.info
      // receipt is reusable; only the disabled comparison needs another submission.
      if (!enabled || !renderCounts) { effectsEnabled = true; draw(); }
      const withEffects = { ...renderCounts };
      effectsEnabled = false; draw(); const without = { ...renderCounts };
      let lights = 0; powerGroup.traverse(node => { if (node.isPointLight && node.intensity > 0) lights++; });
      effectsEnabled = enabled;
      powerGroup.visible = current.kind === 'power' && effectsEnabled;
      if (restoreFrame) draw();
      return { without, withEffects, addedDrawCalls: withEffects.calls - without.calls, lights };
    },
    measureFlash(samples = 19) {
      const width = renderer.domElement.width, height = renderer.domElement.height;
      const rgba = new Uint8Array(width * height * 4), consecutive = new Uint8Array(width * height);
      const gl = renderer.getContext(), frames = [];
      let maxConsecutiveTicks = 0;
      for (let sample = 0; sample < samples; sample++) {
        if (sample) tick();
        flushHeldPowerBuffers(); draw();
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        let nearWhite = 0, nonBlack = 0;
        for (let pixel = 0, i = 0; i < rgba.length; pixel++, i += 4) {
          const white = rgba[i] >= 240 && rgba[i + 1] >= 240 && rgba[i + 2] >= 240;
          if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 0) nonBlack++;
          consecutive[pixel] = white ? consecutive[pixel] + 1 : 0;
          if (white) nearWhite++;
          if (consecutive[pixel] > maxConsecutiveTicks) maxConsecutiveTicks = consecutive[pixel];
        }
        if (nonBlack < width * height * 0.1) throw new Error('Bomb flash census received an empty colour buffer');
        frames.push({ tick: state.tick, time: state.simTime, nearWhiteFraction: nearWhite / (width * height),
          readbackNonBlackFraction: nonBlack / (width * height) });
      }
      return { threshold: 240, frames, maxNearWhiteFraction: Math.max(...frames.map(frame => frame.nearWhiteFraction)),
        maxConsecutiveTicks, maxNearWhiteSeconds: maxConsecutiveTicks / STATUS_LAB_HZ };
    },
    report: () => ({ preset: current.name, tick: state.tick, time: state.simTime, held,
      cameraDistance, cameraPitch: 60,
      models: shipSeats.map(seat => ({ id: seat.defId, ...bodies.get(seat.id).root.userData.labAsset })),
      distortion: bloom.diagnostics().passFamilies,
      prewarmedPrograms, newProgramsAfterReady: (renderer.info.programs?.length || 0) - prewarmedPrograms,
      fireAvailable: !!fire, status: { ...matter.stats }, rendering: renderCounts,
      power: current.kind === 'power' ? { name: current.power, density: powerDensity,
        bodies: powerScenarioHost.targets.length + powerScenarioHost.rocks.length,
        captured: state.fields?.plow?.held?.length || 0, playerHeading: state.entities.get(state.playerId)?.rot, proof: powerScenarioHost.proof(),
        events: powerScenarioHost.events.map(event => ({ name: event.name, tick: event.tick })) } : null }),
    dispose() {
      disposed = true; if (raf != null) cancelAnimationFrame(raf);
      powerScenarioHost?.dispose(); powerFx.dispose(); weaponPresenter.dispose();
      rockPool.disposeAsteroidInstancePool(powerRockPool); foundryDeck.dispose();
      pinPlume.dispose(); for (const texture of Object.values(pinTextures)) texture.dispose();
      matter.dispose(); bloom.dispose(); environmentTarget.dispose(); ibl.dispose(); pmrem.dispose(); renderer.dispose();
    },
  };
  globalThis.__STATUS_LAB__ = api;
  select.addEventListener('change', () => selectPreset(select.value, resolveStatusLabPreset(select.value).time));
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    bloom.setSize(window.innerWidth, window.innerHeight);
    draw();
  });
  function frame(now) {
    if (disposed) return;
    const elapsed = lastWall ? Math.min(0.25, (now - lastWall) / 1000) : 0;
    lastWall = now;
    if (!held) {
      accumulator += elapsed;
      while (accumulator >= 1 / STATUS_LAB_HZ) { tick(); accumulator -= 1 / STATUS_LAB_HZ; }
      draw();
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return api;
}
