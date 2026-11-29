# FOUNDRY-READ-1 — the demo arena looks like a lit industrial place and you find your ship in a second

Seat: Gemini Neon (taste). Commit each step when it looks right in a real frame (stage only your own
hunks). RECEIPT.md: before/after contact sheet at the top, frames you opened.

Only the Ricochet Foundry (helios_core) appears in Swarm rounds 1-10: it IS the demo. The director's look
at the 2026-11-28 baseline (.devshots/director/polish/baseline/swarm-foundry-warm/frames/, e.g.
054-t0478.png, round 6) found:
- The arena reads as flat-shaded yellow/teal/orange boxes on a dark tiled floor — closer to placeholder
  blocks than to "industrial machinery pushed to arcade energy, lit like a real place" (design/overhaul/
  01_THE_GAME.md section 6, 07_LOOK_AND_LIGHT.md). Light should come from sources you can point at
  (furnace mouths, lamp rows, hazard beacons) and land on the deck plating and machinery to reveal form.
- The player's ship is NOT findable within a second in a crowded frame (ruling: at fifty bodies the
  player finds their ship in under a second). Fix with light and contrast on the ship itself (a warm key
  rim, engine glow that reads, a soft contact shadow on the deck), never a ring or marker around it.
Work within performance: the demo machine is an Intel iGPU at the Low preset, 30 fps cap, and the frame
is already main-thread bound — prefer baked/emissive surface detail and material fixes over more lights,
draws or post effects; never change the scene's light COUNT at runtime. Do not touch
src/render/arenaSets/* (another Neon owns the eight other arenas) or src/render/vfx/kit/powerFx.js.
Find the Foundry's stage/material owners (grep helios_core, foundryArenaPlan, survivalArena, foundry in
src/render). Captures only via `node scripts/fleet/game-lock.mjs run -- <command>` (scripts/
probe-owner-baseline.mjs --capture=swarm --rounds=6 is a ready Foundry pilot). Report frame time before
and after from the same capture (it must not get worse).
