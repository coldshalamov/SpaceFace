# Accessibility and settings

### ACC-01 What do we promise?

**Decision.** What is already in the settings, each one tried once in a real run: colour modes, high contrast, calm picture, captions with sizes, rumble levels, hold or tap for each action, text size, mono, night sound. A switch that does nothing is deleted, not claimed. The store's accessibility form is filled in honestly.

**Why.** A false promise here hurts the people it was for.

**Check.** Turn each on in round 6 and see the difference.

**Now.** Partly — `src/core/defaultSettings.js` has them. No one has tried each in play.

**Picture.** No

### ACC-02 Can I play without sound or without colour?

**Decision.** Yes. Every threat has a shape and a motion before a colour. Every important sound has a picture. Shapes of threats differ in outline.

**Why.** It helps everyone on a loud train too.

**Check.** Muted and greyscale: clear round 5.

**Now.** Partly — true for most tells since 7cde50c361. Not tested as a whole.

**Picture.** No

### ACC-03 What does calm picture do?

**Decision.** Same timing and sound, a third of the movement, softer flashes, plain cuts for card moves. The world never gets easier or harder. Asked once, in one line, before the first flight.

**Why.** Comfort is not a difficulty.

**Check.** A burst still feels big.

**Now.** Partly — motion settings are live. Row PLAY-CALM-SWITCH-LINE open.

**Picture.** No

### ACC-04 What is on the first page of Settings?

**Decision.** Six things: Volume, Music, Sharpness (720 or 1080), Text size, Calm picture, Controls. Everything else is one page down. Every change shows on your real ship behind it at once. Nothing names an engine part.

**Why.** Most people change three things.

**Check.** Find text size in five seconds.

**Now.** Partly — a long settings screen is live. `physicsBackend`, `aiBackend` and `runtimeProfile` still travel in saved settings.

**Picture.** No

### ACC-05 Which defaults change?

**Decision.** Damage numbers off (JUICE-05). Music from 0.32 to 0.45 when the new band lands (start). "Lighting quality: Automatic" goes (PERF-07). The hero kick goes (CAM-08). The rest stays: master 0.55, effects 0.70, 720 world, bloom 0.40.

**Why.** Defaults are the design. Most people never see the page.

**Check.** Delete the settings file and look at the first minute.

**Now.** Partly — live values in `src/core/defaultSettings.js`.

**Picture.** No

### ACC-06 Are there cheats and assists?

**Decision.** Assists yes (DIFF-04), on the second page, no judgement. Codes yes, as a joke Kiln keeps a list of. A run with either is marked on boards and closes nothing else.

**Why.** People play how they play.

**Check.** Use one. Nothing scolds you.

**Now.** Partly — Pit codes are live, `docs/systems/swarm.md`. Marking a run as assisted has no row yet.

**Picture.** No
