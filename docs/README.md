# CryptoSure Build Club — Documentation Index

Public-facing documentation for the CryptoSure Build Club MVP on Midnight
Preprod. For the quickstart, architecture diagram, and live contract addresses,
see the root [`README.md`](../README.md).

## Design Notes (`docs/design/`)

| Doc | Contents |
|---|---|
| [`design/protocol.md`](design/protocol.md) | Core clearance protocol, what is disclosed on-chain, and known privacy limits |
| [`design/holder-key-recovery.md`](design/holder-key-recovery.md) | Self-service holder key recovery and rotation (`rotate_binding`) |
| [`design/capacity-and-succession.md`](design/capacity-and-succession.md) | Merkle tree capacity and `PolicyBinder` succession (`require_unbound`) |
| [`design/thoth-oracle-attestations.md`](design/thoth-oracle-attestations.md) | Proposed N-of-M zkTLS oracle design for Slot 6 and real-vs-simulated boundary |
| [`design/preprod-wallet-connect-plan.md`](design/preprod-wallet-connect-plan.md) | Preprod browser wallet connection integration plan |
| [`design/testwired-preprod-plan.md`](design/testwired-preprod-plan.md) | TestWired Preprod demo integration plan |
| [`design/technical-review-2026-11-25.md`](design/technical-review-2026-11-25.md) | Summary of the Nov 25, 2026 technical review and resulting architecture pivot |

## Build Club Updates & Homework (`docs/homework/`)

| Doc | Contents |
|---|---|
| [`BUILD_CLUB_UPDATE_2026_12_06.md`](BUILD_CLUB_UPDATE_2026_12_06.md) | Cohort progress update (Dec 6, 2026) |
| [`homework/week-02-problem-and-solution.md`](homework/week-02-problem-and-solution.md) | Week 2: Problem and solution |
| [`homework/week-03-pitch-development_2.md`](homework/week-03-pitch-development_2.md) | Week 3: Pitch development (current) |
| [`homework/archive/week-03-pitch-development.md`](homework/archive/week-03-pitch-development.md) | Week 3: Earlier pitch draft (archived) |
| [`homework/week-04-roadmap/README.md`](homework/week-04-roadmap/README.md) | Week 4: Roadmap & MVP scope |
| [`homework/week-05-go-to-market/README.md`](homework/week-05-go-to-market/README.md) | Week 5: Go-to-market |
| [`homework/week-06-business-and-financial-model/README.md`](homework/week-06-business-and-financial-model/README.md) | Week 6: Business & financial model (Excel + interactive simulator) |
| [`homework/week-07-user-testing-and-focus-groups/README.md`](homework/week-07-user-testing-and-focus-groups/README.md) | Week 7: User testing, mentor reviews & shipped fixes |
| [`homework/week-08-pitch-day-and-next-steps/README.md`](homework/week-08-pitch-day-and-next-steps/README.md) | Week 8: Pitch Day deck & next steps |
| [`homework/week-08-pitch-day-and-next-steps/pitch-script-3min.md`](homework/week-08-pitch-day-and-next-steps/pitch-script-3min.md) | Week 8: 3-minute Pitch Day script & Q&A armor |

## Pitch Resources (`docs/pitch-resources/`)

| Doc | Contents |
|---|---|
| [`pitch-resources/README.md`](pitch-resources/README.md) | Pitch resource index |
| [`pitch-resources/01-one-liner.md`](pitch-resources/01-one-liner.md) | One-liner |
| [`pitch-resources/02-elevator-pitch.md`](pitch-resources/02-elevator-pitch.md) | Elevator pitch |
| [`pitch-resources/03-one-paragraph.md`](pitch-resources/03-one-paragraph.md) | One-paragraph summary |
| [`pitch-resources/04-synopsis.md`](pitch-resources/04-synopsis.md) | Short synopsis |
| [`pitch-resources/05-major-synopsis.md`](pitch-resources/05-major-synopsis.md) | Full synopsis |

## Engineering & Deployment Docs (outside `docs/`)

| Doc | Contents |
|---|---|
| [`../deploy/README.md`](../deploy/README.md) | Network deployment guide, proof-server setup, key hygiene |
| [`../deploy/THROTTLE.md`](../deploy/THROTTLE.md) | Block-write limit diagnosis (`bytesWritten = 50,000`) |
| [`../deploy/deployments/archive/README.md`](../deploy/deployments/archive/README.md) | Retired Nov 2026 demo-key Preview deployment note |
| [`../protocol/providers/README.md`](../protocol/providers/README.md) | Provider black-box interface |
| [`../contracts/legacy/README.md`](../contracts/legacy/README.md) | Retired single-contract `WalletBinder` archive note |
| [`../oracles/thoth/README.md`](../oracles/thoth/README.md) | Standalone Slot-6 `ThothBanListCheck` 2-of-3 pilot (live on Preprod, no AGPL `zk-tls`) |
| [`../MIDNIGHT_SOURCE_POLICY.md`](../MIDNIGHT_SOURCE_POLICY.md) | Midnight toolchain & docs verification policy |

> *CryptoSure is a pre-licensing technology build on Midnight Preprod. Nothing here is an offer or solicitation of insurance, nor legal, actuarial, or insurance advice.*
