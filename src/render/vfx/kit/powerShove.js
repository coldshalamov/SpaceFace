import { powerLight } from './powerVisualShared.js';

// Shove is the friend: its strokes are drawn with the rest of its body (render/friendShove.js). What is left
// here is the light they throw on the room as they go: violet-white from your hull, reaching as far as they have.
export const SHOVE_LOOK = Object.freeze({ color: '#cfc0ff', pulseS: 0.12, frontS: 0.35 });
export function shoveFrontRadius(radius, age) { return radius * Math.max(0, Math.min(1, age / SHOVE_LOOK.frontS)); }

/** How strong the lamp is and how far it reaches, `age` seconds into a Shove of radius R. */
function lampAt(light, R, age) {
  const pulse = Math.max(0, 1 - age / SHOVE_LOOK.pulseS), fade = Math.max(0, 1 - (age / SHOVE_LOOK.frontS) ** 2);
  light.intensity = 11 * pulse * pulse + 7 * fade;
  light.radius = Math.max(R * 0.45, Math.min(R * 1.1, shoveFrontRadius(R, age) + R * 0.25));
}

export function emitShovePower(fx, gx, gz, R, fieldId) {
  const local = fx._toLocal(gx, gz), t = fx.time;
  fx.stats.casts++;
  const echo = { id: fieldId, gx, gz, x: local.x, z: local.z, R, born: t, published: false,
    light: { x: gx, y: 12, z: gz, color: SHOVE_LOOK.color, intensity: 0, radius: R, until: t + 1 / 30 } };
  fx.echoes.set(fieldId, echo);
  lampAt(echo.light, R, 0);
  powerLight(fx, `shove:${fieldId}`, echo.light);
}

export function sustainShovePower(fx, state) {
  const fields = state?.fields?.active || [], t = fx.time;
  for (const [id, echo] of fx.echoes) {
    let field = null;
    for (const candidate of fields) if (candidate?.kind === 'repulsor' && candidate.id === id && candidate.radius > 0) { field = candidate; break; }
    const age = t - echo.born;
    if (!field && (echo.published || age >= 1 / 30)) { fx.releasePowerLight?.(`shove:${id}`); fx.echoes.delete(id); continue; }
    if (field?.center) { echo.published = true; echo.gx = field.center.x; echo.gz = field.center.z; echo.R = field.radius; }
    const { light } = echo;
    light.x = echo.gx; light.z = echo.gz;
    lampAt(light, echo.R, age);
    light.until = t + 1 / 30;
    powerLight(fx, `shove:${id}`, light);
  }
}
