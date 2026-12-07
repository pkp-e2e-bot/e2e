# Triage of pkp/pkp-lib's open issues

One row per open issue on [pkp/pkp-lib](https://github.com/pkp/pkp-lib/issues) that the pkp-lib session has read (`docs/process/LIB-TRIAGE.md`): whether it is a bug, and for a bug where it still shows, what it gets and the pkp-e2e issue that tracks it. An issue with no row is unread; a row goes when its issue closes. `npm run lib-triage` prints what is left to do.

The session writes nothing on pkp/pkp-lib. What it would write is in each bug's row: the labels in "Owed on pkp-lib", and one comment, which is the link to the row's pkp-e2e issue or, for a close candidate, the row's Conclusion.

A version reads `open`, `fixed`, `gone`, `never` or `?`. Outcome reads `to triage`, `filed`, `linked`, `close-candidate`, `cannot verify` or `routed` (LIB-TRIAGE.md "What a bug gets"). A pkp-e2e cell reads `[pkp-e2e#<n>](<address>) ([docs/issues/<file>](../issues/<file>))`.

## Bugs

| Issue | Title | main | 3.5 | 3.4 | 3.3 | Severity | Apps | Outcome | pkp-e2e | Owed on pkp-lib | Read | Conclusion |
|---|---|---|---|---|---|---|---|---|---|---|---|---|

## Not bugs

| Issue | Title | Kind | Read | Why |
|---|---|---|---|---|

## For a person

| Issue | Title | The case for a bug | The case against | Read |
|---|---|---|---|---|
