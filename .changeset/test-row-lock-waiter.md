---
"@awthaq/test": minor
---

`Rendezvous` gains `waitForRowLockWaiter(table, { waiters? })`, which resolves once a session waits on a row lock of `table` in the caller's schema (a row-lock wait is invisible to `waitForAdvisoryWaiter`), and `withLatchTrigger` accepts `event: "UPDATE"` besides `INSERT` and `DELETE`. Both are Postgres-only probes. Nothing to migrate.
