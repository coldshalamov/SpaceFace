// src/core/videoSettingsDefaults.js — the video-settings defaults and clamps with no Three.js and no imports:
// GPU capability detection, quality presets, the frame cap, world resolution and display brightness.
// Lives in core so the title (graphicsProfileBootstrap, gameState defaults) can read them without pulling
// the render graph. src/render/{adaptiveQuality,worldResolution,brightness}.js re-export it for the
// renderer, which has not moved its imports yet.

// src/render/adaptiveQuality.js — GPU capability detection, quality presets and the frame cap.
//
// Owner rule 2026-11-29: quality is chosen once from the detected GPU on first launch, then belongs
// to Settings. It never changes from frame time during play. This module used to hold four runtime
// governors (frame-time resolution, GPU-budget resolution, smooth DRS, a 30/60 presentation
// governor); they were deleted. The only automatic reduction left is the software-renderer
// emergency profile, taken once when the context is a CPU rasterizer.
//
// Contract (consumed by src/render/renderer.js and src/core/presentationRunner.js):
//   detectGpu(renderer) -> { renderer:string, vendor:string, software:bool, tier:string }
//   chooseFirstRunPreset(gpuInfo, cores, memoryGb) -> Low, Balanced or High preset ID
//
// No Three.js import (reads through the passed WebGLRenderer's raw context); no per-frame allocation.

// Substrings that identify a CPU/software WebGL backend (no in-game setting makes these fast).
const SOFTWARE_RE = /swiftshader|llvmpipe|software|basic render|microsoft basic|softpipe|mesa offscreen|apple software/i;
// Substrings that identify integrated / mobile GPUs (fast enough, but a lower floor is safer).
const INTEGRATED_RE = /intel|uhd|hd graphics|iris|apple m\d|apple gpu|adreno|mali|powervr|integrated|vivante/i;
// AMD's integrated parts say neither "intel" nor "integrated": a Ryzen APU reports "Radeon(TM)
// Graphics", "Radeon Vega 8 Graphics" (also "RX Vega 11 Graphics" on the 2400G/3400G), a mobile
// "Radeon 780M", the Steam Deck's "AMD Custom GPU 0405" / "0932", or a Mesa codename ("AMD RENOIR",
// "(radeonsi, vangogh, LLVM ...)"). Every form is anchored so the dedicated cards that share a
// family word stay out: "Radeon RX 6800M" and "Radeon Pro 5500M" have a word between "Radeon" and
// the digits, and "RX Vega 64" / "Pro Vega 20" carry no "Graphics" suffix. The codenames are APU-only
// (no navi/polaris/vega10, which are dedicated cards).
const AMD_INTEGRATED_RE = /radeon(?:\s*\(tm\))?\s+(?:graphics|r[2-7]\s+graphics|\d{3,4}m\b)|vega\s*(?:\d+\s+graphics|mobile)|\bamd\s+custom\s+gpu\b|\b(?:raven2?|picasso|renoir|lucienne|cezanne|barcelo|rembrandt|mendocino|phoenix|stoney|carrizo|kaveri|vangogh)\b/i;
// Intel's dedicated Arc cards carry the "intel" the integrated test keys on, so they are named here
// and tested BEFORE it: Alchemist A-series (desktop, "M" mobile, Pro), Battlemage B570/B580, and
// Pro B50/B60. The branding is NOT a reliable split by letter: integrated parts are "Arc(TM)
// Graphics", "Arc(TM) 140V GPU" and the Panther Lake "Arc B390/B370", so B-series is matched by
// its known dedicated model numbers, never by letter alone.
const INTEL_ARC_DISCRETE_RE = /\barc(?:\s*\(tm\))?\s+(?:a\d{2,3}m?|b5\d{2}|pro\s+[ab]\d{2,3})\b/i;
// What a browser reports when it hides the real GPU (the unmasked-renderer extension is blocked or
// absent, so the fallback is gl.RENDERER). It names no hardware, so it is `unknown`, not `discrete`.
const UNIDENTIFIED_RENDERER_RE = /^\s*(?:webkit webgl|mozilla|webgl|generic(?: renderer)?)\s*$/i;

// Read the unmasked renderer/vendor strings and classify the GPU into a coarse performance tier.
export function detectGpu(renderer) {
  let rendererStr = '';
  let vendorStr = '';
  try {
    const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
        vendorStr = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '');
      }
      if (!rendererStr) rendererStr = String(gl.getParameter(gl.RENDERER) || '');
      if (!vendorStr) vendorStr = String(gl.getParameter(gl.VENDOR) || '');
    }
  } catch (_) { /* detection is best-effort; fall through to 'unknown' */ }

  const software = SOFTWARE_RE.test(rendererStr) || SOFTWARE_RE.test(vendorStr);
  let tier;
  if (software) tier = 'software';
  else if (!rendererStr || UNIDENTIFIED_RENDERER_RE.test(rendererStr)) tier = 'unknown';
  else if (INTEL_ARC_DISCRETE_RE.test(rendererStr)) tier = 'discrete';
  else if (INTEGRATED_RE.test(rendererStr) || AMD_INTEGRATED_RE.test(rendererStr)) tier = 'integrated';
  else tier = 'discrete';

  return {
    renderer: rendererStr || 'unknown',
    vendor: vendorStr || 'unknown',
    software,
    tier,
  };
}

// --- Player quality presets -------------------------------------------------------------------
// High performance / Balanced / High quality are the player-facing modes (settings → Video →
// Quality mode, one press each so the cost of the expensive settings can be A/B'd live). Each mode
// maps to an adaptive-quality tier: the internal-resolution posture (dynamic-resolution floor +
// persisted render scale + pixel-ratio cap) and the optional presentation features that tier may
// use. A preset NEVER changes simulation content — no actor, spawn, cargo, mission, or economy
// count is read or written; it only trades rendering quality for headroom. Every preset is Manual.
//
// Presets deliberately do not disable authored world content (ships, trails, stations): they lower
// optional effects and particle density. The player chooses world resolution separately.
export const DEFAULT_VIDEO_FRAME_CAP = 60;

export const ADAPTIVE_QUALITY_TIERS = Object.freeze({
  // High performance is now a cadence profile, not a picture cut: native raster, the authored
  // two-level bloom, medium particles, Nocturne/trails/energy materials/postFx, and no sun-shadow
  // map. The authored sky's own measurement says the mid tier holds 60 fps on this iGPU, and the
  // frame is submission-bound; the 30 fps cap is the lever. The hitch governor may shed bloom/post
  // under sustained blocking but never drops raster.
  low: Object.freeze({
    id: 'low',
    label: 'High performance',
    adaptiveFloor: 0.5,
    renderScale: 1,
    pixelRatioCap: 2,
    bloom: true,
    bloomStrength: 0.40,
    bloomLevels: 2,
    // Sun shadow-maps stay out of High performance/Balanced: at the neighbourhood ortho's texel
    // density they read as crawling clumps, not depth. The High quality tier opts back in.
    shadows: false,
    nocturne: true,
    nocturneShadows: false,
    nocturneAtmosphere: true,
    nocturneQuality: 'auto',
    energyMaterials: true,
    renderGraph: false,
    engineTrails: true,
    particleQuality: 'medium',
    // GPU particle cover budget (multiples of the scene pixel count summed over live
    // additive/soft sprites; enforced at spawn in render/vfx/gpuParticlePool.js). Fixed
    // per preset like particleQuality, never adapted from frame time. Read through
    // poolCoverBudgetForPreset; deliberately NOT in PRESET_VIDEO_KEYS, so it never
    // persists into settings.video or changes the save shape.
    poolCoverBudget: 2.5,
    frameCap: 30,
    dynamicResolution: false,
    postFx: true,
    sharpen: false,
  }),
  // Medium particles, no shadow map or render graph, and a 60 fps cap.
  medium: Object.freeze({
    id: 'medium',
    label: 'Balanced',
    adaptiveFloor: 0.6,
    renderScale: 1,
    pixelRatioCap: 2,
    bloom: true,
    bloomStrength: 0.40,
    bloomLevels: 2,
    shadows: false,
    nocturne: true,
    nocturneShadows: false,
    nocturneAtmosphere: true,
    nocturneQuality: 'auto',
    energyMaterials: true,
    renderGraph: false,
    engineTrails: true,
    particleQuality: 'medium',
    poolCoverBudget: 3.5,
    frameCap: DEFAULT_VIDEO_FRAME_CAP,
    dynamicResolution: false,
    postFx: true,
    sharpen: false,
  }),
  // Everything the picture can spend: sun shadow maps (+14.6 ms at the trade hub on the iGPU
  // target — LOOK.md), the render graph's GTAO + multiscale composite, and the high particle /
  // starfield tier. Meant for GPUs with headroom; flip back to Balanced to feel the difference.
  high: Object.freeze({
    id: 'high',
    label: 'High quality',
    adaptiveFloor: 0.6,
    renderScale: 1,
    pixelRatioCap: 2,
    bloom: true,
    bloomStrength: 0.40,
    bloomLevels: 2,
    shadows: true,
    nocturne: true,
    nocturneShadows: true,
    nocturneAtmosphere: true,
    nocturneQuality: 'auto',
    energyMaterials: true,
    renderGraph: true,
    engineTrails: true,
    particleQuality: 'high',
    poolCoverBudget: 6.0,
    frameCap: 0,
    dynamicResolution: false,
    postFx: true,
    sharpen: false,
  }),
  // E8 — designed for an integrated GPU, not "everything low". Bloom, trails, and energy
  // materials stay. The sun-shadow map stays off (it crawls at this texel size; contact
  // shadows still ground the body). Particles step down from high, not off.
  igpu60: Object.freeze({
    id: 'igpu60',
    label: 'iGPU 60',
    adaptiveFloor: 0.5,
    renderScale: 0.75,
    pixelRatioCap: 1,
    bloom: true,
    bloomStrength: 0.40,
    bloomLevels: 2,
    shadows: false,
    nocturne: true,
    nocturneShadows: false,
    nocturneAtmosphere: true,
    nocturneQuality: 'auto',
    energyMaterials: true,
    renderGraph: false,
    engineTrails: true,
    particleQuality: 'medium',
    poolCoverBudget: 2.5,
    frameCap: 0,
    dynamicResolution: false,
    postFx: true,
    sharpen: false,
  }),
  // A phone is a fixed picture, chosen once at boot (owner rule 2026-11-30: no runtime quality
  // switching). 0.7 render scale keeps a 360–430 pt screen's fill cost inside a phone GPU's
  // budget, one bloom level is the cheap authored chain, reduced particles and no sun shadows
  // carry the rest, and the 30 fps cap is the cadence lever. Coarse pointer + a short side under
  // 600 px selects it on a fresh profile; Settings → Video can choose another picture afterwards.
  phone: Object.freeze({
    id: 'phone',
    label: 'Phone',
    adaptiveFloor: 0.5,
    renderScale: 0.7,
    pixelRatioCap: 1,
    bloom: true,
    bloomStrength: 0.32,
    bloomLevels: 1,
    shadows: false,
    nocturne: true,
    nocturneShadows: false,
    nocturneAtmosphere: true,
    nocturneQuality: 'integrated',
    energyMaterials: true,
    renderGraph: false,
    engineTrails: true,
    particleQuality: 'low',
    poolCoverBudget: 1.5,
    frameCap: 30,
    dynamicResolution: false,
    postFx: true,
    sharpen: false,
  }),
  // Opt-in integrated-GPU bundle (PERF backlog #86–#94). Default picture stays Medium —
  // this tier is never auto-applied; the game may only *suggest* it when detectGpu reports
  // integrated. Bundling bloom/post cuts here is explicit player consent (PERF_WHAT_MATTERS
  // forbids silent bloom-off as a default fix). Heavier than igpu60: 0.85 scale + sharpen,
  // single bloom level, postFx off, dynres opt-in, 30 fps cap.
  integrated: Object.freeze({
    id: 'integrated',
    label: 'Integrated GPU',
    adaptiveFloor: 0.5,
    renderScale: 0.85,
    pixelRatioCap: 1,
    bloom: true,
    bloomStrength: 0.28,
    bloomLevels: 1,
    shadows: false,
    nocturne: false,
    nocturneShadows: false,
    nocturneAtmosphere: false,
    nocturneQuality: 'auto',
    energyMaterials: true,
    renderGraph: false,
    engineTrails: true,
    particleQuality: 'low',
    poolCoverBudget: 1.5,
    frameCap: 30,
    dynamicResolution: true,
    postFx: false,
    sharpen: true,
  }),
});

// Post-chain sizing (fh2-perf-bloom-size-table): one fixed table by preset, resolved at load and
// never changed by frame time. Bloom pyramid and atmosphere targets used to size from the full
// buffer, so flipping the world raster to native (1080) grew those passes 2.25x. Every preset but
// High starts its bloom pyramid at 1/4 of the scene target (the existing 13-tap dual filter steps
// straight there), caps atmosphere at 1/2 (its composite already depth-aware-upsamples), sizes the
// distortion target at 1/4 (drawn only with a live producer), and clamps scene MSAA samples to 0.
// High quality is unchanged: 1/2 first level, half-res distortion, quality-driven atmosphere scale
// and scene samples. These are derived from the preset id at load — deliberately NOT in
// PRESET_VIDEO_KEYS, so nothing here is persisted into settings.video or changes the save shape.
// AO needs no row: the default bloom route has no AO pass on any preset, and the opt-in render
// graph (renderGraph: true only on the High tier above) is High-only already.
export const POST_CHAIN_SIZING = Object.freeze({
  standard: Object.freeze({
    bloomFirstLevelDivisor: 4,
    distortionDivisor: 4,
    atmosphereScaleCap: 0.5,
    sceneSamples: 0,
  }),
  high: Object.freeze({
    bloomFirstLevelDivisor: 2,
    distortionDivisor: 2,
    atmosphereScaleCap: null,
    sceneSamples: null,
  }),
});

/** The post-chain sizing a preset id selects. Unknown ids get the Balanced (standard) row. */
export function postChainSizingForPreset(presetId) {
  return presetId === 'high' ? POST_CHAIN_SIZING.high : POST_CHAIN_SIZING.standard;
}

/** The GPU particle cover budget a preset id selects (scene-pixel multiples). Unknown ids
 *  fall back to the Balanced tier, exactly like qualityTierForPreset. */
export function poolCoverBudgetForPreset(presetId) {
  const budget = qualityTierForPreset(presetId).poolCoverBudget;
  return Number.isFinite(budget) && budget > 0 ? budget : 3.5;
}

export const QUALITY_PRESETS = Object.freeze([
  Object.freeze({
    id: 'low',
    label: 'High performance',
    tier: 'low',
    stays: Object.freeze(['bloom', 'engine trails', 'energy materials',
      'medium particles', 'Nocturne']),
    substitutes: Object.freeze([
      '30 fps cap',
      'no sun-shadow map',
      'no render graph',
    ]),
  }),
  Object.freeze({
    id: 'medium',
    label: 'Balanced',
    tier: 'medium',
    stays: Object.freeze(['bloom', 'engine trails', 'energy materials']),
    substitutes: Object.freeze([
      '60 fps cap',
      'medium particles',
      'no sun-shadow map',
      'no render graph',
    ]),
  }),
  Object.freeze({
    id: 'high',
    label: 'High quality',
    tier: 'high',
    stays: Object.freeze(['sun shadows', 'render graph + contact AO', 'engine trails', 'energy materials']),
    substitutes: Object.freeze([
      'high particles',
    ]),
  }),
  Object.freeze({
    id: 'igpu60',
    label: 'iGPU 60',
    tier: 'igpu60',
    frameCap: 60,
    stays: Object.freeze(['bloom', 'engine trails', 'energy materials']),
    substitutes: Object.freeze([
      'render scale 0.75',
      'medium particles',
      'no sun-shadow map',
      'no render graph',
      'frame cap 60',
    ]),
  }),
  Object.freeze({
    id: 'phone',
    label: 'Phone',
    tier: 'phone',
    stays: Object.freeze(['bloom', 'engine trails', 'energy materials']),
    substitutes: Object.freeze([
      'single bloom level',
      'reduced particles',
      'no sun-shadow map',
      '30 fps cap',
    ]),
  }),
  Object.freeze({
    id: 'integrated',
    label: 'Integrated GPU',
    tier: 'integrated',
    stays: Object.freeze(['bloom', 'engine trails', 'energy materials']),
    substitutes: Object.freeze([
      'sharpen',
      'single bloom level',
      'post effects off',
      'frame cap 30',
    ]),
  }),
]);
export const DEFAULT_QUALITY_PRESET = 'medium';

/** The three picture modes the Quality mode chooser shows; the hardware bundles sit beside them. */
export const CANONICAL_QUALITY_PRESET_IDS = Object.freeze(['low', 'medium', 'high']);

const QUALITY_PRESET_IDS = new Set(QUALITY_PRESETS.map((p) => p.id));
const PRESET_VIDEO_KEYS = Object.freeze([
  'renderScale', 'pixelRatioCap', 'bloom', 'bloomStrength', 'bloomLevels', 'shadows', 'energyMaterials',
  'engineTrails', 'particleQuality', 'frameCap', 'dynamicResolution',
  'postFx', 'sharpen',
  'nocturne', 'nocturneShadows', 'nocturneAtmosphere', 'nocturneQuality',
]);
// Stored raster knobs remain writable for compatibility. The fixed world-resolution
// control owns the raster, so only the effective effects and cap describe a preset.
const PRESET_EFFECT_KEYS = PRESET_VIDEO_KEYS.filter((key) =>
  !['renderScale', 'pixelRatioCap', 'dynamicResolution', 'frameCap'].includes(key));

/** The adaptive-quality tier a preset selects. An unknown id falls back to the default preset. */
export function qualityTierForPreset(presetId) {
  const id = QUALITY_PRESET_IDS.has(presetId) ? presetId : DEFAULT_QUALITY_PRESET;
  return ADAPTIVE_QUALITY_TIERS[id];
}

/** True when the page is a browser tab, not the Electron shell. The web build and the desktop
 *  shell share one bundle, so this is the one runtime fact that lets the web's boot policy choose
 *  its picture without forking the quality system. */
export function isWebRuntimeHost(host = globalThis) {
  try {
    if (host?.spacefaceShell || host?.spacefaceQuit) return false;
    if (/\bElectron\/\d/i.test(String(host?.navigator?.userAgent || ''))) return false;
  } catch { return false; } // an unreadable host is the desktop shell's safe default
  return true;
}

const FIRST_RUN_PRESET_BY_GPU_TIER = new Map([
  ['software', 'low'],
  ['integrated', DEFAULT_QUALITY_PRESET],
  ['unknown', DEFAULT_QUALITY_PRESET],
]);

/** Missing adapter information keeps Balanced. A discrete adapter uses the hardware hints the host exposes. */
export function chooseFirstRunPreset(gpuInfo, cores, memoryGb) {
  if (gpuInfo?.software === true) return FIRST_RUN_PRESET_BY_GPU_TIER.get('software');
  if (gpuInfo?.tier === 'discrete') {
    const limitedCores = Number.isFinite(cores) && cores > 0 && cores < 4;
    const limitedMemory = Number.isFinite(memoryGb) && memoryGb > 0 && memoryGb < 4;
    return limitedCores || limitedMemory ? DEFAULT_QUALITY_PRESET : 'high';
  }
  return FIRST_RUN_PRESET_BY_GPU_TIER.get(gpuInfo?.tier) ?? DEFAULT_QUALITY_PRESET;
}

/** True when the current effects and cadence match the values applied by the preset. */
export function videoMatchesQualityTier(video, presetId) {
  if (!video || typeof video !== 'object') return false;
  const tier = qualityTierForPreset(presetId);
  const preset = QUALITY_PRESETS.find((row) => row.id === tier.id);
  const frameCap = preset?.frameCap ?? tier.frameCap;
  return video.frameCap === frameCap && PRESET_EFFECT_KEYS.every((key) => video[key] === tier[key]);
}

/** The preset whose tier `video` currently matches exactly, or null when the granular settings
 * have drifted into a modified picture no preset represents. */
// The saved (applied) preset wins on its picture effects alone: the frame cap is a separate
// row, so changing only the cap must not re-label the applied mode (Balanced at a 30 fps cap
// still reads Balanced, not High performance). The cap-strict tier match below only decides
// between presets when there is no saved one to drive the display from.
export function matchingQualityPreset(video) {
  if (!video || typeof video !== 'object') return null;
  const saved = video.qualityPreset;
  if (QUALITY_PRESET_IDS.has(saved)) {
    const tier = qualityTierForPreset(saved);
    if (PRESET_EFFECT_KEYS.every((key) => video[key] === tier[key])) return saved;
  }
  for (const row of QUALITY_PRESETS) {
    if (row.id !== saved && videoMatchesQualityTier(video, row.id)) return row.id;
  }
  return null;
}

/**
 * Write a preset's tier into `settings.video` and return `{ preset, tier, changed }`. Presentation
 * keys only — never a sim, spawn, cargo, or economy writer. `changed` lists the keys that actually
 * moved so the caller can publish just those to `settings:changed`.
 */
export function applyQualityPreset(settings, presetId) {
  const video = settings && settings.video;
  if (!video || typeof video !== 'object') return null;
  const tier = qualityTierForPreset(presetId);
  const changed = [];
  for (const key of PRESET_VIDEO_KEYS) {
    if (video[key] !== tier[key]) { video[key] = tier[key]; changed.push(key); }
  }
  if (video.qualityMode !== 'manual') { video.qualityMode = 'manual'; changed.push('qualityMode'); }
  if (video.qualityPreset !== tier.id) { video.qualityPreset = tier.id; changed.push('qualityPreset'); }
  const preset = QUALITY_PRESETS.find((row) => row.id === tier.id);
  if (preset && Number.isFinite(preset.frameCap) && video.frameCap !== preset.frameCap) {
    video.frameCap = preset.frameCap;
    changed.push('frameCap');
  }
  return { preset: tier.id, tier: tier.id, changed };
}

/** Resolve automatic/manual policy without changing existing player settings. Older saves have no
 * policy key: an untouched (possibly older, partial) Balanced profile adopts Auto, while a named
 * non-default or hand-edited profile remains manual. The former dynamic-resolution opt-in also
 * remains an explicit choice. */
export function qualityModeForVideo(video) {
  if (!video || typeof video !== 'object') return 'auto';
  if (video.firstRunPresetChosen === true) return 'manual';
  if (video.qualityMode === 'auto' || video.qualityMode === 'manual') return video.qualityMode;
  if (video.dynamicResolution === true) return 'manual';
  if (video.qualityPreset && video.qualityPreset !== DEFAULT_QUALITY_PRESET) return 'manual';
  const balanced = qualityTierForPreset(DEFAULT_QUALITY_PRESET);
  return PRESET_VIDEO_KEYS.every((key) => video[key] == null || video[key] === balanced[key])
    ? 'auto'
    : 'manual';
}

/** True when detectGpu reports an integrated GPU and the player is not already on that preset. */
export function shouldSuggestIntegratedPreset(gpu, video = {}) {
  if (!gpu || gpu.tier !== 'integrated') return false;
  const preset = video && video.qualityPreset;
  return preset !== 'integrated';
}

// --- Software-renderer emergency profile (the one automatic visual reduction) ------------------
// A CPU backend (SwiftShader/llvmpipe, hardware acceleration off) cannot shade the HDR scene plus
// bloom composite: the game auto-drops bloom (the renderer's software startup branch) and tells
// the player how to fix it. Resolution is NOT reduced — the branch leaves dynResScale at its
// fixed 1 (no runtime adaptive quality). This is the ONLY automatic visual reduction — integrated
// and unknown tiers keep bloom (the integrated preset is opt-in via
// shouldSuggestIntegratedPreset). The profile is runtime intent only: it carries no
// settings.video write, so a hardware context after relaunch fully recovers (MACH-04).

export const GPU_TIER_DYNRES_FLOOR = Object.freeze({
  software: 0.34,
  integrated: 0.5,
  default: 0.6,
});

export function dynResFloorForTier(tier) {
  if (tier === 'software') return GPU_TIER_DYNRES_FLOOR.software;
  if (tier === 'integrated') return GPU_TIER_DYNRES_FLOOR.integrated;
  return GPU_TIER_DYNRES_FLOOR.default;
}

export const SOFTWARE_RENDERER_TOAST = Object.freeze({
  text: 'Graphics hardware acceleration appears OFF — the game is rendering in slow software mode. Turn on hardware acceleration in your browser (or run the Desktop launcher) for smooth play.',
  kind: 'warn',
  ttl: 14,
});

/**
 * The software-context emergency profile, or null. Keys on `gpu.software === true` exactly —
 * a software-tier string without the flag, and every other tier, returns null so bloom is
 * disabled for a software context and nothing else.
 */
export function softwareRendererEmergencyProfile(gpu) {
  if (!gpu || gpu.software !== true) return null;
  return Object.freeze({
    bloomOff: true,
    toast: SOFTWARE_RENDERER_TOAST,
    toastDelayMs: 1200,
  });
}

export const INTEGRATED_PRESET_SUGGESTION = Object.freeze({
  text: 'Integrated GPU detected. Open Settings → Video and try the Integrated GPU preset for a smoother frame rate on this machine.',
  kind: 'info',
  ttl: 12,
});

// --- Frame cap --------------------------------------------------------------------------------
// 30 / 45 / 60 / 120 / off, with VSync honoured. `off` (0) means "no explicit cap": with VSync on
// the effective cap is the display refresh; with VSync off it is uncapped (0). A cap never exceeds
// the display refresh — a 120 request on a 60 Hz panel resolves to 60. The controller mirrors the
// adaptive-resolution controller: it reports the effective cap through an `apply` callback and
// never writes settings.video itself, so a settings edit and a runtime override stay separate.
export const FRAME_CAP_OPTIONS = Object.freeze([30, 45, 60, 120, 0]);

export function normalizeFrameCap(value) {
  const n = Number(value);
  return FRAME_CAP_OPTIONS.includes(n) ? n : 0;
}

export function frameCapLabel(value) {
  const n = normalizeFrameCap(value);
  return n === 0 ? 'Off' : n + ' fps';
}

/** Resolve the live cap in fps (0 = uncapped) from a request, the VSync flag, and the display Hz. */
export function resolveFrameCap({ cap, vsync, displayHz = 60 } = {}) {
  const requested = normalizeFrameCap(cap);
  const hz = Number(displayHz) > 0 ? Number(displayHz) : 60;
  if (!vsync) return requested;       // no sync: the request is the cap (0 = uncapped)
  if (requested === 0) return hz;     // sync + off: the display refresh is the cap
  return Math.min(requested, hz);     // a cap never exceeds the display refresh
}

/**
 * Fractional-debt present gate. rAF fires at the display refresh; a cap below that must skip
 * some callbacks rather than presenting off the vsync beat. `cap` is the *effective* cap from
 * `resolveFrameCap` (already vsync-clamped). Returns `{ present, debt }` for the next callback.
 *
 *   30 on 60 Hz → present every other rAF
 *   120 on 144 Hz → present five of six rAFs
 *   0 / cap ≥ displayHz → present every rAF
 */
// Out-param twin for the per-frame caller: same math, no fresh {present,debt} per rAF.
export function stepFrameCapDebtInto({ cap, displayHz = 60, debt = 0 } = {}, out) {
  const hz = Number(displayHz) > 0 ? Number(displayHz) : 60;
  const requested = Number(cap);
  const limit = Number.isFinite(requested) && requested > 0 ? requested : 0;
  if (limit <= 0 || limit >= hz) {
    out.present = true;
    out.debt = 0;
    return out;
  }
  let next = Number(debt);
  if (!Number.isFinite(next) || next < 0) next = 0;
  next += limit / hz;
  if (next >= 1) {
    out.present = true;
    out.debt = next - 1;
    return out;
  }
  out.present = false;
  out.debt = next;
  return out;
}

export function stepFrameCapDebt(args = {}) {
  return stepFrameCapDebtInto(args, {});
}

export function createFrameCap({ vsync = true, displayHz = 60, apply } = {}) {
  const sink = typeof apply === 'function' ? apply : () => {};
  let sync = !!vsync;
  let hz = Number(displayHz) > 0 ? Number(displayHz) : 60;
  let requested = 0;
  let effective = resolveFrameCap({ cap: requested, vsync: sync, displayHz: hz });
  function publish() {
    effective = resolveFrameCap({ cap: requested, vsync: sync, displayHz: hz });
    sink(effective);
    return effective;
  }
  return {
    setCap(cap) { requested = normalizeFrameCap(cap); return publish(); },
    setVsync(on) { sync = !!on; return publish(); },
    setDisplayHz(value) { hz = Number(value) > 0 ? Number(value) : 60; return publish(); },
    getCap() { return requested; },
    getVsync() { return sync; },
    getEffectiveCap() { return effective; },
  };
}

// ── world resolution (was render/worldResolution.js) ─────────────────────────────────────────
export const DEFAULT_WORLD_RESOLUTION = 720;

export function normalizeWorldResolution(value) {
  return value === 1080 || value === 'native' ? value : DEFAULT_WORLD_RESOLUTION;
}

// The canvas drawing buffer is the DISPLAY: CSS size x device pixel ratio, limited by the player's
// pixelRatioCap. The 3D scene renders into a smaller internal raster (Render resolution) that bloom's
// final pass reconstructs to the buffer with FidelityFX CAS, so the browser never stretches the world.
// A cap below 1.5 is lifted to 1.5: it would otherwise stretch ordinary 125-150% display scaling.
export const DISPLAY_PIXEL_RATIO_FLOOR = 1.5;
export function displayPixelRatio(dpr, cap) {
  const native = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Number.isFinite(cap) && cap > 0 ? Math.min(native, Math.max(DISPLAY_PIXEL_RATIO_FLOOR, cap)) : native;
}

// Internal scale of the world raster against the drawing buffer: the chosen short side, never above
// the buffer and never below 1/2 linear (CAS reconstructs at most 4x the input area).
export const WORLD_MIN_CONTENT_SCALE = 0.5;
export function worldContentScale(bufferWidth, bufferHeight, resolution) {
  const target = normalizeWorldResolution(resolution);
  const shortSide = Math.min(bufferWidth, bufferHeight);
  if (target === 'native' || !(shortSide > 0)) return 1;
  return Math.min(1, Math.max(WORLD_MIN_CONTENT_SCALE, target / shortSide));
}

// Everything the renderer and its witness need to agree on, from the window alone.
export function worldRasterPlan(width, height, dpr, cap, resolution, ratioScale = 1) {
  const ratio = displayPixelRatio(dpr, cap) * (Number.isFinite(ratioScale) && ratioScale > 0 ? ratioScale : 1);
  const bufferWidth = Math.max(1, Math.floor(width * ratio));
  const bufferHeight = Math.max(1, Math.floor(height * ratio));
  const scale = worldContentScale(bufferWidth, bufferHeight, resolution);
  return {
    ratio, bufferWidth, bufferHeight, scale,
    contentWidth: Math.max(1, Math.round(bufferWidth * scale)),
    contentHeight: Math.max(1, Math.round(bufferHeight * scale)),
  };
}

// ── display brightness (was render/brightness.js) ────────────────────────────────────────────
// Player-facing display brightness. It is a multiplier on the sector/authored exposure, never
// a replacement for it: dark rooms keep their authored relationship while the whole frame lifts.
export const VIDEO_BRIGHTNESS_DEFAULT = 1;
export const VIDEO_BRIGHTNESS_MIN = 0.6;
export const VIDEO_BRIGHTNESS_MAX = 1.6;

export function normalizeVideoBrightness(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return VIDEO_BRIGHTNESS_DEFAULT;
  return Math.min(VIDEO_BRIGHTNESS_MAX, Math.max(VIDEO_BRIGHTNESS_MIN, n));
}

export function videoBrightness(video) {
  return normalizeVideoBrightness(video && video.brightness);
}

export function exposedWithVideoBrightness(exposure, video) {
  const authored = Number.isFinite(Number(exposure)) ? Number(exposure) : 1;
  return authored * videoBrightness(video);
}
