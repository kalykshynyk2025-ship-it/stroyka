# Security Specification & Payload-First TDD (`БАШНЯ / СТРОЙКА`)

## 1. Data Invariants
1. **PII Isolation**: User emails and ages live exclusively in `/users/{userId}` and can only be read or written by `request.auth.uid == userId`. No list queries are permitted on `/users`.
2. **Initial Currency & Role Guard**: A newly created `/users/{userId}` document must have `uid == request.auth.uid`, `role == 'player'`, and `points == 100`. Users cannot self-assign `role: 'admin'` or inflated starting points.
3. **Master Gate on Team Subcollections**: Writes to `/teams/{teamId}/blocks`, `/teams/{teamId}/scoreLogs`, and `/teams/{teamId}/chat` strictly require membership in `/teams/{teamId}/members/$(request.auth.uid)`.
4. **Immutable Ownership & Timestamps**: `ownerId`, `teamId`, `uid`, and `createdAt` cannot be modified after creation. All `createdAt` / `updatedAt` fields must match `request.time`.
5. **Bounded Strings & Arrays**: Every ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), chat text `<= 240` chars, arrays (`likes`, `votes`, `slingshotSlots`, `magnetLinks`, `position`, `quaternion`) have explicit `.size()` bounds.

## 2. Dirty Dozen Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. Reading another user's `/users/{otherUid}` PII document.
2. Listing `/users` collection to scrape emails and ages.
3. Creating `/users/{uid}` with `role: "admin"` or `points: 99999`.
4. Updating `/users/{uid}` with an unallowed ghost field (`isVerified: true`).
5. Creating a `/teams/{teamId}/blocks/{blockId}` while NOT a member of `teamId`.
6. Spoofing `ownerId` of another player when creating a block.
7. Mutating `createdAt` or `ownerId` on an existing block update.
8. Injecting a 10KB string into `blockId` or `teamId` path variables.
9. Sending a chat message in `/teams/{teamId}/chat` without being a member of `teamId`.
10. Deleting a block on `/teams/{teamId}/blocks` by a non-member spectator.
11. Kicking a member from `/teams/{teamId}/members/{otherUid}` by a non-captain member.
12. Setting `createdAt` to a client-forged timestamp (`Date.now()`) instead of `request.time`.
