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
