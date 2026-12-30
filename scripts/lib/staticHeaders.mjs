// The vercel.json request policy in Cloudflare Pages `_headers` form, for plain static hosts.
// The simulation runs in a worker over shared memory, so every answer needs the isolation
// headers; the cache rules mirror what headersForPath reads from vercel.json (later rules
// carry `! Cache-Control` so a path never ends up with two joined Cache-Control values).

const MUST_REVALIDATE = 'public, max-age=0, must-revalidate';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const NO_STORE = 'no-store';
// /assets/* and /styles/* in vercel.json.
const ASSET_CACHE = 'public, max-age=3600, stale-while-revalidate=86400';

const RULES = [
  ['/*', [
    'Cross-Origin-Opener-Policy: same-origin',
    // require-corp stays: Safari does not know the other value, and everything the page
    // loads is its own.
    'Cross-Origin-Embedder-Policy: require-corp',
    'X-Content-Type-Options: nosniff',
    `Cache-Control: ${MUST_REVALIDATE}`,
  ]],
  ['/*.js', ['! Cache-Control', `Cache-Control: ${IMMUTABLE}`]],
  ['/main.js', ['! Cache-Control', `Cache-Control: ${MUST_REVALIDATE}`]],
  ['/ui/*', ['! Cache-Control', `Cache-Control: ${MUST_REVALIDATE}`]],
  ['/vendor/*', ['! Cache-Control', `Cache-Control: ${MUST_REVALIDATE}`]],
  ['/workers/*', ['! Cache-Control', `Cache-Control: ${NO_STORE}`]],
  ['/vendor/addons/libs/basis/basis_transcoder.worker.js', ['! Cache-Control', `Cache-Control: ${NO_STORE}`]],
  ['/assets/*', ['! Cache-Control', `Cache-Control: ${ASSET_CACHE}`]],
  ['/styles/*', ['! Cache-Control', `Cache-Control: ${ASSET_CACHE}`]],
  ['/assets/ships/release/render-packages/_shared/images/*', ['! Cache-Control', `Cache-Control: ${IMMUTABLE}`]],
];

/** The `_headers` file text for a plain static host. */
export function staticHeaders() {
  return RULES
    .map(([pattern, lines]) => [pattern, ...lines.map((line) => `  ${line}`)].join('\n'))
    .join('\n\n') + '\n';
}

function patternMatches(pattern, path) {
  if (!pattern.includes('*')) return pattern === path;
  const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${escaped}$`).test(path);
}

/**
 * Headers for one request path read back from `_headers` text the way the host applies it:
 * every matching rule applies in order, `*` stands for anything including slashes, equal
 * names join with a comma, and a `! Name` line takes away what earlier rules set.
 */
export function headersFromFile(text, path) {
  text = String(text).replace(/^\uFEFF/, '');
  const result = {};
  const keyByLower = new Map();
  let matched = false;
  for (const rawLine of String(text).split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(rawLine)) {
      matched = patternMatches(trimmed, path);
      continue;
    }
    if (!matched) continue;
    if (trimmed.startsWith('!')) {
      const name = trimmed.slice(1).trim();
      const key = keyByLower.get(name.toLowerCase());
      if (key !== undefined) {
        delete result[key];
        keyByLower.delete(name.toLowerCase());
      }
      continue;
    }
    const colon = trimmed.indexOf(':');
    if (colon < 0) continue;
    const name = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    const lower = name.toLowerCase();
    const existingKey = keyByLower.get(lower);
    if (existingKey !== undefined) result[existingKey] = `${result[existingKey]}, ${value}`;
    else {
      keyByLower.set(lower, name);
      result[name] = value;
    }
  }
  return result;
}
