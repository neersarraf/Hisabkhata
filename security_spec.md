# VyaparKhata ERP — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied.
2. **Authenticated & Admin-Approved Identity**:
   - All reads/writes require an authenticated user (`request.auth != null`).
   - Primary Admins are either the verified Google owner (`neersarraf@gmail.com` with `email_verified == true`), the bootstrapped username Admin (`admin@vyaparkhata.local`), or users registered in `/admins/{uid}`.
   - All non-admin accounts MUST have `/users/{uid}.approvalStatus == 'approved'` before they can read catalog rates, read/write their linked party records, or create order requests (`isApprovedUser()`). Pending and rejected accounts can ONLY read their own `/users/{uid}` status document and update safe self-profile fields (`displayName`, `phone`, `updatedAt`).
3. **Admin Boundary**: Only Admins (`isAdmin()`) have administrative access to user approvals (`/users` list/approve/reject, `/admins`), procurement (`/suppliers`, `/shipments`), godown costs (`/stockBatches`, `/spoilageLogs`), daily rate publishing (`/mandiRates`), party management (`/sellers`), ledger writes (`/ledgerEntries`), and all accounting/ERP collections.
4. **PII & Khata Isolation**: Approved non-admin users can ONLY read their own `/users/{uid}`, `/sellers/{sellerId}` (where `linkedUid == request.auth.uid`), `/orders/{orderId}` (where `sellerUid == request.auth.uid`), and `/ledgerEntries/{entryId}` (where `sellerUid == request.auth.uid`).
5. **Order Request Integrity**: Approved non-admin users may create `/orders/{orderId}` ONLY when `sellerUid == request.auth.uid`, `orderStatus == 'pending_approval'`, `nagadPaid == 0`, `udhaarAdded == 0`, `paymentStatus == 'unbilled'`, and the referenced `/sellers/{sellerId}` exists and belongs to them.
6. **Terminal State Locking**: Once an order reaches `delivered` or `cancelled`, non-admins cannot mutate it.
7. **Temporal & Structural Integrity**: All timestamps (`createdAt`, `updatedAt`) match `request.time`; every string has strict `.size()` bounds; every document enforces exact allowlisted keys (`hasAll` + `hasOnly`).

## 2. Adversarial Payloads Blocked by Rules
1. **Self-Assigned Admin Role**: New user attempts `create /users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Self-Approval Bypass**: New user attempts `create /users/{uid}` with `approvalStatus: "approved"` or `update /users/{uid}` changing `approvalStatus` from `"pending"` to `"approved"`. Expected: `PERMISSION_DENIED`.
3. **Unapproved User Data Access**: Pending or rejected user attempts `get` or `list` on `/mandiRates`, `/sellers`, `/orders`, `/ledgerEntries`, or `/businessSettings`. Expected: `PERMISSION_DENIED`.
4. **Ghost / Shadow Field Injection**: User creates `/orders/{id}` or `/users/{uid}` with an unlisted field (`isApproved: true`). Expected: `PERMISSION_DENIED`.
5. **Spoofed Google Admin Email Unverified**: User with `email: "neersarraf@gmail.com"` and `email_verified: false` reads `/shipments`. Expected: `PERMISSION_DENIED`.
6. **Cross-Party Khata Peek**: Approved Buyer A runs `get` or `list` on `/sellers` or `/ledgerEntries` belonging to Buyer B. Expected: `PERMISSION_DENIED`.
7. **Landed Cost Snooping**: Buyer attempts `get` on `/stockBatches/{id}` or `/shipments/{id}` to inspect Bhansar/supplier margins. Expected: `PERMISSION_DENIED`.
8. **Direct Ledger Forgery**: Buyer attempts `create /ledgerEntries/{id}` with `entryType: "cash_jama"` to erase Udhaar. Expected: `PERMISSION_DENIED`.
9. **Order Auto-Confirmation**: Buyer attempts `create /orders/{id}` with `orderStatus: "confirmed"` or `nagadPaid: 50000`. Expected: `PERMISSION_DENIED`.
10. **Orphaned Order Creation**: Buyer creates `/orders/{id}` referencing a non-existent `sellerId`. Expected: `PERMISSION_DENIED`.
11. **Terminal State Re-open**: Buyer attempts `update /orders/{id}` changing `delivered` back to `pending_approval`. Expected: `PERMISSION_DENIED`.
12. **Path ID Poisoning & Timestamp Forgery**: Attacker writes document with invalid ID or backdated `createdAt`. Expected: `PERMISSION_DENIED`.

## 3. Enterprise Governance & Trade Module Invariants (26 Total Collections)
1. **Immutable Audit Trail (`/auditLogs/{logId}`)**: Admin-only `get`, `list`, `create`. `update` and `delete` are permanently `false` — no user (not even Admin) can tamper with or erase audit logs.
2. **Immutable Backup Snapshots (`/backupSnapshots/{snapId}`)**: Admin-only `get`, `list`, `create`, `delete` (no `update`), verifying `totalTables`, `totalRecords`, and `checksum` bounds.
3. **Fiscal Year Period Locks (`/fiscalYears/{fyId}`)**: Admin-only CRUD with strict `status in ['open', 'locked']` and immutable `createdAt`.
4. **Quotations & POs (`/quotations/{quoteId}`), Cheques & PDC (`/cheques/{chequeId}`), Multi-Godowns (`/warehouses/{warehouseId}`), Stock Transfers (`/stockTransfers/{transferId}`), Fixed Assets (`/fixedAssets/{assetId}`)**: Strictly Admin-only with `hasAll` + `hasOnly` schema enforcement, bounded `lineItems` arrays, numeric range guards, and `createdAt == existing().createdAt` + `updatedAt == request.time` temporal immutability.
