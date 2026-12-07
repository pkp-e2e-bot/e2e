# Friction — what made an agent's task harder than it needed to be

What cost a screen-driving agent calls, time or retries that a better
brief, doc, kit, seed or fixture would have saved; that agent appends a row
at the end of its task. The housekeeping session folds the rows and
deletes them under MAINTENANCE "The housekeeping session".

One line per entry, appended at the end, in this shape:

`YYYY-MM-DD · U<nn>, sync or issues · <role and agent id> · <what cost you calls, time or retries> · <what would have helped>`

Facts only, the same quarantine as everywhere else (nothing
security-shaped, no credentials).

## Entries
2026-12-07 · U60 · claim checker ccI07C · two `exclusive` site runs waited 15–30 min behind other agents' fix trials on the same slot's ojs/omp locks, and a `timeout 590` around one killed it mid-drive with the dataset's "Journal redirect" still set (a reset put it back); the 3.5 runs also lost 30 s per press on the missing "Security" side tab · the lock's queue time printed up front (or a `--wait-max` that exits before taking the lock), the brief saying to start exclusive runs in the background rather than under a shell timeout, and the 3.5 tab set noted in the brief when a chunk spans both lines
2026-12-07 · issues · reporter ir1207l (U23 A1 refresh) · the kept `sync/pkp-lib-8887/declined-view.js` requires three other reports' `lib.js` files, so a self-contained walk had to be rebuilt from them (two levels of helpers deep); the editorial side menu's link text reads count first ("1 Declined"), which the old script's label-then-count parse missed, leaving its "Declined view" reads empty; the fix trial then waited 40+ min in the ojs lock queue behind other trials · an `EditorialDashboardPage.sideViews()` returning `{label, count, href}`, and a lint that flags a kept check requiring another report's folder
2026-12-07 · issues · reporter ir1207o (U30 A1 refresh) · the kept `issues/author-response-request-leaves-no-trace/lib.js` also required another report's `lib.js` (for its Activity Log read), found only on reading it and copied in; the main walk and the fix trial then waited about 25 min in the ojs lock queue · the same lint as the row above
2026-12-07 · U30 · claim checker ccI07G · my first r1 waited 40 min in the ojs app-lock queue behind three exclusive fix trials, and the Bash tool's default 30-min background limit killed the waiting command, so the run lost its place and queued again; my pgrep watchers on "PROBE_RUN=r1" also matched their own command lines and never ended · the brief's run line (or harness.md "Slots") saying that an app-lock wait on a busy slot can pass 30 min, so a locked run goes in background with the 7200000 timeout and both runs in one locked command
2026-12-07 · issues · reporter ir1207m (U27 A6 refresh, pkp-e2e#1150) · the neighbour check's first run missed the workflow side menu's round entry, whose text is "Review Round 1" (`workflow.reviewRoundN`), not "Round 1", and the OMP walk with the fix in lost its browser page ("Page crashed") mid-walk, so the fix trial ran twice, each time waiting 15–40 min in the ojs/omp lock queue behind other agents' trials · `WorkflowPage` (or patterns.md) naming the round entry's label and a helper that opens a review round from the side menu
2026-12-07 · plugin-review · plugin-review drive · the upgrade drive over the older release failed on the first try: done after the step-6 removal (as the brief orders the steps), core refused the older upload as a downgrade because delete leaves the newer `versions` row, and only a SQL delete of that row let it in; `plugin-sandbox.js php` also refuses a `-r` argument holding a newline, which harness.md does not say (one retry) · a brief (or harness.md "The gallery path") saying to run an upgrade drive before the removal step, or on a fresh pod; harness.md naming the no-newline/no-tab rule beside the 4 KB line
