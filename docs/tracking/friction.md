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
2026-12-09 · U65 · claim checker ccI1 (incidentals row I1, the "Trends" live region) · the OMP probe server (8150) timed out at the start of run r2 while the U69 checker drove the same fleet, so `probe.js all` lost OMP and it had to be re-run alone; the kit has no MutationObserver helper for "what did this press rewrite inside a live region", so I copied the U64 I08F one (a `watchRegion(page, selector)` in the kit would save the next a11y chunk the copy)
2026-12-09 · issues · reporter dt374 (U27 A6 / U23 A7 refresh, 2026-11-25-pkp-lib-10076, pkp/dev-team#374) · the first main and 3.5 walks ran while the workstation sat at load 25 to 38 on 4 cores (other sessions' suites and probes), and the kit's 30 s navigation wait failed page after page that did load (`page.goto` "waiting until load"), so both walks were stopped and run again one after the other with the scripts' timeouts raised to 120 s: about an hour and two resets lost · a probe-kit default that scales its navigation and locator waits with the load average (or a `PROBE_SLOW=1` switch), and `bin/slot.js status` or the brief naming the machine load before a reporter starts two walks at once
