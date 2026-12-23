# Controls — the shipped pad, and what it does on every screen

This page is the player's pad map. The code owner is `src/systems/gamepad.js`
(`GAMEPAD_DEFAULT_BINDINGS`); Settings → Controls → Gamepad rebinds every row live. The mapping was
set by CONTROLLER-1 (`design/program/fleet/packets/CONTROLLER-1.md`) and is printed here for the
player. Where a prompt shows a key, it shows the pad glyph whenever the pad was the last device used,
and flips back the moment a key or the mouse moves.

A **standard-mapping** pad is assumed (Xbox layout named first; the same buttons on a DualShock /
DualSense pad are in brackets). A face button is a neutral lettered disc; a D-pad press prints its
arrow.

## Flight

New profiles start on **Independent**. To turn the nose toward the sight, select **Linked**
under Settings → Controls → Gamepad → Flight scheme. **Drive** puts yaw and throttle on the
left stick. Existing profiles keep their chosen scheme.

| Pad | Does | Notes |
|---|---|---|
| Left stick | Fly | Push toward the direction you want to face and travel on screen |
| Right stick | Aim | Push farther to reach farther. Aim back over the tow while flying away |
| **RT** | Fire | Analog trigger; hold to keep firing |
| **LT** | The Line | Tap to latch / throw; hold to reel in (hold + reverse pays out). Same grammar as RMB |
| **RB** | Roll | One press, one dodge: the way the left stick is pushed, otherwise away from the sight. A quick double flick of the left stick rolls too |
| **LB** | Telekinesis | Tap to open the box; RT throws |
| **A** (Cross) | Pull (1) | Gravity well at the aim point; grips a locked target harder |
| **B** (Circle) | Shove (2) | Repulsor pulse; sets off every armed charge and drift bomb |
| **X** (Square) | Pin (3) | Fires the anchor Mass Seed, ready for the Line |
| **Y** (Triangle) | Bomb (4) | Throws the sticky charge / chosen drift bomb. **Press again to detonate** |
| D-pad up | Interact (E) | Dock, pads, the depot — the same one interact verb everywhere |
| D-pad down | More (Q) | **Hold** for the context wheel; the right stick picks a slice, release to choose |
| D-pad left | Mine | Hold to run the mining beam |
| D-pad right | Brake | Full stop |
| **R3** | Chase camera | Toggles chase / overhead |
| **Start / Menu** | Pause | Pause → Mission Log, Settings, quit |
| **View / Back** | Map (Adventure), scoreboard (Swarm) | View again or B closes the map |
| **L3** | Boost | Click the drive stick: boost stays on until the stick centres, you click again, or the tank is empty |
| Guide / Home | Codex | Journal and codex |

### Shift layer (hold LB)

The five powers keep the face buttons, so the less-used verbs ride a bumper hold. A chorded button's
solo verb stays quiet for the hold; the modifier's own verb keeps working.

| Chord | Does |
|---|---|
| LB + X | Plow (5) — tap to turn the clearing wedge on or off |
| LB + A | Countermeasure (flare) |
| LB + B | Scanner pulse |
| LB + D-pad up | Auto-target / draw-to-fly toggle |
| LB + R3 | Cycle target |
| LB + Y | Gyre Snare — hold to gather, release to throw |

Everything else (travel burn, bullet time, cloak, cruise, deploy beacon, shield pylon, jettison lot,
ordnance cycle, site beam, the cargo bag) is a slice on the held **D-pad down** wheel, exactly like Q on the
keyboard. Those verbs are rebindable to a real button in Settings if a player wants one.

## Menus and screens

| Pad | Does |
|---|---|
| Left stick / D-pad | Move focus |
| Right stick | Scroll the focused list or panel |
| A | Confirm / activate the focused control |
| B | Back / cancel; on the station hub, undock |
| RB | Next tab |
| LB | Previous tab |
| Start / Menu | Pause (and close the pause menu) |
| View / Back | Open or close the map |

Focus is the visible ring (`html.sf-gamepad-focus`). It never lands on a hidden, inert or disabled
control: `listGamepadFocusables` filters `disabled`, `hidden`, `inert`, `aria-hidden="true"` and
`aria-disabled="true"` before a directional press picks a target. A screen that shows no focusable
control leaves the ring off rather than parking it on the backdrop.

### The show route

These are the screens a player meets in one sitting, and each one answers the pad with no keyboard:

- **Title** — D-pad / left stick moves focus, A opens a door.
- **Swarm door** — the three-ship ring takes left/right, A picks a hull, A on Launch starts round 1.
- **The rounds** — every flight verb above; the level-up cards take D-pad + A (B backs out of a
  draft screen); the wave banner dismisses with A.
- **Run Over / Again** — D-pad to Again, A restarts.
- **Adventure → New Game** — the sheet takes D-pad + A on Launch. In flight, D-pad up flies the
  corridor approach and docks; the station's places take D-pad + A; B undocks.
- **Pause and Settings** — Start pauses; the pause column takes D-pad + A; Settings rows are pad
  focusable, a focused slider steps with left/right, and Backspace-equivalent reset is the on-screen
  Reset row.

## Glyphs

When the pad was the last input used:

- every prompt chip prints the pad glyph (`[ ↑ ] DOCK AT STATION`), not `[ E ]`;
- every HUD power tile prints the pad glyph instead of the key (`A`, `B`, `X`, `Y`, `LB`, `LT`,
  `RT`, `RB`, or an arrow `↑ ↓ ← →`);
- the flight decision deck prints A on the highlighted choice and B on the cancel choice.

A keypress or mouse move flips every one of those back to the keyboard register. No surface prints a
blank glyph or the word "unbound": an unbound verb simply shows no key (and the Settings row reads
"—").

## Rumble

Rumble follows Settings → Accessibility → Controller rumble and Settings → Video → Screen Shake.
With Screen Shake at 0 the pad is silent. When it is on:

- **Heavy hit taken** — 120 ms, strong motor.
- **Rope at overload** — a low continuous pulse for as long as the line is over its limit.
- **Boost kick** — 60 ms on the press (the continuous boost hum follows while held).
- **Throw kill** — 80 ms when a body the Line threw lands the kill.

Haptics are best-effort: a pad with no actuator, or a browser that rejects the effect, still plays
the game normally.
