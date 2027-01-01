# Sharing and community

### SHARE-01 What can I share from the game?

**Decision.** First the sheet as a picture, one press, with the run's code. Then the best moment as a tall clip with sound, ten seconds at most, drawn again after the run from the run's own record: never filmed during play. Then a code and a link: "Beat my sentence."

**Why.** The picture is safe, cheap and only ours.

**Check.** Saved and sent in under ten seconds.

**Now.** Not built — rows PLAY-SHEET-PICTURE, PLAY-SAVE-CLIP, FX-CLIP-SOUND and PLAY-BEAT-MY-SENTENCE open. The records are live: `src/sim/killcamTape.js`, `src/audio/replayAudioTape.js`.

**Picture.** Yes: P15

### SHARE-02 How does the clip pick its moment?

**Decision.** The biggest burst that hit, 3.8 s before and 1.2 s after contact, ball and pilot both in the picture, haul word on. A death only if nothing better happened. It uses the picture's clock, so sound and hit land together.

**Why.** A clip with no build-up is a flash.

**Check.** Ten runs. Nine clips need no explaining.

**Now.** Not built — row FX-REPLAY-SHOWS-THE-BURST open.

**Picture.** No

### SHARE-03 Chat on the Rope?

**Decision.** A streamer types a channel name. Viewers' names go on the ships, on the ball and under Known Associates. Read only, no log-in, off until typed. 12 letters, filtered, one name a ship.

**Why.** "I'm on the ball!" is why chat stays.

**Check.** One small stream, one evening.

**Now.** Not built — row PLAY-CHAT-ON-THE-ROPE open.

**Picture.** No

### SHARE-04 Are there boards?

**Decision.** Friends only: longest sentence, by room and stakes. No world board.

**Why.** A world board fills with cheats and tells almost everyone they are bad.

**Check.** You see one name you know, just above yours.

**Now.** Local records are live. Friends compete by link in row PLAY-BEAT-MY-SENTENCE; Steam boards were closed on 1 January 2027.

**Picture.** No

### SHARE-05 Two players?

**Decision.** **Owner's call.** Build nothing until answered. The sale is single-player and never mentions it. Recommended: yes, as the free update after the sale, starting with one evening's test: two ships, one ball, one sofa.

**Why.** The same Rope with an argument in the middle. Also the largest single cost on the list.

**Check.** One evening. Did you shout?

**Now.** Not built — rows SIM-CELLMATES-PAD to DIRECT-CELLMATES-NIGHT open.

**Picture.** No

### SHARE-06 Mods?

**Decision.** Data only, by choice, kept in their own saves and marked on boards: round lists, paint, a smiley. No code. After the sale.

**Why.** Safe for the player, useful for us.

**Check.** A bad file is refused in plain words.

**Now.** Partly — `src/data/userContent.js` and `electron/workshopMods.cjs` exist.

**Picture.** No

### SHARE-07 Where do players reach us?

**Decision.** The storefront's forum, read daily for the first month, and one page of changes in Kiln's voice. A chat server only if a person will look after it.

**Why.** An empty server is worse than none.

**Check.** Every crash post answered in a day.

**Now.** Not built — no row yet.

**Picture.** No
