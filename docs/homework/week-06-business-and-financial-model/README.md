# Week 6 — Business & Financial Model

**Files in this folder:**
- [`CryptoSure_Financial_Model.xlsx`](./CryptoSure_Financial_Model.xlsx) — 5-tab live Excel workbook (zero hardcoded outputs; blue cells are editable inputs).
- [`financial-model-interactive.html`](./financial-model-interactive.html) — offline browser simulator with live sliders to break each assumption in real time.

> *Not an offer of insurance, rate filing, or actuarial opinion. CryptoSure (EnterpriseZK Labs LLC, Pennsylvania) is a pre-licensing technology company running live zero-knowledge contracts on Midnight Preprod. All premium rates below are illustrative placeholders pending an outside P&C actuarial memo and carrier approval.*

---

## The one-sentence financial truth

CryptoSure is a **zero-knowledge verification and program layer — not an insurance balance sheet.** A licensed carrier issues the policy, holds statutory reserves, and pays valid claims; CryptoSure earns producer commissions on written premium plus non-insurance B2B validation software fees.

---

## 1. Where we stand today ("how long what you have lasts")

- **Dedicated company cash on hand today:** **$0.**
- **Founder salary draw today:** **$0/mo.**
- **Actual cash cost to run right now (Phase 0):** **~$350/mo** out of pocket (`$45` domains & static hosting, `$75` Midnight Preprod RPC/indexer buffer, `$200` dev/AI/security tools, `$30` PA LLC housekeeping & filings).
- **What that runway really means:** The live Midnight Preprod protocol and website can run indefinitely on founder out-of-pocket spend while we finish carrier and investor conversations. **However, we have 0 months of regulated launch runway** — we cannot legally bind Policy #1 until pre-seed capital pays for counsel, an actuary, licensing, and an independent audit.

---

## 2. What it costs to run (three honest phases)

| Phase | Timing | Cash Cost | What the money actually buys |
|---|---|---:|---|
| **Phase 0: Today** | Now (pre-raise) | **$350 / mo** | Live Preprod contracts, domains, static site, dev tools. Founder draw = `$0`. Zero policies sold. |
| **Phase 1: Regulatory & Audit Bridge** | Months 1–9 post-raise | **$250,000** one-time milestones + **$15,500 / mo** fixed OpEx | Insurance regulatory counsel (`$100k`), outside ACAS/FCAS P&C actuary (`$45k`), independent smart-contract/app audit (`$60k`), PA producer/entity/surplus-lines licensing & `$1M` E&O cover (`$25k`), KYC/sanctions vendor onboarding (`$20k`), lean core build team. |
| **Phase 2: Controlled Pilot → Year 2** | Months 10–24 post-raise | **$21,500 → $25,500 / mo** fixed OpEx + variable screening COGS | Lean ops/bordereaux admin, hosted proving & Midnight RPC pipe, ongoing compliance & E&O renewals, plus `$12` per new policy onboarding check and `$0.25` per `PairReceipt` check. |

---

## 3. What we charge & how money arrives

Our two revenue streams map one-to-one to the exact contracts already deployed live on Midnight Preprod (`deploy/deployments/preprod.json`):

1. **Stream 1 — Policy Commissions (`PolicyBinder`, launches Month 10 post-raise):**
   - **Retail Pilot & Validation (`$2,500` avg limit, ~3.2% illustrative annual rate):** `$80/yr` GWP → **`$16/yr` CryptoSure commission (20%)**. *This tier exists to prove controls and gather loss data — never to fund the company.* (At `$25.5k/mo` OpEx, retail-only break-even would require **76,500** policies.)
   - **Small Business Self-Custody (`$50,000` limit, ~2.5% illustrative rate):** `$1,250/yr` GWP → **`$250/yr` commission**. 3-year gross LTV at 80% retention = `$598` vs `$180` community/partner CAC (**3.3x LTV:CAC**).
   - **Treasury / Partner Institutional Block (`$250,000` limit, ~2.2% illustrative rate):** `$5,500/yr` GWP → **`$1,100/yr` commission**.
2. **Stream 2 — B2B Validation & Pair-Receipt API (`ClearanceRegistry` + `PairReceipt`, launches Month 6 post-raise):**
   - Pure privacy-preserving compliance/advisory software — **not insurance**, so it can legally generate revenue *before* carrier paper is live.
   - **`$750/mo`** per integrated B2B partner (wallet providers, OTC desks, treasury tools) + **`$1.00`** per sender/receiver `PairReceipt` (`$0.25` variable screening cost → **75% gross margin**, `$1,350/mo` gross profit per mature partner).

### Ledger A vs. Ledger B (never mix these two)

| | Ledger A: CryptoSure Operating P&L (Our Company) | Ledger B: Licensed Carrier Book (Not Our Balance Sheet) |
|---|---|---|
| **Who owns it** | EnterpriseZK Labs LLC | Licensed carrier / coverholder partner |
| **Month 24 Run-Rate (Base)** | **$524,680 ARR** (`$43,723/mo` — 36% commissions, 64% B2B Validation API) | **$949,400 annualized GWP** (805 active policies; strictly bounded exposure) |
| **Where claims come from** | **$0** — CryptoSure holds zero underwriting risk | Carrier statutory reserves (**50%** modeled loss + **20%** comm + **15%** carrier load = **85.0% Combined Ratio**) |
| **Break-even & Cash (Base `$600k`)** | Monthly operating break-even in **Month 20**; cash trough **+$116,356** (M19); ends M24 at **+$156,269** | Pilot Months 10–12 capped at **<$700k** aggregate exposure until credibility gates pass |

---

## 4. Scenarios compared (honest range)

| Scenario | Capital | Policy Launch | Carrier Combined Ratio | 24-Mo Revenue | Ending Cash (M24) | Runway Read |
|---|---:|---|---:|---:|---:|---|
| **Phase 0: Today** | `$0` | Blocked (no license) | — | `$0` | `$0` | Prototype runs indefinitely (`~$350/mo` out-of-pocket); cannot bind policies |
| **Lean Bridge (API-First)** | `$250,000` | M14+ (after Seed) | `80.0%` | `$140,855` | `-$21,316` | **~18.5 months** — proves PA classification + B2B API before Seed |
| **Base Case (Pre-Seed)** | `$600,000` | Month 10 | `85.0%` | `$345,517` | `+$156,269` | **Self-sustaining** — monthly break-even in **Month 20** (`+$116k` trough) |
| **Downside Stress** | `$600,000` | Month 14 (+4 mo slip) | **`102.0%`** | `$203,349` | `-$30,899` | Carrier paper turns unprofitable; company needs bridge around **M21–22** |

---

## 5. The three assumptions this model rests on

These are the three places we are least certain — and the cheapest tests we will run next to prove or disprove them.

### Assumption 1 (Existential): A licensed carrier will accept ZK-certified underwriting without collecting raw holder identity or co-signing wallets
- **Why we're least sure:** Incumbents get comfortable either by collecting full customer dossiers (Evertas) or co-signing every transaction (AnchorWatch). **Zero carriers have signed with us yet.**
- **What breaks if wrong:** `PolicyBinder` commission revenue drops to `$0` (~36% of Month 24 ARR and our entire insurance thesis). CryptoSure would have to pivot into pure B2B validation software (`PairReceipt`) or accept carrier-escrowed identity access.
- **Cheapest test:** Pennsylvania Keystone Smart Launch preliminary review + 5 structured specialty-underwriter discovery calls using our live Midnight Preprod deployment and sample bordereaux (`$0`–`$15k`).

### Assumption 2 (Economic Core): Real-world loss ratio stays ≤ 55% at ~2.2%–3.2% annual rates, and CryptoSure holds a ~20% commission
- **Why we're least sure:** Self-custody wallet loss data is thin, correlated wallet/supply-chain exploits exist, and our pricing rates are educated placeholders until an outside ACAS/FCAS actuary signs off.
- **What breaks if wrong:** If loss ratio spikes to **72%**, the carrier's Combined Ratio crosses **102%** (losing money on every policy written). The carrier pauses capacity or cuts our commission from 20% to 12%–15%, pushing SMB-only break-even up by hundreds of policies.
- **Cheapest test:** Outside P&C actuarial memorandum + controlled invite-only pilot capped at tiny fixed limits (`$500`–`$1,000`) and a hard aggregate exposure ceiling before unlocking business tiers.

### Assumption 3 (Timing & Cash Gate): We reach PA licensing, audit, and first live policy inside 9–12 months on ~$500k–$600k pre-seed
- **Why we're least sure:** Dedicated cash today is **$0**, and insurance regulatory reviews, surplus-lines vs. admitted determinations, and carrier onboarding routinely slip 6–12 months past founder estimates.
- **What breaks if wrong:** Every 4-month slip burns an extra **`$62k`–`$86k`** pre-revenue, wiping out a lean `$250k` bridge and forcing B2B `PairReceipt` software revenue to carry the business while waiting on carrier paper.
- **Cheapest test:** Submit Pennsylvania's free **Keystone Smart Launch** inquiry first to get written role classification before spending six figures on filings or engineering.
