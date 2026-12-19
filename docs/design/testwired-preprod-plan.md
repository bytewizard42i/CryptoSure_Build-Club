# TestWired on Midnight Preprod — Implementation Plan

> **Status notice:** Pre-licensing technology build on Midnight Preprod. **No policy has been sold and none is offered.** Every persona, wallet, coverage limit, and illustrative price in TestWired is a test fixture showing how the on-chain protocol binds policies without collecting raw identity or holding user keys.

---

## 1. Objective

Deliver a reliable, zero-friction **TestWired** demonstration on **Midnight Preprod** (Option A: live Preprod contract anchors + real pre-wired Preprod clearances & cover-class definitions, with zero hosted-prover fragility during live demos) connecting the `cryptosure.pro` front door and the `cryptosure.app` / `demo.cryptosure.pro` onboarding application to the active gen-2 `PolicyBinder` (`ce9bf04a…`) and `ClearanceRegistry` (`ccb99752…`) deployed on Midnight Preprod.

---

## 2. Protocol & Preprod Updates (Public Repo: `CryptoSure_Build-Club`)

Because `PolicyBinder` stores cover classes as ledger data (`define_cover_class(cover_class, required_profile)`), adding per-tier cover classes requires **zero contract recompilation and zero contract redeployment**. `deploy/src/deploy-program.mjs` automatically skips already-deployed contracts and already-confirmed wiring steps, sending only the new `define_cover_class` calls to the active gen-2 `PolicyBinder` (`ce9bf04ac69c3e5d6441cda2b889f3c4fe8451bbed27d6f5916c72ee9ead733d`).

### 2.1 Cover Classes Added to `config/program.json`

Existing classes (`cover-standard`, `cover-enhanced`) remain intact so existing bindings and tests continue untouched. Nine tier-specific cover classes are added:

| Audience | Cover Class ID | Coverage Limit | Required Clearance Profile | EDU Requirement |
|---|---|---|---|---|
| **Individual Wallet** | `cover-500` | `$500` | `basic` | Optional |
| **Individual Wallet** | `cover-1k` | `$1,000` | `basic` | Optional |
| **Individual Wallet** | `cover-5k` | `$5,000` | `standard` | Level 1 required |
| **Individual Wallet** | `cover-10k` | `$10,000` | `enhanced` | Level 2 required |
| **Business / Exchange** | `cover-biz-10k` | `$10,000` | `standard` | Level 1 required |
| **Business / Exchange** | `cover-biz-20k` | `$20,000` | `standard` | Level 1 required |
| **Business / Exchange** | `cover-biz-50k` | `$50,000` | `standard` | Level 1 required |
| **Business / Exchange** | `cover-biz-100k` | `$100,000` | `enhanced` | Level 2 required |
| **Business / Exchange** | `cover-biz-1m` | `$1,000,000` | `enhanced` | Level 2 required |

### 2.2 Four Test-Town Preprod DIDz Personas (`fixtures/mock-subjects.json`)

Step 1 of Client Onboarding offers four pre-selected Test-Town personas with Midnight Preprod wallet addresses so reviewers and judges can test immediately without installing a browser extension or acquiring test DUST:

| Slot | Persona | Entity Type | Tier Ladder | Preprod Status |
|---|---|---|---|---|
| **1 — Male (Individual)** | `theo-brandt` — **Theo Brandt** | Individual self-custody | `$500 · $1k · $5k · $10k` | Existing subject; gen-2 Preprod binding confirmed at block `3,778,663`, proven at `3,778,667` |
| **2 — Female (Individual)** | `mei-lin-zhao` — **Mei-Lin Zhao** | Individual self-custody | `$500 · $1k · $5k · $10k` | Existing subject (identity 2 / education 2); Preprod clearance & binding to be recorded |
| **3 — Business (Treasury)** | `nightowl-data-systems` — **Nightowl Data Systems** | Business holding crypto assets (`PA-C-0600005`) | `$10k · $20k · $50k · $100k · $1M` | Official TestTown business (identity 2 / education 2); Preprod clearance & binding to be recorded |
| **4 — Exchange (Custody)** | `quarry-street-exchange` — **Quarry Street Exchange** | Exchange custodying user crypto (`PA-C-0600020`) | `$10k · $20k · $50k · $100k · $1M` | Official TestTown exchange (identity 2 / education 2); Preprod clearance & binding to be recorded |

---

## 3. Application & UI Updates (`cryptosure.pro` → `cryptosure.app` / `demo.cryptosure.pro`)

1. **TestWired Warning Banner:**
   - Add `testwired` as a first-class build mode (`VITE_CS_MODE=testwired`, `npm run build:testwired`) while keeping the shared provider boundary and `verify:mode-parity` green.
   - Switch both the application banner and the `cryptosure.pro` landing banner to **`TESTWIRED · MIDNIGHT PREPROD`** with clear pre-licensing disclosure (real Midnight Preprod contracts; no production insurance or live money).
2. **Step 1 — Test-Town Preprod DIDz Selector:**
   - Replace the static placeholder identity box with a selectable 4-persona Test-Town picker (Male, Female, Business, Exchange) displaying each persona's DIDz commitment, Preprod wallet address, clearance profile, and confirmed Preprod anchor.
   - Selecting an Individual vs. Business/Exchange persona automatically switches Step 2 to the matching coverage tier ladder.
3. **Step 2 — Select Coverage (`Wallet` | `Large Transactions` | `Gaming`):**
   - Rename `Everyday` → **`Large Transactions`**.
   - Clicking **`Large Transactions`** or **`Gaming`** displays a **`Coming Soon`** banner directly below the three buttons and pauses continuation until **`Wallet`** is selected.
   - Under **`Wallet`**, each tier button binds directly to its `cover-*` policy variable and provides an **unobtrusive hover/focus tooltip bubble** explaining the tier cap (for example: *"Covers your wallet for up to $500 total dollar value. If you want coverage for any value above this amount, you should choose a higher tier."*).
4. **Policy Confirmation + `Learn More` + `Accept` Workflow:**
   - Clicking **Continue** from `Wallet → Coverage Tier` attaches the selected policy variable (`?persona=<id>&policy=<coverClass>`) and opens a dedicated **Policy Confirmation** view displaying:
     - Chosen persona, Preprod wallet, on-chain `PolicyBinder` cover-class ID, and required clearance profile.
     - Extended policy explanation (planned covered scope, explicit launch exclusions, deductible, EDU requirement, and live Preprod contract anchor).
     - An optional **`Learn More`** button opening a comprehensive **All-Tiers Coverage Guide** modal comparing every Individual (`$500–$10k`) and Business/Exchange (`$10k–$1M`) policy side by side.
     - An **`Accept & Start Policy`** action that attaches the selected policy to the application session and starts the user's policy workspace.
5. **Deep-Link Ready for `cryptosure.app`:**
   - `/enter` preserves `?persona=...&policy=...` query parameters so `cryptosure.pro` can link straight into `demo.cryptosure.pro` today and cut over to `cryptosure.app` with a single `NEXT_PUBLIC_CRYPTOSURE_APP_URL` environment update once DNS/Vercel domain binding is complete.

---

## 4. Verification Sequence

1. **Public repo unit & deploy tests:** Update `config/program.json`, `fixtures/mock-subjects.json`, and step-list assertions; verify all protocol tests (`134+`) and deploy tooling tests (`67+`) pass.
2. **Live Midnight Preprod wiring (Docker + `cryptosure-proof-server` on port `6300`):**
   - Run `npm run deploy -- --network preprod` to submit only the 9 new `define_cover_class` transactions on active gen-2 `PolicyBinder` (`ce9bf04a…`) and record them in `deploy/deployments/preprod.json`.
   - Run Preprod clearances & policy bindings for `mei-lin-zhao`, `nightowl-data-systems`, and `quarry-street-exchange` (`theo-brandt` is already bound and proven in gen-2), recording confirmed tx hashes and block heights.
3. **Frontend verification:** Run `npm run verify:mode-parity` in `frontend-TestWired` (`test` + `build:demo` + `build:testwired` + `build:real`) and `npm test && npm run build` in `frontend-landing`.

---

## 5. Confirmed Midnight Preprod Execution Record (Dec 14, 2026)

All 9 new cover classes and all 4 TestTown DIDz persona bindings are confirmed on active Gen-2 `PolicyBinder` (`ce9bf04ac69c3e5d6441cda2b889f3c4fe8451bbed27d6f5916c72ee9ead733d`), with zero redeploy and zero disruption to existing bindings:

### Cover Classes Defined on Gen-2 `PolicyBinder`
| Cover Class | Limit | Required Profile | Block | Tx Hash Prefix |
|---|---|---|---|---|
| `cover-500` | $500 | `basic` | 3,837,502 | `0028310dc2fb…` |
| `cover-1k` | $1,000 | `basic` | 3,837,506 | `00846f4a146e…` |
| `cover-5k` | $5,000 | `standard` | 3,837,510 | `00b27494d2ef…` |
| `cover-10k` | $10,000 | `enhanced` | 3,837,514 | `00003aa5a3e1…` |
| `cover-biz-10k` | $10,000 | `standard` | 3,837,518 | `000873f4f6a9…` |
| `cover-biz-20k` | $20,000 | `standard` | 3,837,522 | `002e434227f7…` |
| `cover-biz-50k` | $50,000 | `standard` | 3,837,526 | `00eab3834712…` |
| `cover-biz-100k` | $100,000 | `enhanced` | 3,837,529 | `00c77067eb65…` |
| `cover-biz-1m` | $1,000,000 | `enhanced` | 3,837,533 | `003b449e664b…` |

### Confirmed Gen-2 Bindings Across All 4 TestTown DIDz Personas
| Persona | Role | Cover Class Bound | Bind Block | Proof Block | Ledger Count |
|---|---|---|---|---|---|
| `theo-brandt` | Individual (Male) | `cover-standard` | 3,778,663 | 3,778,667 | #1 |
| `mei-lin-zhao` | Individual (Female) | `cover-5k` | 3,837,593 | 3,837,597 | #2 |
| `nightowl-data-systems` | Business (`PA-C-0600005`) | `cover-biz-50k` | 3,837,652 | 3,837,657 | #3 |
| `quarry-street-exchange` | Exchange (`PA-C-0600020`)* | `cover-biz-1m` | 3,837,713 | 3,837,717 | #4 |

*\*Note: `quarry-street-exchange` uses its primary TestTown Preprod treasury signer wallet for this demo anchor; full 2-of-3 multi-signature custody remains a future contract milestone. Pre-licensing TestWired build — no insurance is offered or sold.*
