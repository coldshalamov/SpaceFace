// Post-lift program holds (Perf Lane, 2026-11-26). Four first-use programs still linked inside
// presented flight on master 1e21de3b71 because their owners never existed (or never sat in a
// walked scene) while the first-flight cohort compiled: the weapon/well distortion producers draw
// private scenes, beacon lamp beads and the L5 planet impostor mount only once their beacon or cell
// comes into range. Each now compiles its REAL material behind the shell.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBloom } from '../src/render/bloom.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { BEACON_LAMP_HOLD_NAME, BeaconLampLayer } from '../src/render/beaconLampLife.js';
import { collectFirstFlightEffectRoots, collectFirstFlightLayerDrawables } from '../src/render/latePipelineAdmission.js';
import { PLANET_PROGRAM_HOLD_NAME, SpaceBackground } from '../src/render/spaceBackground.js';

function compileRecorder() {
  let target = null;
  const compiles = [];
  const renderer = {
    capabilities: { isWebGL2: false, maxSamples: 0 }, autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value; },
    getClearColor(out) { return out; },
    getClearAlpha: () => 1,
    setClearColor() {},
    clear() {},
    initRenderTarget() {},
    render() {},
    compile(scene) { compiles.push({ scene, target }); },
  };
  return { renderer, compiles };
}

test('bloom prepareResources links every attached distortion producer against the distortion target', async () => {
  const h = compileRecorder();
  const bloom = createBloom(h.renderer, 640, 360);
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  try {
    presenter.attachGraph(bloom);
    const target = bloom.contextLossResources().find((rt) => rt && rt.texture && rt.texture.name === 'Bloom:Distortion');
    assert.ok(target, 'attaching producers allocates the distortion target');
    await bloom.prepareResources();
    const producerCompiles = h.compiles.filter((c) => c.scene === presenter.distortion.scene
      || c.scene === presenter.wellDistortion.scene);
    assert.equal(producerCompiles.length, 2, 'weapon haze and Well lens both link behind the shell');
    for (const c of producerCompiles) assert.equal(c.target, target, 'compiled against the target it draws into');
    assert.equal(presenter.distortion.mesh.name, 'SF_WeaponDistortion');
  } finally { bloom.dispose(); }
});

test('bloom without producers compiles no distortion scene', async () => {
  const h = compileRecorder();
  const bloom = createBloom(h.renderer, 640, 360);
  try {
    await bloom.prepareResources();
    assert.ok(h.compiles.every((c) => c.scene.name !== 'SF_WeaponDistortionScene'));
  } finally { bloom.dispose(); }
});

test('beacon lamp hold bead joins the first-flight cohort and hands its material to the first live bead', () => {
  const scene = new THREE.Scene();
  const layer = new BeaconLampLayer();
  const bead = layer.mountProgramHold(scene);
  assert.equal(bead.name, BEACON_LAMP_HOLD_NAME);
  assert.equal(bead.visible, false, 'the hold never draws');
  assert.equal(bead.parent, scene);
  assert.equal(layer.mountProgramHold(scene), bead, 'idempotent');
  const roots = collectFirstFlightEffectRoots(scene);
  assert.ok(roots.includes(bead), 'cohort picks the hold up by name');
  assert.ok(collectFirstFlightLayerDrawables(roots).includes(bead), 'hidden drawable still compiles');
  const material = bead.material;
  let disposed = 0;
  material.addEventListener('dispose', () => { disposed++; });
  assert.equal(layer.releaseProgramHold(), true);
  assert.equal(bead.parent, null);
  assert.equal(disposed, 0, 'release never disposes the compiled material (keeps its program)');
  const root = new THREE.Group();
  layer.update([{ id: 7, type: 'beacon', alive: true, pos: { x: 0, z: 0 }, radius: 5,
    data: { storyPropKind: 'route_buoy' }, view: { root } }], 10, false);
  const live = root.children.find((c) => String(c.name).startsWith('sf-beacon-lamp-'));
  assert.ok(live, 'a live beacon in range mounts a bead');
  assert.equal(live.material, material, 'first live bead draws with the compiled material');
  assert.equal(layer.releaseProgramHold(), false);
  layer.dispose();
});

test('planet program hold name is a first-flight cohort root', () => {
  const scene = new THREE.Scene();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial());
  sprite.name = PLANET_PROGRAM_HOLD_NAME;
  sprite.visible = false;
  const group = new THREE.Group();
  group.add(sprite);
  scene.add(group);
  assert.deepEqual(collectFirstFlightEffectRoots(scene), [sprite]);
});

test('space background holds one hidden sprite on the real shared planet material of the nearest candidate', () => {
  const bg = Object.create(SpaceBackground.prototype);
  bg.group = new THREE.Group();
  bg.camX = 0; bg.camZ = 0;
  const near = { kind: 'planet', bx: 10, bz: 0, type: 'rocky', seed: 1 };
  const far = { kind: 'planet', bx: 900, bz: 0, type: 'gas', seed: 2 };
  bg.heroPlacement = [{ kind: 'wormhole', bx: 1, bz: 0 }, far, near];
  const textures = new Map([[near, new THREE.Texture()], [far, new THREE.Texture()]]);
  const asked = [];
  bg._getPlanetTexture = (spec) => { asked.push(spec); return textures.get(spec); };
  bg._holdPlanetProgram();
  const hold = bg.group.children.find((c) => c.name === PLANET_PROGRAM_HOLD_NAME);
  assert.ok(hold && hold.isSprite, 'hold sprite mounted on the background group');
  assert.equal(hold.visible, false);
  assert.deepEqual(asked, [near], 'nearest planet candidate only');
  assert.equal(hold.material, bg._getPlanetSpriteMaterial(textures.get(near)), 'the cache-owned material a live admission reuses');
  assert.equal(hold.material.customProgramCacheKey(), 'spaceface-illustrated-planet-v3');
  bg._holdPlanetProgram();
  assert.equal(bg.group.children.filter((c) => c.name === PLANET_PROGRAM_HOLD_NAME).length, 1, 'one hold per background');
  const empty = Object.create(SpaceBackground.prototype);
  empty.group = new THREE.Group(); empty.camX = 0; empty.camZ = 0; empty.heroPlacement = [{ kind: 'wormhole', bx: 0, bz: 0 }];
  empty._getPlanetTexture = () => { throw new Error('no planet, no bake'); };
  empty._holdPlanetProgram();
  assert.equal(empty.group.children.length, 0, 'a sector with no planet candidates pays nothing');
});

test('sector machine program hold builds one real body per site machine kind, and joins the cohort', async () => {
  const { buildSectorMachineProgramHold, MACHINE_PROGRAM_HOLD_NAME } = await import('../src/render/machineVisuals.js');
  const hold = buildSectorMachineProgramHold('sector_helios_prime');
  assert.ok(hold, 'Helios opening has the unanswered-survey prism');
  assert.equal(hold.name, MACHINE_PROGRAM_HOLD_NAME);
  assert.equal(hold.visible, false);
  const body = hold.getObjectByName('Surveyor_PrismBody');
  assert.ok(body && body.material && body.material.map, 'the live builder: map + vertex colours');
  assert.equal(body.material.vertexColors, true);
  assert.equal(body.material.customProgramCacheKey(), '', 'canonical family key, as stampBuiltVisual leaves live bodies (the key three folds into the program)');
  assert.equal(buildSectorMachineProgramHold('sector_does_not_exist'), null);
  assert.equal(buildSectorMachineProgramHold(null), null);
  const scene = new THREE.Scene();
  scene.add(hold);
  assert.deepEqual(collectFirstFlightEffectRoots(scene), [hold]);
  assert.ok(collectFirstFlightLayerDrawables([hold]).includes(body));
});

test('optic cell program hold carries the shared skin pairs as plain + one-instance twins, and joins the cohort', async () => {
  const { buildOpticCellProgramHold, OPTIC_CELL_PROGRAM_HOLD_NAME } = await import('../src/render/visualFactory.js');
  const { opticCellBodyMaterial } = await import('../src/render/opticCellPresentation.js');
  const previous = globalThis.document;
  // The displaced stone geometry path may touch a 2D canvas; same stub as rock-family-library.
  globalThis.document = { createElement: () => ({ width: 0, height: 0,
    getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) }) };
  let hold;
  try { hold = buildOpticCellProgramHold(); } finally { globalThis.document = previous; }
  assert.ok(hold);
  assert.equal(hold.name, OPTIC_CELL_PROGRAM_HOLD_NAME);
  assert.equal(hold.visible, false);
  const metal = opticCellBodyMaterial('metal', 0);
  const metalUsers = hold.children.filter((c) => c.material === metal);
  assert.equal(metalUsers.length, 2, 'forged-iron: one plain mesh and one instanced twin');
  assert.equal(metalUsers.filter((c) => c.isInstancedMesh).length, 1);
  assert.ok(metal.customProgramCacheKey().includes('spaceface-optic-forged-iron-v1')); // 6da7 prefixes the illustrated-surface family
  const diamond = hold.children.find((c) => c.material === opticCellBodyMaterial('diamond', 0));
  assert.ok(diamond, 'glass prism body is held');
  assert.ok(!diamond.material.customProgramCacheKey().startsWith('onBeforeCompile'), 'canonical family key, not the default hook source');
  const stoneKeys = hold.children.filter((c) => /:o:stone:/.test(c.name)).map((c) => c.name);
  assert.ok(stoneKeys.every((n) => n.includes(':o:stone:0')), 'one stone variant (they share a program)');
  for (const twin of hold.children.filter((c) => c.isInstancedMesh)) assert.equal(twin.count, 1);
  const scene = new THREE.Scene();
  scene.add(hold);
  assert.deepEqual(collectFirstFlightEffectRoots(scene), [hold]);
  assert.equal(collectFirstFlightLayerDrawables([hold]).length, hold.children.length);
});

test('distortion producers attached after prepareResources link on attach, with their link status queried', async () => {
  const h = compileRecorder();
  const queried = [];
  const programs = new Map();
  h.renderer.properties = { get(material) {
    if (!programs.has(material)) programs.set(material, { currentProgram: { getUniforms() { queried.push(material); } } });
    return programs.get(material);
  } };
  const bloom = createBloom(h.renderer, 640, 360);
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  try {
    await bloom.prepareResources();
    assert.equal(h.compiles.filter((c) => c.scene === presenter.distortion.scene).length, 0);
    const before = h.renderer.getRenderTarget();
    presenter.attachGraph(bloom);
    const target = bloom.contextLossResources().find((rt) => rt && rt.texture && rt.texture.name === 'Bloom:Distortion');
    const late = h.compiles.filter((c) => c.scene === presenter.distortion.scene);
    assert.equal(late.length, 1, 'weapon haze links on attach');
    assert.equal(late[0].target, target, 'against the distortion target');
    assert.equal(h.renderer.getRenderTarget(), before, 'render target restored');
    assert.ok(queried.includes(presenter.distortion.mesh.material), 'link status queried behind the shell');
  } finally { bloom.dispose(); }
});

// ── visible-first first use of unused programs (veil drain) ─────────────────────────────────────
function fakeLinkRenderer() {
  const gl = { LINK_STATUS: 0x8b82, isContextLost: () => false, getProgramParameter: () => true };
  const programs = [];
  const renderer = {
    debug: { checkShaderErrors: true }, info: { programs }, domElement: { addEventListener() {} },
    getContext: () => gl, properties: { store: new Map(), get(m) { if (!this.store.has(m)) this.store.set(m, {}); return this.store.get(m); } },
  };
  const make = (name) => {
    let uses = 0;
    const p = { name, program: {}, getUniforms() { uses += 1; return {}; }, getAttributes() { uses += 1; return {}; }, get uses() { return uses; } };
    programs.push(p);
    return p;
  };
  return { renderer, make };
}

test('veil drain links the visible scene programs first, then falls back to creation order', async () => {
  const { installShaderLinkReporter } = await import('../src/render/shaderLinkReporter.js');
  const { createVeilSettle } = await import('../src/render/veilSettle.js');
  const { renderer, make } = fakeLinkRenderer();
  assert.equal(installShaderLinkReporter(renderer), true);
  const scene = new THREE.Scene();
  const mk = (name, visible) => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = name; mesh.visible = visible; scene.add(mesh);
    const program = make(name);
    renderer.properties.get(mesh.material).currentProgram = program;
    return program;
  };
  const early = make('never-drawn-early');
  const hiddenOne = mk('hidden', false);
  const visibleLate = mk('visible-late', true);
  const pool = renderer.userData.spacefaceUnusedPrograms;
  assert.equal(pool.size, 3);
  assert.equal(pool.drainVisible(scene, 0), 1, 'zero budget still links one program');
  assert.equal(visibleLate.uses, 1, 'visible scene program first-used');
  assert.equal(early.uses, 0);
  assert.equal(hiddenOne.uses, 0, 'hidden objects are not preferred');
  assert.equal(pool.drainVisible(scene, 0), 0, 'nothing visible left');
  const keyed = mk('SF_KeyedAsteroidInstances_2', false);
  assert.equal(pool.drainVisible(scene, 0), 1, 'parked keyed instance pool is the second tier');
  assert.equal(keyed.uses, 1);
  assert.equal(hiddenOne.uses, 0, 'other hidden objects stay unpreferred');
  const merge = mk('sf-static-merge', false);
  const specimenRoot = new THREE.Group(); specimenRoot.name = 'SF_PlacePropSpecimenWarm'; specimenRoot.visible = false; scene.add(specimenRoot);
  const specimenMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); specimenRoot.add(specimenMesh);
  const specimen = make('specimen'); renderer.properties.get(specimenMesh.material).currentProgram = specimen;
  assert.equal(pool.drainVisible(scene, 1e9), 2, 'static merge + place-prop specimen programs (second tier)');
  assert.equal(merge.uses, 1); assert.equal(specimen.uses, 1);
  assert.equal(hiddenOne.uses, 0);
  // veil step: visible first, then the deferred roots, then whatever else the live scene holds
  // (hidden included); only when the scene holds nothing unused does the generic drain take the oldest.
  const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, scene };
  let now = 0;
  const veil = createVeilSettle(render, { host: {}, now: () => (now += 20), unusedPrograms: () => pool, drainCapMs: 10_000 });
  veil();
  assert.equal(hiddenOne.uses, 1, 'hidden scene-held program (third tier) before the global backlog');
  assert.equal(early.uses, 0);
  veil();
  assert.equal(early.uses, 1, 'generic drain continues in creation order');
});

test('scene tier: a hidden live object compiled late links behind the veil, not at its first draw (6da7 Vesper/Morrow)', async () => {
  const { installShaderLinkReporter } = await import('../src/render/shaderLinkReporter.js');
  const { renderer, make } = fakeLinkRenderer();
  assert.equal(installShaderLinkReporter(renderer), true);
  const scene = new THREE.Scene();
  const cast = new THREE.Group(); cast.name = 'VESPER_SV3'; cast.visible = false; scene.add(cast);
  const overtone = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial());
  overtone.name = 'ANIM_unfolded_overtone'; cast.add(overtone);
  const program = make('SV3_harmonic_surface');
  renderer.properties.get(overtone.material).currentProgram = program;
  const backlog = make('not-in-scene');
  const pool = renderer.userData.spacefaceUnusedPrograms;
  assert.equal(pool.drainVisible(scene, 0), 0, 'drainVisible alone still skips hidden objects');
  assert.equal(pool.drainScene(scene, 0), 1);
  assert.equal(program.uses, 1, 'the hidden cast member is first-used');
  assert.equal(backlog.uses, 0, 'programs nothing in the scene holds are not touched by drainScene');
  assert.equal(pool.drainScene(scene, 0), 0);
});

test('past its cap the veil drain keeps first-using scene-held programs while the veil is up, without holding the veil', async () => {
  const { installShaderLinkReporter } = await import('../src/render/shaderLinkReporter.js');
  const { createVeilSettle } = await import('../src/render/veilSettle.js');
  const { renderer, make } = fakeLinkRenderer();
  assert.equal(installShaderLinkReporter(renderer), true);
  const scene = new THREE.Scene();
  const pool = renderer.userData.spacefaceUnusedPrograms;
  const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, scene };
  let now = 0;
  const veil = createVeilSettle(render, { host: {}, now: () => (now += 50), unusedPrograms: () => pool, drainCapMs: 100, minMs: 0, capMs: 100 });
  veil(); veil(); veil(); // past the cap
  const backlog = make('not-in-scene');
  const bead = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  bead.name = 'sf-beacon-lamp-536'; scene.add(bead);
  const program = make('beacon');
  renderer.properties.get(bead.material).currentProgram = program;
  assert.equal(veil(), 0, 'never holds the veil past the cap');
  assert.equal(program.uses, 1, 'late scene program linked while still veiled');
  assert.equal(backlog.uses, 0, 'no generic backlog drain past the cap');
  assert.equal(render.veilDrain.lateDrained, 1);
  render.flightVeilHoldsSim = false;
  const after = make('after-lift');
  const m2 = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); scene.add(m2);
  renderer.properties.get(m2.material).currentProgram = after;
  assert.equal(veil(), 0);
  assert.equal(after.uses, 0, 'nothing is forced once the veil has lifted');
});

test('wanted search ring is minted hidden on demand, named for the first-flight cohort', async () => {
  const { vfx, WANTED_SEARCH_RING_NAME } = await import('../src/render/vfx.js');
  const self = { _scene: new THREE.Scene(), _wantedRing: null };
  const ring = vfx._ensureWantedSearchRing.call(self);
  assert.ok(ring && ring.isMesh);
  assert.equal(ring.name, WANTED_SEARCH_RING_NAME);
  assert.equal(ring.visible, false, 'never draws until a wanted volume exists');
  assert.equal(ring.material.isShaderMaterial, true);
  assert.equal(vfx._ensureWantedSearchRing.call(self), ring, 'idempotent');
  assert.deepEqual(collectFirstFlightEffectRoots(self._scene), [ring]);
  assert.equal(vfx._ensureWantedSearchRing.call({ _scene: null, _wantedRing: null }), null);
});

test('hull hit-flash clone keeps the original program identity (key + compile hook), so a first hit links nothing', async () => {
  const { syncHullHitFlash } = await import('../src/render/hullHitFlash.js');
  const { createHitFlashBook } = await import('../src/render/vfx/bodyHitRead.js');
  const book = createHitFlashBook(8);
  const standIn = new THREE.MeshStandardMaterial({ color: 0x6a7688, emissive: 0, roughness: 0.9 });
  standIn.customProgramCacheKey = () => '';
  const hook = function surfaceHook() {};
  standIn.onBeforeCompile = hook;
  const plain = new THREE.MeshStandardMaterial({ color: 0x884422 });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), standIn);
  const mesh2 = new THREE.Mesh(new THREE.BufferGeometry(), plain);
  const group = new THREE.Group();
  group.add(mesh, mesh2);
  book.noteHit(77, 1.0, 1);
  const level = syncHullHitFlash(77, group, 1.0, false, book);
  assert.ok(level > 0, 'flash applied');
  assert.notEqual(mesh.material, standIn, 'a private clone is swapped in');
  assert.equal(mesh.material.customProgramCacheKey(), '', 'canonical key survives the clone');
  assert.equal(mesh.material.onBeforeCompile, hook, 'surface hook survives the clone');
  assert.equal(mesh2.material.customProgramCacheKey(), plain.customProgramCacheKey(), 'default materials unchanged in identity');
});

test('serial-link compile: captured programs are first-used at compile time only inside the hidden-link window', async () => {
  const { installShaderLinkReporter } = await import('../src/render/shaderLinkReporter.js');
  const { linkCapturedProgramsWhileHidden } = await import('../src/render/bloom.js');
  const { renderer, make } = fakeLinkRenderer();
  assert.equal(installShaderLinkReporter(renderer), true);
  const material = new THREE.MeshBasicMaterial();
  const program = make('late-cast');
  renderer.properties.get(material).currentProgram = program;
  assert.equal(linkCapturedProgramsWhileHidden(renderer, new Set([material])), 0, 'no window installed: draw path links');
  let open = false;
  renderer.userData.spacefaceHiddenLinkWindow = () => open;
  assert.equal(linkCapturedProgramsWhileHidden(renderer, new Set([material])), 0, 'window closed (after the lift): untouched');
  assert.equal(program.uses, 0);
  open = true;
  assert.equal(linkCapturedProgramsWhileHidden(renderer, new Set([material])), 1, 'behind the shell: linked now');
  assert.equal(program.uses, 1);
  assert.equal(linkCapturedProgramsWhileHidden(renderer, new Set([material])), 0, 'already used programs are not touched again');
});

test('veil drain first-uses the held opening cast before any scene tier, in and past the cap (6da7 lt-r4c1 curtain)', async () => {
  const { installShaderLinkReporter } = await import('../src/render/shaderLinkReporter.js');
  const { createVeilSettle } = await import('../src/render/veilSettle.js');
  const { renderer, make } = fakeLinkRenderer();
  assert.equal(installShaderLinkReporter(renderer), true);
  const scene = new THREE.Scene();
  const visible = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()); scene.add(visible);
  const visibleProgram = make('visible');
  renderer.properties.get(visible.material).currentProgram = visibleProgram;
  const curtainMat = new THREE.ShaderMaterial();
  const curtain = make('inner_clearance_curtain');
  const variant = make('curtain-variant');
  const rec = renderer.properties.get(curtainMat);
  rec.currentProgram = curtain; rec.programs = new Map([['a', curtain], ['b', variant]]);
  const pool = renderer.userData.spacefaceUnusedPrograms;
  assert.equal(pool.drainMaterials([curtainMat], 1e9), 2, 'current + cached variants');
  assert.equal(pool.drainMaterials([curtainMat], 1e9), 0, 'idempotent');
  const lateMat = new THREE.ShaderMaterial();
  const late = make('overtone');
  renderer.properties.get(lateMat).currentProgram = late;
  const held = [lateMat];
  const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, scene };
  let now = 0;
  const veil = createVeilSettle(render, { host: {}, now: () => (now += 20), unusedPrograms: () => pool, priorityMaterials: () => held, drainCapMs: 10_000 });
  veil();
  assert.equal(late.uses, 1, 'held cast program first');
  assert.equal(visibleProgram.uses, 0, 'scene tiers wait for the held cast');
  veil();
  assert.equal(visibleProgram.uses, 1, 'then the visible scene');
  // past the cap
  const lateMat2 = new THREE.ShaderMaterial();
  const late2 = make('curtain-late');
  renderer.properties.get(lateMat2).currentProgram = late2;
  held.push(lateMat2);
  let t2 = 0;
  const veil2 = createVeilSettle(render, { host: {}, now: () => (t2 += 50), unusedPrograms: () => pool, priorityMaterials: () => held, drainCapMs: 100, minMs: 0, capMs: 100 });
  veil2(); veil2(); veil2();
  assert.equal(late2.uses, 1, 'held cast linked past the cap while veiled');
  assert.equal(veil2(), 0, 'never holds the veil past the cap');
});

test('heldOpeningCastMaterials lists every held kind', async () => {
  const { holdOpeningCastPrograms, heldOpeningCastMaterials, resetOpeningCastProgramHoldsForTest } = await import('../src/render/openingCastProgramHold.js');
  resetOpeningCastProgramHoldsForTest();
  const a = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  const b = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  holdOpeningCastPrograms('morrow', a); holdOpeningCastPrograms('vesper', b);
  assert.deepEqual(heldOpeningCastMaterials(), [a.material, b.material]);
  resetOpeningCastProgramHoldsForTest();
  assert.deepEqual(heldOpeningCastMaterials(), []);
});
