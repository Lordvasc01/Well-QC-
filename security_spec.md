# Security Specification — WellQC Firestore Rules

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read, created, or updated by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), and listing `/users` is strictly denied.
2. A `WellFile` document at `/wellFiles/{wellFileId}` must always belong to its creator (`ownerId == request.auth.uid`), with `ownerId` and `createdAt` immutable after creation.
3. A `WellFileChunk` document at `/wellFiles/{wellFileId}/chunks/{chunkId}` can only exist when its parent `WellFile` exists (or is committed atomically in the same batch via `getAfter()`) and belongs to `request.auth.uid`.
4. All document IDs (`userId`, `wellFileId`, `chunkId`) must match `^[a-zA-Z0-9_\-]+$` (`1..128` chars) to block ID poisoning.
5. All timestamps (`createdAt`, `updatedAt`) must equal `request.time`.
6. Every string and list field enforces explicit `.size()` boundaries (`payload <= 700000`, `curvesMeta <= 60`).

## 2. Dirty Dozen Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Unauthenticated read/write**: `request.auth == null` reading `/wellFiles/well_1`.
2. **Unverified email write**: `request.auth.token.email_verified == false` creating `/wellFiles/well_1`.
3. **Cross-user profile read**: User B calling `get` on `/users/userA`.
4. **Blanket user directory scan**: Any user calling `list` on `/users`.
5. **Identity spoofing on create**: User A creating `/wellFiles/well_1` with `ownerId: "userB"`.
6. **Shadow/ghost field injection**: User A creating `/wellFiles/well_1` with an extra key `isAdmin: true`.
7. **ID poisoning**: User A creating `/wellFiles/..%2Fadmin` or a 500-char document ID.
8. **Immutable field tampering**: User A updating `/wellFiles/well_1` to change `ownerId` or `createdAt`.
9. **Client timestamp forgery**: User A setting `createdAt` or `updatedAt` to a backdated timestamp (`!= request.time`).
10. **Cross-user list query without owner filter**: User B running `list` on `/wellFiles` without `where('ownerId', '==', uid)`.
11. **Orphaned chunk write**: User A creating `/wellFiles/nonexistent_parent/chunks/c0` without creating the parent `WellFile`.
12. **Chunk hijack / oversized payload**: User B creating a chunk under User A's `wellFiles/{id}/chunks/c0` or uploading `payload` > 700,000 chars.
