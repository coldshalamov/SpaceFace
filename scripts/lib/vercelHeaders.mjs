// Vercel request-policy helpers shared by the local production-header server and the deploy
// script. `vercel.json` is the single source of truth: this module compiles its `headers`
// sources into the same matchers Vercel uses and can project those rules into a Build Output
// API config for a prebuilt deploy.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile a Vercel source pattern (`/assets/:path*`, `/:file([a-f0-9]{64}\\.ktx2)`, `/(.*)`)
 * into an anchored RegExp. Named captures are not needed: header rules only test a match.
 */
export function compileVercelSource(source) {
  let out = '';
  for (let i = 0; i < source.length;) {
    const char = source[i];
    if (char === '(') {
      // A bare regex group in a Vercel source, e.g. `/(.*)` or `/:path((?!api).*)`.
      let depth = 1;
      let inner = '(';
      i += 1;
      while (i < source.length && depth > 0) {
        const current = source[i];
        if (current === '\\') { inner += current; i += 1; if (i < source.length) { inner += source[i]; i += 1; } continue; }
        if (current === '(') depth += 1;
        if (current === ')') depth -= 1;
        inner += current;
        i += 1;
      }
      out += inner;
      continue;
    }
    if (char !== ':') {
      out += escapeRegex(char);
      i += 1;
      continue;
    }
    // :name, :name*, or :name(<regex>)
    let name = '';
    i += 1;
    while (i < source.length && /[A-Za-z0-9_]/.test(source[i])) { name += source[i]; i += 1; }
    if (!name) { out += ':'; continue; }
    if (source[i] === '(') {
      let depth = 1;
      let inner = '';
      i += 1;
      while (i < source.length && depth > 0) {
        if (source[i] === '\\') { inner += source[i]; i += 1; if (i < source.length) { inner += source[i]; i += 1; } continue; }
        if (source[i] === '(') depth += 1;
        if (source[i] === ')') { depth -= 1; if (depth === 0) { i += 1; break; } }
        inner += source[i];
        i += 1;
      }
      out += `(${inner})`;
      continue;
    }
    if (source[i] === '*') { out += '(.*)'; i += 1; continue; }
    out += '([^/]+)';
  }
  return new RegExp(`^${out}$`);
}

export function loadVercelConfig(root) {
  const path = join(root, 'vercel.json');
  const config = JSON.parse(readFileSync(path, 'utf8'));
  const rules = (config.headers || []).map((rule) => ({
    source: rule.source,
    regex: compileVercelSource(rule.source),
    regexSource: compileVercelSource(rule.source).source,
    headers: Object.fromEntries((rule.headers || []).map((header) => [header.key, header.value])),
  }));
  return { config, rules };
}

/**
 * Headers for one request path. Vercel applies every matching rule in declaration order and a
 * later rule wins for a repeated key; the local server and the prebuilt config both use this.
 */
export function headersForPath(rules, pathname) {
  const result = {};
  for (const rule of rules) {
    if (!rule.regex.test(pathname)) continue;
    Object.assign(result, rule.headers);
  }
  return result;
}

/**
 * Build Output API v3 config.json for a prebuilt static deployment. The header rules are emitted
 * as `continue` routes before the filesystem handler so a prebuilt deploy behaves like a build
 * produced by `vercel build`.
 */
export function buildOutputConfig(rules) {
  const routes = [];
  for (const rule of rules || []) {
    routes.push({ src: rule.regexSource, headers: rule.headers, continue: true });
  }
  routes.push({ handle: 'filesystem' });
  return { version: 3, routes };
}
