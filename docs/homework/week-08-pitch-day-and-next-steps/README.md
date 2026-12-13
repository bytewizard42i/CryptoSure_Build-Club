# Week 8 — Pitch Day & Next Steps

> **Status notice:** Pre-licensing technology build on Midnight Preprod. **No policy has been sold and none is offered.** Nothing in this package is legal, actuarial, or insurance advice.

---

## 🎬 Overview Video

[![CryptoSure Overview Video](https://img.youtube.com/vi/tHVLV4CKVSU/maxresdefault.jpg)](https://youtu.be/tHVLV4CKVSU)

**[Watch on YouTube: CryptoSure — The World's First Retail & Commercial Crypto Insurance](https://youtu.be/tHVLV4CKVSU)**

---

## 📦 Complete Pitch Day Package (All Public Links)

| Asset | Link | What It Shows |
|---|---|---|
| **Final Pitch Deck (PDF — viewable in browser)** | [`CryptoSure_Pitch_Day_Deck.pdf`](./CryptoSure_Pitch_Day_Deck.pdf) | 10-slide widescreen Pitch Day deck (renders directly on GitHub) |
| **Final Pitch Deck (PowerPoint)** | [`CryptoSure_Pitch_Day_Deck.pptx`](./CryptoSure_Pitch_Day_Deck.pptx) | Editable 16:9 widescreen slide deck |
| **Final Pitch Deck (Interactive Web Slides)** | [`CryptoSure_Pitch_Day_Deck.html`](./CryptoSure_Pitch_Day_Deck.html) | Offline full-screen browser presentation (arrow keys + speaker notes) |
| **Spoken 3-Minute Script + Q&A Armor** | [`pitch-script-3min.md`](./pitch-script-3min.md) | Word-timed 2m 55s Pitch Day script + answers to the 5 toughest questions |
| **Overview Video (YouTube)** | [youtu.be/tHVLV4CKVSU](https://youtu.be/tHVLV4CKVSU) | High-level CryptoSure overview video |
| **Public Build Club Repository (Main)** | [github.com/bytewizard42i/CryptoSure_Build-Club](https://github.com/bytewizard42i/CryptoSure_Build-Club) | All 8 Compact `0.36.1` contracts, live Preprod deployment record, 201 tests, Weeks 2–8 homework |
| **Public Companion Repository (Week 1 / ICP)** | [github.com/bytewizard42i/CryptoSure](https://github.com/bytewizard42i/CryptoSure) | Early CryptoSure public repo & Build Club Week 1 ICP discovery notes |
| **Interactive Web Demo** | [cryptosure.pro](https://cryptosure.pro) · [demo.cryptosure.pro](https://demo.cryptosure.pro) | Public front door + interactive DemoLand experience (simulated, pre-licensing) |
| **Live Midnight Preprod Proof Record** | [`deploy/deployments/preprod.json`](../../../deploy/deployments/preprod.json) | 9 confirmed on-chain contracts (blocks `3,778,195`–`3,778,667`), 19/19 wiring steps, full ceremonies |
| **Interactive Financial Model & Simulator** | [`week-06-business-and-financial-model/`](../week-06-business-and-financial-model/) | 5-tab formula-driven Excel workbook (894 formulas) + live slider browser simulator |
| **User Testing & Review Log** | [`week-07-user-testing-and-focus-groups/`](../week-07-user-testing-and-focus-groups/) | 4 real human technical/UX reviews + 5 labeled AI pre-flight walkthroughs + shipped fixes |

---

## What Changed Since Week 3 (Tightened Pitch Summary)

Between our Week 3 pitch (Nov 17) and Pitch Day (Dec 14), we did not polish slides — we rebuilt the architecture around real mentor feedback and proved every critical ceremony live on Midnight Preprod:

| Dimension | Week 3 (Nov 17) | Pitch Day (Dec 14) |
|---|---|---|
| **Contracts** | 1 monolithic local `WalletBinder` | **8 modular Compact `0.36.1` contracts** (Ledger 9): 5 swappable checks, `ClearanceRegistry`, `PairReceipt`, `PolicyBinder` |
| **Network Status** | Local simulation only | **9 contracts LIVE on Midnight Preprod** (blocks `3,778,195`–`3,778,667`; 7 core + retired gen-1 binder + active gen-2 binder; 19/19 wiring steps; 0 failures) |
| **Security & Audits** | Unaudited | **2 independent Build Club mentor reviews closed on-chain** (Issues #1 & #2): external role & maintenance keys, caller secret purging, SHA-256 artifact manifests, digest-pinned proof server (`9.0.2`), **201 / 201 tests passing** |
| **Operational Resilience** | No theft recovery, no upgrade path, no succession | **Self-service holder key rotation** (`rotate_binding`), **live in-place verifier-key upgrade** exercised on-chain, and **live binder succession** with cross-contract `require_unbound` mark gate |
| **Product & Commercial Clarity** | Single insurance story + transfer-blocking pop-up | Dropped transfer interception in favor of **advice-only `PairReceipt`** (sellable as non-insurance B2B compliance software before licensing) + **carrier-backed `PolicyBinder`** with strict **Ledger A vs. Ledger B** separation |
| **Trust & Front-Door Honesty** | Exclusions & privacy limits buried | Upfront launch exclusions, pre-licensing notice, Compact `0.36.1` install commands, and explicit chain-vs-operator privacy disclosure on the front door of `README.md` |

---

## What Happens in the Next 30 Days (Dec 15 – Jan 15)

Rather than claiming we will "do everything," our first month after Build Club focuses on **three sequenced milestones that test our highest-risk assumptions cheaply**:

### Weeks 1–2 — Regulatory Classification & Underwriter Discovery
1. **Submit Pennsylvania Keystone Smart Launch inquiry:** File our free, confidential preliminary review request with the Pennsylvania Insurance Department to establish written role classification (technology vendor vs. licensed producer / MGA) before spending equity on formal filings.
2. **Run 5 structured underwriter / wholesale broker discovery calls:** Put our live Midnight Preprod record (`preprod.json`), honest exclusions table, and sample bordereaux in front of specialty P&C / digital-asset underwriters to capture real underwriting objections in writing.

### Weeks 2–3 — Browser-to-Preprod Spike & Real Silent User Testing
3. **Wire `cryptosure.pro` to Midnight Preprod (Lace DApp Connector spike):** Ship a focused, non-custodial browser page that connects a user's Lace wallet on Preprod, reads live `ClearanceRegistry` / `PairReceipt` state, and exercises clearance/proof directly from the browser (wallet-delegated proving first).
4. **Run 5 real human silent-observation sessions:** Sit silently beside 5 real self-custody / Midnight users clicking the live web flow, record exact stop points with zero coaching, and ship immediate UX fixes into our Week 7 log.

### Weeks 3–4 — Pre-Seed & B2B Validation Design Partners
5. **Open Pre-Seed SAFE conversations (`$500k–$600k` Base, or `$250k` Lean Regulatory + API Bridge):** Armed with live Preprod proofs, written PA feedback, and underwriter reaction, raise the bridge required to engage PA insurance counsel, an outside ACAS/FCAS actuary, licensing/E&O, and an independent contract audit.
6. **Onboard 2–3 B2B Validation Design Partners:** Engage wallet providers, OTC desks, or Midnight dApps interested in privacy-preserving sender/receiver clearance checks (`PairReceipt`) as standalone compliance infrastructure ahead of full insurance launch.

---

## What We Need Help With (3 Specific Community Asks)

1. **Underwriting, Broker & Regulatory Introductions:** If you know a specialty P&C / digital-asset underwriter, wholesale broker, Lloyd's coverholder, or US insurance regulatory attorney willing to give 20 minutes of candid feedback on our live Preprod proof and bounded pilot structure, we would love a warm intro.
2. **5–10 Midnight Preprod Testers (Lace Wallet):** Volunteers willing to spend 5 minutes next week clicking our browser-to-Preprod spike while we stay completely quiet and watch where you pause.
3. **B2B Validation Design Partners:** Midnight dApps, wallets, or OTC desks who want privacy-preserving sanctions/KYC/wallet-control clearance receipts (`PairReceipt`) without building or holding a centralized PII honeypot.

---

*Built by John M.P. Santi · EnterpriseZK Labs LLC (Pennsylvania) · [cryptosure.pro](https://cryptosure.pro) · [YouTube Overview](https://youtu.be/tHVLV4CKVSU) · [Main Public Repo](https://github.com/bytewizard42i/CryptoSure_Build-Club) · [Companion Repo](https://github.com/bytewizard42i/CryptoSure)*
