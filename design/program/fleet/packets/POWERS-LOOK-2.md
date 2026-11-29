# POWERS-LOOK-2 — Shove and Bomb stop reading as rings; Pin reads at play size

Seat: Gemini Neon (taste). Commit each power when it looks right in a real frame (stage only your own
hunks, never `git add -A`). RECEIPT.md: before/after contact sheet path at the top, frames you opened.

POWERS-LOOK-1 (47e90972bc, your work) was a clear step up: Pull's lensing vortex and Plow's pressure blade
read well. The director's look at .devshots/powers-look/powers-before-after-contact-sheet.png found:
- SHOVE (anticipation and release) and BOMB (release) still read as a glowing golden RING around the
  point — broken into segments, but the eye closes the loop: a "Sonic ring" with gaps. The owner hates
  rings around anything. Rework both so the force shows THROUGH WHAT IT MOVES, not as a drawn shape:
  Shove = a forward-biased pressure front made visible by distortion plus dust/grit sheets ripped off the
  deck and rocks in its path, sparks/scrape where it hits hulls, a brief pooled light on struck surfaces;
  no closed or segmented loop, no outline. Bomb = a real detonation: hot white core, a short volumetric
  fireball/flash that lights nearby hulls and deck, shrapnel streaks and debris thrown outward, smoke and
  a scorch on the deck; the shock is felt through debris and distortion, never drawn as a circle.
- PIN is too faint to read at 1920x1080 in a busy Foundry frame: the lance, clamp and tension cable must
  be legible at play size (contrast and thickness, not bloom blobs).
Same rules as POWERS-LOOK-1: existing light pools only (never add/remove THREE lights at runtime), no
material per cast, new materials registered in createPowerFxPrecompileGroup. ALSO verify ZERO shader
program links on the first cast of each power in a fresh run (scripts/probe-live-compile.mjs or the
renderer's compile counters) — report the count.
Files: src/render/vfx/kit/powerFx.js, src/render/vfx/actionEventRecipes.js, src/render/actionVfx.js.
Captures only via `node scripts/fleet/game-lock.mjs run -- <command>`. Run touched tests and `npm run check:sim`.
