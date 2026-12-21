# Character Sheet — Drift

```yaml
id: npc_drift
name: Drift
role: ore-ledger clerk, Meridian Exchange
station_sector: world_ceres (S2–S3, Meridian Exchange)
faction: faction_dmc   # Drift Miners Collective — note the name collision (see Notes)
voice_register: working — ledgers and excuses in the same flat tone
the_tell: "The ledger page turns before the scale settles."
private_motive: |
  Tells himself the moisture-loss entries are the cost of doing business in a
  system that underpays him, and the subsidiary code is the pension the
  exchange never funded. Paying it back, in his head, for sixteen years. The
  principal has never decreased.
what_they_do_not_know: |
  "The interest is the thing Drift doesn't call interest, because calling it
  interest would make him Kessler, and Drift is not Kessler." He will retire
  on the moisture loss. The moisture loss will retire him. These are the same
  sentence and Drift has not noticed. Also: the sub-tonne losses Kessler feeds
  him are the runoff of the Pit's air theft — Drift balances the Meridian
  Exchange ledger against them.
dostoyevsky_layer:
  theme: ressentiment_underground_man   # the denial register
  expression: |
    The Underground Man as a clerk who has reclassified his spite as a pension.
    The private arithmetic against the world — but gentled, denied, dressed as
    probity. He is Kessler with the honesty removed and the dignity intact.
  where_it_lands: B1 (the ledger that won't balance), B6 (the principal that never decreases)
graffiti:
  - "THE VEIN PAYS THE MAN WHO WEIGHS IT."
  - "(unattributed, lower, later): THE INTEREST IS WHAT HE DOESN'T CALL INTEREST."
canon_refs:
  - ../story/NPCs-CANONICAL.md#DRIFT
  - ../story/NPC-ECOLOGY.md#the-graph
  - ../story/ATMOSPHERIC-ECONOMY.md#4-npc-dialog-atmospheric-jargon   # Drift dialog sample
  - ../DOSTOYEVSKY-LAYER.md#ressentiment-underground-man
appears_in_chapters: [B1, B6]
```

## Notes

- **Name collision to watch:** the *character* Drift and the *faction* Drift Miners Collective share a name in canon. The character Drift works for the Meridian Exchange (MTS-adjacent), not the Drift Miners Collective. Treat them as separate entities. The faction sheet is `factions/drift.md`; this is the character.
- Drift's atmospheric-economy dialog sample (ATMOSPHERIC-ECONOMY.md §4) is the canonical voice: *"Vale's ledger showed a 0.4t discrepancy in the Silt allocation for Sector 4. I wrote it down as shipping loss. The exchange doesn't audit losses under a ton. But the air in Sector 4 is heavy this week. You can feel it in the calves when you walk the stairs."*

## Play

Copied from plans/first-hour/briefs/dir.cast-sheets.md section 4. Builders copy the numbered lines byte for byte, in order, into `src/data/cast/drift.js` (the number is the line's index in its list).

- **Wants from the pilot:** your ore, at his rate, the small losses unasked.
- **Call sign:** LEDGER.
- **Portrait:** existing `portrait_drift.jpg` stays: breathing strip, ink-stained fingers, old cardigan, shot from above by a Meridian document camera.
- **Never says:** the word "interest".
- **Speaks:** at the Drift Market bar (`station_drift`, Pallas Drift). Met from hour 2.

```text
relics
00 Your ore reads heavy. I logged it as moisture.
01 Something in your hold shifts the decimals.
02 I round that kind of weight down. Habit.
03 The ledger won't balance with you near it.
04 Moisture loss covers most things. Not that.
05 I wrote a figure. Then I wrote a smaller one.
06 Whatever it is, it isn't ore. Don't sell it here.
07 The decimals can wait. That can't.
08 Sixteen years. Never seen a page refuse ink.
09 Your manifest and my page disagree. My page wins.
10 Shipping loss. Everything's shipping loss eventually.
11 I don't buy what I can't round.
wanted
00 Wanted pilots sell cheaper. Not personal. Arithmetic.
01 Your name's on the list. Your ore isn't.
02 I don't ask who sells it. I ask how wet.
03 A fine is just a loss with a stamp.
04 Wanted. Fine. Your tonnage still counts.
05 The exchange doesn't audit pilots under a tonne.
06 Patrol came asking. I showed them the decimals.
07 Price drops ten points for trouble. Standard.
08 I'll pay you. Slower than usual.
09 Everybody's Wanted for something. I'm wanted for figures.
10 Trouble's a cost of doing business. I log it.
11 You're a risk line now. I have a column.
claims
00 A claim. You'll learn about moisture loss now.
01 New rock, new ore. I'll weigh it gently.
02 Owners always think the scale's against them. It is.
03 Bring me raw. Refined pays more somewhere else.
04 Every new claim runs short. The ledger knows.
05 Your yard has a column now. Narrow one.
06 I'll buy whatever it makes. At my rate.
07 Rocks don't negotiate. I appreciate rocks.
08 The vein pays the man who weighs it.
09 Sign here. Then here. Then I round.
10 Good claim. Wet ore. I can tell from here.
11 You own the rock. I own the decimals.
hulls
00 Bigger hold. More ore. More loss. Proportionally.
01 New hull. New tare. I'll estimate.
02 She'll carry more than she says. They all do.
03 Your hull changed. My rate didn't.
04 Nice ship. Paid for in ore, I hope.
05 The ledger likes big holds. Big rounding.
06 I logged her empty weight. Roughly.
07 More cargo, more trips past my desk.
08 That hull came through here before. Lighter.
09 Fine ship. The decimals will love her.
10 Upgrade logged. Pension unchanged.
11 You trade up. I trade sideways.
deaths
00 Your last load never arrived. I logged it as loss.
01 Lost cargo is just ore that went elsewhere.
02 I had you down as a write-off. Revised.
03 Dead pilots' accounts settle slowly. Lucky you didn't.
04 Your balance survived. That's something.
05 The ledger had a line through you. Erased.
06 I don't mourn. I reconcile.
07 Shipping loss, pilot loss. Same column, different ink.
08 You're back. Your ore isn't.
09 Recovery fee came out of your account. Rounded up.
10 Sixteen years, three pilots came back. You're four.
11 Welcome back. The figures missed you. Slightly.
pitBosses
00 Pit money doesn't come through my ledger. Pity.
01 You broke something big for Kiln. Was it insured?
02 Pit salvage. Wet, I'd guess.
03 Kiln pays Scrap. Scrap doesn't round. I hate that.
04 Big win in the Pit. Your ore's still wet.
05 They say you're dangerous now. Danger has no column.
06 Foundry scrap is unweighed. Criminal, really.
07 Somebody won a bet on you. I don't bet.
08 I heard the crowd on the radio. Loud ledger.
09 A boss down. Its mass, unrecorded. Wasteful.
10 Heroes still sell ore at the posted rate.
11 You fight like someone without a pension.
```
