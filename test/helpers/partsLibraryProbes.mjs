// Contract probes for the flight template cache and the shared material pool.
// Tests and checks import these directly; the game never loads this module.
import * as THREE from 'three';
import {
  buildComposedShip, flightRootTemplateProbeSeam, getFlightRootTemplateCacheDiagnostics,
  sharedMaterialFor, sharedMaterialProbeSeam,
} from '../../src/render/partsLibrary.js';

const {
  templates, createBindings, createFlightRootTemplateEntry, createFlightTemplateRoot,
  instantiateFlightRootTemplate, storeFlightRootTemplate, removeFlightRootTemplate, retainFlightRootTemplate,
  composedShipSteps,
} = flightRootTemplateProbeSeam;
const { variants, readabilityShellMaterial } = sharedMaterialProbeSeam;
export const { dedicatedMaterialFor } = sharedMaterialProbeSeam;
let flightTemplateProbeSequence = 0;

/** Start from a cold shared material pool. */
export function resetSharedMaterials() {
  variants.clear();
}

/** Focused seam probe: template hits share immutable geometry but own mutable materials and hooks. */
export function runFlightRootTemplateCacheProbe(onPhase = null) {
  const { geometryBudgetBytes } = getFlightRootTemplateCacheDiagnostics();
  const source = new THREE.Group();
  source.name = 'FlightRootTemplateProbe';
  source.userData = {
    kind: 'ship',
    assetId: 'probe-source',
    hull: null,
    renderContract: { version: 1, proceduralFallbackParts: [] },
  };
  const hull = new THREE.Group();
  hull.name = 'FlightRootTemplateProbe_Hull';
  source.add(hull);
  source.userData.hull = hull;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x6688aa }),
  );
  mesh.userData.spacefaceStaticBatch = true;
  hull.add(mesh);
  // A fleet-shared bake (retro-pack geometry, bounds proxy): the template must alias it, not
  // clone it — cloned shared geometry re-uploads per template at first draw.
  const sharedGeometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  sharedGeometry.userData.spacefaceSharedAsset = true;
  sharedGeometry.dispose = () => {};
  const sharedPaint = sharedMaterialFor(new THREE.MeshStandardMaterial({ color: 0x445566 }), {},
    { hull: '#445566', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' });
  const sharedMesh = new THREE.Mesh(sharedGeometry, sharedPaint);
  sharedMesh.name = 'Probe_SharedBake';
  hull.add(sharedMesh);
  const entry = createFlightRootTemplateEntry({
    root: source,
    bindings: createBindings(),
    authoredHullLevels: new Set(['lod0']),
    wholeShip: false,
    loadoutFingerprint: 'probe',
    authoredParts: ['probe'],
    authoredSlots: {},
  });
  const templateMesh = entry.root.getObjectByName(mesh.name);
  let geometryDisposeCount = 0;
  if (templateMesh?.geometry) {
    const dispose = templateMesh.geometry.dispose.bind(templateMesh.geometry);
    templateMesh.geometry.dispose = () => {
      geometryDisposeCount++;
      return dispose();
    };
  }
  const entity = { radius: 1, data: { defId: 'probe' } };
  const first = instantiateFlightRootTemplate(entry, entity, 'probe', 'probe', 1);
  const second = instantiateFlightRootTemplate(entry, entity, 'probe', 'probe', 1);
  const firstMesh = first && first.root.getObjectByName(mesh.name);
  const secondMesh = second && second.root.getObjectByName(mesh.name);
  const firstShared = first && first.root.getObjectByName('Probe_SharedBake');
  const result = {
    distinctRoots: !!first && !!second && first.root !== second.root,
    sharedGeometry: !!firstMesh && !!secondMesh && firstMesh.geometry === secondMesh.geometry,
    distinctMaterials: !!firstMesh && !!secondMesh && firstMesh.material !== secondMesh.material,
    sharedBakeAliased: !!firstShared && firstShared.geometry === sharedGeometry
      && firstShared.material === sharedPaint && second?.root.getObjectByName('Probe_SharedBake')?.material === sharedPaint,
    reboundHooks: !!first && typeof first.root.userData.updateLod === 'function'
      && typeof first.root.userData.updateDamageState === 'function',
  };
  const probeKey = '__spaceface-flight-root-template-probe__';
  storeFlightRootTemplate(probeKey, entry);
  onPhase?.('cached', entry.root, templateMesh?.geometry);
  removeFlightRootTemplate(probeKey);
  onPhase?.('evicted-held', entry.root, templateMesh?.geometry);
  first?.releaseFlightTemplate?.('probe-first-release');
  onPhase?.('one-held', entry.root, templateMesh?.geometry);
  second?.releaseFlightTemplate?.('probe-second-release');
  onPhase?.('finalized', entry.root, templateMesh?.geometry);
  const materials = new Set();
  for (const root of [first?.root, second?.root, source]) {
    root?.traverse?.((object) => {
      const list = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : [];
      for (const material of list) if (material) materials.add(material);
    });
    root?.clear?.();
  }
  for (const material of materials) material.dispose?.();
  mesh.geometry?.dispose?.();
  result.geometryDisposedOnce = geometryDisposeCount === 1;
  result.geometryBytesEstimated = entry.retainedGeometryBytes > 0;

  const budgetProbeEntry = (name) => {
    const budgetRoot = new THREE.Group();
    budgetRoot.name = name;
    const budgetGeometry = new THREE.BoxGeometry(1, 1, 1);
    let disposeCount = 0;
    const dispose = budgetGeometry.dispose.bind(budgetGeometry);
    budgetGeometry.dispose = () => { disposeCount += 1; return dispose(); };
    budgetRoot.add(new THREE.Mesh(budgetGeometry, new THREE.MeshBasicMaterial()));
    return {
      root: budgetRoot,
      cacheHeld: true,
      instanceRefs: 0,
      disposed: false,
      // Exercise the production byte-admission branch without allocating a large test buffer.
      retainedGeometryBytes: Math.floor(geometryBudgetBytes * 0.6),
      get disposeCount() { return disposeCount; },
    };
  };
  const budgetFirst = budgetProbeEntry('__flight-template-budget-first__');
  const budgetSecond = budgetProbeEntry('__flight-template-budget-second__');
  const budgetFirstKey = '__spaceface-flight-template-budget-first__';
  const budgetSecondKey = '__spaceface-flight-template-budget-second__';
  storeFlightRootTemplate(budgetFirstKey, budgetFirst);
  const releaseBudgetFirst = retainFlightRootTemplate(budgetFirst);
  storeFlightRootTemplate(budgetSecondKey, budgetSecond);
  const budgetEvictedOldest = !templates.has(budgetFirstKey)
    && templates.has(budgetSecondKey);
  const heldUntilRelease = budgetFirst.disposeCount === 0;
  releaseBudgetFirst('flight-template-budget-probe-release');
  const disposedAfterRelease = budgetFirst.disposeCount === 1;
  removeFlightRootTemplate(budgetSecondKey);
  result.weightedBudgetEvictsOldest = budgetEvictedOldest;
  result.weightedBudgetRetainsLiveInstance = heldUntilRelease && disposedAfterRelease;
  result.cacheBudgetRespected = getFlightRootTemplateCacheDiagnostics().geometryBytes <= geometryBudgetBytes;

  // `composedShipSteps` caches a clone only after building the live root returned to the renderer.
  // A template too large for the cache must dispose only that rejected clone, not the live root.
  const oversizeSource = new THREE.Group();
  const oversizeSourceGeometry = new THREE.BoxGeometry(1, 1, 1);
  let oversizeSourceDisposed = 0;
  const disposeOversizeSource = oversizeSourceGeometry.dispose.bind(oversizeSourceGeometry);
  oversizeSourceGeometry.dispose = () => { oversizeSourceDisposed += 1; return disposeOversizeSource(); };
  oversizeSource.add(new THREE.Mesh(oversizeSourceGeometry, new THREE.MeshBasicMaterial()));
  const oversizeTemplateRoot = createFlightTemplateRoot(oversizeSource);
  const oversizeTemplateKey = '__spaceface-flight-template-budget-oversize__';
  const oversizeCandidateStored = storeFlightRootTemplate(oversizeTemplateKey, {
    root: oversizeTemplateRoot,
    cacheHeld: true,
    instanceRefs: 0,
    disposed: false,
    retainedGeometryBytes: geometryBudgetBytes + 1,
  });
  result.oversizeCandidateRejectedSafely = !oversizeCandidateStored
    && !templates.has(oversizeTemplateKey)
    && oversizeSourceDisposed === 0
    && oversizeSourceGeometry.attributes.position.count > 0;
  oversizeSourceGeometry.dispose();
  oversizeSource.clear();
  return result;
}

/** Focused production-seam probe: a whole-ship Kestrel package is built once, then rebuilt for a
 * different entity id. The second build must rehydrate the package API and hit the visual template,
 * while the package and template ownership counters still close exactly once. */
export function runFlightKestrelTemplatePackageProbe() {
  const token = ++flightTemplateProbeSequence;
  const packageGeometry = new THREE.BoxGeometry(1, 0.6, 0.8);
  const packageMaterial = new THREE.MeshStandardMaterial({ color: 0x6b829e, roughness: 0.62, metalness: 0.28 });
  const packageSpecs = [
    { name: 'Kestrel_Armor', tags: Object.freeze({ lod: 'lod0', damageRole: 'armor' }) },
    { name: 'Kestrel_Fan', tags: Object.freeze({ lod: 'lod0', drive: 'fan' }) },
    { name: 'Kestrel_Core', tags: Object.freeze({ lod: 'lod0', drive: 'core' }) },
    { name: 'Kestrel_Plume', tags: Object.freeze({ lod: 'lod0', drive: 'plume' }) },
    { name: 'Kestrel_Nav', tags: Object.freeze({ lod: 'lod0', damageRole: 'navLight' }) },
    { name: 'Kestrel_Secondary', tags: Object.freeze({ lod: 'lod1', damageRole: 'secondary' }) },
  ];
  let packageCreates = 0;
  let packageDisposals = 0;
  const packageRecord = {
    url: 'assets/ships/release/parts/wholeships/kestrel.glb',
    assetId: 'SF_K0_KESTREL_BORROWED_TIME_V4',
    slot: 'hull',
    bounds: { min: [-0.5, -0.3, -0.4], max: [0.5, 0.3, 0.4], size: [1, 0.6, 0.8], center: [0, 0, 0] },
    primitives: packageSpecs.map((spec) => ({
      key: `probe:kestrel:${spec.name}`,
      name: spec.name,
      geometry: packageGeometry,
      material: packageMaterial,
      matrix: new THREE.Matrix4(),
      tags: spec.tags,
    })),
    markers: [],
    renderPackage: {
      assetId: 'sf.probe.kestrel',
      contentHash: 'kestrel-template-probe',
      createInstance() {
        packageCreates++;
        const root = new THREE.Group();
        root.name = 'KestrelPackageRoot';
        const meshes = packageSpecs.map((spec) => {
          const mesh = new THREE.Mesh(packageGeometry, packageMaterial);
          mesh.name = spec.name;
          root.add(mesh);
          return mesh;
        });
        return {
          root,
          planNodes: [root, ...meshes],
          dispose() {
            packageDisposals++;
            root.clear();
            return true;
          },
        };
      },
    },
  };
  const library = new Map([
    ['hull', [packageRecord]],
    ['cockpit', []],
    ['engine', []],
    ['fin', []],
    ['weapon', []],
    ['greeble', []],
    ['gear', []],
    ['pod', []],
  ]);
  const scenes = [new THREE.Scene(), new THREE.Scene(), new THREE.Scene()];
  const owners = scenes.map((scene, index) => {
    const owner = new THREE.Group();
    owner.name = `KestrelTemplateProbeOwner_${index}`;
    owner.userData.kind = 'ship';
    scene.add(owner);
    return owner;
  });
  const entityFor = (id) => ({
    id,
    type: 'ship',
    alive: true,
    radius: 12,
    team: 0,
    // Unknown faction keeps the palette deterministic while making this probe key unique from
    // any live/test Kestrel composition already held by the module cache.
    factionId: `flight-template-probe-${token}`,
    data: { defId: 'ship_kestrel' },
  });
  const beforeKeys = new Set(templates.keys());
  let first = null;
  let second = null;
  let third = null;
  let templateKey = null;
  let templateEntry = null;
  let detachedCloneGeometryDisposals = 0;
  const originalGeometryDispose = THREE.BufferGeometry.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function probeGeometryDispose(...args) {
    detachedCloneGeometryDisposals++;
    return originalGeometryDispose.apply(this, args);
  };
  try {
    first = buildComposedShip(entityFor(`kestrel-template-${token}-a`), library, scenes[0], owners[0], {
      requiredWholeShip: true,
    });
    templateKey = [...templates.keys()].find((key) => !beforeKeys.has(key)) || null;
    templateEntry = templateKey ? templates.get(templateKey) : null;
    second = buildComposedShip(entityFor(`kestrel-template-${token}-b`), library, scenes[1], owners[1], {
      requiredWholeShip: true,
    });
  } catch (_) {
    // The returned booleans turn a failed production seam into a focused test failure while the
    // finally block restores Three's prototype for the rest of the process.
  } finally {
    THREE.BufferGeometry.prototype.dispose = originalGeometryDispose;
  }

  const visibleSignature = (root) => {
    const values = [];
    root?.traverse?.((object) => {
      if (!object.isMesh && object.userData?.spacefaceInstanceProxy !== true) return;
      values.push([object.name, object.visible !== false]);
    });
    return JSON.stringify(values.sort(([left], [right]) => left.localeCompare(right)));
  };
  const firstVisible = visibleSignature(first?.root);
  const secondVisible = visibleSignature(second?.root);
  const secondMesh = second?.root?.getObjectByName('Kestrel_Armor');
  const firstFan = first?.root?.getObjectByName('Kestrel_Fan');
  const secondFan = second?.root?.getObjectByName('Kestrel_Fan');
  const firstPlume = first?.root?.getObjectByName('Kestrel_Plume');
  const secondPlume = second?.root?.getObjectByName('Kestrel_Plume');
  const firstNav = first?.root?.getObjectByName('Kestrel_Nav');
  const secondNav = second?.root?.getObjectByName('Kestrel_Nav');
  const firstSecondary = first?.root?.getObjectByName('Kestrel_Secondary');
  const secondSecondary = second?.root?.getObjectByName('Kestrel_Secondary');
  const firstInstance = first?.renderPackageInstances?.[0];
  const secondInstance = second?.renderPackageInstances?.[0];
  const firstDriveUpdate = first?.root?.userData?.updateDriveState;
  const secondDriveUpdate = second?.root?.userData?.updateDriveState;
  const firstDamageUpdate = first?.root?.userData?.updateDamageState;
  const secondDamageUpdate = second?.root?.userData?.updateDamageState;
  const firstLodUpdate = first?.root?.userData?.updateLod;
  const secondLodUpdate = second?.root?.userData?.updateLod;
  const entityA = entityFor(`kestrel-template-${token}-a`);
  const entityB = { ...entityFor(`kestrel-template-${token}-b`), vel: { x: 120, z: 0 }, hull: 10, hullMax: 100 };
  entityA.vel = { x: 0, z: 0 };
  entityA.hull = 100;
  entityA.hullMax = 100;
  firstDamageUpdate?.(entityA, 0);
  secondDamageUpdate?.(entityA, 0);
  const secondFanBeforeDrive = secondFan?.rotation.x;
  const secondPlumeBeforeDrive = secondPlume?.material?.opacity;
  const secondNavBeforeDamage = secondNav?.material?.emissiveIntensity;
  const secondArmorBeforeDamage = secondMesh?.position.clone();
  const secondSecondaryBeforeDamage = secondSecondary?.visible;
  firstDriveUpdate?.(entityB, 1);
  const secondUnchangedAfterDrive = secondFan?.rotation.x === secondFanBeforeDrive
    && secondPlume?.material?.opacity === secondPlumeBeforeDrive;
  firstDamageUpdate?.(entityB, 2);
  const secondUnchangedAfterDamage = secondNav?.material?.emissiveIntensity === secondNavBeforeDamage
    && secondMesh?.position.equals(secondArmorBeforeDamage)
    && secondSecondary?.visible === secondSecondaryBeforeDamage;
  firstLodUpdate?.('lod1');
  const secondUnchangedAfterLod = secondSecondary?.visible === secondSecondaryBeforeDamage;
  secondDriveUpdate?.(entityB, 1);
  secondDamageUpdate?.(entityB, 2);
  secondLodUpdate?.('lod1');
  const mutableMaterialIsolation = !!firstPlume?.material && !!secondPlume?.material
    && firstPlume.material !== secondPlume.material
    && !!firstNav?.material && !!secondNav?.material
    && firstNav.material !== secondNav.material;
  const closureIsolation = !!firstDriveUpdate && !!secondDriveUpdate
    && firstDriveUpdate !== secondDriveUpdate
    && !!firstDamageUpdate && !!secondDamageUpdate
    && firstDamageUpdate !== secondDamageUpdate
    && !!firstLodUpdate && !!secondLodUpdate
    && firstLodUpdate !== secondLodUpdate;
  const secondRelease = second?.releaseFlightTemplate?.('kestrel-template-probe-release') || false;
  const secondReleaseAgain = second?.releaseFlightTemplate?.('kestrel-template-probe-release-again') || false;
  // Dispose actor A before rebuilding actor C in a different scene/owner context. The cached
  // template must remain valid for the surviving B root and for the fresh C package instance.
  firstInstance?.dispose?.('kestrel-template-probe-dispose-a');
  const thirdBuild = templateKey
    ? buildComposedShip(entityFor(`kestrel-template-${token}-c`), library, scenes[2], owners[2], {
        requiredWholeShip: true,
      })
    : null;
  third = thirdBuild;
  const thirdMesh = third?.root?.getObjectByName('Kestrel_Armor');
  third?.root?.userData?.updateLod?.('lod1');
  const disposeRebuildValid = !!third && third.fromFlightTemplateCache === true
    && !!thirdMesh && thirdMesh.visible === secondMesh?.visible;
  const thirdRelease = third?.releaseFlightTemplate?.('kestrel-template-probe-release-c') || false;
  // Abort a cache hit after a package instance has been recreated. Its root has
  // not yet returned to the compose caller and must still own disposal and pin release.
  const refsBeforeAbandon = templateEntry?.instanceRefs;
  const createsBeforeAbandon = packageCreates;
  const disposalsBeforeAbandon = packageDisposals;
  const abandoned = composedShipSteps(entityFor(`kestrel-template-${token}-abandon`),
    library, scenes[2], owners[2], { requiredWholeShip: true });
  let abandonedStep = abandoned.next();
  while (!abandonedStep.done && packageCreates === createsBeforeAbandon) abandonedStep = abandoned.next();
  abandoned.return();
  const abandonedCacheHitReleased = !abandonedStep.done
    && packageCreates === createsBeforeAbandon + 1
    && packageDisposals === disposalsBeforeAbandon + 1
    && templateEntry?.instanceRefs === refsBeforeAbandon;
  if (templateKey) removeFlightRootTemplate(templateKey);
  const templateDisposed = templateEntry?.disposed === true;

  // Close package instances and local probe resources after collecting parity. Cache-owned template
  // resources have already been finalized by removeFlightRootTemplate above.
  const geometries = new Set([packageGeometry]);
  const materials = new Set([packageMaterial]);
  for (const root of [first?.root, second?.root]) {
    root?.traverse?.((object) => {
      if (object.geometry && object.geometry.userData?.spacefaceSharedFallback !== true) {
        geometries.add(object.geometry);
      }
      const list = object.material
        ? (Array.isArray(object.material) ? object.material : [object.material])
        : [];
      for (const material of list) if (material) materials.add(material);
    });
  }
  secondInstance?.dispose?.('kestrel-template-probe-cleanup');
  third?.renderPackageInstances?.[0]?.dispose?.('kestrel-template-probe-cleanup');
  first?.root?.clear?.();
  second?.root?.clear?.();
  third?.root?.clear?.();
  for (const geometry of geometries) geometry.dispose?.();
  for (const material of materials) material.dispose?.();
  for (const owner of owners) owner.removeFromParent();

  return {
    firstBuilt: !!first && first.fromFlightTemplateCache !== true,
    secondCacheHit: second?.fromFlightTemplateCache === true,
    packageRehydrated: !!secondInstance && secondInstance !== firstInstance,
    bindingsRebound: !!secondMesh
      && secondMesh.userData?.spacefaceTags?.damageRole === 'armor'
      && typeof second?.root?.userData?.updateDamageState === 'function'
      && typeof second?.root?.userData?.updateLod === 'function',
    visibleParity: !!first && !!second && firstVisible === secondVisible,
    packageCreates: packageCreates === 4,
    packageDisposals: packageDisposals === 4,
    abandonedCacheHitReleased,
    releaseWasIdempotent: secondRelease === true && secondReleaseAgain === false && thirdRelease === true,
    mutableMaterialIsolation,
    closureIsolation,
    driveIsolation: secondUnchangedAfterDrive,
    damageIsolation: secondUnchangedAfterDamage,
    lodIsolation: secondUnchangedAfterLod,
    disposeRebuildValid,
    templateDisposed,
    detachedCloneGeometryDisposed: detachedCloneGeometryDisposals > 0,
  };
}

/** Contract/CI probe: immutable hull share keys must canonicalize negligible emissive deltas. */
export function runMaterialSharingContractProbe() {
  variants.clear();
  const matA = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.581,
    metalness: 0.182,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x000000,
    emissiveIntensity: 0.004,
    roughness: 0.579,
    metalness: 0.181,
  });
  const palette = { hull: '#C8D8F0', accent: '#A0C4FF', thruster: '#88AAFF', dark: '#1A3A8F' };
  const sharedA = sharedMaterialFor(matA, {}, palette);
  const sharedB = sharedMaterialFor(matB, {}, palette);
  const texturedHull = sharedMaterialFor(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: { uuid: 'probe-hull-albedo', image: { width: 512, height: 512 } },
      roughness: 0.58,
      metalness: 0.18,
    }),
    {},
    palette,
  );
  const maplessHull = sharedMaterialFor(matA, {}, palette);
  const canopyA = sharedMaterialFor(
    new THREE.MeshPhysicalMaterial({ transmission: 0.6, transparent: true, depthWrite: false }),
    { canopy: true },
    palette,
  );
  const canopyB = sharedMaterialFor(
    new THREE.MeshPhysicalMaterial({ transmission: 0.6, transparent: true, depthWrite: false }),
    { canopy: true },
    palette,
  );
  const semanticMaterial = (role, uuid) => {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x000000 });
    material.map = { uuid, image: { width: 64, height: 64 } };
    material.userData.spacefaceMaterialRole = role;
    return material;
  };
  const geology = sharedMaterialFor(semanticMaterial('geology', 'probe-geology'), { tint: 'hull' }, palette);
  const warning = sharedMaterialFor(semanticMaterial('warning', 'probe-warning'), { tint: 'accent' }, palette);
  const mechanical = sharedMaterialFor(semanticMaterial('mechanical', 'probe-mechanical'), { tint: 'hull' }, palette);
  const altPalette = { hull: '#808090', accent: '#A0EEF8', thruster: '#66DDEE', dark: '#206070' };
  const texturedHullAlt = sharedMaterialFor(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: { uuid: 'probe-hull-albedo', image: { width: 512, height: 512 } },
      roughness: 0.58,
      metalness: 0.18,
    }),
    {},
    altPalette,
  );
  const mechanicalAlt = sharedMaterialFor(semanticMaterial('mechanical', 'probe-mechanical'), { tint: 'hull' }, altPalette);
  return {
    hullShareMerged: sharedA === sharedB,
    maplessHullCanonicalized: maplessHull === texturedHull,
    canopyShareMerged: canopyA === canopyB,
    sharedVariantCount: variants.size,
    readabilityShellMerged: readabilityShellMaterial(matA, palette) === readabilityShellMaterial(matB, palette),
    geologyPreservesAuthoredColor: geology.color.getHex() === 0xffffff && geology.emissive.getHex() === 0x000000,
    warningPreservesAuthoredColor: warning.color.getHex() === 0xffffff && warning.emissive.getHex() === 0x000000,
    mechanicalUsesDarkPalette: mechanical.color.b > mechanical.color.r
      && mechanical.color.b > mechanical.color.g
      && mechanical.color.r > 0.85,
    // Color variants remain distinct instances (visual parity) but share program-family names.
    hullProgramFamilyShared: texturedHull.name === texturedHullAlt.name
      && texturedHull.name === 'SF_Shared_hull_textured_hull'
      && texturedHull !== texturedHullAlt
      && texturedHull.color.getHex() !== texturedHullAlt.color.getHex(),
    mechanicalProgramFamilyShared: mechanical.name === mechanicalAlt.name
      && mechanical.name === 'SF_Shared_mechanical_dark'
      && mechanical !== mechanicalAlt,
    authoredHullRoleStamped: texturedHull.userData.spacefaceSharedMaterialRole === 'hull'
      && texturedHullAlt.userData.spacefaceSharedMaterialRole === 'hull',
    authoredPaintSharesProgramFamily: texturedHull.userData.spacefaceProgramFamily
      === texturedHullAlt.userData.spacefaceProgramFamily,
  };
}
