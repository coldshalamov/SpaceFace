# CX-058: Settings that respect the player: one preset chosen once, full remapping, real accessibility

Chunk: I · Wave 4 · Owners: `src/ui/screens/settings.js`, `src/render/adaptiveQuality.js`, the input bindings
(`src/ui/bindings.js`), and saves

## Rules
- The owner's rule: no runtime adaptive quality. The preset (Low, Medium or High) is chosen once at boot from the
  hardware, shown in Settings, changeable by the player, and never flipped during play.
- Inputs stay reachable by keyboard, mouse, controller and touch (AGENTS.md).

## Build
1. **Quality:** one code path for Electron and the web (WEB-FIRST-RUN-1 may have landed the web half).
   - An honest description per preset (what changes), with the copy from `CX-058-settings-copy.md` or
     `COPY-PENDING`.
   - A frame cap of 30, 60 or Off, chosen at boot by the probe (CX-001), changeable.
2. **Remapping:**
   - every action is rebindable for keyboard and controller;
   - conflicts are detected and shown;
   - reset to defaults;
   - saved, with a migration.
3. **Accessibility:**
   - text size (100-150%);
   - reduce motion (already `html.sf-reduce-motion`: audit that every animation honours it);
   - colour-safe threat cues (red and green alternatives: pattern or shape on danger, not hue alone);
   - hold-to-toggle for held actions;
   - aim assist strength for the Line pick radius (CX-057);
   - damage numbers on or off.
4. **Audio:** master, music, SFX, UI and voice sliders (CX-065/066 categories).

## Targets
| Target | Measure |
|---|---|
| Every action is rebindable, tested by binding each to a new key and firing it | a test |
| The preset is never changed by code after boot during play | a test that spies on preset changes during a bot run |
| Reduce motion: 0 animations running longer than 0 ms when on, from a static CSS audit plus the JS motion sites | a test |
| The bench `settings`, `settings-access` and `settings-large-text` shots pass | the bench |

## Don'ts
- No hidden "auto" governor. No setting that does nothing (§8.8).
