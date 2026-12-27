# TREE-CLEAN — identify unfinished work in the shared checkout

Seat: DeepSeek
Changes: only files explicitly handed over for cleanup
Number: each candidate has a known disposition or a named uncertainty
Budget: 75 minutes

`git status --short` shows outstanding edits. A current task, receipt or handoff
can help identify who owns them. The old December file list is historical.
An edit's age or the absence of a claim says nothing about permission to discard it.

For a confirmed handoff, consider the focused check that would show whether
the change works. Commit only ready, assigned paths on local `master`.
Leave active, mixed or unidentified work intact. For visual questions, point the
lead to the relevant screen. No game boots.

The runner's receipt can summarize what landed and which files still need attention.
The integration queue handles pushes.
