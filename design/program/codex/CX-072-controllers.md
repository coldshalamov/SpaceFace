# CX-072: Controllers. Full parity, the right glyphs, and rumble that tells you mass

Chunk: I · Wave 4 · Owners: CONTROLLER-1's work (2026-12-01; receipt in `.devshots/director/marathon/`), the input
layer (`src/ui/input.js`, `src/ui/bindings.js`), and the glyph sets

## The lead's mapping (2026-12-01, keep it)
| Input | Action |
|---|---|
| LS | move |
| RS | aim |
| RT | fire |
| LT | the Line: tap to latch, tap to throw, hold to reel |
| RB | boost |
| LB | Plow |
| A | Pull / confirm |
| B | Shove / back |
| X | Pin |
| Y | Bomb |
| D-pad up | interact |
| D-pad down | More |
| R3 | chase camera |
| Start | pause |
| View | map |

Glyphs are neutral and lettered (A/B/X/Y), with PlayStation shapes when a DualSense or DualShock is detected.

## Build
1. **Finish CONTROLLER-1's open items.**
2. **Parity:** every action and every screen reachable (CX-055's walk with a gamepad).
3. **Aim:**
   - RS aim with a response curve;
   - aim assist for the Line pick (CX-057) and a light aim slowdown on enemies, both tunable in Settings (CX-058).
4. **Rumble that tells mass:**
   - the low-frequency motor scales with impact mass (CX-066's reduced mass);
   - the high-frequency motor with tension (the Line);
   - a short pulse on throw release.
   - Off in Settings.
5. **Hot-plug:** connecting mid-game switches glyphs within 1 s. Disconnecting pauses.

## Targets
| Target | Measure |
|---|---|
| A gamepad bot (CX-007 with gamepad intents) clears Swarm rounds 1-3 and the Adventure dock | the bot |
| 100% of screens are walkable by gamepad | the bench walk |
| Glyphs switch within 1 s on hot-plug | a test |

## Don'ts
- No action that is keyboard-only. No rumble during menus.
