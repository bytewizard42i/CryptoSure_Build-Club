# Build Club Update (December 6, 2026)

Big milestone on CryptoSure today. Both rounds of Build Club mentor code reviews are now addressed, tested, and live on Midnight Preview.

After our first review we moved all role keys and a separate maintenance authority key outside the repository, built holder key rotation for lost or stolen devices, and exercised live binder succession on Preview. In the second review, Kanasjnr verified all nine deployed contracts on chain, recompiled everything clean on Compact 0.36.1, and caught three important issues: caller secrets lingering in the local private state database, a cross generation rotation loophole on retired binders, and inverted documentation on releasing nullifiers after rotation.

Every finding is now fixed and live:

1. Caller private state slots are purged and verified gone after every transaction, and an in flight crash marker guards the deploy window.
2. Rather than locking holders in retired binders out of self service rotation, `PolicyBinder`'s `require_unbound` now leaves a nullifier mark down the predecessor chain whenever a successor binds. That closes the double binding attack in both orders while keeping self service rotation open everywhere, with zero increase in verifier key size (still 20,442 bytes).
3. Recovery kits are now enforced single use on chain, `insurerRecord` is split from holder secrets, the wallet hash key is checked by fingerprint against the deployment record, and all release and uniqueness documentation is corrected.
4. Best part: we performed our first real in place upgrade on Midnight Preview using the external maintenance authority key. Both live binders (retired and active) had their `require_unbound` and `rotate_binding` verifier keys removed and replaced at blocks 418820 through 418841, verified byte equal to our compiled build on chain, followed by a live rotation and proof inside the retired binder at blocks 418925 and 418929.

All 133 protocol tests and 62 deploy tooling tests pass, and the full response with block numbers and transaction hashes is posted on GitHub Issue 2. Once Kanasjnr takes a quick second look, Preprod is up next.
