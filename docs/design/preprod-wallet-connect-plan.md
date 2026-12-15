# TestWired: "Connect your PreProd wallet" workflow — design outline

Design note, 15 December 2026. Status: **planned, not yet implemented.** This describes a new, self-contained workflow in the public TestWired demo (`demo.cryptosure.pro`) that lets a visitor use a **real Midnight Preprod test wallet** instead of a TestTown persona. It makes no coverage, underwriting or regulatory decisions and sells no insurance.

## Entry point

On the onboarding card *"Choose a TestTown DIDz Identity — or connect your PreProd Midnight wallet and information"*, a new top-right button **Connect your PreProd Wallet and Info** opens the workflow at `/connect`. The rest of the demo is unchanged.

## Page: "Let's connect your PreProd wallet."

A compact slide deck (bold title only; toggle to expand), a full-width **Let's begin** button, a bright Back button and a Reset-workflow control. A small sticky status pill in the upper-right continuously shows the live wallet connection state. Each completed step ends with a celebration checkpoint.

1. **Connect your PreProd Midnight wallet.** Wallet discovery and connection through the standard Midnight **DApp Connector API v4.x** (`@midnightntwrk/dapp-connector-api`), wallet-agnostic: wallets are enumerated from `window.midnight` and identified by `rdns`, with a picker when more than one is installed. Lace and 1AM are the tested wallets. The DApp reads addresses and asks the wallet to sign a fresh challenge; keys never leave the wallet.
2. **Enter your information for the Trusted 3rd-party Issuers.** A single synthetic form (clearly labelled: do not enter real data) with a *Learn more* explainer on what a Trusted 3rd-party Issuer is and why CryptoSure never learns the underlying fact — only a proof of it.
3. **We send your KYC to trusted 3rd-party issuer agencies.** Mock issuers (a DMV, a Social Security office, a State Police records office, and a sanctions/banned-list screen) each return a proof for one slice of eligibility: identity document is genuine, identity matches, no disqualifying record, approved coverage area, wallet and person not on sanctions or banned lists, and the presenter controls the wallet. The slices are aggregated into a clearance.

## Reuse of the public protocol

The flow is designed to sit on the contracts already deployed to Preprod from this repository: `WalletControlCheck`, `IdentityCheck`, `RegionCheck`, `BanListCheck`, `ClearanceRegistry` and `PolicyBinder` (see `deploy/deployments/preprod.json` and `config/program.json`). One additional check contract for the criminal-record slice is planned for a free slot, deployed in parallel without modifying the live contracts. Holder-side proofs are intended to be proven through the wallet's proving provider; issuer-side writes remain with the respective operators.

## Labelling

Every output line in the demo consoles is tagged as a **Preprod-confirmed** anchor, a **TestWired session** event, or a **mock issuer** response. Unavailable issuer ≠ refusal. No personal data persists beyond the browser tab; no real identity data is collected.

## Sources

Midnight DApp Connector API documentation and the official wallet-developer guide (wallet discovery by `rdns`, `connect('preprod')`, error handling by `type`/`code`); Midnight support matrix for package pins at build time.
