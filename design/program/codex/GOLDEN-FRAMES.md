# GOLDEN FRAMES: the look the lead approved on 2026-12-01, the floor no change may fall below

These frames were looked at and approved by the lead during the show freeze. **Any change that makes the same moment
look worse is reverted** (TASTE-RULES §11). Use them in CX-080's rubric review as the "before" for regressions. They are
local files on the owner's machine, under `.devshots/` (untracked). Copy them into
`.devshots/codex/golden/2026-12-01/` on day one, so later cleanups cannot delete them.

| Frame | What it shows (what must still be true) |
|---|---|
| `.devshots/director/marathon/freeze/swarm/frames/045-t0297.png` | Swarm round 5: Iron Maw engaged, with its boss bar; the polished HUD (oblique tabular speed figure, crafted dial ring, notched bars, Pull's cooldown sweep, the selected-power ring); Pull's violet throat lens; the Line a thin cord; the Foundry deck lit with orange edges |
| `.devshots/director/marathon/freeze/swarm/frames/034-round-5-start-boss.png` | the boss's arrival on the round plate |
| `.devshots/director/marathon/freeze/adventure/frames/016-beat-first-haul-ambush-contact.png` | the first-haul road: real textured rocks (not pale faceted blobs), the road-cast card (Empty Seat), the objective card |
| `.devshots/director/marathon/freeze/adventure/frames/009-beat-docked.png` | the Helios dock completes |
| `.devshots/director/marathon/hud-polish-1/after/crucibleHud.png` | the HUD finish (steps 1-4) on the bench |
| `.devshots/director/marathon/adv-berth-1/after2/frames/017-beat-first-haul-ambush-contact.png` | the station screen (Helios Station: the generated backdrop, the four tab cards, Undock) |

## The three owner reference frames (the look's north star)
`.devshots/director/references/` (local only, never commit) holds:
- Fable's braziers on rain-wet stone;
- Freelancer's sunlit station before an emerald nebula;
- the Dead Space light shaft.

`07_LOOK_AND_LIGHT.md` §1 describes them. Judge every look plan against them: light comes from a source and lands on a
surface.

## Known weaknesses visible in the golden frames (fix them; never copy them)
- Pull's inward debris streaks fill the whole screen in round 5 (045): keep them within the well's radius ×1.5
  (CX-052).
- The Adventure boost trail is about 4× the hull length (016): cap it at 1.5× (CX-086).
- The minimap's bare cluster numbers (016): replace them with `×{n}` chips (CX-133).
- Flat teal and yellow lane-marker shapes near the road (016): make them read as built gate structure, or remove them
  (CX-053).
