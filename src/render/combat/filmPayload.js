// The baked smoke and gas films are about 500 KB of text, so in the browser they arrive by dynamic
// import after boot instead of being parsed with the code. Node and Electron read them at once.
// A lost download only costs the effects that draw from that film: `ready` never rejects.

const RETRY_DELAYS_MS = [400, 1500];

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function load(importPart, retryDelaysMs) {
  for (let attempt = 0; ; attempt++) {
    try { return (await importPart()).default; } catch (error) {
      if (attempt >= retryDelaysMs.length) throw error;
      await wait(retryDelaysMs[attempt]);
    }
  }
}

/**
 * `parts` maps each part name to its import() call. `readNow` is a synchronous reader for hosts
 * that have one (see `syncReader`), or null.
 * Returns { ready: Promise<boolean>, available(), read(name) }.
 */
export function createFilmPayload(label, parts, readNow = null, retryDelaysMs = RETRY_DELAYS_MS) {
  const names = Object.keys(parts);
  const loaded = new Map();
  const ready = typeof window === 'undefined' && readNow
    ? Promise.resolve(true)
    : Promise.all(names.map(async (name) => loaded.set(name, await load(parts[name], retryDelaysMs))))
      .then(() => true, (error) => {
        console.error(`[vfx] the ${label} film did not load; effects that draw from it stay off`, error);
        return !!readNow;
      });
  return {
    ready,
    available: () => !!readNow || names.every((name) => loaded.has(name)),
    read(name) {
      if (!loaded.has(name)) {
        if (!readNow) throw new Error(`${label} film part "${name}" was read before it arrived`);
        loaded.set(name, readNow(name));
      }
      return loaded.get(name);
    },
  };
}

/** Reads `<folder>/<name>.js` beside `moduleUrl` through require(); null in a plain browser. */
export function syncReader(moduleUrl, folder) {
  const req = globalThis.process?.getBuiltinModule?.('module')?.createRequire?.(moduleUrl);
  return req ? (name) => req(`${folder}/${name}.js`).default : null;
}
