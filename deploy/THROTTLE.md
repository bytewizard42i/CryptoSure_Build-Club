# Deploying large contracts: the block-write limit, what was measured, what we did

> A note for Jay (and anyone else reviewing the deployment tooling).
> Written Nov 26 2026; corrected after the mentor review of 4b06936
> (issue #1), which re-measured the figures with ledger-v9 1.0.2 and
> corrected several of ours. Where a number is the reviewer's rather than
> ours, it says so; where something is inference rather than observation,
> it says so.

## The short version

A Midnight block allows **50,000 bytesWritten** of persistent writes, and
one transaction may use only part of that budget, because normal
transactions share the block with inherents and initialization weight.
(Our earlier note said "about 65%, ~32 KB"; that was our estimate, and the
reviewer's priced figures below put the observed boundary in the same
area but not at exactly that number.) A contract deployment writes **one
verifier key for every exported impure circuit** — priced by the reviewer
at about **2,240 bytesWritten per key** under ledger-v9 1.0.2 — plus its
initial ledger state. A contract with enough circuits simply does not fit
in one transaction, and the node refuses it at validation with:

```
1010: Invalid Transaction: Transaction would exhaust the block limits
```

The limits are identical on mainnet, preprod, preview and the local dev
chain (`block_limits.bytesWritten = 50,000`), so a contract that is too
big is too big everywhere. This is documented in Midnight's own runbook
("Deploying a contract too large for one block", in the midnightntwrk
servicedesk repo), which we found after measuring the same threshold
ourselves: their 40-circuit test contract passed at 14 circuits (~31 KB
written) and failed at 15 (~34 KB).

## What the reviewer measured

Priced with ledger-v9 1.0.2 against the deployment as of 4b06936 (issue
#1):

- The Preview deploys that succeeded ran at **49%–59% of the 50,000
  bytesWritten limit**.
- The refused 12-circuit RegionCheck deploy priced at **about 64%** of
  the limit.
- A single verifier-key insert transaction costs **about 2,240
  bytesWritten** (our earlier "~3 KB" was the ledger 8 figure).
- The second Merkle tree in RegionCheck's initial state adds only
  **about 200 bytesWritten** — the twelfth verifier key did most of the
  tipping, not the tree.

## The table

Circuit counts **BEFORE** the merge fix (what was deployed in Nov 2026):

| Contract | exported circuits | verifier-key bytes on disk | deployed on Preview? |
|---|---|---|---|
| BanListCheck | 11 | ~22.5 KB | yes — block 282,488 |
| IdentityCheck, EducationCheck, WalletControlCheck | 10 each | ~20.4 KB | fit comfortably |
| ClearanceRegistry, PolicyBinder | 7 | ~14.8 KB | fit comfortably |
| PairReceipt | 6 | ~12.0 KB | fits comfortably |
| **RegionCheck** | **12** | **~24.7 KB** | **refused, every time** |

And **AFTER** the merge fix — the current `build/`, counted and measured
from `build/<Contract>/keys/*.verifier` ourselves:

| Contract | exported circuits | verifier-key bytes on disk |
|---|---|---|
| BanListCheck | 9 | 18,321 |
| RegionCheck | 10 | 20,442 |
| IdentityCheck | 8 | 16,200 |
| EducationCheck | 8 | 16,200 |
| WalletControlCheck | 8 | 16,200 |
| ClearanceRegistry | 6 | 12,726 |
| PolicyBinder | 10 | 20,442 |
| PairReceipt | 5 | 9,837 |

RegionCheck was only one key ahead of BanListCheck, but it also carried a
second Merkle tree of initial state, and the measured boundary sat
between the two. The refusal is instant and deterministic; retrying
cannot help because the transaction never becomes smaller.

## What this is NOT (corrections to our own first guesses)

- **Not the per-account throttle.** The account throttle cannot be what a
  deploy hits at all: Midnight transactions reach the node unsigned, and
  `pallet_throttle` skips unsigned transactions. Its window is one hour
  (600 blocks), not a day as our first version claimed. `Custom(254)`, a distinct error code for
  throttling, exists only on the node's unreleased main branch; node
  2.1.101 still returns the same 1010 for both, which is what confused
  us. The wait-and-retry wrapper in `src/network-chain.mjs` was NOT
  harmless either: it retried 15 times (~15 minutes) before surfacing
  the error that could never succeed. It has been replaced by
  `withBlockLimitDiagnosis`, which fails on the first refusal and
  explains the real limit.
- **Not Merkle tree depth.** Tree depth affects proving cost, not the
  size of the deployment transaction. Reducing it would have been
  surgery on the wrong organ.
- **Not a defect in the local rehearsal chain.** The limits are
  production values everywhere.

## What we did about it

The runbook's least-invasive remedy: **merge near-duplicate entry points
into one circuit with a selector argument.** The add/remove pairs for the
admin and operator roles are pure toggles, so they became
`set_admin(key, enabled)` and `set_operator(key, enabled)`. Two verifier
keys saved in every contract that carries both roles (the five checks),
one saved in the contracts that carry only an admin. The region
allow-list pair was left alone: its two halves take different argument
types (a region code vs a tree index), so merging them would make a worse
API for no need.

Result: every contract is at most 10 circuits (RegionCheck, and
PolicyBinder since `rotate_binding`, `require_unbound`, `set_predecessor`
and `retire` were added — same verifier-key size as RegionCheck, and it
fit the block limit on Preview), most are 8 or fewer, and all sit
comfortably under the ceiling. The protocol tests (about 130 today) pass
unchanged in what they assert; only the circuit names at the call sites
changed.

## If a contract ever outgrows this anyway

The runbook documents the production path, and it needs no contract
redesign: **batched deployment**. Deploy with the circuits that fit, then
insert the remaining verifier keys one per maintenance transaction
(`submitInsertVerifierKeyTx` in midnight-js, ~2,240 bytesWritten each by
the reviewer's measurement, signed by the contract maintenance
authority). It is resumable.

One caution from the reviewer: the batched-deploy runbook the docs link
is still written for ledger 8, and its script does not run on 0.36.1
keys. So the above is a pointer, untested by us — not a rehearsed path.

Splitting a contract across trust boundaries is the last resort, not the
first: it taxes every future proof with cross-contract calls to save
deploy-time bytes once.
