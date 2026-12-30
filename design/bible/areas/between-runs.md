# What stays between runs

### META-01 What do I keep?

**Decision.** Small lasting upgrades, bought with what bursts out of the enemies you wreck. Glowing pickups fly into the ship; you spend them between runs. Each upgrade is a small step. Deeper stages pay more and hit harder, so every run gets you a little further. Doors, ships, cards, paint, tags and records are kept too. (Owner, 30 December. This replaces "choices, never power".)

**Why.** You die, buy a bit, and go back in. It has to be hard to get through, and you inch forward.

**Check.** After a lost run there is something worth buying, and the next run reaches slightly further. A better pilot still beats an older profile.

**Now.** Partly. The Scrap you earned in a run is kept when it ends, spent or not, and buys five small upgrades in 21 steps (`src/data/swarmUpgrades.js`, `src/data/swarmScrap.js`). Older profiles get credit for their balance, bought hulls and paid ranks. Runs compared with other pilots fly plain. Every round down adds 5% to a kill's Scrap, up to round 30, and 50 to the clear pay; a boss round holds one champion purse (`swarmDepth` in `src/data/swarmScrap.js`, where a stage will supply its own depth). They are bought over Play again on Run Over and behind the Upgrades key on the Swarm door (`src/ui/swarmUpgradeBoard.js`); only a played build can say whether the prices feel right.

**Picture.** No

### META-02 What opens next?

**Decision.** One thing at a time, shown as an object with one line on the results. How many a run opens is the table in RUN-08. Order: Long Reel as a start option, Hornet, Arc Caster, then hull, gun, card, rule, place, repeating. From the fourth run, dying before round three opens nothing. No currency, no shop of locks.

**Why.** A reason to press Again even after a bad one.

**Check.** "One more, I want to see what's behind that."

**Now.** Not built — unlocks are live but by other rules, and META-01 has replaced "no currency". Row CONTENT-META-QUEUE open.

**Picture.** No

### META-03 When do the other rooms open?

**Decision.** Lagrange when you first beat the Maw. Cryo when you first clear round 15. A code or a friend's challenge can lend one early.

**Why.** A new room is the best present the game owns.

**Check.** The second evening starts somewhere new.

**Now.** Partly — both openings are live in `src/data/swarmLadder.js`. Lending a room by a friend's link comes with PLAY-BEAT-MY-SENTENCE.

**Picture.** No

### META-04 Which ships start a run?

**Decision.** Four, one physical trick each. **Hitch**, taped together and balanced: reels faster and kicks harder when it lets go. **Hornet**, nimble: gets the biggest launch off the Rope and some boost back. **Mule**, the tank: what it rams leaves as a thrown body. **Shiv**, a glass knife: a 1.5 s burn every 6 s. All four open within five runs. More ships come after sale. Each fits the same rounds without special pleading.

**Why.** Choose how you like to move, not a stat bar.

**Check.** Ten seconds of flight names the ship.

**Now.** Partly — hulls are flyable. Rows CONTENT-HULL-VERBS, CONTENT-HULL-VERBS-REEL, CONTENT-HULL-VERBS-BURN, PLAY-HULL-FLING and PLAY-HULL-BOWL open.

**Picture.** Yes: P16

### META-05 Dares and achievements?

**Decision.** One list. Thirty dares, each a sentence that sounds like something a bad friend would say. They are the platform's achievements too. No points, no percentages, no daily streak. A dare pays one tag or paint.

**Why.** Collect stories, not stamps.

**Check.** Someone reads the list aloud and tries one.

**Now.** Partly — thirty dares landed, c13449a01a. The older achievements still stand beside them (`src/data/achievements.js`). Row GATE-DARES-ARE-ACHIEVEMENTS open.

**Picture.** No

### META-06 Is there a daily?

**Decision.** In the first update, not at sale: one seed a day, the same for everyone, with your friends' ghosts and years. Miss a day and nothing happens. Tapes and records are for exact seeds.

**Why.** One shared evening is worth more than a season.

**Check.** Two friends talk about the same round 7.

**Now.** Partly — daily and weekly code exists. Rows PLAY-NIGHTLY and SIM-NIGHTLY-RECORDS open.

**Picture.** No

### META-07 What does the Swarm save remember for the player?

**Decision.** Records by room and stakes, the last eight ships you lost (ROPE-23), your killer's name, your paint, lessons learned. Nothing about how long you were away. No return bonus.

**Why.** It should know you. It should never nag you.

**Check.** Come back after a month. The house ball is still your fault.

**Now.** Partly — records and lessons are live, `src/data/swarmTeaching.js`. The rest is row CONTENT-BALL-IS-YOURS and FOE-09.

**Picture.** No
