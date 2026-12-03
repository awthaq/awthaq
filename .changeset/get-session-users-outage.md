---
"@awthaq/web": patch
---

`getSession` (and `resolveSessionCookies`, so `@awthaq/next`'s `getSession`) now rejects with `StoreUnavailable` when the `Users` read fails while the session resolves, where it used to answer `undefined` and report the caller signed out. A session whose user no longer exists still answers `undefined`.

No wire, cookie, schema or index change.
