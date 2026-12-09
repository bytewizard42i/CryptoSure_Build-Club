# deploy/ — putting the CryptoSure contracts on a Midnight network

Everything else in this repository runs the contracts on a stand-in inside one
program (`protocol/local-chain.mjs`). This folder is the tooling that sends them
to a **real Midnight network with real zero-knowledge proofs**: it builds a wallet
from a seed, deploys the eight contracts, wires them together, and clears one
holder.

It has its own `package.json` so the repository root stays dependency-light.

> **Where things stand (1 Dec 2026).** The program is LIVE on **Preview**:
> all eight contracts deployed and wired, one clearance plus a policy binding
> ran end to end, and one holder-key rotation ran on-chain — all with real
> proofs, with the role keys and the maintenance key in files outside this
> repository, and the maintenance key removed from the private-state database
> after every deploy. The record is [deployments/preview.json](deployments/preview.json).
> The whole flow also ran end to end on a **local rehearsal chain** (same node,
> indexer and proof server versions as the public networks). The Nov 2026
> Preview deployment used the public demo role keys — keys anyone can rebuild
> from this repository — so it is **retired** (see
> [deployments/archive/README.md](deployments/archive/README.md)).
> See [What has actually been run](#what-has-actually-been-run).

## The pieces, in plain words

| Piece | What it is | Where it runs |
| --- | --- | --- |
| **Node** | The blockchain itself. Receives transactions. | Midnight's servers (Preview) |
| **Indexer** | A searchable copy of the chain. We read contract state and confirm transactions through it. | Midnight's servers (Preview) |
| **Proof server** | Turns private inputs into zero-knowledge proofs. Private data is sent to it, so it runs **on this computer**. | Docker, port 6300 |
| **Wallet** | Holds the keys, pays fees, signs. Here it is "headless": a program, no browser. | Inside our scripts |
| **NIGHT / DUST** | NIGHT is the token. DUST pays fees and is *generated* over time by NIGHT that has been registered. | On-chain |

## Before you start

1. **Node 22 or newer** (`node -v`).
2. **The contracts compiled with keys.** If `../build/` is missing, run `npm run compile` in the repository root (about a minute).
3. **Install this folder's packages** (exact, pinned versions):
   ```bash
   cd deploy
   npm ci          # "ci" = clean install, exactly what package-lock.json says
   ```
4. **The deployer seed file.** A file *outside the repository* whose last line is the wallet's 64-hex-character seed. The scripts read the path from `CRYPTOSURE_DEPLOYER_SEED_FILE` — **required on public networks, with no default** (the old hard-coded default pointed at one machine and has been removed). The seed is never printed, logged or written anywhere by these scripts. On the local rehearsal chain the built-in public genesis seed is used instead and this variable is not needed.
5. **The role keys.** On a public network the admin, operator and wallet-hash keys come from seven files *outside the repository*, named by `CRYPTOSURE_ROLE_KEYS_FOLDER` — **required, with no default**. Generate them with `npm run generate-role-keys -- --folder <path outside the repo>`. On the local chain the built-in demo keys are used and this variable is not needed. See [Role keys](#role-keys).
6. **Start the proof server** (once; it keeps running):
   ```bash
   # -d            run in the background ("detached")
   # --name        a name so we can refer to it later
   # -p 127.0.0.1:6300:6300   reachable only from this computer, on port 6300
   # -v            verbose logging (an option of midnight-proof-server itself)
   # Pinned by immutable image digest (not only the mutable ":9.0.2" tag).
   docker run -d --name cryptosure-proof-server -p 127.0.0.1:6300:6300 \
     midnightntwrk/proof-server:9.0.2@sha256:787ef99db4b4706eb14d94ad389ca45f1c09bcdf740afecb01899bfbda63dc64 \
     midnight-proof-server -v

   curl http://127.0.0.1:6300/health      # {"status":"ok",...} means it is ready
   ```
   Later: `docker stop cryptosure-proof-server` to stop it, `docker start cryptosure-proof-server` to start it again, `docker logs cryptosure-proof-server` to read its log.
   (Proof server 9.x takes no `--network` argument; older versions did.)

Settings are listed in [`.env.example`](.env.example). Copy it to `.env` (git-ignored) if you need any; the npm scripts load `.env` when it exists. On a public network four settings are required, all paths outside the repository: `CRYPTOSURE_DEPLOYER_SEED_FILE` and `CRYPTOSURE_ROLE_KEYS_FOLDER` for every script, `CRYPTOSURE_MAINTENANCE_KEY_FILE` for deploys, and `CRYPTOSURE_HOLDER_KITS_FOLDER` for the holder flows (`clearance --bind-policy`, `rotate-holder-key`).

## The steps

Run these from the `deploy/` folder. Each one says what it needs and what it changes.

### 1. `npm run check-address` — is this the same wallet as before?

Needs: the seed file. Uses no network. Changes nothing.

Derives the wallet's unshielded address with Wallet SDK 2.x and compares it with the address the old SDK 1.2.0 derived from the same seed. Prints `MATCH` or `MISMATCH`, then the Preview address.

### 2. `npm run status` — where are we?

Needs: the seed file; the network for balances. Changes nothing.

Prints the deployer address, whether the proof server is healthy, the NIGHT and DUST balances, and what `deployments/<network>.json` says is deployed. Add `-- --offline` to skip the chain sync.

### 3. Fund the wallet (a person does this, once)

Open <https://midnight-tmnight-preview.nethermind.dev/>, paste the Preview address from step 1, complete the captcha, request tokens. There is no captcha-free faucet API (Midnight's docs, "Funding a wallet", describe the captcha step), and the scripts do not try to get around it.

### 4. `npm run deploy:first` — one contract first

Needs: proof server, funded wallet. Sends 1 transaction (2 if the wallet must first register for DUST).

Deploys only `BanListCheck` and stops, so you can confirm the whole pipeline (prove, pay, submit, indexer confirms) before spending time on the rest. If the wallet has NIGHT but no DUST, the script first registers the NIGHT for DUST generation and waits up to 10 minutes; if DUST still has not appeared it stops and tells you to run it again later.

### 5. `npm run deploy` — the rest, and the wiring

Needs: proof server, funded wallet. Sends up to 8 deploys + 19 wiring transactions (about 20 seconds each on the local chain; expect longer on Preview).

**Resumable:** after every confirmed step it saves `deployments/<network>.json`. If anything fails, run the same command again: finished steps are skipped.

Exit codes: `0` done, `2` "a person must do something first" (fund the wallet, start the proof server, wait for DUST), `1` a real failure.

### 6. `npm run clearance` — clear one holder

Needs: a fully deployed program. Sends 5 transactions for the "basic" profile:

| # | Contract.circuit | Who | What |
| --- | --- | --- | --- |
| 1 | `BanListCheck.record_screening` | operator | seals the provider's answer |
| 2 | `BanListCheck.prove_not_listed` | holder | proves it, collects a pass |
| 3 | `WalletControlCheck.record_control_attestation` | operator | seals the attestation |
| 4 | `WalletControlCheck.prove_wallet_control` | holder | proves it, collects a pass |
| 5 | `ClearanceRegistry.grant_clearance` | anyone | **cross-contract**: the registry calls `require_pass` on each check |

Options: `-- --standard` also clears the "standard" profile (6 more transactions); `-- --bind-policy` also binds a `cover-standard` policy (2 more, `bind_policy` is cross-contract too); `-- --subject <id>` picks another person from `fixtures/mock-subjects.json`.

The off-chain answers are still **mock** (`protocol/providers/mock-providers.mjs`); the contracts, proofs and transactions are real. The protocol code (`protocol/clearance.mjs`, `protocol/bind-policy.mjs`) runs unchanged: `src/network-chain.mjs` gives it the same operations as the local stand-in.

### `npm test`

Tests need no network: the wallet signer (15), the browser-connector adapter against a fake wallet (5), the tooling, and the role-key rules.

## Rehearsing on a local chain

A private one-node Midnight chain in Docker, with a wallet funded at genesis, so no faucet is needed. This is how the scripts were exercised.

```bash
npm run local:up                               # start node + indexer, wait until healthy
npm run deploy -- --network local              # 27 transactions, about 6 minutes
npm run clearance -- --network local --standard --bind-policy
npm run local:down                             # stop it and erase the local chain and its record
```

On the local network the scripts use the publicly known genesis test seed (see `src/config.mjs`), not your seed file. The proof server is the same container as above.

## Role keys

Seven secret keys control a deployed program: one admin, one operator per check (five), and the wallet-hash key. On a public network they are **required** and read from files *outside* this repository:

```bash
# 1. Generate the seven files in a folder outside the repo (fresh random
#    keys, folder mode 700, files mode 600, never overwrites):
npm run generate-role-keys -- --folder /path/outside/the/repo/role-keys

# 2. Point the scripts at the folder in deploy/.env:
#    CRYPTOSURE_ROLE_KEYS_FOLDER=/path/outside/the/repo/role-keys
```

The folder must never be inside this repository — the scripts refuse that. Each `.key` file's last line is the 64-hex secret; the lines above are comments, and error messages name the file, never the contents. The deployment record stores only the *public* role keys, so a later run refuses to resume a deployment made with different keys.

On the local rehearsal chain the built-in demo keys are used automatically and this is not needed. Keys derived from labels in this repository are public knowledge — that is why the Nov 2026 Preview deployment is retired.

## Maintenance authority key

Each contract has a **maintenance authority** — the key that can insert, remove or replace any circuit's verifier key (that is: rewrite the contract's code on-chain). It is **separate** from the deployer seed and from all seven role keys. It is needed only for deploys and later upgrades — `npm run clearance` and `status` never read it.

By default the SDK *samples* this key at deploy time and stores it in the private-state database, encrypted only by the deployer seed — so whoever holds the seed holds the upgrade power. On public networks we instead require the key in a file outside the repository:

```bash
# 1. Generate the file (SDK-sampled key, mode 600, never overwrites):
npm run generate-maintenance-key -- --file /path/outside/the/repo/maintenance.key

# 2. Point the scripts at it in deploy/.env:
#    CRYPTOSURE_MAINTENANCE_KEY_FILE=/path/outside/the/repo/maintenance.key
```

After each successful deploy the scripts remove the SDK's copy from the private-state database, so the file is the only copy. The deployment record stores only the *public verifying key*, and a resume under a different authority is refused before any transaction. On the local chain the SDK-sampled key is kept when the variable is unset.

## Exercising the maintenance key

`npm run exercise-maintenance-key` PROVES the key in `CRYPTOSURE_MAINTENANCE_KEY_FILE` is the authority the chain records, by using it: it removes one circuit's verifier key (default: `PairReceipt.set_receipt_life` — admin-only, so nothing holders use is interrupted), shows the circuit is uncallable, inserts the same key back, and shows the circuit answers again. A negative control first confirms a random key is refused. Between the remove and the insert the circuit is dead for everyone — the script prints the exact block window and appends the run to `maintenanceExercises` in the deployment record. It is resumable: if it dies mid-way, the rerun skips straight to the insert. The stored copy of the key is removed from the private-state database again before exit, whatever happens.

## Retiring a binder and deploying its successor

A PolicyBinder's tree holds 65,536 inserts for its whole life (binds plus rotations; nothing is ever freed). `npm run succeed-binder` runs the enforced handover: deploy the successor, wire it (registry, cover classes, `set_predecessor`), then `retire` the old binder naming it — one-way. Until the retire lands the successor refuses every bind (the not-retired gate in the contract). Afterwards new bindings go to the successor, while everything already bound still proves, rotates and releases in the retired binder — nothing is copied, and a binding can only be rotated in the tree it was made in. What keeps that safe is that every bind made in a successor passes through the predecessor's `require_unbound`, which records the nullifier in the predecessor's own set (and, through the chain walk, in every binder below), so any binder can tell from its own set whether a wallet-and-key is taken anywhere in the chain. One consequence for the admin: releasing a binding made in a successor must be done with `release_binding` in EVERY binder of the chain, or the mark left below keeps that wallet-and-key from binding again (the `binding` argument only means something where the binding lives; elsewhere pass the same value). The deployment record keeps every generation: `contracts.PolicyBinder` is always the ACTIVE one, `retiredBinders` the rest, oldest first. The script is resumable like `deploy` and refuses a second pending succession.

Two companion scripts know which binder a binding lives in, because the holder kit records it (`binderAddress`, written at bind time):

- `npm run prove-binding -- --subject <id>` — proves the kit's binding against its own binder (active or retired); for a kit that predates the field, `--binder <address>` repairs it after a successful proof.
- `npm run rotate-holder-key` — rotates in the binder the kit's binding lives in, retired or not; that is the only tree that holds it.

## Holder kits

Holder and recovery secrets are also never derived from public data on a real network. `npm run clearance` (with `--bind-policy`) and `npm run rotate-holder-key` require a folder outside the repository:

```bash
#    CRYPTOSURE_HOLDER_KITS_FOLDER=/path/outside/the/repo/holder-kits
```

One `<subjectId>.holder-kit.json` per holder, created automatically on first use (folder mode 700, file mode 600): a random holder secret and a random recovery secret, plus the binding data `saveBindingToHolderKit` records after each `bind_policy` — everything the holder needs later to prove or rotate. `rotate-holder-key` rewrites the kit only after the rotation transaction is confirmed and keeps the old one as `*.superseded.json`. On the local chain demo values are used and no kits exist.

*Caveat, by design of this demo:* the kit keeps the recovery secret in the same file as the holder secret — convenient, but it means a thief with the kit has everything. For a real holder the recovery secret lives apart from the device; see `docs/design/holder-key-recovery.md`.

## What has actually been run

Dates are 26 Nov 2026 (UTC). "Confirmed" means Midnight.js returned only after the indexer reported the transaction in a block with status `SucceedEntirely`.

| What | Preview | Local rehearsal chain | Notes |
| --- | --- | --- | --- |
| Address check (SDK 2.x vs 1.2.0, preprod) | **MATCH** | n/a | offline |
| Proof server 9.0.2 healthy | yes | yes | `/health` ok, `/version` 9.0.2 |
| Wallet sync and balance read | yes | yes | |
| Faucet funding | **yes** (funded Nov 2026) | n/a | needs a person |
| DUST registration step | **NOT RUN** (already had DUST) | **NOT RUN** (genesis wallet already had DUST) | **confirmed on Preprod (9 Dec 2026)**: 2 NIGHT coins registered, DUST appeared in 29 s (`tx 002312e4…`) |
| Deploy `BanListCheck` first | confirmed | confirmed | |
| Deploy all 8 contracts | **confirmed** | confirmed | |
| 19 wiring transactions | **confirmed** | confirmed | |
| Resume after a failure | confirmed (the run died at wallet sync during wiring; the rerun carried on) | confirmed (the indexer died mid-run; the rerun skipped 9 finished steps) | |
| "basic" clearance incl. `grant_clearance` (calls 2 contracts) | **confirmed** | confirmed | cross-contract |
| "standard" clearance, `grant_clearance` (calls 5 contracts) | **confirmed** | confirmed | six contracts in one transaction |
| `bind_policy` + `prove_binding` | **confirmed** | confirmed | cross-contract |
| Maintenance key exercise (remove + reinsert one verifier key) | **confirmed** (1 Dec 2026) | **confirmed** (1 Dec 2026) | wrong key refused by the node (`1010: Custom error: 135`); Preview circuit dead blocks 359889-359892; byte-equal after insert; kill-resume confirmed on local |
| Binder succession (`succeed-binder`) | **confirmed** (1 Dec 2026) | **confirmed** (1 Dec 2026) | second PolicyBinder fit the block limit on both networks; proofs and rotations on the retired binder keep working; re-bind refused cross-contract |
| Preprod (Blockfrost pipe; pluggable via `.env.example`) | **confirmed** (9 Dec 2026) | | full lifecycle confirmed on Preprod ([deployments/preprod.json](deployments/preprod.json)): DUST registration, all 8 contracts with artifact manifest hashes, 19 wiring steps, clearance + bind + prove, holder-key rotation, maintenance-key exercise (`PairReceipt.set_receipt_life` dead blocks 3778566–3778569), binder succession (`ce9bf04a…` active), post-succession proof in retired gen-1, and gen-2 bind through gen-1's `kernel.caller()` mark gate. `nexus+ankr` and `custom` presets tested offline only |
| Headless wallet signing + verification | 15 tests pass | | offline |
| Browser wallet signing adapter | **UNTESTED-IN-BROWSER** | | 5 tests against a fake wallet only |

The local chain was erased afterwards, so its addresses and transaction ids no longer exist anywhere.

**The Preview column mixes two deployments.** Rows confirmed in Nov 2026 ran on the demo-key deployment, which is RETIRED: anyone can act as admin/operator on those contracts, and its record is kept for history in [deployments/archive/](deployments/archive/README.md). On **1 Dec 2026** the whole flow ran again on Preview with the keys outside the repository: all eight contracts deployed and wired (the 10-circuit PolicyBinder fit the block limit), one clearance + `bind_policy` + `prove_binding` ran end to end for bonnie-lachance, and `rotate_binding` plus a post-rotation `prove_binding` confirmed the holder-key rotation on-chain. Later the same day the maintenance key was exercised for real (one verifier key removed and reinserted, signed with the external key) and the first binder was **retired in favour of a successor**: Preview now has two PolicyBinders, of which `ad6a09ffa0db417276f5c1f8aedfa4612a1a3faf9a01cc541f728669b9ba9279` is the ACTIVE one — new bindings go there, while everything bound in the retired one still proves and rotates where it lives. The later change that makes `require_unbound` leave a mark touched only the `require_unbound` and `rotate_binding` verifier keys (total verifier-key size 20,442 bytes and ledger shape unchanged), so the live binders are updated by a maintenance-key verifier-key swap, not a new deployment. The record, including the succession and the exercise, is [deployments/preview.json](deployments/preview.json).

## Versions

Pinned exactly (`npm install --save-exact`), taken from Midnight's compatibility matrix (`docs/relnotes/support-matrix.json` in `midnightntwrk/midnight-docs`), read on 26 Nov 2026. All networks run ledger 9.

| Component | Version |
| --- | --- |
| Compact compiler / language | 0.36.1 / 0.28.0 (what `../build` was compiled with) |
| `@midnight-ntwrk/compact-runtime` | 0.21.0 |
| `@midnight-ntwrk/compact-js` | 3.0.2 |
| `@midnight-ntwrk/midnight-js` and the `midnight-js-*` packages | 5.0.1 |
| `@midnightntwrk/wallet-sdk` | 2.0.1 |
| `@midnightntwrk/ledger-v9` | 1.0.2 |
| `@midnightntwrk/dapp-connector-api` | 4.1.0 |
| Proof server (Docker, digest-pinned) | `midnightntwrk/proof-server:9.0.2@sha256:787ef99db4b4706eb14d94ad389ca45f1c09bcdf740afecb01899bfbda63dc64` |
| Local rehearsal only: node / indexer (Docker) | `midnightntwrk/midnight-node:2.1.101` / `midnightntwrk/indexer-standalone:4.4.101` |
| Test only: `@noble/curves` | 2.4.0 (independent check of the signature format) |

Note the two npm scopes: `@midnight-ntwrk/` (with a hyphen) for Midnight.js and Compact, `@midnightntwrk/` (no hyphen) for the wallet SDK, ledger and connector. Newer `midnight-js` 5.0.2/5.0.3 packages exist under the no-hyphen scope; the matrix still names 5.0.1 under the hyphenated scope, so that is what is installed.

## Things to know before trusting a deployment

- **Artifact manifests and `build/` backup.** Each contract deployed with this tooling records the SHA-256 of its `build/<Contract>/compiler/contract-manifest.json` and of every circuit's `.verifier` key in `deployments/<network>.json`, and verifies key integrity before any transaction is sent. Before a public deployment, keep a second verified copy of `build/` (with a `SHA256SUMS.txt` checksum file) outside the repository so an accidental `--skip-zk` compile or rebuild can never overwrite the exact proving keys matching what is on-chain.
- **Role keys are external files on public networks.** The admin, operator and wallet-hash keys must come from a folder outside this repository (`CRYPTOSURE_ROLE_KEYS_FOLDER`, see [Role keys](#role-keys)); the scripts refuse a public network without it. The demo keys derived from labels (`protocol/encoding.mjs`, `deriveDemoSecretKey`) are allowed only on the local rehearsal chain. The Nov 2026 Preview deployment ran on demo keys and is retired for exactly this reason.
- **The private-state database** (`.local-state/<network>/`, git-ignored) holds contract private state; on public networks the maintenance key is NOT left here (it lives in `CRYPTOSURE_MAINTENANCE_KEY_FILE` and the SDK's copy is removed after deploy — see [Maintenance authority key](#maintenance-authority-key)). On the local chain, where that variable is unset, the SDK-sampled key is still kept in this database.
- **Noise.** The wallet SDK prints `RPC-CORE: ... disconnected ... Normal Closure` lines and occasional `level=WARN` lines while it works. They are not failures.
- **Time.** Contracts check "issued at" against the block's time. The scripts report "now" as the computer's clock minus 30 seconds so a slightly fast clock does not cause a refusal.
- **Witnesses are a copy.** `src/witnesses.mjs` repeats the table in `protocol/local-chain.mjs` because that file does not export it. A test checks the copy covers every witness the compiled contracts declare.

## Wallet signatures (Goal 2)

`src/midnight-wallet-signer.mjs`:

- `createMidnightWalletSigner({ seedHex, networkId })` gives `{ address, sign(messageText) }`. `sign` returns `{ scheme, data, signature, verifyingKey }`, the same shape a browser wallet returns from the DApp Connector's `signData`.
- `verifyMidnightWalletSignature({ address, networkId, messageText, signed })` returns `true` only if the signature is valid **and** the verifying key is the one that owns that address on that network.

What is signed is `midnight_signed_message:<size in bytes>:` followed by the message, as the DApp Connector specification requires of wallets; the signature is BIP-340 Schnorr over the SHA-256 of those bytes (checked in the tests against an independent library).

`src/connector-wallet-signer.mjs` wraps a browser wallet's `signData` in the same `{ address, sign }` shape. It is **UNTESTED-IN-BROWSER**.

Neither is wired into the clearance flow yet: the mock wallet-control provider still checks stand-in keys.

## Files

| File | What it is |
| --- | --- |
| `src/config.mjs` | Network table (preview, local, preprod-UNTESTED), folders, environment variables |
| `src/seed-file.mjs` | Reads the seed from a file outside the repository; never prints it |
| `src/wallet.mjs` | Headless wallet: keys from a seed, sync, balances, DUST registration, clean shutdown |
| `src/witnesses.mjs` | The private-input functions the contracts ask for |
| `src/compiled-contracts.mjs` | Loads `../build/<Name>` for Midnight.js (and why a copy of the JS is made) |
| `src/providers.mjs` | The Midnight.js provider set, including what cross-contract calls need |
| `src/network-chain.mjs` | Network twin of `protocol/local-chain.mjs`: deploy, call, read state |
| `src/network-program.mjs` | The program as data: role holders, the 19 wiring steps |
| `src/role-keys.mjs` | Reads the seven role keys from outside the repo; demo keys only on the local chain; the record-vs-keys check |
| `src/generate-role-keys.mjs` | `npm run generate-role-keys -- --folder <path>`: mints the seven key files |
| `src/maintenance-key.mjs` | Reads the contract maintenance authority key from outside the repo; same refusal rules as role keys |
| `src/generate-maintenance-key.mjs` | `npm run generate-maintenance-key -- --file <path>`: mints the maintenance key file |
| `src/holder-kit.mjs` | Per-holder `<subjectId>.holder-kit.json`: real holder + recovery secrets and the binding data needed to prove/rotate |
| `src/rotate-holder-key.mjs` | `npm run rotate-holder-key -- --subject <id>`: on-chain holder key rotation in the binder the kit's binding lives in, retired or not |
| `src/prove-binding.mjs` | `npm run prove-binding -- --subject <id>`: proves the kit's binding against the binder it lives in |
| `src/exercise-maintenance-key.mjs` | `npm run exercise-maintenance-key`: removes and reinserts one verifier key, signed with the external key |
| `src/upgrade-verifier-keys.mjs` | `npm run upgrade-verifier-keys -- --contract PolicyBinder [--dry-run]`: compares every on-chain verifier key with `build/` and, for each that differs, removes the old key and inserts the new one (signed with the external key); covers every binder generation; records old/new key hashes and the build commit under `verifierKeyUpgrades` |
| `src/maintenance-exercise.mjs` | The pure helpers of the exercise (key loading, chain authority decoding), unit-tested |
| `src/succeed-binder.mjs` | `npm run succeed-binder`: retires the active binder and seats its successor, resumably |
| `src/deployment-record.mjs` | Reads and writes `deployments/<network>.json` |
| `src/session.mjs` | Opens wallet + providers + chain for a script; stops with instructions when a person is needed |
| `src/check-address.mjs` | Step 1 |
| `src/check-status.mjs` | Step 2 |
| `src/deploy-program.mjs` | Steps 4 and 5 |
| `src/run-one-clearance.mjs` | Step 6 |
| `src/midnight-wallet-signer.mjs` | Sign and verify with a real Midnight unshielded key |
| `src/connector-wallet-signer.mjs` | The same for a browser wallet (UNTESTED-IN-BROWSER) |
| `local-network/compose.yml` | The local rehearsal chain |
| `tests/*.test.mjs` | 59 tests, no network |
| `.env.example`, `.gitignore` | Optional settings; what must never be committed |
