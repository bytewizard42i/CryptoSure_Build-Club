# Week 7 — User Testing & Focus Groups

**Honesty note upfront:** This submission separates **real human testing & hands-on reviews already completed** (Part 1) from an **independent 5-persona AI usability stress-test** run on our actual codebase and web demo (Part 2 — explicitly labeled as automated pre-flight testing, *not* biological humans), documents **the concrete changes we shipped today** based on where evaluators stopped (Part 3), and includes **our ready-to-run 5-person silent observation script** for real end users once the browser UI connects to Midnight Preprod (Part 4).

---

## Part 1 — Real human reviews & hands-on testing (completed)

Before putting a live insurance product in front of everyday consumers, we put CryptoSure's architecture, live deployments, and web demo in front of **four real human reviewers** and watched where each one stopped. Every stop drove a shipped code change:

| # | Real Reviewer / Setting | What We Put in Front of Them | Where They Stopped / What Confused or Broke | Concrete Change We Shipped |
|---|---|---|---|---|
| **1** | **Midnight Technical Lead** (Build Club weekly tech stand-up, Nov 25 — [`docs/design/technical-review-2026-11-25.md`](../../design/technical-review-2026-11-25.md)) | Early transfer-insurance pop-up concept + single-contract WalletBinder | Stopped immediately on wallet interception: *"no built-in hook exists to intercept a transfer,"* *"controls sounded custodial,"* and *"too much at once before one transaction runs on pre-prod."* | Dropped the wallet-intercept button completely; rebuilt headless and non-custodial into **8 modular contracts** (`5 checks → ClearanceRegistry → PairReceipt / PolicyBinder`) and deployed live to Midnight Preprod. |
| **2** | **Build Club Mentor #1 (Norm)** (GitHub Issue #1, Nov 30) | Live Preview deployment + public repo & deploy scripts | Stopped on four operational blockers: demo keys committed in repo, zero recovery path for a lost/stolen phone, maintenance authority sharing the deployer seed, and finite Merkle tree capacity with no succession path. | Moved all role keys and a separate maintenance authority key outside the repo, built self-service `rotate_binding` holder key recovery, built live `PolicyBinder` succession (`succeed-binder`), and retired the demo-key deployment. |
| **3** | **Build Club Mentor #2 (Kanasjnr)** (GitHub Issue #2, Dec 2) | Recompiled all 8 contracts, verified all 9 on-chain addresses, ran an adversarial test harness | Stopped on three real security/UX failures: caller secrets lingering in local private state DB, a cross-generation double-binding rotation loophole on retired binders, and inverted documentation advising admins to release old nullifiers after rotation. | Purged caller slots in `finally` blocks, added the cross-contract `require_unbound` nullifier mark gate down the predecessor chain, ran our first live in-place verifier-key upgrade on Preview (blocks 418,820–418,841), corrected all docs, and deployed + ceremonially verified everything on Midnight Preprod (blocks 3,778,195–3,778,667). |
| **4** | **Live Demo Website UX Review** (`cryptosure.pro` & `demo.cryptosure.pro`, Nov 2) | Public landing page + DemoLand policy tier cards showing illustrative monthly dollar quotes | Stopped on the dollar numbers: *"Wait — are you selling real insurance right now? Why is this $X/mo?"* Premature price anchoring triggered licensing confusion before users read what was covered or excluded. | Stripped dollar quotes from `cryptosure.pro` and `demo.cryptosure.pro` (replaced with `$TBD / pending actuarial & carrier filing`) and added explicit DemoLand simulation banners. |

---

## Part 2 — Independent 5-persona usability stress-test *(AI pre-flight — NOT real humans)*

Because our browser wallet integration to Midnight Preprod is not live yet (and we will not fabricate fake human interviews), we ran **five independent, uncoached AI evaluator agents** directly against our real public repo (`README.md`, `protocol/run-demo.mjs`, `docs/design/protocol.md`, `deploy/deployments/preprod.json`) and live web demo (`cryptosure.pro` / DemoLand) to expose every obvious place a real user will stop *before* we run live human sessions.

### Persona 1 — First-Time Self-Custody Retail Holder (`$8k` in hardware/browser wallet, non-developer)
- **Where they stopped:**
  1. Hero headline *"Private inputs. Verifiable outcomes."* (`cryptosure.pro`) — tells a nervous holder nothing about crypto theft protection.
  2. *"Liquidity providers — Invest in us, the Sure thing"* sitting beside the customer door — reads as scam-shaped to a cautious retail buyer.
  3. **Excluded-scenario shock:** Phishing / malicious token approvals — the #1 way everyday holders lose funds — are excluded at launch, but that exclusion was buried inside an interactive explorer and a collapsed FAQ instead of shown before tier selection.
  4. **Simulated-vs-real whiplash:** Inside DemoLand, *"get insured in 5 steps"* and a *"Buy Policy"* button create an `"active"` mock policy with zero payment, risking making fast clickers think they actually bought insurance.

### Persona 2 — Small Business CFO / Treasury Buyer (`$150k` company crypto, non-engineer)
- **Where they stopped:**
  1. *"A licensed carrier or Lloyd's-backed insurer should bear the regulated insurance risk"* — the word *"should"* signaled no carrier is signed yet, but only after scrolling into a collapsed FAQ.
  2. Unclear whether an employee phishing-approval incident is covered or excluded, and no downloadable specimen coverage outline.
  3. Pricing & tier info lived only in the Week 6 financial model homework folder, with a gap between the `$50k` and `$250k` tiers for a `$150k` treasury.

### Persona 3 — Skeptical Specialty Insurance Underwriter (P&C carrier background)
- **Where they stopped:**
  1. Praised `deploy/deployments/preprod.json` (tx IDs, block heights, SHA-256 artifact manifests, digest-pinned proof server) as the strongest audit artifact in the repo — **but** noted the repo is written for a protocol engineer, not a risk carrier.
  2. No specimen insuring clause, exclusion table, or proof-of-loss specification on the front door.
  3. Honest protocol limits (two-step off-chain revocation, timing correlation, off-chain per-wallet uniqueness across keys) live deep inside `docs/design/protocol.md` without an underwriter-facing risk register explaining who bears each residual risk.

### Persona 4 — First-Time Midnight Developer Evaluating `CryptoSure_Build-Club`
- **Where they stopped:**
  1. **`README.md` Quickstart dead-end:** Said *"Needs Node.js 22 or later and the Compact toolchain 0.36.1"* with **no install command, no version check, and no support-matrix link**. Running `npm run demo` on a fresh clone threw two errors before telling them where to install `compact`.
  2. **Preprod verification buried in prose:** All 9 live Preprod contracts were packed into a single dense table paragraph with no scannable contract-address table.
  3. **Unexplained demo output:** `protocol/run-demo.mjs` printed `✗ identity` and `reused → …` without stating what level each profile required (`basic / standard / enhanced`) or clarifying what `reused` meant.

### Persona 5 — Privacy-First Midnight Community Holder (paranoid about data honeypots)
- **Where they stopped:**
  1. **Front-door privacy over-claim vs. `protocol.md` honesty:** `docs/design/protocol.md` honestly discloses that ban-list and wallet-control operators see the wallet address, the service keeps an off-chain `address → ticket` directory, and issuance-to-proof timing can be correlated — **but none of that trust boundary appeared in `README.md` or DemoLand onboarding**, creating an immediate trust gap for privacy-native users.
  2. **`run-demo.mjs` printed names next to addresses** (`mei-lin-zhao`, `bonnie-lachance`) without clarifying up front that those names are local off-chain test labels only, never written on-chain.
  3. DemoLand's claims textarea lacked a privacy warning telling users not to paste raw addresses or transaction hashes into free-text fields.

---

## Part 3 — What broke / confused people most (convergence) & the concrete changes we shipped today

Across both the **real human reviews** and the **5-persona pre-flight**, three friction points showed up over and over:
1. **Exclusions and pre-licensing status were buried** instead of stated cleanly on the front door.
2. **Our genuine privacy trust boundary** (already documented honestly in `docs/design/protocol.md`) was invisible in `README.md` and `protocol/run-demo.mjs`.
3. **A newcomer cloning the repo hit an immediate toolchain dead-end** (no Compact `0.36.1` install instructions) and couldn't scan our live Preprod contract addresses or profile thresholds in `npm run demo`.

### Concrete changes shipped in this repo today (verified with `npm run demo` + all 201 tests)

1. **`README.md` — Added "At a glance: status, coverage boundaries, and who sees what" above the fold:**
   - States plainly that CryptoSure is pre-licensing and not yet for sale.
   - Lists planned starting scope vs. **explicit launch exclusions** (voluntary transfers, malicious approvals/phishing signatures, market drops, unapproved DeFi protocol failures) right on the front door.
   - Surfaces `protocol.md`'s honest **"who sees what"** table (chain vs. screening operators vs. off-chain directory vs. timing correlation) upfront instead of hiding it in design docs.
2. **`README.md` — Fixed fresh-clone developer onboarding & Preprod scannability:**
   - Added exact **Compact `0.36.1` install + version-check commands** and the Midnight Support Matrix link under `### Run it`.
   - Extracted the live **Midnight Preprod contract verification table** (`ClearanceRegistry`, `PairReceipt`, active gen-2 `PolicyBinder`, retired gen-1 `PolicyBinder`, and check contracts with exact addresses and block heights).
3. **`protocol/run-demo.mjs` — Clarified profile thresholds, off-chain test labels, and renewal output:**
   - Added a 2-line header in Part 1 showing exact profile thresholds (`basic / standard / enhanced`) and stating explicitly that displayed names/addresses are **local off-chain labels only — never written to the ledger**.
   - Clarified Part 4 renewal output (`refreshed (expired)` vs. `reused (still unexpired)`).

*(Queued next in the private web demo repo: adding the same side-by-side Covered/Not-Covered block and "Who sees what" disclosure to DemoLand onboarding Step 1–2, renaming `"Buy Policy"` → `"Simulate Policy Binding (Demo Only)"`, and removing the `"Invest in us"` link from the customer chooser.)*

---

## Part 4 — Next: 5-person real-human silent observation protocol (queued for Preprod UI)

As soon as our browser wallet spike connects `cryptosure.pro` to our live Midnight Preprod contracts, we will sit quietly beside **5 real people** (2 Midnight Discord ambassadors, 2 self-custody holders outside crypto-dev circles, 1 small-business finance owner) using this exact 10-minute protocol — **zero hints, zero defending the product while they click:**

1. **Task 1 (2 min):** Open the front page. Without us speaking, tell us in one sentence what this product does and whether you can buy it today. *(Watch: do they understand exclusions and pre-licensing status without opening an FAQ?)*
2. **Task 2 (4 min):** Walk through clearing a wallet and binding a mock policy. *(Watch: exact screen/label where the cursor freezes, back-buttons, or hesitates.)*
3. **Task 3 (2 min):** Tell us who can see your wallet address and what gets written on-chain. *(Watch: did the trust boundary actually land?)*
4. **Task 4 (2 min):** Ask *"What happens if you accidentally click a phishing link and approve a drainer?"* *(Watch: do they know immediately it's excluded, or are they blindsided?)*
5. **Log only observed stops** (timestamp, screen, hesitation/error, verbatim confusion) → ship one more concrete change based on the #1 real human stop, and append the real-human log here.
