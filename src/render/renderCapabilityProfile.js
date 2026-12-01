const SOFTWARE_RENDERER_PATTERN = /swiftshader|llvmpipe|software rasterizer|microsoft basic render|mesa offscreen/i;

/** Mobile browsers keep the same authored picture; speculative fleet warm-up is scheduled later. */
export function isMobileRenderContext(environment = globalThis) {
  const navigator = environment && environment.navigator;
  if (navigator && navigator.userAgentData && navigator.userAgentData.mobile === true) return true;
  if (/iphone|ipad|ipod|android/i.test(String(navigator && navigator.userAgent || ''))) return true;
  try {
    return Number(navigator && navigator.maxTouchPoints) > 0
      && typeof environment.matchMedia === 'function'
      && environment.matchMedia('(pointer: coarse)').matches === true;
  } catch {
    return false;
  }
}

/** A phone: a coarse pointer on a screen whose short side is phone-sized. Screen size is in CSS
 *  pixels so a HiDPI handset (390x844 at DPR 3) is a phone while a 1024x768 tablet is not. */
export function isPhoneRenderContext(environment = globalThis) {
  try {
    if (typeof environment.matchMedia !== 'function') return false;
    if (environment.matchMedia('(pointer: coarse)').matches !== true) return false;
    const width = Number(environment.innerWidth) || 0;
    const height = Number(environment.innerHeight) || 0;
    const shortSide = Math.min(width, height);
    return shortSide > 0 && shortSide <= 600;
  } catch {
    return false;
  }
}

export function classifyRenderCapabilityProfile(input = {}) {
  const renderer = String(input.renderer || '');
  const vendor = String(input.vendor || '');
  const token = `${renderer} ${vendor}`.trim();
  const acceleration = SOFTWARE_RENDERER_PATTERN.test(token)
    ? 'software'
    : (token ? 'hardware' : 'unknown');

  return Object.freeze({
    acceleration,
    renderer: renderer || 'unknown',
    vendor: vendor || 'unknown',
    maxTextureSize: Number(input.maxTextureSize) || 0,
    maxSamples: Number(input.maxSamples) || 0,
    // Capability policy changes scheduling only. It never silently removes authored assets,
    // background layers, post processing, or material fidelity.
    visualTier: 'full',
    pipelineWarmup: acceleration === 'hardware' ? 'eager' : 'lazy',
  });
}

export function shouldEagerlyWarmPipelines(profile) {
  return !!profile && profile.pipelineWarmup === 'eager';
}

/**
 * Await the 20s first-flight cook only when the driver can link in parallel.
 * Software WebGL (and any context without KHR_parallel_shader_compile) must
 * keep the cook fire-and-forget so Launch is not held past the playable gate.
 */
export function shouldAwaitOpeningGpuCook({ gpu, renderer } = {}) {
  if (!gpu || gpu.software === true || gpu.tier === 'software') return false;
  try {
    const extensions = renderer && renderer.extensions;
    const ext = extensions && typeof extensions.get === 'function'
      ? extensions.get('KHR_parallel_shader_compile')
      : null;
    return !!ext;
  } catch {
    return false;
  }
}

export function detectRenderCapabilityProfile(renderer) {
  const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
  if (!gl) return classifyRenderCapabilityProfile();
  let rendererName = '';
  let vendorName = '';
  try {
    const debugInfo = gl.getExtension && gl.getExtension('WEBGL_debug_renderer_info');
    rendererName = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    vendorName = debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
  } catch {
    // Privacy-hardened contexts can reject debug parameters; unknown uses the safe scheduler.
  }
  return classifyRenderCapabilityProfile({
    renderer: rendererName,
    vendor: vendorName,
    maxTextureSize: safeParameter(gl, gl.MAX_TEXTURE_SIZE),
    maxSamples: safeParameter(gl, gl.MAX_SAMPLES),
  });
}

function safeParameter(gl, parameter) {
  if (!gl || parameter == null || typeof gl.getParameter !== 'function') return 0;
  try { return Number(gl.getParameter(parameter)) || 0; }
  catch { return 0; }
}
