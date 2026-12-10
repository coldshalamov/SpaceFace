# Mercy Service production host

`createMercyServiceSystem()` now creates `live.js`, which observes the production physics owner and queues bounded impulses.

The live host discovers one deterministic board emergency per sector through the ordinary scanner. It emits a zero-reward `recon_scan` offer with `source: 'mercyService'`, `params.mercyIncidentId`, `mercyOrigin`, and `settlesExternally: true`. The missions owner accepts it; normal Massline joints, native safety clamps, torque stabilizers and containment operate on authored Forge place entities. Contact damage uses actual native contacts through combat. Vent, horizon and capture failures can materialize a second physical incident.

Root integration owns registry/factory/save, the guarded `mission:venueProof` / `mission:venueFailure` listeners, and the existing prompt UI. `verifyMissionProof` and `verifyMissionFailure` bind those receipts to this host. `mercyServicePublic` is the plain public mirror. Schema 2 snapshots preserve actor identity and receipts; restoring never replays player movement. Sector exit, new game and destroy remove only stamped owned bodies and constraints.

Focused production verification: `node --test test/mercy-service-live.test.mjs`. Browser/GPU and complete Adventure acceptance belong to the integration run.
