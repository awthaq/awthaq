---
"@awthaq/organization": minor
---

New exposed system module `OrganizationLiveGate` (`awthaq/plugin/organization/LiveGate`, the tenth): `child(organizationId)(effect)` runs `effect` in one unit of work under the shared per-organization gate lock and only when the organization exists and is not suspended (a missing and a suspended organization fail alike with the internal `OrganizationGone`, tag `OrganizationLiveGate/Gone`), and `deletion(organizationId)(effect)` runs `effect` under the exclusive lock of the same gate. Organization deletion now takes the gate exclusively, so a child write that has passed its liveness check commits before the organization goes. `OrganizationRecords` gains the lock-only `withGateShared` and `withGateExclusive`, and `@awthaq/sql` the `SqlStore.atomicallyShared` they build on.

Migration: compositions that build `OrganizationDirectory` outside `OrganizationSystem.layer` provide `OrganizationLiveGate.OrganizationLiveGate.layer` over `OrganizationRecords`; hand-written `OrganizationRecords` doubles add `withGateShared` and `withGateExclusive`; a hand-listed set of the exposed services (for declaration emit) adds `OrganizationLiveGate.OrganizationLiveGate`.
