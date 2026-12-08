# Capacity and succession: what happens when a contract fills up

The program's trees are fixed-depth `HistoricMerkleTree`s. Their capacity
is the *lifetime* insert budget of the contract — **revocations do not free
leaves** (revoked evidence is blanked in place, and released bindings stay
in the tree; nothing is ever un-inserted).

## The numbers, read from the contracts

| Contract | Tree | Depth | Lifetime inserts | Spent by |
|---|---|---|---|---|
| PolicyBinder | `bindings` | 16 | 65,536 | every `bind_policy`, every `rotate_binding` |
| BanListCheck | `screenings` | 16 | 65,536 | every recorded screening |
| RegionCheck | `attestations` | 16 | 65,536 | every attestation |
| RegionCheck | `allowedRegions` | 8 | **256** | every region the admin adds |
| IdentityCheck | `credentials` | 16 | 65,536 | every credential issued |
| EducationCheck | `certificates` | 16 | 65,536 | every certificate issued |
| WalletControlCheck | `attestations` | 16 | 65,536 | every attestation |

`bindingCount` (binds) and `rotationCount` (rotations) are counters the
contract keeps so the limit is enforced rather than discovered:

- `bind_policy` refuses once `bindingCount` reaches **60,000** — the
  remaining ~5,500 leaves are reserved for rotations, so a full binder can
  still rotate what it holds but accepts no new wallets.
- `rotate_binding` refuses once `bindingCount + rotationCount` reaches
  **65,536**, the hard tree limit.
- `bind_policy` also refuses outright once the binder is `retired`.

## PolicyBinder: retire + successor

When a binder approaches its limit — or must be replaced for any other
reason — the succession path is:

1. Deploy the **successor** binder (`deployAdditionalBinder` in the
   stand-in; on a real network `npm run succeed-binder` in deploy/ runs the
   whole handover — deploy, wire, retire, re-seat the record — resumably).
2. `set_predecessor` on the successor, pointing back at this binder —
   once only, and only while the successor is still empty.
3. `retire(successor)` here — one-way, records the public successor
   pointer (`successor: Maybe<ContractAddress>`).

**The order is enforced, not just advised.** The exported `require_unbound`
a successor calls refuses while the predecessor is not retired
("This binder has not been retired; its successor cannot accept bindings
yet"), so a successor accepts no bindings — neither `bind_policy` nor
`rotate_binding` — until the handover is complete, and because the chain
walk hits the same exported circuit, the rule applies transitively down
the whole chain. Without the gate a holder could bind one wallet in the
successor first and then bind the same wallet, same key, in a still-open
predecessor: a successor checks its predecessors, but a predecessor never
checks its successors. (The binder's own internal uniqueness check does
not assert retired, so a retired binder can still rotate what it holds —
see below.)

What this means, mechanically:

- **Nothing is copied.** Every binding already in this tree stays provable
  here (`prove_binding` and `release_binding` still work on a retired
  binder). Claims against old policies keep working where the binding
  lives.
- **Rotations stay where the binding lives.** `rotate_binding` has no
  retired check: a holder's binding is a leaf in the tree it was made in,
  so that tree is the only place it can be rotated, retired or not. A
  successor cannot rotate a binding it does not hold.
- **Every bind in a successor leaves a mark below.** A rotation is a new
  binding under a new key, and its uniqueness check looks only at its own
  binder and its predecessors — never at a successor. On its own that
  would let a wallet bound in the successor under key K be rotated onto K
  in the retired binder as well (found in the second mentor review). The
  cure is in `require_unbound`: when a successor asks a predecessor "is
  this nullifier free?", the predecessor answers *and inserts the
  nullifier into its own `bindingNullifiers` set*. The chain walk passes
  through the same exported circuit at every level, so every binder below
  the one taking the bind gets the mark. Any binder can then answer "is
  this wallet-and-key taken, anywhere in the chain?" from its own set,
  and the attack is refused in both orders with "This wallet is already
  bound to a policy": a gen1 binding cannot rotate onto a key that bound
  the same wallet in gen2, and a key rotated onto in retired gen1 cannot
  then bind the same wallet in gen2.
- **Only the successor may call `require_unbound`.** Because the circuit
  now writes, an open door would allow front-running: a holder's nullifier
  is public in their pending `bind_policy`, so a watcher could call
  `require_unbound(n)` on the retired binder first and make the real bind
  fail with "already bound" until the admin released the mark everywhere
  (found in the mentor follow-up to the second review, reproduced on the
  local chain with a keyless caller). A retired binder knows its
  successor, so `require_unbound` checks `kernel.caller()` and refuses
  unless the call comes from that contract ("Only this binder's successor
  can ask"). A top-level call from a user never matches, so a stranger's
  attempt fails at proof time and nothing is sent. Tested: "only the
  successor may ask: a stranger calling require_unbound directly cannot
  plant a mark".
- **Uniqueness survives the move.** `require_unbound` on the successor
  checks its own set *and* walks the predecessor chain to the bottom, so
  a wallet bound in generation 1 cannot be re-bound under the same key in
  generation 2 or 3 (tested across three generations). The nullifier is
  made from the wallet AND the holder key, so this is one binding per
  wallet per key, not per wallet — see `protocol.md`, "One wallet, one
  binding".
- **Releasing across generations is done in every binder.** Because a
  bind made in a successor leaves its nullifier in every binder below,
  releasing it only where the binding lives is not enough: the
  successor's next bind for that wallet-and-key walks down and meets the
  mark. The admin calls `release_binding` in EVERY binder of the chain.
  The `binding` argument is only meaningful in the binder that holds the
  binding; elsewhere pass the same value — it marks nothing that proves.
- **What a rotation publishes** (old and new commitments, new nullifier,
  cover class) makes a rotation chain publicly linkable — see the contract
  header and `holder-key-recovery.md`.

*Tested:* the full sequence above, including that a retired binder still
proves, releases and rotates; the gate itself — successor closed while
the predecessor is open, open after `retire`; the cross-generation
double-bind attack refused; and the mark — "the retired-rotation attack
is closed", "the attack in the other order is closed too", and "three
generations: a bind in gen3 leaves its mark in gen2 AND gen1"
(tests/binder-rotation-and-succession.test.mjs).

## Check contracts: replace the check, re-point the slot

A check contract that fills (or a `allowedRegions` tree that fills at 256)
has no in-contract succession; the path is:

1. Deploy a **fresh** check contract of the same kind.
2. `register_check(slot, newCheck)` on ClearanceRegistry re-points the slot
   — the circuit inserts unconditionally, so re-registering a slot is
   **allowed and tested** (contracts.test.mjs deploys a replacement check
   into an occupied slot).

Precisely what happens to what was already recorded:

- **Clearances already granted** live in the registry's `clearances` map,
  keyed on the ticket — they stay valid until their recorded expiry.
  Nothing re-asks the old check. (*Reasoned, not separately tested.*)
- **Passes already recorded** live in the OLD check's ledger, which the
  registry no longer asks — so they stop counting. A holder clearing
  afresh needs evidence **re-recorded by the operator on the new check**
  and re-proven; old passes cannot be migrated. (*Reasoned from the
  code path: `require_pass` is asked of the contract in the slot.*)
- **Evidence in the old tree** stays provable against the old contract,
  it is just no longer consulted.

## Maintenance authority custody

The deploy keeps the contract maintenance authority — the key that can
insert, remove or replace verifier keys — in one file **outside** the
repository (`CRYPTOSURE_MAINTENANCE_KEY_FILE`), required on public
networks. After each deploy the SDK's copy inside the private-state
database is removed, so the file is the only copy (see
deploy/src/maintenance-key.mjs for the SDK findings this rests on). The
verifying key is recorded in the deployment record so a resume under a
different authority is refused before any transaction.

*Tested:* the reader/generator refusals and the record check
(deploy/tests/maintenance-key.test.mjs). *Exercised on the local rehearsal
chain (1 Dec 2026):* `npm run exercise-maintenance-key` removed one
verifier key and inserted it back, signed with the external file key — a
random wrong key was refused by the node, the circuit was uncallable in
between, byte-equal afterwards, and a kill right after the remove was
resumed straight into the insert. `npm run succeed-binder` ran the whole
handover live: the second PolicyBinder deploy fit the block limit, proofs
against the retired binder kept working, a re-bind of an already-bound
wallet was refused through the cross-contract check, and rotations on the
retired binder still worked (and still do: the second mentor review
changed what `require_unbound` records, not whether a retired binder
rotates).
*Exercised on Preview (1 Dec 2026):* the same
exercise and the full succession ran on the live network — the verifier
key was removed and reinserted signed with the external key (circuit dead
for 3 blocks in between), the first binder was retired naming the
successor, proofs and a rotation on the retired binder still passed (as they do
under the current contract — see above), a re-bind was refused through
the cross-contract check, and a fresh holder bound into the successor.
Preview now has two PolicyBinders; the successor
`ad6a09ffa0db417276f5c1f8aedfa4612a1a3faf9a01cc541f728669b9ba9279` is the
active one. The mark mechanism changed only the `require_unbound` and
`rotate_binding` verifier keys (total verifier-key size 20,442 bytes,
ledger shape unchanged), so the live Preview binders are brought up to
date by a maintenance-key verifier-key swap, not a new deployment.
