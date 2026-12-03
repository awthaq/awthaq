---
"@awthaq/saml": patch
---

The Single Logout session record of a SAML sign-in is written under the organization's live gate. When the organization or the connection is gone, or the organization is suspended, by then, the record is skipped and the sign-in still succeeds (such a session cannot be found by a later IdP-initiated logout, as its connection no longer exists).

No wire, schema or index change.
