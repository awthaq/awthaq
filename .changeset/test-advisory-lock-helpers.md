---
"@awthaq/test": minor
---

`Rendezvous` gains four Postgres advisory-lock helpers for race tests: `waitForAdvisoryWaiter(key, { mode?, waiters? })` resolves once sessions wait on a lock (a waiting shared request reads `ShareLock`, an exclusive one `ExclusiveLock`), `holdsAdvisoryLock(key, { mode? })` answers whether the running connection holds it, `holdAdvisoryLatch(key)` holds a latch lock until released, and `withLatchTrigger({ name, table, event, key })` parks an `INSERT` or `DELETE` on that latch. They are Postgres-only probes: `holdsAdvisoryLock` answers `false` elsewhere. Nothing to migrate.
