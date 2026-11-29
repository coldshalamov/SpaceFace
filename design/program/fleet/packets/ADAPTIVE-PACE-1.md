# ADAPTIVE-PACE-1 — the "adrenaline" slow-down, built to spec, default OFF behind one constant

Seat: Devin SWE-2.1. Commit each step when green (stage only your own hunks, never `git add -A`).
RECEIPT.md with RAW output of every check. Do not boot the game.

## The owner's idea
"slow down combat just a little bit and if it used the right effects it could feel really cool like
you're entering a 'battle mode' (don't explicitly call it that to the player) like it's an adrenaline
rush, and maybe the player wouldn't even notice." It also buys frame budget (fewer sim steps per second).

## What exists (src/systems/combatPace.js, src/core/timeEffects.js, src/systems/bulletTime.js)
timeEffects owns `state.timeScale` (lowest request wins). combatPace samples hostile crowd near the
player every 6 ticks, ramps in 0.35 s / out 0.6 s, starts above 4 weighted hostiles, bottoms at 0.7, and
is OFF by default (src/core/gameState.js ~82). It is NAMED to the player: a Settings row "Adaptive combat
pace" (src/ui/screens/settings.js ~1100) and a "+ adaptive pace" tag on Swarm records
(src/combat/stuntRunRules.js ~6-8). Cues today: vignette <= 0.2 and a trauma kick (src/render/feel.js
~2374-2402). The audio pitch/low-pass path is wired only to bullet time (src/audio/audioSystem.js ~509-541).

## Build
1. Floor 0.88 (not 0.7): "just a little". Trigger = the player is ENGAGED (fired, was hit, or latched
   within the last ~2 s AND at least 3 hostiles within the existing radius) — not crowd alone. Ramp in
   ~0.5 s, out ~0.8 s; republish in steps fine enough that projectiles never micro-hold (the scalar must
   be smooth; check committed presentation clocks tolerate it).
2. Presentation, subtle: reuse the bullet-time audio filter at low depth (a slight low-pass + -1 to -2
   semitone pitch on music/ambience only, never on weapon SFX), a faint vignette, a touch more thruster
   stretch and bolt streak length. No screen shake, no colour wash, no text.
3. Unnamed: remove the Settings row's name from player view (keep a plain accessibility toggle under
   Accessibility labelled "Slow-motion in heavy fights" defaulting ON once enabled; it can be turned
   off) and remove the "+ adaptive pace" record tag.
4. Ship it DEFAULT OFF behind ONE exported constant (e.g. ADAPTIVE_PACE_DEFAULT = false in
   src/core/gameState.js) so the director flips it after a frame check. Write which constant in the receipt.
Determinism: no sim system may read state.timeScale; a scale < 1 means fewer fixed steps per wall second,
never a different dt. Tests: engaged trigger on/off, ramp smoothness (no step > 0.01 per tick), floor,
audio filter depth, settings toggle, record tag gone. Run touched tests and `npm run check:sim`.
