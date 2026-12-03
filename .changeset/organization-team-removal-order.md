---
"@awthaq/organization": patch
---

Removing a team while a member is being removed from it, from the organization, or erased no longer deadlocks: the removal deletes the team's memberships and closure rows before the team row, the order member removal, erasure and organization deletion use. A member added to the team while it is being removed is removed with it, by a final sweep of the team's memberships. No wire, schema or index change.
