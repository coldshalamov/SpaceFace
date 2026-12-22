# Character Sheet — Slate

```yaml
id: npc_slate
name: Slate
role: hull welder, Pit shipyard
station_sector: world_pit (S0, the Pit shipyard)
faction: unaffiliated (Pit labor)
voice_register: working — shipyard shorthand; "This'll hold till the next gate."
the_tell: "The torch cuts the same seam twice, the second pass narrower."
private_motive: |
  Runs a side business in bad welds — not for the skim, but for the
  *inventory*. Every ship Slate patches twice is a ship Slate knows the
  failure point of, kept in a private list the way a card counter keeps the
  deck. The list is Slate's retirement: one day the right ship comes through
  with the right owner and the right insurance, and the second pass is the
  thing that turns a repair job into a salvage claim.
what_they_do_not_know: |
  The right ship has not come through. The list grows. Slate has become a man
  who knows exactly how every hull in the sector will break and is waiting,
  with the patience of a man who has nothing else, for the one break that
  pays. Also: the double-pass narrow weld collapses Shaft 7's hopper, burying
  the stripped vault so nobody goes looking for what the legal transfer
  already moved — Slate never knows which patch Voss will file over.
dostoyevsky_layer:
  theme: crime_without_punishment_system_stolen
  expression: |
    The list of failure points is a retirement plan that is also a waiting
    murder, filed as inventory. None of it illegal. The system stamps the
    weld, accepts the second pass, and moves the ship along. The punishment
    Slate should accrue (for the ships that fail at the first pressure spike)
    is filed as wear. The collapse of Shaft 7's hopper is filed as geology.
  where_it_lands: B3 (the shipyard at the Pit, the ship named VARIANCE ADJUSTMENT nearby)
graffiti:
  - "THE WELD KNOWS WHO CUT IT TWICE."
canon_refs:
  - ../story/NPCs-CANONICAL.md#SLATE
  - ../story/NPC-ECOLOGY.md#the-graph
  - ../story/ATMOSPHERIC-ECONOMY.md#4-npc-dialog-atmospheric-jargon   # Slate dialog sample
  - ../DOSTOYEVSKY-LAYER.md#crime-without-punishment-system-stolen
appears_in_chapters: [B3]
```

## Notes

- Slate's atmospheric-economy dialog sample is canonical for the "I just weld steel, I don't grow air" deflection — the holy-fool-adjacent refusal that is *not* Hale's, because Slate's hands are on the torch. The deflection is structurally identical; the moral position is not.
- Slate + Voss are the cell-block pair (`NPC-ECOLOGY.md` — "three years in the same cell block"). The timing between a Slate patch and a Voss filing is the non-coordination that coordinates.

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/slate.js` (the number is the line's index in its list).

- **Wants from the pilot:** your hull back on his bench, so he can learn where it breaks.
- **Call sign:** SECOND PASS.
- **Portrait:** existing `portrait_slate.jpg` stays: welding hood up, old burn graft, arc bloom in a service camera.
- **Never says:** "It's done right."
- **Speaks:** at the Forge Foundry bar (`station_forge`, Vesta Forge), Book 3's yard.

```text
relics
00 Hull's pulling funny at the frame. Something aboard's heavy.
01 Your seams lean toward the hold. Seams don't lean.
02 Whatever's in there, my torch won't go near it.
03 This'll hold till the next gate. Maybe not that.
04 Frame's stressed in a shape I don't know.
05 Felt it through the clamp. Like a second ship.
06 I weld metal. That's not metal.
07 Weld held. Your cargo's doing the bending.
08 She's nose-heavy now. Ships hate weight in the nose.
09 I wrote down where she'll break now. New spot.
10 Old ship never had a hum. She does now.
11 Bring that near my bench again, I charge double.
wanted
00 Wanted hulls come in shot. Good for business.
01 Patrol scorch on your quarter. Fresh. I'll buff it.
02 Running ships break in the same three places.
03 I patch outlaws same as lawmen. Same seams.
04 Law's after you. Your welds aren't.
05 Filed your serials off? No. Should I?
06 Fast ships crack at the struts. Keep running, see.
07 Wanted means you come back more. I like regulars.
08 Hold still. Easier to weld a nervous pilot.
09 Concord rounds go in clean. Come out messy.
10 You've got a price now. Your hull's cheaper.
11 I don't ask. The burn marks tell me.
claims
00 Claim needs a mount. I do mounts. Cheap. Fast.
01 Rock with your name. Weld your name on it.
02 Yards break in the joints. Bring me the joints.
03 A new machine on a rock always shakes loose.
04 I'll put a lip on your dock. It'll hold.
05 Raids hit the clamps first. Always the clamps.
06 Own a rock, own its cracks.
07 My cousin had a claim. The rock won.
08 Good rock. Bad welds out there. Not mine.
09 Owners pay up front. I learned that once.
10 Your yard'll need a welder. Just saying.
11 That rock's going to hold. Probably.
hulls
00 New hull. I'll find where she breaks. Always do.
01 Factory welds. Pretty. Wrong. Second pass, half price.
02 She's got a soft rib. Port side. Third one.
03 This'll hold till the next gate. Then we'll talk.
04 Beautiful plate. Cheap bolts. Classic.
05 Brought me a new one to learn. Kind of you.
06 She hums at speed. Hum means a gap.
07 I'll write her down. Every ship gets written down.
08 Old hull came through here once. Twice, actually.
09 Bigger hulls hide bigger cracks.
10 She'll swing heavy on the Rope. Mind the mounts.
11 New paint over old welds. Somebody sold you a story.
deaths
00 What's left came in on a tug. Seen worse. Once.
01 Frame's bent. Pilot's bent. Both mendable.
02 I knew where she'd break. She broke there.
03 Second pass held. First pass didn't. Pay for both.
04 You hit something heavy. Paint says hard.
05 I'll weld her. Can't weld you.
06 Rebuilt the nose. Kept the dent. For memory.
07 Every wreck teaches me a seam.
08 Back again. Bench is warm.
09 She's sound now. Sounder than you look.
10 Told you about that rib. Didn't I? Probably.
11 Cooked the cockpit seal. Fixed it. Breathe slower.
pitBosses
00 Pit wreckage comes through my yard. Some of it's yours.
01 Dropped a boss in the Foundry? Bring me its plate.
02 Kiln's crane is my weld. Hope it held.
03 Pit fighters come back cracked. Show me.
04 Big kill. Big scrap. I want the scrap.
05 Foundry floor plate is mine. Nineteen sheets.
06 Heard the boss went down in pieces. Good pieces?
07 Kiln never pays for repairs. Make her.
08 You throw well. Throwing's hard on mounts.
09 I watched. You fly like a welder thinks.
10 Pit boss steel's soft. Looks hard. Isn't.
11 Saw the boss's seams on the tape. Ugly work.
```
