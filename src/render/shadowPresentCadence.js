// Apply the renderer's dirty decision to both Three.js shadow scopes on this present.
export function scheduleRealtimeShadowRefresh(renderer, light, requested) {
  const shadowMap = renderer && renderer.shadowMap;
  const shadow = light && light.shadow;
  if (!shadowMap || !shadow) return false;
  const refresh = !!requested;
  // Three clears each flag when it consumes the request. Read the actual
  // scopes so a new light, context restore or skipped pass can't inherit a
  // cached verdict from a previous present.
  if (shadow.autoUpdate !== false) shadow.autoUpdate = false;
  if (shadow.needsUpdate !== refresh) shadow.needsUpdate = refresh;
  if (shadowMap.needsUpdate !== refresh) shadowMap.needsUpdate = refresh;
  return refresh;
}
