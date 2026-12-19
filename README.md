# CryptoSure

**Privacy-preserving insurance for crypto.**

CryptoSure is building a new category of insurance: defined, provable
coverage for crypto held in wallets, from everyday self-custody to
institutional treasury and custodial arrangements.

The wager is simple. Crypto is uniquely insurable: every loss leaves a
permanent, verifiable trail; ownership can be proven cryptographically;
and losses can be prevented, tracked, and in many cases recovered. The
insurance market just hasn't been built for it yet. We're building it.

## At a glance: status, coverage boundaries, and who sees what

- **Not yet for sale:** CryptoSure is a pre-licensing technology build running live zero-knowledge contracts on Midnight Preprod. No insurance policy is offered, quoted, or sold today; carrier partnership, regulatory authorization, and actuarial pricing are ahead of us.
- **Planned launch scope vs. explicit exclusions:** Intended starting scope is narrow — verified unauthorized wallet compromise under defined security controls. **Excluded at launch:** voluntary transfers, malicious token approvals or phishing signatures you authorized, market/price drops, and unapproved third-party DeFi protocol failures.
- **Who sees what (honest trust boundary):**
  - **Public Midnight chain:** Sees anonymous tickets, pass roots, profile names, nullifiers, and expiry timestamps — never names, wallet addresses, balances, or policy text.
  - **Screening & wallet-control operators:** Must see the wallet address to screen against sanctions lists and verify wallet control.
  - **Off-chain service directory:** Keeps a private address-to-ticket lookup table so pair checks can find a wallet's clearance.
  - **Known privacy limit:** Proof-submission timing can still be correlated with issuance; full disclosure details live in [`docs/design/protocol.md`](docs/design/protocol.md).

## What we're exploring

- Coverage that knows what it covers: written scope, bound to the policy,
  no ambiguity at claim time
- Education-gated protection: the safest holders earn the best terms
- Verifiable risk-based terms: custody hygiene, recovery readiness, and
  continuity controls proven cryptographically — so stronger protection
  can earn better terms without self-reporting
- Loss prevention as a feature: tooling that intervenes at dangerous
  moments, not after them
- Privacy-first verification: proving what matters without exposing who
  you are or what you hold
- Resilient, non-custodial recovery and continuity: protecting bindings
  against single-point key loss or estate handoff without giving any single
  party unilateral control
- Recovery-aware claims: claims that trace and fight, not just pay

## The Build Club MVP: clear a wallet once, use it two ways

A wallet is **cleared** by passing a set of checks. The result is recorded
on Midnight as a pass against an anonymous ticket: the chain learns that
*some* wallet passed, and nothing about whose. A clearance can then be used
two ways:

- **Advise on a transfer.** Are the sender and the receiver both clear?
  The answer is advice. Nothing is held, blocked, or routed through us.
- **Bind a policy.** A cleared wallet can be bound to an insurance policy.

![Private wallet clearance on Midnight: five checks feed one clearance, which is used to advise on a transfer or to bind a policy](media/cryptosure-clearance-public-v1.webp)

### One contract per job

Each check is its own contract, and so is each use of a clearance. Any one
can be replaced without touching the others.

| Contract | Its one job |
|---|---|
| `checks/BanListCheck` | Has this wallet been screened against the ban list, recently, and cleared? |
| `checks/RegionCheck` | Is the holder in a region the program serves? |
| `checks/IdentityCheck` | Has an approved issuer verified the holder, and how strongly? |
| `checks/EducationCheck` | Has the holder passed the required education, and to what level? |
| `checks/WalletControlCheck` | Does the holder control the wallet they are asking about? |
| `ClearanceRegistry` | Does this ticket hold every pass a profile asks for? Then record the clearance. |
| `PairReceipt` | Were two tickets, a sender and a receiver, both clear at this moment? Issue a dated receipt. |
| `PolicyBinder` | Bind a policy to a wallet that is cleared for what that policy demands. |

```
 five check contracts ──► ClearanceRegistry ──► PolicyBinder
 (each answers                 │
  require_pass)                └──────────────► PairReceipt
```

- **Slots.** The registry keeps eight numbered slots, each pointing at a
  check contract. Five are used. An administrator can repoint a slot at a
  new contract or plug a new kind of check into a free one.
- **Profiles.** A profile is a list of minimum levels, one per slot. "How
  much checking is enough" is data in `config/program.json`, not code.
- **Shelf life.** Every pass expires on its own schedule (a ban-list pass in
  a day, an identity pass in months). A clearance never outlives its weakest
  pass, and passes that are still good are reused, not repeated.
- **Fail fast.** Checks run cheapest first and stop at the first failure.
- **Three outcomes.** Clear, unsure, or not cleared.

The contracts call each other with Midnight's cross-contract calls, which
need ledger 9 and Compact toolchain 0.36.1. Design notes, what is disclosed
on-chain, and known limits: [`docs/design/protocol.md`](docs/design/protocol.md);
holder key recovery and rotation: [`docs/design/holder-key-recovery.md`](docs/design/holder-key-recovery.md);
tree capacity and binder succession: [`docs/design/capacity-and-succession.md`](docs/design/capacity-and-succession.md).

### Providers are black boxes

The protocol does not know how to answer any of the five questions. Each
answer comes from a provider: a question goes in, and pass, refuse or
unknown comes out, with an opaque reference and never a reason. This
repository ships only **mock** providers with synthetic answers, so it runs
anywhere. Real providers live in their own repositories and plug in through
the interface in [`protocol/providers/README.md`](protocol/providers/README.md).

### Run it

**Prerequisites:**
- Node.js 22 or later (`node -v`)
- Compact toolchain `0.36.1` (language `0.28`, Ledger 9):
  ```bash
  curl --proto '=https' --tlsv1.2 -LsSf https://raw.githubusercontent.com/midnightntwrk/compact/releases/latest/download/compact-installer.sh | sh
  compact update 0.36.1
  compact compile --version   # verify 0.36.1
  ```
  Compatibility reference: [Midnight Support Matrix](https://docs.midnight.network/relnotes/support-matrix).

```bash
npm install
npm run compile   # about a minute: compiles the eight contracts with keys
npm run demo      # clears a cast of wallets, checks pairs, binds policies
npm test          # 134 tests
cd deploy && npm test   # 67 more: network deployment tooling and real wallet signatures
```

Most of the tests call the contracts directly, skipping our own software, to
show each contract refuses bad input on its own. One file plays a dishonest
device that lies to the contracts about its private inputs.

### Live on Midnight Preprod (9 Dec 2026)

All eight contracts, 19 wiring steps, holder-key rotation, external maintenance-key exercise, and live binder succession are confirmed on Midnight Preprod ([full record with tx hashes and SHA-256 artifact manifests](deploy/deployments/preprod.json)):

| Contract | Preprod Address | Deployed Block |
|---|---|---:|
| `ClearanceRegistry` | `ccb9975260080fa6721c34a7449071dbd12456080926ab4696379ba2d9d0ceb6` | 3,778,317 |
| `PairReceipt` | `bd75d9e6f771599da9b8363489235d86782b812ca9e72821e419abb21c5d17b0` | 3,778,320 |
| `PolicyBinder` (active gen-2) | `ce9bf04ac69c3e5d6441cda2b889f3c4fe8451bbed27d6f5916c72ee9ead733d` | 3,778,585 |
| `PolicyBinder` (retired gen-1) | `6b8ed5e579d0740e94ca569b674c3a73ac4cb47c5dd7c9a157310a30ddc39b6f` | 3,778,323 |
| 5 check contracts (`BanList`…`WalletControl`) | See [`deploy/deployments/preprod.json`](deploy/deployments/preprod.json) | 3,778,195–3,778,314 |
| `ThothBanListCheck` (Slot 6 pilot, Dec 17) | `975def0d8e85380094167d4671aa0150bb64d1a0d44fcc5c41117c8f0eb9e941` ([record](deploy/deployments/preprod-slot6.json)) | 3,884,441 |

### What is real and what is simulated

| Piece | Status |
|---|---|
| The eight contracts | **Real.** Compiled with full proving keys; the tests and demo run the compiled circuits. |
| Cross-contract calls | **Real code path, run locally.** The Compact runtime executes them against local contract state. |
| The chain | **Local stand-in** here; `deploy/` deploys to real networks. On **Preprod** (9 Dec 2026): all eight contracts deployed and wired with fresh external role and maintenance keys, artifact manifest SHA-256 hashes, and a digest-pinned proof server; DUST registration, clearance + policy binding, holder-key rotation, external maintenance-key exercise, binder succession (gen-1 `6b8ed5e5…` retired, gen-2 `ce9bf04a…` active), post-succession proof in gen-1, and gen-2 bind through gen-1's successor-only `require_unbound` gate all confirmed on-chain ([deploy/deployments/preprod.json](deploy/deployments/preprod.json)). On **Preview** (1 Dec 2026, upgraded in place 6–7 Dec 2026): the same full lifecycle and two live maintenance-key verifier-key upgrades on both binders ([deploy/deployments/preview.json](deploy/deployments/preview.json)). The Nov 2026 demo-key Preview deployment is retired ([deploy/deployments/archive/README.md](deploy/deployments/archive/README.md)). |
| Providers | **Mock.** Synthetic answers from `fixtures/mock-subjects.json`. |
| Wallet signatures | **Real format, new code.** `deploy/src/midnight-wallet-signer.mjs` makes and checks genuine Midnight BIP-340 Schnorr signatures. Untested against a real browser wallet. |
| The people | **Fictional**, from the public [TestTown](https://github.com/bytewizard42i/TestTownDIDz) test population. Their wallets are unfunded test addresses. |
| Policies | **Placeholders.** No policy has been sold and none is offered. |

## Repository layout

```
contracts/
  checks/                 the five check contracts
  ClearanceRegistry       turns passes into one clearance
  PairReceipt             a dated receipt for two clear wallets
  PolicyBinder            binds a policy to a cleared wallet
  lib/                    code shared by the contracts (roles, tickets, passes, Merkle membership)
  legacy/                 the first single-contract version, kept for reference
protocol/
  local-chain.mjs         runs the compiled contracts locally
  program.mjs             deploys and wires the eight contracts
  clearance.mjs           clear one wallet
  pair-check.mjs          advise on a sender and a receiver
  bind-policy.mjs         bind a policy to a cleared wallet
  providers/              the provider interface and the mock providers
  run-demo.mjs            the demo
config/program.json       slots, profiles, cover classes, regions
fixtures/                 synthetic answers for the mock providers
tests/                    contract-level and protocol-level tests
deploy/                   network deployment tooling and real wallet signatures (see its own README)
oracles/thoth/            standalone Slot-6 ThothBanListCheck pilot (2-of-3 attestation, no AGPL zk-tls)
docs/                     design notes, Build Club homework, pitch resources (see docs/README.md)
```

## See it

[cryptosure.pro](https://cryptosure.pro) ·
[demo.cryptosure.pro](https://demo.cryptosure.pro)

## Status

Early build. We are developing in the open where it helps and keeping the
rest close where it matters.

## Legal

Copyright (c) 2026 EnterpriseZK Labs LLC. All rights reserved. This repository
is published so it can be read and inspected; no license to copy, modify, or
use its contents is granted.

CryptoSure has not sold any policy. Nothing in this repository is an offer or
solicitation of insurance, and nothing here is legal, actuarial, or insurance
advice.

---

*Built on Midnight. Built to last.*
