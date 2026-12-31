# Cards and rewards

### CARD-01 What is a card for?

**Decision.** It changes what you want to try in the next round. Even a numerical upgrade can open a new move. Imagine charging a tethered object and setting it off on command. A higher mass limit puts the whole engine within reach where you could only charge a loose plate before.

**Why.** A pick you cannot feel is a wasted breath.

**Check.** What did the pilot go looking for after the pick? Did it work on the next object they thought of? The charge is an example to explore.

**Now.** `src/systems/runSession.js` deals the hand from `src/data/pilotTree.js`. Check rank effects in `src/data/swarmRanks.js` and their actual combat readers.

**Picture.** No

### CARD-02 How often do I pick?

**Decision.** About every round early, slower later: level 3 after round 1, 13 by round 10, 17 by 15, 20 by 20, 25 by 30. At most two hands in a breath, the rest wait. Three cards a hand. You hold two reserved cards at most.

**Why.** Growth is a drumbeat. Four menus in a row is not.

**Check.** No breath spends longer in cards than the last round took to fly.

**Now.** Run XP drives a bank of picks. The first break normally deals one hand, or two with Extra Card. Later ordinary breaks deal up to two. Checkpoints use the opening draft path in `runSession.js`.

**Picture.** No

### CARD-03 Which cards change the haul?

**Decision.** Seven, and one of them is offered by round 3 (start). **Grapeshot** (Rope): the burst goes forward in a fan. **Magnet Load** (Rope): loose wrecks near it climb on. **Runaway** (Rope): a let-go haul keeps growing. **Gun Deck** (Guns): every wreck aboard fires when you fire. **Bank It** (Bruiser): it bounces off the first wall. **Pack It On** (Powers): fling a ship at it and it sticks. **Bow Load** (Ram): ships you ram join it. Flight limits stay 300 by 190 and 150 ticks for all.

**Why.** A build is a different way of letting go.

**Check.** Four pilots with the same crate end four different ways.

**Now.** Not built — row CONTENT-HAUL-CARDS open, waits for the owner's yes.

**Picture.** Yes: P13

### CARD-04 What are the build branches?

**Decision.** Guns, Knockback, Rope, Powers and Ramming are the ordinary Swarm branches. Stealth stays hidden. Start with a live gun, Long Reel and a Mind pick. Give the pilot a chance to build on that first choice or pivot into another branch.

**Why.** "I'm going Bruiser" is a plan a friend can follow.

**Check.** Ask at round 6 what their build is. They answer in one word.

**Now.** The dealer checks the fitted gun and offers partners from `SWARM_PAIRS`. Try the first earned hand, a paid redraw and a later rank.

**Picture.** Yes: P13

### CARD-05 What does each rank give?

**Decision.** Three ranks for most repeatable cards, including Strong Mind. Wide Mind stops at two. Each power trick, Cheese Wire and Chain Reactor take one pick. Knockback gains 35% a rank, Long Reel adds 25% of base reach and winch speed per rank, Rapid Fire gains 12%, Plating adds 40 hull and Shield adds 25. Extra seats remain a separate decision.

**Why.** Fewer ranks, each one felt.

**Check.** See the difference between an ordinary volley and the last rank from across the room.

**Now.** Each Wide Mind rank adds one box and its share of the throw budget. Four to five boxes adds a quarter to a broad throw even with one box drawn. Precision throws keep their existing speed ceiling. Strong Mind still raises that ceiling and shortens recharge. Compare the earned cards in `test/rope-swing-length.test.mjs` and `test/telekinesis-system.test.mjs`.

**Picture.** No

### CARD-06 When do weapons evolve?

**Decision.** Three points in each of two matching branches in Swarm, with two evolutions per run. A rank counts as a point. A ready evolution appears with the next earned hand and can wait if the player wants another card first. In Adventure it takes four points per branch.

**Why.** The run needs one "look what it turned into" before the first door.

**Check.** Most ten-round runs see one evolution.

**Now.** The dealer, card face and tree use the same branch costs. In `test/evo-early.test.mjs`, a pilot pursuing each of the five ordinary builds can reach it in ten rounds at expected income. Typical player pick rates still need play evidence.

**Picture.** Yes: P13

### CARD-07 What about legendary cards?

**Decision.** Only after a boss, one offer among three. They bend a rule and cost something: wider means weaker, faster means it breaks. A legendary is the size of a sentence: "Every wreck you throw comes back once."

**Why.** Rare things need a reason to say no.

**Check.** Someone turns one down.

**Now.** Partly — legendary rows live. Boss-only offer belongs to CONTENT-BOSS-SPOILS-FIGHT.

**Picture.** Yes: P13

### CARD-08 What does a card look like?

**Decision.** A real plate: big picture of the change in the act of happening, name in stencil, one line of twelve words at most, before and after when it is a number. The branch ink is on its edge. Pick by pointing or 1, 2, 3; it stamps, the other two drop, you are flying. No tiny print, no rarity glow.

**Why.** You read a picture in a third of a second, a paragraph never.

**Check.** Read a hand of three at arm's length in under five seconds.

**Now.** `src/ui/pilotCards.js` and `pilotCardsHang.js` own the plate and its timing. FX-R-PITCH-TEMPO covers the remaining handoff between hands.

**Picture.** Yes: P13

### CARD-09 What do I get if a hand is bad?

**Decision.** Reroll for 150, skip for Scrap, or keep one for later. A Rope, a gun and a survive card can never all be missing from two hands in a row.

**Why.** Bad luck should cost a choice, not a run.

**Check.** Nobody blames the cards for a death.

**Now.** Partly — reroll and holding a card are live, `src/data/swarmDraft.js`. The two-hand guarantee has no row yet.

**Picture.** No

### CARD-10 What are duo cards?

**Decision.** Duo cards need one card from each of two branches and say both names on the face: ten at sale. Relics belong to Adventure (GROW-03). A Swarm run gets none, so nobody has to ask what the other pile is.

**Why.** A pair should read as two things you already own meeting.

**Check.** Someone says "oh, those two go together" from the picture alone.

**Now.** `SWARM_PAIRS` supplies the names and partners. Each effect emits `swarm:pair`. Test the real trigger before adding a second listener.

**Picture.** Yes: P13

### CARD-11 How mad may a build get?

**Decision.** Stack plain effects that combine. +1 Shot fires two, then three, then four parallel bolts. Bounce one, two, three times. Pierce one, two, three ships, then burst. Each bolt can miss. Answer the build with different problems.

**Why.** Owner's words: until you're like GOD.

**Check.** A watcher says "what is happening" and the player knows exactly.

**Now.** Check the combat result in `test/swarm-ranked-cards.test.mjs` and `test/swarm-card-tricks.test.mjs`. Keep a fixed-fan gun and a beam as controls.

**Picture.** Yes: P13
