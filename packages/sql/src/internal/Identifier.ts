// @awthaq/sql — the plain-SQL-identifier rule shared by SealedColumn, TenantScope and TenancyCatalogue (private to the package).

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whether `name` is safe to quote into DDL text. */
export const isPlain = (name: string): boolean => IDENTIFIER.test(name);
