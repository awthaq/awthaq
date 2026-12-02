---
"@awthaq/sql": minor
---

`SqlStore.atomicallyShared(sql, key)`, the shared twin of `SqlStore.atomically` (Postgres `pg_advisory_xact_lock_shared`; a plain transaction elsewhere), for gates where many writers coexist and one excluder waits for them all: shared holders of one key run together, an `atomically` holder of that key waits for them and they wait for it, the lock is held until the outermost transaction ends, and a shared request nested in a unit that already holds the key is granted at once.
