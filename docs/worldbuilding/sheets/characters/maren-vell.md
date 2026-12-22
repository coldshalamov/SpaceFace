# Character Sheet — Maren Vell

```yaml
id: npc_maren_vell
name: Maren Vell
role: the Quiet's fixer; the seventh fence (src/data/fences.js fence_maren_vell), in plain sight at the Helios bar
station_sector: world_helios (Helios Station bar, appears once the first 47-A job is turned in)
faction: faction_quiet
voice_register: working — Quiet fragments; two to five words; "Seen."
the_tell: "Pays for her drink before she orders it."
private_motive: |
  Runs sealed crates through a Concord hub because nobody searches the obvious.
  Wants one pilot who never opens a crate and never says her name off the station.
what_they_do_not_know: |
  That the crates she routes to Ceres feed the same long-term stowage REF 44-C keeps,
  and that her best courier is the office's dowsing rod.
canon_refs:
  - ../../../src/data/fences.js   # fence_maren_vell
  - ../../../design/overhaul/05_ADVENTURE.md#9a3-outlaw-life
appears_in_chapters: [B1]
```

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/maren_vell.js` (the number is the line's index in its list).

- **Wants from the pilot:** sealed freight moved, no questions asked.
- **Call sign:** NOBODY.
- **Portrait:** a woman in her forties, plain grey work jacket, hair under a knit cap, a Quiet route mark half lasered off the wrist, face half turned from a bar security camera that sees her through a smeared bottle shelf in sodium and pink neon spill.
- **Never says:** a client's name.
- **Speaks:** at the Helios bar when her fence contact shows (src/ui/station/fenceContact.js `fenceBarContact`). Her seed "I don't know you. Keep it that way." is her first Wanted line. "Lost them." and "Come home the long way." stay hers on the escape (PLAY-ESCAPE-RADIO-BELL).

```text
relics
00 Heavy. Seen. Not my business.
01 It pulls. Sell it to nobody.
02 Wrong weight. Right pilot.
03 Wrap it. Twice.
04 Quiet buys those. Quiet asks nothing.
05 Don't show me. Seen enough.
06 Some freight finds you. That kind.
07 Scales talk. Avoid scales.
08 Old cargo. Older than Helios.
09 People die for less. Carry it.
10 Logged nowhere. Good.
11 You carry it well. Too well.
wanted
00 I don't know you. Keep it that way.
01 Wanted. Fine. Work's still here.
02 Seen. Patrol too.
03 Crate's ready. Sealed. Go slow.
04 Your face is everywhere. Mine isn't.
05 Wanted. Good. Clean pilots talk.
06 Hot. Sit. Drink. Wait.
07 No names. Especially yours.
08 They hunt loud. We move quiet.
09 Trouble is freight too.
10 Your price went up. So did mine.
11 Seen you run. Not bad.
claims
00 A rock. Somewhere to hide things.
01 Owners get careless. Don't.
02 Your rock. My crates. Sometimes.
03 Claims are addresses. Addresses get visited.
04 Quiet likes a rock nobody watches.
05 Lit rock. Too visible.
06 Shuttles get searched. Rocks don't.
07 Owning things. Brave.
08 Keep a cellar. Keep it empty.
09 Paper says yours. Quiet says maybe.
10 Rock first. Then a hole in it.
11 Good rock. Bad neighbours.
hulls
00 New hull. Bigger hold. Better.
01 Smuggler's ship. Pretends otherwise. Good.
02 Registry's loud. Hull's quiet. Good.
03 False floor? No? Pity.
04 Fast. Fast is quiet.
05 Too clean. Scuff it.
06 New ship. Same face.
07 Hold looks honest. Good lie.
08 Quiet noticed. Quiet approves.
09 Heavy hull. Slow crates.
10 Old hull's sold? To whom? Never mind.
11 Seen. Nice.
deaths
00 Dead pilots deliver nothing. Don't.
01 Crate's lost. You're not. Even.
02 Back. Seen.
03 Quiet counted you out. Recounted.
04 Lost cargo. Somebody's angry. Not me.
05 Breathe. Then work.
06 Pod pulled you in. Lucky.
07 Dying's loud. Stop.
08 Again? Careless.
09 Wreck's picked clean already. Not by me.
10 Alive. Useful again.
11 Last crew died too. Different reasons.
pitBosses
00 Pit tape. Loud. Not my taste.
01 Kiln's crowd knows your face now. Bad.
02 Famous is the opposite of quiet.
03 Big kill. Bigger mouth on the radio.
04 Pit scrap sells. Bring it.
05 Seen the tape. Clean throws.
06 Kiln owes me. Tell her nothing.
07 Fighters get noticed. Couriers don't.
08 Won. Fine. Now vanish.
09 Pit money. Spend it quietly.
10 Kiln calls you hers. You're not.
11 Crowds remember. Lanes forget.
```
