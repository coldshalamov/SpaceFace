// The player's video options, authored sector grade and live crossing all
// feed one post graph. Only a full configuration owns target format and AO.
import { DEFAULT_QUALITY_PRESET, exposedWithVideoBrightness } from '../core/videoSettingsDefaults.js';
import { resolveAuthoredSectorPost, resolveEffectiveSectorPost } from './post/postPresentation.js';
import { easeSectorTransition, SECTOR_VISUAL_TRANSITION_SECONDS as DURATION } from './sectorVisualTransition.js';

// Integrated AMD branding and unknown WebKit adapters can report as discrete.
const POST_MSAA_UNSAFE_RENDERER_RE = /\(tm\)|webkit webgl/i;

export function createSectorPostTransition() {
  return {
    active: false, applied: false, elapsed: DURATION,
    targetProfile: null, startNorm: null, targetNorm: null,
    options: {
      bloom: true, bloomStrength: 0, bloomThreshold: 1, exposure: 1,
      acesToneMapping: true, grade: 0, vignette: 0, toe: 0, grain: 0,
    },
  };
}

function sampleGrade({ startNorm: a, targetNorm: b, options: out }, t) {
  out.bloom = (t < 1 ? a.bloom : b.bloom) !== false;
  out.acesToneMapping = t < 1 ? a.acesToneMapping : b.acesToneMapping;
  out.bloomStrength = a.bloomStrength + (b.bloomStrength - a.bloomStrength) * t;
  out.bloomThreshold = a.bloomThreshold + (b.bloomThreshold - a.bloomThreshold) * t;
  const base = a.exposure ?? 1;
  out.exposure = base + ((b.exposure ?? 1) - base) * t;
  out.grade = a.grade + (b.grade - a.grade) * t;
  out.vignette = a.vignette + (b.vignette - a.vignette) * t;
  out.toe = a.toe + (b.toe - a.toe) * t;
  out.grain = a.grain + (b.grain - a.grain) * t;
  return out;
}

export const rendererSectorPost = {
  _normalizePostVideo(vd = {}) {
    return resolveEffectiveSectorPost(vd);
  },

  // Budget quality presets are sized for integrated-class silicon: they shed the optional
  // full-screen post terms (geometry MSAA, film grain) that the medium/high picture carries.
  _budgetPostQualityPreset() {
    const requested = this.state?.settings?.video?.qualityPreset;
    const preset = typeof requested === 'string' ? requested : DEFAULT_QUALITY_PRESET;
    return preset === 'low' || preset === 'integrated' || preset === 'igpu60';
  },

  // Only High on eligible discrete hardware requests MSAA. The target owner proves the
  // framebuffer and keeps FXAA if that proof fails.
  _resolvePostSceneSamples() {
    if (this.state?.settings?.video?.qualityPreset !== 'high') return 0;
    const gpu = this.state?.render?.gpu;
    if (!gpu || gpu.software === true || gpu.tier !== 'discrete') return 0;
    return POST_MSAA_UNSAFE_RENDERER_RE.test(gpu.renderer || '') ? 0 : 4;
  },

  _resolvePostPackedHdr() {
    const tier = this.state?.render?.gpu?.tier;
    const preset = this.state?.settings?.video?.qualityPreset;
    return (tier === 'integrated' || tier === 'software') && preset !== 'high' ? 'all' : 'off';
  },

  _postOptionsSignature(norm, video) {
    return [
      norm.bloom === false ? 0 : 1,
      norm.bloomStrength.toFixed(4),
      norm.bloomThreshold.toFixed(4),
      // Brightness-adjusted exposure: a brightness-only change must miss the cache or the slider is a no-op.
      norm.exposure.toFixed(4),
      norm.acesToneMapping ? 1 : 0,
      // Must participate in the cache key, or a sector that changes the grade is a silent no-op.
      typeof norm.grade === 'number' ? norm.grade.toFixed(4) : '',
      typeof norm.vignette === 'number' ? norm.vignette.toFixed(4) : '',
      typeof norm.toe === 'number' ? norm.toe.toFixed(4) : '',
      typeof norm.grain === 'number' ? norm.grain.toFixed(4) : '',
      video.postFx === false ? 0 : 1,
      norm.sharpen === true ? 1 : 0,
      Number.isFinite(norm.bloomLevels) ? (norm.bloomLevels | 0) : 2,
      // Preset switches can move MSAA without touching bloomLevels (medium→igpu60 keeps 2), so
      // the resolved sample count must participate or the cache would serve the stale routing.
      norm.sceneSamples, norm.compactBloom, norm.packedHdr,
      video.qualityPreset,
      video.ao === false ? 0 : 1,
    ].join('|');
  },

  _applySectorPost(norm, postProfile = this._sectorPost) {
    return resolveAuthoredSectorPost(norm, postProfile, this._budgetPostQualityPreset());
  },

  setSectorPostProfile(post) {
    const next = post || null;
    const transition = this._sectorPostTransition;
    if (transition.applied && next === transition.targetProfile) return;
    const snap = !transition.applied || this.state.mode === 'loading';
    transition.applied = true;
    transition.targetProfile = next;
    if (snap) {
      this._sectorPost = next;
      transition.active = false;
      transition.elapsed = DURATION;
    } else {
      // The upload scratch holds brightness-adjusted exposure. Resample
      // the current blend in authored units before replacing its endpoints.
      // This also covers a second crossing before the first frame was drawn.
      const norm = this._normalizePostVideo(this.state.settings?.video || {});
      transition.startNorm = transition.active
        ? { ...sampleGrade(transition, easeSectorTransition(transition.elapsed / DURATION)) }
        : this._applySectorPost(norm);
      transition.targetNorm = this._applySectorPost(norm, next);
      transition.elapsed = 0;
      transition.active = true;
    }
    // Publish target configuration changes immediately but hold the
    // visible tint while the next sector's pictures and traffic arrive.
    const options = this._worldGraphOptions();
    if (transition.active) Object.assign(options, sampleGrade(transition, 0));
    this._syncPostOptions(true, options);
  },

  _applySectorPostTransitionOptions(options) {
    if (!options) return;
    options.exposure = exposedWithVideoBrightness(options.exposure, this.state?.settings?.video || {});
    this._publishPostOptions(options);
  },

  _publishPostOptions(options) {
    this._nocturne?.setExposureBase(options.exposure);
    if (this.renderer) this.renderer.toneMappingExposure = options.exposure;
    this._renderGraph?.setOptions(options);
  },

  _updateSectorPostTransition(frameDt) {
    const transition = this._sectorPostTransition;
    if (!transition?.active) return;
    // Wait for both the destination's pictures and its prepared traffic.
    if (this._crossingStock && this._crossingStock.sectorId === this.state.world?.currentSectorId) return;
    const dt = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
    transition.elapsed = Math.min(DURATION, transition.elapsed + dt);
    const t = easeSectorTransition(transition.elapsed / DURATION);
    const options = sampleGrade(transition, t);
    if (transition.elapsed < DURATION) {
      this._applySectorPostTransitionOptions(options);
    } else {
      // Apply the final profile once, including settings changed en route.
      transition.active = false;
      this._sectorPost = transition.targetProfile;
      this._syncPostOptions(true);
    }
  },

  _worldGraphOptions(sectorPost = this._sectorPost) {
    const video = this.state?.settings?.video || {};
    const post = this._applySectorPost(this._normalizePostVideo(video), sectorPost);
    return {
      ao: video.qualityPreset === 'high' && video.ao !== false,
      qualityPreset: video.qualityPreset,
      sceneSamples: this._resolvePostSceneSamples(),
      packedHdr: this._resolvePostPackedHdr(),
      compactBloom: !!this._foundrySet && video.qualityPreset === 'low',
      bloomLevels: post.bloomLevels,
      sharpen: post.sharpen === true,
      bloom: post.bloom !== false,
      bloomStrength: post.bloomStrength,
      bloomThreshold: post.bloomThreshold,
      exposure: post.exposure,
      acesToneMapping: post.acesToneMapping,
      grade: post.grade,
      vignette: post.vignette,
      toe: post.toe,
      grain: post.grain ?? 0,
    };
  },

  _syncPostOptions(force = false, options = this._worldGraphOptions()) {
    const video = this.state?.settings?.video || {};
    options.exposure = exposedWithVideoBrightness(options.exposure, video);
    const sig = this._postOptionsSignature(options, video);
    if (!force && this._postOptionsSig === sig) return;
    this._postOptionsSig = sig;
    this._publishPostOptions(options);
  },
};
