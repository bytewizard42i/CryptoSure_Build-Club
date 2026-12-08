# Holder keys: where they live and how they are recovered

The reviewer's question, answered plainly: **where does a holder keep their
secret key, and what happens when they lose it?**

## What the holder secret does

The holder secret key (`local_secret_key` on the holder's own device) is the
one private input almost everything else keys off:

- **It opens tickets.** Every pass and clearance is stamped on a ticket
  sealed by `holderPk` + `walletHash` + a salt, and `open_own_ticket` proves
  the caller knows the secret behind the `holderPk`.
- **It keys the binding nullifier.** `derive_binding_nullifier(walletHash,
  derive_binding_key(sk))` — the part of the nullifier nobody else can
  produce.
- **It proves bindings.** `prove_binding` rebuilds the commitment under
  `derive_holder_key(local_secret_key())`.

So the secret is what makes a person *the holder* rather than someone
describing one. It is generated on the device and, in the real design,
never leaves it. (The stand-in and the demo derive it from the subject id,
which is why that is marked DEMO ONLY everywhere it appears.)

## What is built now

**A second secret, the recovery secret, kept apart from the device.**

- Every `BindingBody` seals `recoveryPk` — the public half of the holder's
  recovery secret (`derive_recovery_key`). It is committed at bind time and
  never disclosed on its own.
- `rotate_binding` moves a binding to a **new** holder secret key. It needs:
  the kit's copy of the device data (prior holder key, prior binding salt,
  wallet hash, policy reference, cover class) plus the recovery secret — and
  the *old* holder secret **never** features. The old commitment is rebuilt
  and released (the old key stops proving at once), and a new commitment is
  sealed under the new holder key carrying the *next* recovery public key.
- A spent recovery secret opens nothing afterwards: the binding it can
  move holds the *next* recovery key. The contract refuses a next recovery
  key equal to **the one just used**, which catches the obvious mistake.
  It does not remember keys from earlier rotations: rotate with A sealing
  B, then with B sealing A, and A opens the binding again. True single-use
  would need an on-chain set of spent recovery keys, which would publicly
  link a holder's rotations, so the contract deliberately does not keep
  one. The rule for holders is therefore operational: **always mint a
  fresh kit on every rotation and never reuse an old one.**
- A rotation is done in the binder that **holds the binding**, retired or
  not. A binding is a leaf in the tree it was made in, so that tree is the
  only place it can be rotated; a successor cannot rotate what it does not
  hold. A retired binder's rotation check still looks only at itself and
  its predecessors, and what makes that safe is that every bind made in a
  successor leaves its nullifier in the sets of every binder below as it
  passes through `require_unbound` — so a key already used for the wallet
  above is found in the retired binder's own set
  (see capacity-and-succession.md, the mark).

**What a recovery kit must contain** — everything `rotate_binding` asks its
witnesses for, minus the secrets it generates:

| Field | Where it comes from |
|---|---|
| `priorHolderPk`, `priorBindingSalt`, `walletHash`, `policyRef`, `coverClass` | the device / insurer's record |
| `recoverySecret` | kept apart — written down, a separate kit |
| `newSecretKey` | generated fresh on the new device |
| `nextRecoverySecret` | generated fresh for the new kit |

The insurer's record is the **public** part of the holder's record only:
binding commitment, nullifier, `holderPk`, `recoveryPk`, `policyRef`,
`coverClass`. The holder's secret key — and the `bindingState` that carries
it — must never be handed to the insurer: with it the insurer could compute
the nullifier of any wallet it screens, which is the test the keyed
nullifier exists to prevent.

`deploy/src/holder-kit.mjs` writes this file on public networks
(`CRYPTOSURE_HOLDER_KITS_FOLDER`), and `deploy/src/rotate-holder-key.mjs`
performs the whole flow: rotate on-chain, prove with the new key, then
rewrite the kit keeping the old one as a `.superseded.json`. **Honesty
note:** the demo kit keeps the recovery secret beside the holder key —
convenient, and wrong for real custody; a real kit's recovery secret lives
apart from the device.

**What the chain sees.** Old commitment, new commitment, new nullifier,
cover class. A rotation is publicly linkable to the bind it follows — that
is the price of doing it without the old key, and it is stated in the
contract header.

**What the insurer does after a rotation.** Names the NEW commitment and the
NEW nullifier when it later releases the binding, and leaves the OLD
nullifier in the set. The old nullifier is what stops the old key — which
a thief may still hold, with a wallet-control attestation good for 30 days
— from binding the wallet again. Removing it is what would let them. If
the binding was made in a successor binder, the release must be made in
every binder of the chain, because the bind left its nullifier in each
one below; the `binding` argument only means something where the binding
lives, elsewhere pass the same value.

## What it does NOT solve

- **Losing BOTH the device and the recovery secret.** Then the binding is
  frozen: the holder cannot prove it, cannot move it, and the admin cannot
  release it for them without the nullifier and commitment (which the
  insurer's record holds — so an insurer *can* release it; the holder just
  cannot drive it). Two independent copies of the kit are the answer, not
  more code.
- **Credentials point at the old key.** `IdentityCredential`,
  `EducationCertificate`, `RegionAttestation` and `ControlAttestation` all
  carry `holderPk` — the OLD one. A rotated holder cannot earn a fresh
  clearance until those are re-issued to the new key. Nothing in the
  contracts re-issues them; the issuer must.

  Re-issuing credentials is **not** a substitute for rotation. A stolen
  device must be answered by rotating the binding: only rotation retires
  the key the thief holds, and a fresh bind under a new key leaves the old
  binding live in the thief's hands. Re-issue-and-bind-fresh is acceptable
  only when BOTH the device and the recovery secret are lost, in which case
  the old binding is inert (nobody holds its key) and the issuer should
  note that the wallet already carries one. The response matrix is in
  [protocol.md](protocol.md), "One wallet, one binding".
- **No fresh-clearance requirement on rotation.** Today `rotate_binding`
  moves the binding without re-asking for a clearance — deliberately, since
  the binding already exists; the contract's header lists "require a fresh
  clearance for the new key before rotation" as an unbuilt idea, along with
  guardian co-signing and a delay-and-cancel window.
- **No protection against a stolen kit.** Whoever holds the recovery
  secret plus the device data can move the binding to a key they control.
  That is the entire point of the mechanism and the reason the recovery
  secret must live apart from the device. Because the chain only ever sees
  the recovery secret inside the holder's witness at rotation time,
  threshold splitting of the recovery secret across independent parties or
  locations (so no single loss freezes a binding and no single custodian
  can act alone) is a purely off-chain extension that needs no contract
  change.

## What would replace it

**MIP-0015** (proposed, not available): wallet-derived deterministic
secrets. If a wallet can deterministically derive per-app secret material,
the holder secret — and plausibly the recovery secret — is regenerated from
the wallet itself instead of being kept by hand, and most of this kit
machinery evaporates. Until it exists and ships, the hand-kept recovery
secret is the mechanism.
