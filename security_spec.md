# SACCO Savings Management System — Security Specification

## 1. Data Invariants
1. No unauthenticated user may read or write any SACCO collection.
2. Users must have `email_verified == true` and an active staff profile (`isActive == true`) in `/users/{uid}` (except initial self-bootstrap where only `prayermissionomega@gmail.com` may initialize as `super_admin`, and any other newly signed-in user defaults to `viewer`).
3. Self-assigned privilege escalation is blocked: non-admin users cannot modify `role` or `isActive` on `/users/{uid}`.
4. PII Isolation: `/users/{uid}` reads are restricted to the document owner or `super_admin` / `admin` / `auditor`.
5. Finalized weekly sessions (`status == 'finalized'`) can only be finalized by `chairperson` or `admin`, and once finalized cannot be mutated except via a `reopened` transition by `admin` or `super_admin` with a mandatory non-empty `reopenReason`.
6. SMS batches can only be moved to `approved`, `sending`, or `completed` by `admin` or `super_admin`.
7. Sent/accepted/delivered SMS messages cannot be reset to `pending` or duplicated.
8. Audit logs (`/auditLogs`) and member transfer records (`/memberTransfers`) are append-only (`update: if false`, `delete: if false`).
9. Monetary UGX amounts (`amountUgx`) must be non-negative integers (`>= 0`).
10. SMS `segmentCount` must be `<= 1` and `charCount <= 160`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Unauthenticated read of `/members` -> `PERMISSION_DENIED`
2. Unverified email (`email_verified: false`) attempting write to `/groups` -> `PERMISSION_DENIED`
3. Newly signed-in non-admin user attempting to create `/users/{uid}` with `role: "super_admin"` -> `PERMISSION_DENIED`
4. `recorder` attempting to update own `/users/{uid}` `role` to `"admin"` -> `PERMISSION_DENIED`
5. `recorder` attempting to read another staff member's `/users/{otherUid}` PII -> `PERMISSION_DENIED`
6. `recorder` attempting to finalize `/weeklySessions/{id}` (`status: "finalized"`) -> `PERMISSION_DENIED`
7. `chairperson` attempting to silently mutate an already `finalized` session without reopening -> `PERMISSION_DENIED`
8. `recorder` or `chairperson` attempting to approve `/smsBatches/{id}` (`status: "approved"`) -> `PERMISSION_DENIED`
9. Negative UGX transaction (`amountUgx: -5000`) in `/savingsTransactions` -> `PERMISSION_DENIED`
10. Multi-segment SMS payload (`segmentCount: 2` or `charCount: 185`) in `/smsMessages` -> `PERMISSION_DENIED`
11. Attempting to update or delete an immutable `/auditLogs/{id}` entry -> `PERMISSION_DENIED`
12. Shadow field injection (`{"isVerified": true}`) on `/groups/{id}` create or update -> `PERMISSION_DENIED`
