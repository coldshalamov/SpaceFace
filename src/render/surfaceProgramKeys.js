// Shader family identity is needed during pipeline admission, before a world
// look or an illustrated material has been loaded. Keep this leaf data-only.
const THREE_DEFAULT_PROGRAM_KEY_PARTS = new Set([
  '',
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
  'MeshBasicMaterial',
  'standard',
  'physical',
  'basic',
]);
const PACKED_ORM_FAMILY_TOKEN = 'spaceface-packed-orm-single-sample-v1';
const ROUGHNESS_BREAKUP_FAMILY_TOKEN = 'spaceface-surface-breakup-v4-file-scope';
const COMMON_ROCK_FAMILY_TOKEN = 'spaceface-common-rock-geology-pbr-v5';
const FAMILY_TOKEN_MAX_LENGTH = 96;
const PACKED_ORM = 1;
const BREAKUP = 2;
const COMMON_ROCK = 4;
const TRIPLANAR = 8;

function isLeftoverProgramKeyNoise(token) {
  if (!token || THREE_DEFAULT_PROGRAM_KEY_PARTS.has(token)) return true;
  if (token.length > FAMILY_TOKEN_MAX_LENGTH) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return true;
  // Packed-ORM compose concatenates onBeforeCompile.toString(), which embeds GLSL `|` and quotes.
  // Those fragments mint a program per clone if they survive as family tokens.
  return !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(token);
}

function addToken(parts, value) {
  const token = String(value || '').trim();
  if (!isLeftoverProgramKeyNoise(token) && !parts.includes(token)) parts.push(token);
}

// Family order is irrelevant. Collect the key and all clone receipts before
// sorting once, even when a hull carries several composable shader features.
function familyKey(previousKey, illustrated, flags) {
  const parts = [];
  for (const token of String(previousKey || '').split('|')) addToken(parts, token);
  addToken(parts, illustrated);
  if (flags & PACKED_ORM) addToken(parts, PACKED_ORM_FAMILY_TOKEN);
  if (flags & BREAKUP) addToken(parts, ROUGHNESS_BREAKUP_FAMILY_TOKEN);
  if (flags & COMMON_ROCK) addToken(parts, COMMON_ROCK_FAMILY_TOKEN);
  if (flags & TRIPLANAR) addToken(parts, 'spaceface-rock-triplanar-v1');
  return parts.sort().join('|');
}

export function canonicalizeSurfaceProgramFamilyKey(previousKey, extraToken) {
  return familyKey(previousKey, extraToken, 0);
}

const settledKeys = new WeakMap();

// Keep the tiny closure separate from the material, hook and previous memo.
function constantKey(key) {
  return () => key;
}

// A clone can retain its shader receipts but lose its own key function.
// Restore these tokens before first compile, without forcing needsUpdate.
export function canonicalizeInstalledSurfaceProgramKey(material) {
  if (!material || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) return false;
  const keyFunction = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey : null;
  const compileHook = material.onBeforeCompile;
  const memo = settledKeys.get(material);
  // Only our own closure is constant. Other hooks can answer differently
  // on each bind, even when their identity has not changed.
  const constant = memo?.constant && memo.keyFunction === keyFunction;
  const current = constant ? memo.current : keyFunction ? String(keyFunction.call(material) || '') : '';
  const data = material.userData;
  const flags = (data?.spacefacePackedOrmSingleSample === true ? PACKED_ORM : 0)
    | (data?.spacefaceRoughnessBreakup === true ? BREAKUP : 0)
    | (data?.spacefacePbrAttribute === 'sfGeologyPbr' ? COMMON_ROCK : 0)
    | (data?.spacefaceTriplanarRock ? TRIPLANAR : 0);
  const illustrated = data?.spacefaceIllustratedSurface ? String(data.spacefaceIllustratedSurface) : '';
  if (memo && memo.keyFunction === keyFunction && memo.compileHook === compileHook
      && memo.current === current && memo.flags === flags && memo.illustrated === illustrated) return false;

  // Three's default key is the hook source. Its GLSL fragments are not tokens.
  const isSource = current && typeof compileHook === 'function' && current === String(compileHook.toString() || '');
  const next = familyKey(isSource ? '' : current, illustrated, flags);
  const install = !keyFunction || next !== current;
  if (install) material.customProgramCacheKey = constantKey(next);
  settledKeys.set(material, {
    keyFunction: install ? material.customProgramCacheKey : keyFunction,
    compileHook, current: next, constant: install || !!constant, flags, illustrated,
  });
  return install;
}

function visitSlots(object) {
  const material = object.material;
  if (!material) return 0;
  if (!Array.isArray(material)) return canonicalizeInstalledSurfaceProgramKey(material) ? 1 : 0;
  let changed = 0;
  for (let i = 0; i < material.length; i++) {
    if (canonicalizeInstalledSurfaceProgramKey(material[i])) changed++;
  }
  return changed;
}

export function canonicalizeObjectSurfaceProgramKeys(root) {
  if (!root) return 0;
  if (typeof root.traverse !== 'function') return canonicalizeInstalledSurfaceProgramKey(root) ? 1 : 0;
  let changed = 0;
  root.traverse((object) => { changed += visitSlots(object); });
  return changed;
}

// Match Three's pre-order traversal while yielding before every 512th node.
export function* canonicalizeObjectSurfaceProgramKeysSteps(root) {
  if (!root) return 0;
  if (typeof root.traverse !== 'function') return visitSlots(root);
  const stack = [root];
  let changed = 0, visited = 0;
  while (stack.length) {
    const object = stack.pop();
    if (++visited % 512 === 0) yield;
    changed += visitSlots(object);
    const children = object.children;
    if (!Array.isArray(children)) continue;
    for (let i = children.length - 1; i >= 0; i--) {
      if (children[i]) stack.push(children[i]);
    }
  }
  return changed;
}
