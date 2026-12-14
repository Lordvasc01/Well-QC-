/**
 * Adversarial payload contract suite corresponding to security_spec.md Dirty Dozen.
 * Validates schema boundaries and documents expected PERMISSION_DENIED outcomes.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  operation: "get" | "list" | "create" | "update" | "delete";
  expectedOutcome: "PERMISSION_DENIED";
  rationale: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: "Unauthenticated read",
    targetPath: "/wellFiles/well_1",
    operation: "get",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "isSignedIn() requires request.auth != null.",
  },
  {
    id: 2,
    name: "Unverified email write",
    targetPath: "/wellFiles/well_1",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "isSignedIn() enforces request.auth.token.email_verified == true.",
  },
  {
    id: 3,
    name: "Cross-user profile read",
    targetPath: "/users/userA",
    operation: "get",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "isOwner(userId) restricts profile reads to matching UID.",
  },
  {
    id: 4,
    name: "User collection list scan",
    targetPath: "/users",
    operation: "list",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "allow list: if false blocks directory enumeration.",
  },
  {
    id: 5,
    name: "Owner UID spoofing on create",
    targetPath: "/wellFiles/well_1",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "isValidWellFile requires data.ownerId == request.auth.uid.",
  },
  {
    id: 6,
    name: "Ghost field injection",
    targetPath: "/wellFiles/well_1",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "data.keys().hasOnly(...) rejects unapproved keys.",
  },
  {
    id: 7,
    name: "Document ID poisoning",
    targetPath: "/wellFiles/invalid$id",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "isValidId() restricts IDs to ^[a-zA-Z0-9_\\-]+$ (<=128 chars).",
  },
  {
    id: 8,
    name: "Immutable ownerId/createdAt mutation",
    targetPath: "/wellFiles/well_1",
    operation: "update",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "affectedKeys().hasOnly(...) and equality guards block immutable edits.",
  },
  {
    id: 9,
    name: "Client timestamp forgery",
    targetPath: "/wellFiles/well_1",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "createdAt == request.time and updatedAt == request.time enforced.",
  },
  {
    id: 10,
    name: "Unscoped collection list",
    targetPath: "/wellFiles",
    operation: "list",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "allow list evaluates existing().ownerId == request.auth.uid.",
  },
  {
    id: 11,
    name: "Orphaned chunk write",
    targetPath: "/wellFiles/missing_parent/chunks/raw_0",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "isParentWellOwnerAfter requires existing/batched parent WellFile.",
  },
  {
    id: 12,
    name: "Oversized or hijacked chunk",
    targetPath: "/wellFiles/userA_well/chunks/raw_0",
    operation: "create",
    expectedOutcome: "PERMISSION_DENIED",
    rationale: "payload.size() <= 700000 and parent ownerId == request.auth.uid.",
  },
];
