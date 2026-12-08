# fh2-look-screens-glyphs-follow-device: Every key hint shows the device you are using

- **Player gets:** Cards, teaching lines, hail and dock prompts and the HUD show RMB and F on keyboard, pad glyphs after you touch the pad, and the touch control name on a phone.
- **Feel / skill / environment:** Feel: the game talks to your hands. Skill: none. Environment: none.
- **Design call:** AGENTS.md reach law. One register: `controlPrompt(key, modality, state)` in `src/ui/controlPrompts.js` (exists; `currentPromptModality` picks the device and flips on the first input from a new device). Table, per action, keyboard / pad / touch: telekinesis RMB / LB+X / the Telekinesis button; rope F / RB / the Rope button; target next Tab / D-pad right / tap the target; target previous Shift+Tab / D-pad left / tap the target; throw LMB-drag / RT / drag; fire LMB / RT / the fire button; boost Shift / A / the boost button; brake Space / B / the brake button; chart M / Back / the chart button; pause Esc / Start / the pause button. The phone shows the touch control's name (never a keycap, never nothing). The pad strings absorb the `LB+X` row the socket job added to `padSlotGlyph` (that table is deleted). Callers repointed: `swarmTeaching.js`, `throwCue.js`, `masslineHud.js`, `worldObjectInteraction.js`, `pilotCards.js`, `contactHailPrompt.js`, `dockArrival.js`, the copy in `hudAttention.js`, and `src/onboarding` callers that import `controlPrompt`. Prose that uses the words Tab or Shift as ordinary words stays.
- **Build:**
1. Fill the table above into `CONTROL_PROMPTS` and make `controlPrompt` return it for the three modalities.
2. Repoint each listed caller; remove the literal key words from their strings.
3. Delete the separate pad table in `padSlotGlyph` in favour of the register.
4. Test: for each action the three modalities give three different strings and the phone string contains no keycap token.
- **Files:** `src/ui/controlPrompts.js`, `src/ui/swarmTeaching.js`, `src/ui/throwCue.js`, `src/ui/masslineHud.js`, `src/ui/worldObjectInteraction.js`, `src/ui/pilotCards.js`, `src/ui/contactHailPrompt.js`, `src/ui/dockArrival.js`, `src/ui/hudAttention.js`, `src/ui/orrery/hudAdapter.js`, `test/glyphs-follow-device.test.mjs`. **Lane:** screens
- **Deletes:** Hard-coded key letters in those prompts and the separate pad table in `padSlotGlyph`.
- **Done means on:** Every prompt, every device.
- **Check:** `node --test test/glyphs-follow-device.test.mjs test/orrery-hud-adapter.test.mjs`; `node scripts/ui-bench.mjs --shot=swarm-teach,pilot-cards --phone`.
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-input-reach-new-screens, fh2-look-screens-tk-lead-socket-row
- **Wave:** 4
