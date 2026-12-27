import assert from 'node:assert/strict';
import { closeSync, openSync, readSync } from 'node:fs';
import test from 'node:test';
import { Color } from 'three';

import { createGameState } from '../src/core/gameState.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { FACTION_PALETTES } from '../src/data/palettes.js';
import {
  PROFILE_BY_ID,
  resolveBackgroundComposition,
  resolveBackgroundStructure,
  resolveSectorVisualProfile,
  SECTOR_VISUAL_PROFILES,
} from '../src/data/sectorVisualProfiles.js';
import {
  DEFAULT_BLOOM_STRENGTH,
  DEFAULT_CINEMATIC_TOE,
  DEFAULT_POST_OPTIONS,
  resolveEffectiveSectorPost,
  resolvePostToeFloorSrgb,
} from '../src/render/post/postPresentation.js';
import { resolveDeepFieldStructureRecipe } from '../src/render/deepFieldStructureRecipes.js';
import {
  applyAuthoredSurfaceTint,
  authoredPreloadPlanForEntity,
  authoredSurfaceTintRole,
  requiresProductionWholeShipForEntity,
  wholeShipVisualForEntity,
} from '../src/render/partsLibrary.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { render } from '../src/render/renderer.js';
import { createSectorPostTransition } from '../src/render/rendererSectorPost.js';
import { SECTOR_VISUAL_TRANSITION_SECONDS } from '../src/render/sectorVisualTransition.js';
import { KESTREL_HERO_COLORS } from '../src/render/ships/kestrelHero.js';
import { resolveBloomRadianceScale } from '../src/render/vfx.js';
import { SECTOR_PALETTE_CLASSES, SECTORS } from '../src/data/sectors.js';

function rgb01(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255];
}

function hslSaturation(hex) {
  const [r, g, b] = rgb01(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) * 0.5;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
}

function relativeLuminance(hex) {
  const linear = rgb01(hex).map((channel) => (
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ));
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function assertClose(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= 1e-12, `${message}: expected ${expected}, got ${actual}`);
}

function readGlbJson(url) {
  const descriptor = openSync(url, 'r');
  try {
    const header = Buffer.alloc(20);
    assert.equal(readSync(descriptor, header, 0, header.length, 0), header.length);
    assert.equal(header.toString('ascii', 0, 4), 'glTF', 'release asset must be a binary glTF');
    assert.equal(header.toString('ascii', 16, 20), 'JSON', 'first GLB chunk must be JSON');
    const jsonLength = header.readUInt32LE(12);
    const jsonBytes = Buffer.alloc(jsonLength);
    let offset = 0;
    while (offset < jsonLength) {
      const read = readSync(descriptor, jsonBytes, offset, jsonLength - offset, 20 + offset);
      assert.ok(read > 0, 'release GLB JSON chunk ended early');
      offset += read;
    }
    return JSON.parse(jsonBytes.toString('utf8').replace(/\u0000+$/u, ''));
  } finally {
    closeSync(descriptor);
  }
}

function materialFromGlbDefinition(definition) {
  const factor = definition.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1];
  return {
    name: definition.name || '',
    userData: definition.extras || {},
    color: new Color().setRGB(factor[0], factor[1], factor[2]),
    emissive: new Color(0, 0, 0),
    needsUpdate: false,
  };
}

test('Helios receives a bespoke high-readability environment profile', () => {
  const profile = resolveSectorVisualProfile({
    id: 'sector_helios_prime',
    palette: SECTOR_PALETTE_CLASSES.core,
  });

  assert.equal(profile.id, 'helios_core');
  assert.equal(profile.skyPalette, 'AZURE');
  assert.equal(profile.background.nebulaOpacity, 0,
    'clear civilized space should not be covered by a full-screen nebula');
  assert.ok(profile.lighting.ambient <= 0.25,
    'space lighting needs directional form instead of flat ambient fill');
  assert.ok(profile.lighting.key >= profile.lighting.ambient * 6);
  assert.ok(profile.post.bloomStrengthScale >= 1);
  assert.ok(profile.background.structure.starDensity <= 0.6,
    'the painted sky keeps its dark side quiet under a thin field of stars');
});

test('every sector holds directional contrast, including the low-key Sedna transit', () => {
  for (const profile of Object.values(SECTOR_VISUAL_PROFILES)) {
    const l = profile.lighting;
    if (profile.id === 'sedna_dark') {
      assert.deepEqual([l.ambient, l.key, l.rim, l.fill], [0.075, 1.85, 1.75, 0.25]);
    } else {
      assert.ok(l.ambient >= 0.12 && l.ambient <= 0.25, `${profile.id} ambient ${l.ambient}`);
      assert.ok(l.key >= 2.2 && l.key <= 3.6, `${profile.id} key ${l.key}`);
      assert.ok(l.fill >= 0.35 && l.fill <= 0.8, `${profile.id} fill ${l.fill}`);
    }
    assert.ok(l.rim >= 0.9 && l.rim <= 1.8, `${profile.id} rim ${l.rim}`);
    assert.ok(l.key >= l.ambient * 6,
      `${profile.id} key ${l.key} must dominate ambient ${l.ambient}`);
    assert.ok(l.rim >= l.fill,
      `${profile.id} rim ${l.rim} must out-separate fill ${l.fill}`);
  }
});

test('way-of-life sectors resolve their own authored rig and key tint', () => {
  const cases = [
    ['sector_vesta_forge', 'vesta_forge', 0xffc98f, 0xd09a6a],
    ['sector_pallas_drift', 'pallas_drift', 0xd9e6ff, 0x9fb4d8],
    ['sector_sker_haven', 'sker_haven', 0xffb45e, 0xc98d5c],
    ['sector_ceres_belt', 'ceres_belt', 0xf0e2c8, 0xb8a48f],
    ['sector_dione_lane', 'dione_lane', 0xdfe9ff, 0xc9a06e],
    // PLACES-1 (INV-25 item 1): the three story sectors that previously shared a family look.
    ['sector_io_reach', 'io_reach', 0xffd98f, 0xc08a62],
    ['sector_charon_expanse', 'charon_expanse', 0xdfe9f2, 0x8fa0b4],
    ['sector_ashfall_reach', 'ashfall_reach', 0xff9d62, 0x6f5148],
  ];
  for (const [sectorId, profileId, keyColor, fillColor] of cases) {
    const profile = resolveSectorVisualProfile({ id: sectorId });
    assert.equal(profile.id, profileId, `${sectorId} resolves its own profile`);
    assert.equal(profile.lighting.keyColor, keyColor, `${sectorId} key tint`);
    assert.equal(profile.lighting.fillColor, fillColor, `${sectorId} fill tint`);
    assert.ok(profile.background && profile.post,
      `${sectorId} inherits its family sky + post block`);
    assert.equal(Object.isFrozen(profile.lighting), true);
  }
  // Tethys keeps its junction profile; family fallbacks still serve unmapped sectors.
  assert.equal(resolveSectorVisualProfile({ id: 'sector_tethys_junction' }).id, 'tethys');
  // PLACES-1: the Reach now wears its own rig — an unmapped fringe-class sector (frontier rows
  // resolve by palette tint) still falls back to the family profile.
  assert.equal(resolveSectorVisualProfile({ id: 'sector_io_reach' }).id, 'io_reach');
  // C24: Kepler now wears its own rig — an unmapped fringe-class sector id still falls back
  // to the family profile by palette tint.
  assert.equal(resolveSectorVisualProfile({ id: 'sector_kepler_scar' }).id, 'kepler_scar');
  assert.equal(resolveSectorVisualProfile({
    id: 'sector_unmapped_fringe', palette: SECTOR_PALETTE_CLASSES.fringe,
  }).id, 'fringe');
});

test('every authored profile key points at a real authored sector', () => {
  const sectorIds = new Set(SECTORS.map((s) => s.id));
  for (const key of PROFILE_BY_ID.keys()) {
    assert.ok(sectorIds.has(key), `profile key ${key} has no authored sector`);
    const profile = PROFILE_BY_ID.get(key);
    assert.ok(Object.values(SECTOR_VISUAL_PROFILES).includes(profile),
      `profile key ${key} resolves outside the authored profile table`);
  }
});

test('sector profiles own a stable background composition instead of only a color grade', () => {
  const helios = resolveBackgroundComposition(resolveSectorVisualProfile({
    id: 'sector_helios_prime',
    palette: SECTOR_PALETTE_CLASSES.core,
  }));
  const anomaly = resolveBackgroundComposition(resolveSectorVisualProfile({
    id: 'unknown-anomaly',
    palette: { ...SECTOR_PALETTE_CLASSES.anomaly },
  }));

  assert.equal(helios.signatureHero, null, 'the giant is in the Helios painting, not a second body over it');
  assert.equal(helios.keyAngle, 0.6, 'hulls are lit from the painted star');
  assert.equal(helios.planetChance, 0, 'and no procedural planet drifts across it');
  assert.ok(anomaly.planetChance > helios.planetChance,
    'the scar rolls its own cold bodies; Helios owns exactly its painted giant');
  assert.ok(anomaly.wormholeChance > helios.wormholeChance,
    'anomaly space has its own recognizable hero-object grammar');
  assert.equal(Object.isFrozen(helios), true);
});

test('background composition resolution clamps malformed optional profile data', () => {
  const composition = resolveBackgroundComposition({
    background: {
      composition: {
        planetChance: 8,
        wormholeChance: -4,
        ringChance: Number.NaN,
        cometInterval: [90, 10],
        signatureHero: { kind: 'planet', frac: 0.55 },
      },
    },
  });

  assert.equal(composition.planetChance, 1);
  assert.equal(composition.wormholeChance, 0);
  assert.equal(composition.ringChance, 0.45);
  assert.deepEqual(composition.cometInterval, [10, 90]);
  assert.equal(composition.signatureHero.frac, 0.40, 'signature planet diameter is capped at 40%');
});

test('palette classes resolve stable visual families after save round-trips', () => {
  const copiedAnomalyPalette = { ...SECTOR_PALETTE_CLASSES.anomaly };
  const profile = resolveSectorVisualProfile({ id: 'sector_unknown', palette: copiedAnomalyPalette });

  assert.equal(profile.id, 'anomaly');
  assert.equal(profile.skyPalette, 'ION');
  assert.equal(profile.background.nebulaOpacity, 0,
    'anomaly identity must stay localized rather than lifting the full frame');
  const coreRecipe = resolveDeepFieldStructureRecipe(resolveBackgroundStructure(resolveSectorVisualProfile(null)));
  const anomalyRecipe = resolveDeepFieldStructureRecipe(resolveBackgroundStructure(profile));
  assert.notEqual(anomalyRecipe.id, coreRecipe.id,
    'anomaly identity comes from an authored spatial composition, not a color wash');
  assert.deepEqual(anomalyRecipe.ribbons, [],
    'the anomaly composition must not replace fullscreen gas with visible procedural wires');
  assert.ok(anomalyRecipe.starAssociations.length >= 2,
    'the anomaly composition retains deterministic localized stellar structure');
  assert.ok(profile.post.bloomStrengthScale >= 1,
    'sector identity may shape bloom without suppressing the live energy baseline');
});

test('visual profiles are immutable shared data and unknown sectors fall back safely', () => {
  const profile = resolveSectorVisualProfile(null);

  assert.equal(profile.id, 'core');
  assert.equal(Object.isFrozen(profile), true);
  assert.equal(Object.isFrozen(profile.lighting), true);
  assert.throws(() => { profile.lighting.key = 99; }, TypeError);
});

test('renderer transition starts from the shared post defaults owned by the graph', () => {
  const transition = createSectorPostTransition();
  assert.deepEqual(transition.options, { ...DEFAULT_POST_OPTIONS, bloomStrength: 0 });
  assert.equal(Object.isFrozen(DEFAULT_POST_OPTIONS), true);
  assert.equal(DEFAULT_POST_OPTIONS.bloom, true);
  assert.equal(DEFAULT_POST_OPTIONS.exposure, 1);
  assert.equal(DEFAULT_POST_OPTIONS.acesToneMapping, true);
});

test('sector grade waits for crossing stock, retargets mid-flight and publishes the last frame once', () => {
  const patches = [];
  const owner = Object.assign(Object.create(render), {
    state: { mode: 'flight', world: { currentSectorId: 'core' }, settings: { video: { brightness: 1 } } },
    _sectorPostTransition: createSectorPostTransition(),
    _renderGraph: { setOptions(options) { patches.push({ ...options }); } },
  });
  owner.setSectorPostProfile({ exposure: 1 });
  owner.setSectorPostProfile({ exposure: 0.8 });
  owner._crossingStock = { sectorId: 'core' };
  const half = SECTOR_VISUAL_TRANSITION_SECONDS / 2;
  owner._updateSectorPostTransition(half);
  assert.equal(patches.at(-1).exposure, 1);
  owner._crossingStock = null;
  owner._updateSectorPostTransition(half);
  assertClose(patches.at(-1).exposure, 0.9, 'halfway through the first crossing');
  owner.setSectorPostProfile({ exposure: 1.1 });
  owner._updateSectorPostTransition(half);
  assertClose(patches.at(-1).exposure, 1, 'new crossing starts at the displayed exposure');
  const count = patches.length;
  owner._updateSectorPostTransition(half);
  assert.equal(patches.length, count + 1);
  assert.equal(patches.at(-1).exposure, 1.1);
  assert.equal(owner._sectorPostTransition.active, false);
});

test('repeated sector changes hold the displayed grade and apply pilot brightness exactly once', () => {
  for (const brightness of [0.7, 1.35]) {
    let live;
    const owner = Object.assign(Object.create(render), {
      state: { mode: 'flight', world: { currentSectorId: 'core' }, settings: { video: { brightness } } },
      _sectorPostTransition: createSectorPostTransition(),
      _renderGraph: { setOptions(options) { live = { ...options }; } },
    });
    const half = SECTOR_VISUAL_TRANSITION_SECONDS / 2;
    owner.setSectorPostProfile({ exposure: 1.1, grade: 0.6 });
    owner.setSectorPostProfile({ exposure: 0.8, grade: 0.4 });
    owner._updateSectorPostTransition(half);
    assertClose(live.exposure, 0.95 * brightness, 'first blend');
    owner.setSectorPostProfile({ exposure: 1.2, grade: 0.7 });
    assertClose(live.exposure, 0.95 * brightness, 'retarget frame');
    assertClose(live.grade, 0.5, 'retarget keeps the visible tint');
    owner._crossingStock = { sectorId: 'core' };
    owner.setSectorPostProfile(null);
    owner._updateSectorPostTransition(half);
    assertClose(live.exposure, 0.95 * brightness, 'waiting for fresh traffic');
    owner._crossingStock = null;
    owner._updateSectorPostTransition(half);
    assertClose(live.exposure, 0.975 * brightness, 'towards base exposure');
    owner._updateSectorPostTransition(half);
    assertClose(live.exposure, brightness, 'settled');
  }
});

test('live bloom defaults resolve through renderer and render-graph behavior for every sector', () => {
  const state = createGameState(0x046);
  const profiles = Object.values(SECTOR_VISUAL_PROFILES);
  const expected = {
    // DEFAULT_BLOOM_STRENGTH 0.40 (owner 2026-10-27 bloom discipline) x each profile's scale (1.0 for
    // every sector since 2026-11-11: identity shapes light, not extra bloom; no threshold bias).
    helios_core: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 1.02 },
    core: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.99 },
    belt: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    fringe: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    anomaly: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    tethys: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    // Per-sector rigs inherit their palette family's post block.
    ceres_belt: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    vesta_forge: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    pallas_drift: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    sker_haven: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    // dione_lane derives from core and inherits its post block unchanged.
    dione_lane: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.99 },
    viscera: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.94 },
    // PLACES-1 (INV-25 items 1+2): the new rigs inherit their palette family's post block —
    // io_reach from fringe, charon_expanse from belt, ashfall_reach from anomaly — and the
    // pale-ice family authors its own (identity shapes light, not extra bloom).
    io_reach: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    charon_expanse: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    ashfall_reach: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    pale_ice: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    // C24: the ten frontier rigs inherit their palette family's post block — nyx/proteus/eunomia
    // from fringe, hyperion/kepler/rhea from belt, orcus/phoebe/triton/sedna from anomaly.
    nyx_march: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    hyperion_cut: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    kepler_scar: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    orcus_shadow: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    rhea_cinder: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    phoebe_echo: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    proteus_well: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    triton_wake: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
    eunomia_gulf: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.96 },
    sedna_dark: { bloomStrength: 0.40, bloomThreshold: 1.00, exposure: 0.97 },
  };

  assert.equal(DEFAULT_BLOOM_STRENGTH, 0.40);
  assert.equal(state.settings.video.bloom, true);
  assert.equal(state.settings.video.bloomStrength, DEFAULT_BLOOM_STRENGTH,
    'game-state and post-processor defaults must describe the same live route');

  for (const profile of profiles) {
    assert.ok(profile.post.bloomStrengthScale >= 1,
      `${profile.id} must not suppress the live bloom-strength baseline`);
    assert.ok(profile.post.bloomThresholdBias <= 0,
      `${profile.id} must not hide authored energy behind a higher threshold`);
    assert.ok(DEFAULT_BLOOM_STRENGTH * profile.post.bloomStrengthScale >= DEFAULT_BLOOM_STRENGTH,
      `${profile.id} must retain at least the default bloom energy`);
    const effective = resolveEffectiveSectorPost(state.settings.video, profile.post);
    // _applySectorPost reads this.state for the preset gate (_budgetPostQualityPreset) —
    // the stub must carry the same game state the live renderer would.
    const rendererEffective = render._applySectorPost.call(
      Object.assign(Object.create(render), { _sectorPost: profile.post, state }),
      render._normalizePostVideo(state.settings.video),
    );
    assertClose(effective.bloomStrength, expected[profile.id].bloomStrength,
      `${profile.id} effective strength`);
    assertClose(effective.bloomThreshold, expected[profile.id].bloomThreshold,
      `${profile.id} effective threshold`);
    assertClose(effective.exposure, expected[profile.id].exposure,
      `${profile.id} effective exposure`);
    assertClose(rendererEffective.bloomStrength, effective.bloomStrength,
      `${profile.id} renderer strength contract`);
    assertClose(rendererEffective.bloomThreshold, effective.bloomThreshold,
      `${profile.id} renderer threshold contract`);
  }

  const clamped = resolveEffectiveSectorPost(
    { bloomStrength: 0.9, bloomThreshold: 0.05 },
    { bloomStrengthScale: 2, bloomThresholdBias: -0.2 },
  );
  assert.equal(clamped.bloomStrength, 1, 'sector multiplication clamps to the supported slider ceiling');
  assert.equal(clamped.bloomThreshold, 0, 'negative sector bias cannot produce an invalid threshold');

  const anomaly = render._applySectorPost.call(
    Object.assign(Object.create(render), { _sectorPost: SECTOR_VISUAL_PROFILES.anomaly.post, state }),
    render._normalizePostVideo(state.settings.video),
  );
  let graphPatch = null;
  const rendererHarness = Object.create(render);
  Object.assign(rendererHarness, {
    state,
    _sectorPost: SECTOR_VISUAL_PROFILES.anomaly.post,
    _postOptionsSig: null,
    _renderGraph: { setOptions(patch) { graphPatch = { ...patch }; } },
    renderer: { toneMappingExposure: 0, toneMapping: null },
  });
  rendererHarness._syncPostOptions(true);
  for (const key of ['bloomStrength', 'bloomThreshold', 'exposure', 'grade', 'vignette', 'toe', 'grain']) {
    assertClose(graphPatch[key], anomaly[key], `graph follows the authored ${key}`);
  }
  assert.equal(graphPatch.acesToneMapping, anomaly.acesToneMapping);

  const graph = new SpaceRenderGraph({
    isWebGLRenderer: true,
    capabilities: { isWebGL2: false },
  }, { enabled: false, ...graphPatch });
  const diagnostics = graph.diagnostics();
  assertClose(diagnostics.bloomStrength, anomaly.bloomStrength, 'alternate graph strength contract');
  assertClose(diagnostics.bloomThreshold, anomaly.bloomThreshold, 'alternate graph threshold contract');
  assertClose(diagnostics.exposure, anomaly.exposure, 'alternate graph exposure contract');
  assertClose(diagnostics.grade, anomaly.grade, 'alternate graph grade contract');
  assertClose(diagnostics.vignette, anomaly.vignette, 'alternate graph vignette contract');
  assertClose(diagnostics.toe, anomaly.toe, 'alternate graph toe contract');
  assertClose(graph.compositeMaterial.uniforms.uToe.value, anomaly.toe, 'alternate graph live toe uniform');
  assert.match(graph.compositeMaterial.fragmentShader, /applySpacePostPresentation/,
    'alternate graph compiles the shared black-preserving presentation function');
  assert.doesNotMatch(graph.compositeMaterial.fragmentShader, /graded\s*\+=/,
    'alternate graph must not restore its former additive cyan black lift');
  graph.dispose();

  assertClose(resolveBloomRadianceScale({ bloom: true, bloomStrength: DEFAULT_BLOOM_STRENGTH }), 1.4,
    'the named direct-radiance baseline stays stable while the compositor owns spill strength');
  for (const strength of [0, Number.EPSILON, 0.1, 0.35, DEFAULT_BLOOM_STRENGTH, 1]) {
    assertClose(resolveBloomRadianceScale({ bloom: true, bloomStrength: strength }), 1.4,
      `source radiance must not double-scale bloom strength ${strength}`);
    assertClose(resolveBloomRadianceScale({ bloom: true, bloomStrength: strength }) * strength,
      1.4 * strength, `combined spill response stays linear at ${strength}`);
  }
  assert.equal(resolveBloomRadianceScale({ bloom: false, bloomStrength: DEFAULT_BLOOM_STRENGTH }), 1.4,
    'bloom-off changes compositor spill only, not authored source radiance');
});

test('the calibrated cinematic toe lands near the documented perceptual black floor', () => {
  assert.equal(DEFAULT_CINEMATIC_TOE, 0.0039);
  const bytes = resolvePostToeFloorSrgb().map((channel) => Math.round(channel * 255));
  assert.deepEqual(bytes, [11, 12, 14]);
  assert.ok(Math.max(...bytes) <= 16,
    'the toe must not restore the former byte-35 full-frame blue veil');
});

test('paint-driven faction hulls carry hue while sterile-white and structural-nacre identities stay exact', () => {
  const factionRows = Object.entries(FACTION_PALETTES);
  const materialIdentityExceptions = {
    faction_fulfillment: '#D8D8D0',
    faction_verge_layers: '#B0A8B8',
  };

  for (const [factionId, palette] of factionRows) {
    assert.match(palette.hull, /^#[0-9A-F]{6}$/i, `${factionId} hull is a valid color`);
    if (materialIdentityExceptions[factionId]) {
      assert.equal(palette.hull, materialIdentityExceptions[factionId],
        `${factionId} keeps its canon material identity instead of generic saturated paint`);
      continue;
    }
    assert.ok(hslSaturation(palette.hull) >= 0.25,
      `${factionId} paint-driven dominant hull must remain meaningfully saturated`);
  }
  assert.equal(new Set(factionRows.map(([, palette]) => palette.hull.toLowerCase())).size, factionRows.length,
    'dominant hull paint remains faction-distinct');
});

test('procedural Kestrel fallback keeps a cobalt shell with subordinate cyan contrast', () => {
  assert.equal(KESTREL_HERO_COLORS.shell, '#315f83');
  assert.equal(KESTREL_HERO_COLORS.frontier, '#4ecbe0');
  assert.ok(hslSaturation(KESTREL_HERO_COLORS.shell) >= 0.35,
    'the dominant Kestrel shell must not regress to warm grey');
  assert.ok(relativeLuminance(KESTREL_HERO_COLORS.frontier)
    - relativeLuminance(KESTREL_HERO_COLORS.shell) >= 0.3,
  'Free Frontier cyan remains a bright contrast against the dominant shell');
});

test('ordinary Kestrel route selects the authored GLB and applies its cobalt/cyan material roles', () => {
  const player = {
    id: 'player',
    isPlayer: true,
    type: 'ship',
    team: 0,
    data: { defId: NEW_GAME.shipId },
  };
  assert.equal(NEW_GAME.shipId, 'ship_kestrel');
  assert.equal(requiresProductionWholeShipForEntity(player), true,
    'ordinary player construction must require the production whole ship');
  const selection = wholeShipVisualForEntity(player, { requiredWholeShip: true });
  assert.equal(selection.file, 'wholeships/kestrel.glb');
  assert.equal(selection.assetId, 'SF_K0_KESTREL_BORROWED_TIME_V4');
  assert.deepEqual(authoredPreloadPlanForEntity(player, { requiredWholeShip: true }), {
    hull: ['wholeships/kestrel.glb'],
  },
    'the same pure selector used by flight residency must preload the authored body');

  const glb = readGlbJson(new URL(`../assets/ships/release/parts/${selection.file}`, import.meta.url));
  const definitions = new Map((glb.materials || []).map((material) => [material.name, material]));
  assert.ok(definitions.has('Material_Hull'), 'release GLB must expose its dominant hull material');
  // Forge Hitch (tools/blender/forge/ships/kestrel.py) names its frontier-cyan livery Material_Accent.
  assert.ok(definitions.has('Material_Accent'),
    'release GLB must expose its canonical cyan accent material');
  const hull = materialFromGlbDefinition(definitions.get('Material_Hull'));
  const accent = materialFromGlbDefinition(definitions.get('Material_Accent'));
  assert.equal(authoredSurfaceTintRole({}, hull), 'hull');
  assert.equal(authoredSurfaceTintRole({}, accent), 'accent');

  const free = FACTION_PALETTES.faction_free;
  applyAuthoredSurfaceTint(hull, free.hull, 'hull');
  applyAuthoredSurfaceTint(accent, free.accent, 'accent');
  assert.ok(hull.color.b > hull.color.r,
    'the authored hull material receives a cobalt/cyan identity bias instead of remaining neutral');
  assert.ok(accent.color.b - accent.color.r > hull.color.b - hull.color.r,
    'the authored cyan accent remains more chromatic than the dominant hull factor');
  assert.ok(relativeLuminance(free.accent) - relativeLuminance(free.hull) >= 0.3,
    'the live authored-route palette preserves bright cyan hierarchy over the dark hull');
});
