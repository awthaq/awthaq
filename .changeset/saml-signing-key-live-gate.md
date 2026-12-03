---
"@awthaq/saml": patch
---

The SP signing key of a signing connection is generated in the same unit as the connection create or update, under the organization's live gate, so an organization deletion racing either leaves no key. A signing update that names no email domain takes the gate too (the lifecycle's `gated` field). A key-generation failure now fails the create or update with nothing saved (before, the connection was saved and the call failed after).

No wire, schema or index change.
