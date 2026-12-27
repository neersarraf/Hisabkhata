# NariyalMandi Cloud — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unspecified paths under `/databases/{database}/documents` are denied.
2. **Verified Identity**: All reads/writes require an authenticated user (`request.auth != null`) with `request.auth.token.email_verified == true`.
3. **Admin Boundary**: Only the bootstrapped owner (`neersarraf@gmail.com`) or users present in `/admins/{uid}` have administrative access to procurement (`/suppliers`, `/shipments`), godown costs (`/stockBatches`, `/spoilageLogs`), daily rate publishing (`/mandiRates`), seller management (`/sellers`), and ledger writes (`/ledgerEntries`).
4. **PII & Khata Isolation**: Market sellers can ONLY read their own `/users/{uid}`, `/sellers/{sellerId}` (where `linkedUid == request.auth.uid`), `/orders/{orderId}` (where `sellerUid == request.auth.uid`), and `/ledgerEntries/{entryId}` (where `sellerUid == request.auth.uid`).
5. **Seller Order Request Integrity**: Verified sellers may create `/orders/{orderId}` ONLY when `sellerUid == request.auth.uid`, `orderStatus == 'pending_approval'`, `nagadPaid == 0`, `udhaarAdded == 0`, `paymentStatus == 'unbilled'`, and the referenced `/sellers/{sellerId}` exists and belongs to them.
6. **Terminal State Locking**: Once an order reaches `delivered` or `cancelled`, non-admins cannot mutate it.
7. **Temporal & Structural Integrity**: All timestamps (`createdAt`, `updatedAt`) match `request.time`; every string has strict `.size()` bounds; every document enforces exact allowlisted keys (`hasAll` + `hasOnly`).

## 2. The Dirty Dozen Adversarial Payloads
1. **Self-Assigned Admin Role**: Seller attempts `create /users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Ghost / Shadow Field Injection**: Seller creates `/orders/{id}` with extra field `isApproved: true`. Expected: `PERMISSION_DENIED`.
3. **Spoofed Email Unverified**: User with `email: "neersarraf@gmail.com"` and `email_verified: false` reads `/shipments`. Expected: `PERMISSION_DENIED`.
4. **Cross-Seller Khata Peek**: Seller A runs `get` or `list` on `/sellers` or `/ledgerEntries` belonging to Seller B. Expected: `PERMISSION_DENIED`.
5. **Landed Cost Snooping**: Seller attempts `get` on `/stockBatches/{id}` or `/shipments/{id}` to inspect Bhansar/supplier margins. Expected: `PERMISSION_DENIED`.
6. **Direct Ledger Forgery**: Seller attempts `create /ledgerEntries/{id}` with `entryType: "cash_jama"` to erase Udhaar. Expected: `PERMISSION_DENIED`.
7. **Order Auto-Confirmation**: Seller attempts `create /orders/{id}` with `orderStatus: "confirmed"` or `nagadPaid: 50000`. Expected: `PERMISSION_DENIED`.
8. **Orphaned Order Creation**: Seller creates `/orders/{id}` referencing a non-existent `sellerId`. Expected: `PERMISSION_DENIED`.
9. **Terminal State Re-open**: Seller attempts `update /orders/{id}` changing `delivered` back to `pending_approval`. Expected: `PERMISSION_DENIED`.
10. **Path ID Poisoning**: Attacker writes document with 200-char junk ID containing special chars. Expected: `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Client sends backdated `createdAt` instead of `serverTimestamp()`. Expected: `PERMISSION_DENIED`.
12. **Rate Manipulation**: Seller attempts `update /mandiRates/{gradeId}` to lower `ratePerBora` to `1`. Expected: `PERMISSION_DENIED`.
