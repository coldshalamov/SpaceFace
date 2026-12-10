import { sharedAudioPcmWorkerClient } from './audioPcmWorkerClient.js';

// Context-local, bounded decoded line bodies. Destroying the host drops the entire cache.
// Rendering a line costs ~14 ms sample-by-sample, so the play path only peeks here:
// a hit returns its buffer synchronously, a miss returns null (the caller plays the register
// sample voice) and kicks the render in the audio PCM worker; when it lands, the next
// identical line plays the directed PCM. No main-thread render remains.
const MAX_CACHED_BARKS = 8;
const pendingByCache = new WeakMap(); // cache Map -> Map<key, Promise<buffer|null>>

export function barkCacheKey(resolved) {
  // inf-radio-distance: the band is part of the body — a far hail is a different buffer.
  return `${resolved.registerId}:${resolved.hash}:${resolved.speech.durationS}:${resolved.radioBand || 'near'}`;
}

function storeBuffer(ctx, cache, key, pcm) {
  if (!pcm || pcm.length === 0) return null;
  const buffer = ctx.createBuffer(1, pcm.length, 16000);
  buffer.getChannelData(0).set(pcm);
  cache.set(key, buffer);
  while (cache.size > MAX_CACHED_BARKS) cache.delete(cache.keys().next().value);
  return buffer;
}

function pendingFor(cache) {
  let pending = pendingByCache.get(cache);
  if (!pending) {
    pending = new Map();
    pendingByCache.set(cache, pending);
  }
  return pending;
}

/** Render (in the worker) or reuse the buffer for one resolved line. */
export function requestBarkBuffer(ctx, cache, resolved) {
  if (!ctx || typeof ctx.createBuffer !== 'function' || !cache || !resolved) {
    return Promise.resolve(null);
  }
  const key = barkCacheKey(resolved);
  if (cache.has(key)) {
    const buffer = cache.get(key);
    cache.delete(key); cache.set(key, buffer);
    return Promise.resolve(buffer);
  }
  const pending = pendingFor(cache);
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const promise = sharedAudioPcmWorkerClient().requestBarkPcm(resolved).then(
    (pcm) => {
      pending.delete(key);
      return pcm ? storeBuffer(ctx, cache, key, pcm) : null;
    },
    () => {
      pending.delete(key);
      return null;
    },
  );
  pending.set(key, promise);
  return promise;
}

/**
 * Bounded await of the worker render: the buffer when it lands within timeoutMs, else null
 * (the caller keeps its sample fallback; the render still lands in the cache for next time).
 */
export function requestBarkBufferWithin(ctx, cache, resolved, timeoutMs) {
  const promise = requestBarkBuffer(ctx, cache, resolved);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    promise.then(
      (buffer) => { clearTimeout(timer); resolve(buffer); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

/** Synchronous play-path peek: cached buffer or null (and a kicked render on miss). */
export function cachedBarkBuffer(ctx, cache, resolved) {
  if (!ctx || typeof ctx.createBuffer !== 'function' || !cache || !resolved) return null;
  const key = barkCacheKey(resolved);
  if (cache.has(key)) {
    const buffer = cache.get(key);
    cache.delete(key); cache.set(key, buffer);
    return buffer;
  }
  void requestBarkBuffer(ctx, cache, resolved);
  return null;
}

export function barkPlaybackRate(resolved) {
  // Jitter is faction-crowd texture. A named contact (factionId null) has one authored cadence.
  if (resolved.factionId == null) return resolved.speech.rate;
  return resolved.speech.rate * (1 + ((resolved.hash % 17) - 8) / 400);
}
