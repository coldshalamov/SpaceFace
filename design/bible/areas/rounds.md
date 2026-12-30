# Rounds and the run

### RUN-01 What shape is a run?

**Decision.** Thirty rounds in three acts of ten. Rounds 5, 10, 15, 20, 25 and 30 are bosses. A door stands open at 10 and 20. The first four are fixed. A round is one idea, 25 to 45 s, one breath after it.

**Why.** Ten is an evening's warm-up. Thirty is a story.

**Check.** Ask at round 12 how far along they are. They know.

**Now.** Partly — thirty rounds and six bosses are live in `src/data/swarmCourse.js`. The door is row PLAY-WALK-OR-STAY.

**Picture.** No

### RUN-02 How does a round move?

**Decision.** Enemies stream in, the pack makes its shape, something changes once in the middle, the heaviest arrives when about ten are left and ends it. No fade: the closer is the last thing to die. The last lights go out, the pull starts, cards appear.

**Why.** Rounds need a last word.

**Check.** Each round ends on a heavy hit, not on a hunt.

**Now.** Partly — middle turns are live (`src/data/swarmCourse.js`). Row SIM-ROUND-CLOSER open.

**Picture.** No

### RUN-03 What are rounds 1 to 10 about?

**Decision.** Ten rounds, ten jobs for the haul:

| Round | Name | Idea | Ends on |
|---|---|---|---|
| 1 | Ten Wasps | One gate, one swing | The last three |
| 2 | Second Helpings | Clumps to box | Corsair |
| 3 | Hot Potato | Lit Darts want your ball | Reaver |
| 4 | Mind the Gap | A crowd to bunch, a plate to break | Bruiser |
| 5 | Iron Maw | Feed it | Boss |
| 6 | The Charge | They come straight. Bomb the line | The last charger |
| 7 | Long Shots | Hide behind your haul | The last sniper |
| 8 | Breadcrumbs | Mines on a 45 s clock | The clock |
| 9 | Tug of War | They hook you. Pull | The biggest hook |
| 10 | Corsair Wing | Collect the set | Boss |

**Why.** Each round makes the last trick useful in a new way.

**Check.** Someone can describe round 6 without its name.

**Now.** Partly — names live. Rounds 2 and 4 feed the haul: Wasps in packs of five, then the Corsair; Wasps, then the Bruiser. Row CONTENT-ROUNDS-FOUNDRY-1-15 open.

**Picture.** No

### RUN-04 What are rounds 11 to 30 about?

**Decision.** 11 The Umbrella: break the shield's link. 12 Delivery: cut the riding container before it stops. 13 Lights Out: lamps give the hidden away. 14 Pinned Down: they plant posts, swing off them. 15 Foreman. 16 Rush Hour: throw the traffic. 17 No Small Change: small shots are shot down, go big. 18 Highway Robbery: steal it back from thieves. 19 The Law: make them shoot each other over a red light. 20 Yardmaster. 21 The Wall: race a crane for the big plate. 22 Chain Gang: swing one, swing all. 23 The Choir: find the singer. 24 Everything Must Go: half-price shop in a siege, 90 s. 25 The Anvil. 26 Umbrella Again: two shields, one gap. 27 Tailgate: part a rider from his freight. 28 Black Friday: lights over the shops go out one at a time. 29 Quiet: forty silent seconds with everything open to set up, then every gate. 30 Forge Regent.

**Why.** A joke in the name, an answer in the hands.

**Check.** Hide the names. Two rounds in the same act cannot be confused.

**Now.** Partly — names, turns and casts are live in `src/data/swarmCourse.js`. Rows CONTENT-ROUNDS-FOUNDRY-16-30 and SIM-YARD-HOOK open.

**Picture.** No

### RUN-05 What changes between rooms?

**Decision.** The course stays the same. Each room bends it with its own law, its own round 5, and one thing it does to a throw. Foundry feeds a machine and later breaks its floor. Lagrange feeds a small star that pulls harder as it grows. Cryo has ice that a big burst breaks open. Try each as one grey plate first, from the proposal pages in PR #1368.

**Why.** Same game, new consequence for letting go.

**Check.** Three clips of one throw, one per room. Name the room from the ending.

**Now.** Partly — three rooms with own rows are live (9a196b1601). The feed, star and ice verbs are proposals.

**Picture.** Yes: P11

### RUN-06 What happens in the breath?

**Decision.** It waits for you. No clock. Cards first, then the room is yours: shop, reload the ball, look at what is next. The haul stays. The accept key starts the next round at once. It is never F, so the ball stays on the line. Round 1's breath is one hand and nothing else, or two hands if you own Extra Card.

**Why.** Rest is where greed is planned.

**Check.** Put the controller down for five minutes. Nothing bad happened.

**Now.** Partly — the waiting breath is live (owner ruling). Row FX-CARD-MOMENT-WHOLE open.

**Picture.** No

### RUN-07 What is Kiln's bet?

**Decision.** From the second breath on, one bet can be taken with the next round. You put down a fifth of your Scrap, rounded down to tens. Win: the stake comes back and that round's earnings double. Lose: the stake is gone. Never offered under 50, or on the breath with a door. Say it as a verb and a condition: "No gun kills. 80 down." Prefer "No gun kills", "Break one from a swing", "Don't get hit" over "Don't fire".

**Why.** Refusing costs nothing. Taking it changes how you play for one round.

**Check.** Someone groans at the offer and then takes it.

**Now.** Partly — bets are live with no stake: a lost bet costs nothing (`_settleKilnWager` in `src/systems/survivalRun.js`). Row CONTENT-KILN-BETS-STAKE open.

**Picture.** No

### RUN-08 Walk out or stay?

**Decision.** After rounds 10 and 20 a real door opens in the wall. Die on the floor and you keep all the Scrap you earned. Walk out, or win, and you keep half as much again. The door says what each choice keeps and opens before you choose. Leaving is a win with its own ending. The free ten rounds end at 10, where the only choice is the door.

| Die at 8 | Leave at 10 | Die at 14 | Leave at 20 | Die at 24 | Clear 30 |
|---|---|---|---|---|---|
| opens 1 | 2 | 1 | 4 | 2 | 7 |

**Why.** The largest version of the only question in the game.

**Check.** People stop the clip here to ask the room.

**Now.** Partly — the exits exist as a menu choice. The door names what each choice keeps, and those figures are what the run pays. Row PLAY-WALK-OR-STAY open.

**Picture.** No

### RUN-09 What ends a run?

**Decision.** Death, the door, or round 30. At 30 everything is banked first, then Overtime opens for anyone who wants it. Overtime never takes the win back. There is no second life in Swarm: a free rescue would make greed cheap.

**Why.** The result is worth saying because it cannot be bought off.

**Check.** Nobody loses a win by playing on.

**Now.** Partly — endless after 30 is live. Bank-first is in SIM-SWARM-TERMS.

**Picture.** No

### RUN-10 What does the score mean?

**Decision.** Years added to your sentence: one for each 150 points, at least one if you scored, "A CAUTION" if you did not. Expect 27 after round 3, 300 after 10, 1,300 after 30. Never the word "life". Leaderboards store the raw score.

**Why.** "I got 412 years" needs no explaining.

**Check.** A friend with no context laughs or asks.

**Now.** Not built — row PLAY-SCORE-IN-YEARS open.

**Picture.** Yes: P15

### RUN-11 Where do I spend money in a fight?

**Decision.** On the floor, with no screen. Fly over the pad and press once. Wall gun 500. Crate 950, one spin. Forge 3,500, one merge. Taps 900, 1,400, 2,000, 2,800. Repair rack at its shown price. Reroll 150 in the breath. A pad you can afford lights its amber edge once. The Bench opens at 10 and 20 only.

**Why.** Shopping should be a route through danger, not a pause.

**Check.** Buy a gun with Wasps on your tail.

**Now.** Partly — pads are live (`src/data/swarmFloor.js`). Row PLAY-SHOP-IN-A-FIGHT open.

**Picture.** Yes: P8

### RUN-12 How random is it?

**Decision.** The first four rounds, first meetings, bosses and doors are fixed. After your first clear, rounds inside a block of five may swap by seed if they are not a first meeting. Cards, gates and shop stock always vary. The same twist never comes twice running. Same seed, same run.

**Why.** Two evenings in a row should not be the same evening.

**Check.** Two people compare round 7 and it differed.

**Now.** Partly — seeds and card draws are live. Rows SIM-ROUND-DEAL and SIM-RUN-LUCK open.

**Picture.** No

### RUN-13 What is on the charge sheet?

**Decision.** One page that reads like a real court form and lands while the wreck still smokes: name, years, what got you, at most two charges on your first three runs and five later, your best burst as a picture, the bill, and "Again" already lit. Charges are earned by odd true facts ("Assault with a colleague"). If there is nothing funny to say it says less.

**Why.** A loss you can show someone is half a win.

**Check.** Players screenshot it unasked.

**Now.** Not built — rows PLAY-CHARGE-SHEET, CONTENT-CHARGES, CONTENT-SIGN-OFFS and PLAY-SHEET-PICTURE open. Today's results screen stands.

**Picture.** Yes: P15

### RUN-14 How fast is another go?

**Decision.** The sheet is up 0.6 s of world time after you die. A fresh press on Again flies within 3 s. The room does not reload. A key held from the fight never skips the sheet.

**Why.** The urge lasts about as long as the breath you were holding.

**Check.** Time ten restarts. The slowest is under three seconds.

**Now.** Partly — restart reuses the warm world, `docs/systems/swarm.md`. The three-second bar has not been met on a packaged build; no row yet.

**Picture.** No

### RUN-15 How many modes are there?

**Decision.** One: the run. Rooms, stakes, dares and codes change it. Circuit, Gauntlet, Hangar, League, Fortify and the others with no door go, and what was good in them becomes a round or a dare. Old records stay readable.

**Why.** Six thin ladders make one game look unfinished.

**Check.** The Swarm door offers one thing to do.

**Now.** Not built — row STRUCT-CUT-DOORLESS-MODES open.

**Picture.** No

### RUN-16 Why leave the middle of the room?

**Decision.** Each wing holds one thing worth the trip, one whole haul a run at most: the house ball, a loaded satellite to cut free in Lagrange, a frozen convoy to thaw in Cryo. Shops sit where the danger is. Nothing essential is ever hidden.

**Why.** Greed needs somewhere to go.

**Check.** A player crosses the hall on purpose, and it nearly kills them.

**Now.** Partly — shops and machines are spread. The three prizes are not built. Row FX-PRESS-SHOP-SIGHT open.

**Picture.** Yes: P11

### RUN-17 What is the Bench for?

**Decision.** After you choose to stay at 10 and 20, and only then: change hull, change one gun, or pay for one odd round for a gun. Your real ship turns in front of you while you look. No cards there and no upgrades for sale. One press and you are out.

**Why.** Two pit stops a run. A shop every round is a menu.

**Check.** In and out in 30 seconds, and the next volley is different.

**Now.** Partly — refits are live. Rows PLAY-BENCH-SELLS-SHIPS and STRUCT-SWARM-ONE-BENCH open.

**Picture.** Yes: P17
