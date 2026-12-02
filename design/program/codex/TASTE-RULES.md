# TASTE RULES: how Codex resolves ANY ambiguity without the lead (read with CX-000; these override your instincts)

Codex fills ambiguity with odd choices. These rules leave nothing to fill. When a plan is silent, apply the first rule
that matches, in this order. **Never invent a new idea, name, colour, shape, motion, sound or sentence.**

## 1. The universal rule: copy the nearest good example
Find the closest existing thing in the game that already does what you need, and match it exactly: the same tokens,
the same structure, the same proportions, the same timing.
- A new HUD chip copies the round plate.
- A new screen copies the station screen.
- A new effect copies the closest effect from CX-051's six primitives.
- A new enemy behaviour copies the nearest doctrine.

If two examples disagree, use the one on the show route (Swarm rounds 1-5, the Adventure first hour).

## 2. Removing beats adding
If you are unsure whether to add something (a label, a glow, a sound, a particle, a line of text, a button), don't.
An empty, clean space is never wrong in this game. A decoration is often wrong.

## 3. Numbers
- **An unspecified number:** use the value already in the data files for the closest existing thing.
- **No data:** use the plan's table, or the CX-103 balance target.
- **Still nothing:** choose the value that keeps the existing tests green, and write it in the receipt as
  `ASSUMED: <name> = <value> because <nearest example>`.

## 4. Colour
Only from existing tokens: `src/ui/orrery/tokens.js` (`--dp-*`, `--dp-fin-*`), the faction palettes (CX-063), and the
power colours (CX-052).
- Player = the player trim hue.
- Danger = the existing red.
- Shield and the Line = cyan.
- Heat and rewards = amber.

Never a new hue. Never pure white glows larger than 8 px. Never saturated colour on large surfaces: saturation belongs
to small, live things.

## 5. Shape
- **UI:** the finish tokens (raised plate, recessed well, outdented keycap, 4 px or 10 px chamfer) and nothing else.
- **World objects:** kit parts only (`assets/ships/parts/**`).
- **Never** rings, circles drawn around things, hatch stripes, bevel-emboss text, or drop shadows on text larger than
  1 px.

## 6. Motion
- Durations come only from tokens (`--dp-d-press` 80, `--dp-d-pop` 180, `--dp-d-tick` 200, `--dp-d-sweep` 300,
  `--dp-d-ghost` 400 ms), with the `--dp-ease-out` and `--dp-ease-spring` curves.
- Nothing loops forever on screen unless it is a machine working or an idle engine.
- Nothing bounces.
- Honour `sf-reduce-motion`.

## 7. Sound
Use an existing sample from the same family (CX-066/067). If none fits, play no sound. Never a beep, a chime or a
"level up" fanfare.

## 8. Words
- **Copy:** only from `COPY.md` (this folder) or a plan's table.
- If a line is missing, show **no text**. Communicate with the object's look, or with an existing icon.
- If text is truly required for the player to proceed, use the plainest possible phrasing in the shape `<Verb>
  <object>` (e.g. `Dock`, `Take job`, `Undock`), and log it in `.devshots/codex/COPY_QUESTIONS.md`.
- Never jokes, puns, exclamation marks, all-caps sentences, lore, or the word "demo".

## 9. Gameplay
- An unclear behaviour is **calm until touched** (R11): it does nothing until the player acts on it.
- An unclear difficulty uses Normal from CX-089.
- An unclear outcome of player failure: the situation changes (cargo floats, the job is lost, the rival escapes),
  never a fail screen.

## 10. When two plans conflict
- The later wave wins on its own files.
- The rulings (`design/overhaul/00_RULINGS.md`) win over every plan.
- The show route wins over everything else.
- Write the conflict in `.devshots/codex/CONFLICTS.md` with what you chose.

## 11. When a result looks worse but the numbers say better
The frames win. Revert, and record it in the receipt (CX-080).

## 12. The test of any choice
Would a player who loves this game notice the choice? If yes, and the plans did not decide it, take the most restrained
option and log it. If no, it is fine.
