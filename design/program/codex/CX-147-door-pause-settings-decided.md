# CX-147: The Swarm door, the pause menu and Settings, decided. Content and order (a content contract; the layout stays as today)

Chunk: I · Wave 3 · Owners: the Swarm door (`crucible-doorLayouts.js`), the pause screen (bench `pause`), Settings
(`src/ui/screens/settings.js`, bench `settings*`)

## The Swarm door (in order; focus on Launch, CX-121)
1. **Hull:** the last-used hull. From the third run, choose 1 of 3 unlocked (CX-027).
2. **Difficulty:** `Easy` · `Normal` · `Hard` (CX-089), remembered.
3. **Mode tabs:** `Open` (default) · `Daily` (COPY: `Daily · {date} · same run for everyone today`) · `Trials` (CX-126).
4. **Launch** (primary).
5. **A small best line:** `Best: round {n}` (Open), or your Daily best.

Nothing else on the door. The guns are the authored three (TRUTH-AUDIT-1): shown as 3 small icons with names, not
choosable here.

## Pause (in order)
`Resume` (primary) · `Settings` · `Controls` (the bindings view) · `Quit to title`. In Adventure only, add `Save`
(manual slot, CX-145) before `Settings`. In Swarm only, add `Abandon run` (a danger action, confirm) before `Quit to
title`. Pausing stops the sim. No pause in the Daily's level-up window (the cards already slow the world).

## Settings (sections in order; each control described by COPY.md §CX-058 where a line exists)
1. **Graphics:**
   - Preset (Low / Medium / High, chosen at boot, changeable);
   - Frame cap (30 / 60 / Off);
   - Damage numbers.
2. **Audio:** Master, Music, Effects, Interface and Voice sliders (CX-065/067).
3. **Controls:**
   - Bindings: keyboard and pad remap, conflicts shown, reset (CX-058);
   - Aim assist for the Line;
   - Rumble and its strength (CX-140);
   - Hold or toggle.
4. **Accessibility:**
   - Text size 100-150%;
   - Reduce motion;
   - Captions;
   - Colour-safe threat cues (CX-059).
5. **Saves:** Export save, Import save (CX-073).

**No other sections.** No "advanced" or "debug" in the show build.

## Targets
The bench shots and walk for the door, pause and every Settings section, at desktop, phone and 150% text. A DOM
inventory test against this contract.
