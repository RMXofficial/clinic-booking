# 4. Tasks

Each task ends with passing tests and a commit. "Done when" is the acceptance test.

| # | Task | Requirements | Done when |
| --- | --- | --- | --- |
| T1 | Phase 1 to-do app, vanilla JS | - | its tests pass, works at 375 px |
| T2 | Local PostgreSQL, migrations, constraints, policies | R4, R9 | raw parallel inserts leave one row; policy tests pass |
| T3 | Time and slot functions | R1, R11 | unit tests on both 2027 clock changes pass |
| T4 | Request wrapper: validation, origin check, errors, logging | R9 | wrong input never gives a 500 |
| T5 | Register, login, logout, limit | R2, R12 | hash in the database, sixth attempt gives 429 |
| T6 | Doctors, slots, working hours | R1, R10 | only an administrator can write |
| T7 | Book, list, read, cancel | R3, R4, R6, R7, R9 | 20 parallel requests give one 201 and 19 409 |
| T8 | Fake provider, checkout, webhook | R5, R8 | forged, old and repeated webhooks change nothing |
| T9 | Pages for four kinds of user | R13 | e2e and accessibility checks pass |
| T10 | Backup, restore, health, Docker, CI | - | restored data equals the original |
| T11 | OWASP Top 10 review | - | every item has a result |
