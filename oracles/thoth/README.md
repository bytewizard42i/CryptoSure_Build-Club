# Thoth Slot-6 Pilot — `ThothBanListCheck`

Standalone, license-clean **Slot 6** check contract upgrading CryptoSure's
single-operator `BanListCheck` (slot 0) to a **2-of-3 Thoth attestation**
check implementing the exact same `require_pass(ticket, min_level): Uint<64>`
interface consumed by `ClearanceRegistry`, `PolicyBinder`, and `PairReceipt`.

> **Unaudited / Preprod only:** Upstream [`@txpipe/thoth-contracts@0.2.0`](https://github.com/txpipe/thoth)
> is still in development and unaudited. Do not use to protect real value.
> This package intentionally omits `@txpipe/thoth-zk-tls` (`AGPL-3.0-only`) so
> the public core repository stays license-clean.

## Live on Midnight Preprod (Dec 17, 2026)

Full non-secret deployment record and tx hashes:
[`../../deploy/deployments/preprod-slot6.json`](../../deploy/deployments/preprod-slot6.json)

- **Contract address:** `975def0d8e85380094167d4671aa0150bb64d1a0d44fcc5c41117c8f0eb9e941` (block `3,884,441`)
- **Wired into:** `ClearanceRegistry` (`ccb99752…`), **Slot 6** (block `3,884,449`) — slots `0–4` untouched
- **Profiles defined:** `thoth-pilot` (`[0,0,0,0,0,0,1,0]`), `standard+thoth` (`[1,1,1,1,1,0,1,0]`)
- **Cross-contract E2E confirmed:** `submit_screening_claim` (`3,884,460`) → `prove_not_listed` (`3,884,465`) → `ClearanceRegistry.grant_clearance("thoth-pilot")` (`3,884,469`)

## What Is Here

| File | Purpose |
|---|---|
| `contracts/ThothBanListCheck.compact` | `attestation<2, 1, 2, 3>` + CryptoSure `lib/{Common,Ticket,Pass}.compact` via dual-path `COMPACT_PATH` (zero forked files, zero operator role, 7 impure circuits) |
| `src/witnesses.ts` | Strictly browser-safe witness builder (zero `node:*` or `zk-tls` imports) |
| `scripts/check-vault-writes.mjs` | Static CI guard blocking direct mutations of `claimsVault` / `nullifiers` (Thoth upstream issue `#304`) |

## Compile & Guard Check

```bash
cd oracles/thoth
npm install
npm run check:vault-writes
npm run compact:no-zk   # fast syntax/binding check (Compact 0.36.1)
npm run compact         # full PLONK proving + verifier keys (~115 MB total, ~14.4 KB verifier keys)
```
