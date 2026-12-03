---
"@awthaq/test": minor
---

`TestEvents.record(keep?)` records `AuthEvents` for assertions: it subscribes before it returns and drains from a fiber started immediately, so a read straight after a publish already holds the event; `events`, `waitFor` and `refute` wait on the real clock; the recording fails when its scope closes if the bus dropped events while it recorded. `TestMailbox` behaves as before (its waits share the recorder's helpers). Nothing to migrate.
