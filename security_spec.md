# Security Specification & Invariants

## Data Invariants
1. An `EmptyLeg` can only be created by an authenticated, email-verified user whose `operatorUid` matches `request.auth.uid`, with no PII stored on the document.
2. A `CharterRequest` cannot exist without an existing parent `EmptyLeg` (`exists()`), and its `operatorUid` must match the `EmptyLeg.operatorUid` (`get()`).
3. `CharterRequest` documents contain traveler PII (`travelerEmail`, `travelerName`) and are readable (`get` and `list`) ONLY by `travelerUid`, `operatorUid`, or `isAdmin()`.
4. `CharterRequest` creation must start in `status: "Pending Dispatch"` with an empty `tailReleaseCode`.
5. Terminal state transitions (`Confirmed & Tail Released`, `Declined`, `Cancelled`) lock the `CharterRequest` against further non-admin mutations.
6. All `createdAt` and `updatedAt` fields must equal `request.time` and `createdAt` is immutable on update.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated `create` on `/empty_legs/leg_1`.
2. Unverified email user `create` on `/empty_legs/leg_2`.
3. Identity spoofing: User A creating `/empty_legs/leg_3` with `operatorUid: "user_B"`.
4. Shadow field injection: Creating `/empty_legs/leg_4` with extra key `isAdminApproved: true`.
5. Invalid ICAO regex: Creating `/empty_legs/leg_5` with `originIcao: "teb123"` (not 4 uppercase chars).
6. Resource exhaustion: Creating `/empty_legs/leg_1` with 200KB `aircraftModel` string or 2KB `legId`.
7. Orphaned `CharterRequest`: Creating `/charter_requests/req_1` pointing to non-existent `legId`.
8. Mismatched `operatorUid` on `CharterRequest` creation (routing another operator's booking to attacker UID).
9. State shortcutting: Traveler creating `/charter_requests/req_2` with `status: "Confirmed & Tail Released"`.
10. Traveler approving their own request on `update` (`status: "Confirmed & Tail Released"`).
11. PII scraping: User C running `list` or `get` on `/charter_requests` belonging to Traveler A / Operator B.
12. Post-terminal mutation: Operator trying to change a `Confirmed & Tail Released` request back to `Declined`.
