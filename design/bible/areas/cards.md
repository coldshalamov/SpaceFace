# Cards and rewards

### CARD-01 What is a card for?

**Decision.** It changes what you do in the next round, and you can see or hear that it did. A card that only raises a number must raise it enough to feel in one swing.

**Why.** A pick you cannot feel is a wasted breath.

**Check.** Hide the text and watch one round. Name the card.

**Now.** Partly — draft catalog live in `src/data/swarmDraft.js`.

**Picture.** No

### CARD-02 How often do I pick?

**Decision.** About every round early, slower later: level 3 after round 1, 13 by round 10, 17 by 15, 20 by 20, 25 by 30. At most two hands in a breath, the rest wait. Three cards a hand. You hold two reserved cards at most.

**Why.** Growth is a drumbeat. Four menus in a row is not.

**Check.** No breath spends longer in cards than the last round took to fly.

**Now.** Partly — pace is live (`RUN_XP_TABLE` in `src/core/runState.js`). Two-hand limit belongs to FX-CARD-MOMENT-WHOLE.

**Picture.** No

### CARD-03 Which cards change the haul?

**Decision.** Seven, and one of them is offered by round 3 (start). **Grapeshot** (Rope): the burst goes forward in a fan. **Magnet Load** (Rope): loose wrecks near it climb on. **Runaway** (Rope): a let-go haul keeps growing. **Gun Deck** (Guns): every wreck aboard fires when you fire. **Bank It** (Bruiser): it bounces off the first wall. **Pack It On** (Powers): fling a ship at it and it sticks. **Bow Load** (Ram): ships you ram join it. Flight limits stay 300 by 190 and 150 ticks for all.

**Why.** A build is a different way of letting go.

**Check.** Four pilots with the same crate end four different ways.

**Now.** Not built — row CONTENT-HAUL-CARDS open, waits for the owner's yes.

**Picture.** Yes: P13

### CARD-04 What are the build branches?

**Decision.** Six, each a plain word and one ink: Guns, Bruiser, Rope, Powers, Ram, Ghost. The first real choice is Rope or Knockback, by the second hand. Later hands lean toward what you took, never fully. Every branch but Ghost has a haul card. Ghost gets none at sale: hiding the ball would hide the game.

**Why.** "I'm going Bruiser" is a plan a friend can follow.

**Check.** Ask at round 6 what their build is. They answer in one word.

**Now.** Partly — branch tags are live in `src/data/swarmDraft.js`. Rows CONTENT-HAUL-CARDS, CONTENT-HAUL-BRANCH-CARDS and CONTENT-CARDSET-BUILD-NAMES open.

**Picture.** Yes: P13

### CARD-05 What does each rank give?

**Decision.** Five ranks at most, and few reach it. Live gains stay: Knockback +35 % a rank, Long Reel +25 % reach (and two seats), Rapid Fire +12 %, Plating +14, Shield +12. "+1 Shot" stops at 3, Strong Mind at 4, Wide Mind at 2. The last rank always changes the picture, not only the number.

**Why.** Fewer ranks, each one felt.

**Check.** Rank five of anything is visible from across the room.

**Now.** Partly — ranks live in `src/data/swarmRanks.js`. Last-rank changes are part-built.

**Picture.** No

### CARD-06 When do weapons evolve?

**Decision.** Three ranks of a gun plus three of its partner card in Swarm, by round 8 to 10 for someone who aims for it. Two evolved guns at most. The recipe shows as two joined halves on the card. In Adventure it takes four and four.

**Why.** The run needs one "look what it turned into" before the first door.

**Check.** Most ten-round runs see one evolution.

**Now.** Partly — live at a later point. Row CONTENT-EVO-EARLY open.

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

**Now.** Partly — rows FX-CARD-FACE and FX-CARD-MOMENT-WHOLE open.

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

**Now.** Partly — pairs are live. Row CONTENT-DUO-CARDS and the pair rows (such as CONTENT-PAIR-GRIP) open.

**Picture.** Yes: P13

### CARD-11 How mad may a build get?

**Decision.** As mad as it likes by round 20. Stack plain things that multiply: +1 Shot is two, then three, then four bolts and two wing shots. Bounce one, two, three walls. Pierce one, two, three, then burst. Every added bolt is really there and really hits. The game answers with different problems, never thicker hulls.

**Why.** Owner's words: until you're like GOD.

**Check.** A watcher says "what is happening" and the player knows exactly.

**Now.** Partly — stacking is live, `src/data/swarmRanks.js`. Rows CONTENT-CARDS-DO and CONTENT-CARDSET-GUNS open.

**Picture.** Yes: P13
