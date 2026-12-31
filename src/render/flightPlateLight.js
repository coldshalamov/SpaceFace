// Both the detailed ships and the instanced crowd use this reflected light.
// In linear RGB, fade out before the midtones. Cap each channel separately
// so a black joint stays black and a coloured plate keeps its hue.
export const FLIGHT_PLATE_LIGHT = /* glsl */`
vec3 sfPlateBounce(vec3 light, vec3 paint, float peak, float edge) {
  vec3 base = max(light, vec3(0.0));
  vec3 bounce = base * 0.17 + min(paint, vec3(0.28)) * (0.022 + 0.022 * edge);
  return min(bounce, 0.0018 + 0.25 * base) * (1.0 - smoothstep(0.035, 0.18, peak));
}
`;
