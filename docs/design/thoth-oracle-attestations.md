# TxPipe Thoth Oracle Attestations — Integration Notes for CryptoSure

Design note, 17 December 2026. Status: **architectural evaluation, not yet implemented.** Reference implementation reviewed: TxPipe's [Thoth](https://github.com/txpipe/thoth) N-of-M zkTLS attestation SDK as demonstrated in [`bytewizard42i/oracle-test-johns-copy`](https://github.com/bytewizard42i/oracle-test-johns-copy) (Compact compiler `0.36.1`).

This note examines where N-of-M zkTLS oracle attestations fit CryptoSure's public Gen-2 Midnight protocol (`BanListCheck`, `RegionCheck`, `IdentityCheck`, `EducationCheck`, `WalletControlCheck`, `ClearanceRegistry`, `PolicyBinder`, `PairReceipt`) — and where they should *not* be used.

---

## 1. What Thoth Provides

Thoth brings external HTTPS API facts into a Midnight Compact contract without trusting a single backend operator:

1. **zkTLS fetch (`zkFetch` via Reclaim witnesses):** A client fetches an HTTPS API response over zkTLS and reveals only the JSON fields matched by a sealed regex policy; API keys and unrevealed fields stay redacted.
2. **N-of-M independent attestors (e.g. 2 of 3):** Independent attestors verify the zkTLS evidence against the policy hash and sign a flat `Claim` (`values: Vector<V, Uint<64>>`, `byteHalves: Vector<B, Bytes<16>>`, `windowStart`, `windowEnd`, `policyHash`, `subjectHash`, `holder` commitment, `salt`) using **Jubjub Schnorr** signatures.
3. **In-circuit verification on Compact `0.36.1`:**
   - `thoth/attestor_registry.compact` seals `M` distinct attestor Jubjub public keys at deploy (`sealed ledger keys`) and counts valid signatures in-circuit via `jubjubSchnorrVerify`.
   - `thoth/attestation.compact` verifies `appId`, allowlisted `policyHashes`, the `N`-of-`M` signature threshold, ledger freshness (`blockTimeGte` / `blockTimeLt`), holder commitment binding, and an **observation replay nullifier** (`nullifiers: Set<Bytes<32>>`), then stores the verified claim commitment in `claimsVault`.
4. **Two-transaction split (`submitClaim` → `openClaim`):** Separating heavy signature verification (`verifyAttestation`) from downstream business logic (`openClaim`) keeps individual circuit proving keys small enough to run on an ordinary 4 GB proof server.

---

## 2. High-Leverage Fits in CryptoSure's Protocol

### A. Replacing Single-Operator Merkle Leaves in Check Contracts *(Highest fit)*

In CryptoSure's current Preprod deployment (see `docs/design/protocol.md` and `deploy/deployments/preprod.json`), each check contract trusts **one operator** to verify an off-chain fact and submit an on-chain transaction inserting a hidden leaf into a `HistoricMerkleTree`:

- `contracts/checks/BanListCheck.compact` explicitly notes under *Ideas, not built*: *"several independent screening providers, with a pass needing 2 of 3."*
- `contracts/checks/IdentityCheck.compact` explicitly notes under *Ideas, not built*: *"verifying the issuer's signature inside the proof, so no on-chain registration step is needed (Compact can verify a Jubjub Schnorr signature)."*

Thoth directly addresses both:

| Check contract / slot | Current Preprod model | Thoth 2-of-3 zkTLS model |
|---|---|---|
| **Slot 0 — `BanListCheck`** | Single operator calls `record_screening` | 2-of-3 attestors zkFetch a sanctions/compliance screening API and attest `"status": "clean"` for a wallet hash. No per-user operator tx on-chain. |
| **Slot 1 — `RegionCheck`** | Single operator calls `record_region_attestation` | 2-of-3 attestors zkFetch a pre-evaluated region verdict (`"region": "US-PA"`) from a licensed verification provider and prove membership in `allowedRegions`. |
| **Slot 2 — `IdentityCheck`** | Single operator calls `issue_credential` | 2-of-3 attestors zkFetch a pre-evaluated KYC tier verdict (`"status": "approved"`, `"level": 2`) from a Trusted 3rd-party Issuer (T3i) API. |
| **Slot 3 — `EducationCheck`** | Single operator records completion leaf | 2-of-3 attestors zkFetch an EDU / LMS completion verdict (`"passed": true`, `"level": N`). |
| **Slot 5 (planned) — `RecordCheck`** | Planned single-operator records check | 2-of-3 attestors zkFetch a pre-evaluated background-screening verdict (`"record_clear": true`) with zero underlying record details revealed. |

#### Plug-and-play compatibility with `ClearanceRegistry`

Every check contract in CryptoSure shares one witness-free interface (`contracts/lib/Pass.compact`):

```compact
circuit require_pass(ticket: Bytes<32>, min_level: Uint<8>): Uint<64>;
```

`ClearanceRegistry` maintains 8 admin-configurable check slots (`register_check(slot, check)`). Because `ClearanceRegistry`, `PolicyBinder`, and `PairReceipt` depend *only* on `require_pass`:

- A Thoth-backed check contract can verify a 2-of-3 claim via `submitClaim()`, open it alongside `open_own_ticket(ticket)`, and stamp a standard `PassRecord` via `record_pass(...)` — **with zero changes to `ClearanceRegistry`, `PolicyBinder`, or `PairReceipt`**.
- **Clean key rotation despite sealed attestor keys:** Thoth's `attestor_registry.compact` seals its `M` attestor public keys at deploy (`sealed ledger keys`). In CryptoSure, rotating an attestor set simply means deploying a fresh check contract with the new sealed keys and repointing its slot in `ClearanceRegistry` via `register_check`.

### B. External Valuation, Balance Bounds, and Incident Evidence

Beyond initial wallet clearance, several insurance lifecycle questions depend on external Web2 or cross-chain facts that a single operator should not unilaterally assert:

- **Loss-time asset valuation & tier bounds:** Proving the USD value of a covered asset at a specific timestamp — or proving a wallet's balance sat within a policy's cover class at bind time and at loss time — using 2-of-3 zkFetch attestations against price feeds and chain indexers inside a tight `windowStart..windowEnd` freshness window.
- **Authoritative loss / forensic receipts:** Attesting to an on-chain exploit transaction, exchange freeze confirmation, or third-party forensic report status without publishing raw incident details on the public ledger. Thoth's observation `nullifiers` set prevents the same external event from backing two claims.
- **Fiat rail reconciliation (reusing the reference Stripe pattern):** Where premiums or claim payouts settle over fiat rails (e.g., Stripe or bank/custodian APIs) while policy state lives on Midnight, the `link` / `payout` / `debit` policy pattern from `oracle-test-johns-copy` proves on-chain that a payment or payout succeeded — and supports bond-backed accountability when an operator bridges fiat and on-chain state.
- **Cross-chain / custodial account verification:** For accounts whose signing scheme is not verified natively in Compact (e.g., exchange custody accounts or non-Midnight chains), zkTLS attestations can verify account ownership, standing, or balance bounds from the custodian/indexer API.

---

## 3. Where *Not* to Use Thoth (Privacy & Security Boundaries)

1. **Never reveal raw PII inside a zkFetch policy.**
   Reclaim witnesses and Thoth attestors **see every field that a policy reveals**. For KYC, DMV, SSA, or background checks, policies must extract *only* pre-evaluated verdicts from a licensed T3i API (e.g. `"status": "approved"`, `"level": 2`, `"region": "US-PA"`, `"over_18": true`, `"record_clear": true`) — never names, dates of birth, street addresses, or government ID numbers. Raw identity data must remain inside the holder's client-side vault or with the licensed T3i.
2. **Keep native Midnight wallet control out of external oracles.**
   Proving control of a Midnight wallet (`WalletControlCheck`) belongs with native wallet signing (DApp Connector `signData` / native signature verification), not an external Web2 oracle. Reserve Thoth for external Web2 and cross-chain APIs.
3. **Always bind an explicit subject ID inside the JSON response body.**
   As documented in `oracle-test-johns-copy`, a zkFetch claim's `subjectHash` does not cover HTTP request headers such as `Authorization` or `Stripe-Account`. Every CryptoSure policy must regex-match an explicit subject identifier inside the response body (e.g. `wallet_address`, `inquiry_id`, `policy_ref`, `tx_hash`) and bind it in-circuit to the holder's ticket or claim ID so a third party cannot replay another user's clean API response.
4. **Operational constraints to plan around:**
   - **Compiler parity:** Both CryptoSure's Preprod contracts and `oracle-test-johns-copy` target **Compact `0.36.1`** (Ledger 9), so there is no compiler conflict.
   - **Two-transaction flow:** `submitClaim` + `openClaim` adds an extra transaction per external fact in exchange for manageable proving-key size (~4 GB proof-server RAM).
   - **Node-side client & source install:** Thoth's client currently runs in Node (not browser-native yet) and installs from source (`setup:thoth`) rather than npm. This fits server-assisted / operator-assisted workflows today; pure browser-side zkFetch proving would require client-side support later.

---

## 4. Proposed First Preprod Pilot (Zero PII)

A minimal, low-risk pilot that validates Thoth end-to-end against CryptoSure's live Preprod contracts without touching any PII or modifying existing deployments:

1. Build **`ThothBanListCheck.compact`** (or **`ThothValuationCheck.compact`**) on Compact `0.36.1`, importing `thoth/attestation`, `thoth/attestor_registry`, and CryptoSure's `contracts/lib/Pass.compact` + `contracts/lib/Ticket.compact`.
2. Configure a 2-of-3 attestor set with a sealed `ZkFetchPolicy` against a public screening or Preprod indexer/price endpoint whose JSON response includes the explicit target identifier.
3. Deploy the contract to Preprod and plug it into an open slot (**slot 6 or 7**) on the live `ClearanceRegistry` via `register_check`, proving that a 2-of-3 zkTLS attestation can flow all the way into `grant_clearance` and `PolicyBinder.bind_policy` unchanged.

---

## Sources

- Reference demo reviewed: [`bytewizard42i/oracle-test-johns-copy`](https://github.com/bytewizard42i/oracle-test-johns-copy) (`README.md`, `contract/src/thoth/attestation.compact`, `contract/src/thoth/attestor_registry.compact`, `contract/src/p2p_lending.compact`, `contract/src/lending.ts`, `contract/src/attest.ts`, `network/attestors.ts`)
- Upstream SDK: [TxPipe Thoth](https://github.com/txpipe/thoth) (Apache-2.0; formerly published under `txpipe-shop/thoth`)
- Fork for review: [`bytewizard42i/thoth-johns-copy`](https://github.com/bytewizard42i/thoth-johns-copy)
- CryptoSure Gen-2 public contracts: `contracts/lib/Pass.compact`, `contracts/ClearanceRegistry.compact`, `contracts/PolicyBinder.compact`, `contracts/checks/BanListCheck.compact`, `contracts/checks/IdentityCheck.compact`, `contracts/checks/RegionCheck.compact`, `contracts/checks/WalletControlCheck.compact`
