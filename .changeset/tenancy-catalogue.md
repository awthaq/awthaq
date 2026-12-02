---
"@awthaq/sql": minor
"@awthaq/test": patch
"@awthaq/core": patch
---

`@awthaq/sql` adds `TenancyCatalogue`, the one home of what plugin tenancy declarations mean: `declared` (the list `auth.tenancy` returns), `violations` (what `Auth.make` refuses at link time), `coverage` (the tables `TenantScope.enableRls` covers) and the types `DeclaredTable`, `Coverage`, `CoverageOptions` and `Violation`. `Auth.make`, `TenantScope.enableRls`, `TenantConformance` and the plugin contract runner read it; RLS coverage, `auth.tenancy` and every `Auth/TenancyDeclarationInvalid` refusal and message are unchanged.

Migration: `TenantScope.partitionedTables` is removed; read `CoreTables.partitionedTables` (same values, same order).

Migration: `TenantScope.directoryTables` is removed; read `CoreTables.directoryTables` (same values, same order).

Migration: `TenantScope.TENANT_SETTING` is removed; read `TenantScoped.TENANT_SETTING` (same value).

Migration: `TenantScope.coverage` is removed; call `TenancyCatalogue.coverage` (same function, same result).

Migration: `TenantScope.DeclaredTable` is removed; use `TenancyCatalogue.DeclaredTable` (same shape).

Migration: `TenantScope.Coverage` is removed; use `TenancyCatalogue.Coverage` (same shape).

Migration: `TenantScope.RlsOptions` is removed; use `TenancyCatalogue.CoverageOptions` (same shape).

`TenantScope.enableRls`, `disableRls` and `withTenant` are unchanged, and `enableRls({ plugins: auth.tenancy })` still takes what `auth.tenancy` returns. No data or schema migration.
