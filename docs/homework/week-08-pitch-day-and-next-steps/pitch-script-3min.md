# CryptoSure — Final Pitch Day Script (3 Minutes)

*Spoken version tightened from everything we built, tested, and learned between Week 3 (Nov 17) and Pitch Day (Dec 14). At a calm conversational pace (~145–155 wpm), this runs **2 minutes 55 seconds** — leaving clean room for Q&A.*

---

## Spoken Script (~455 words)

**[SLIDE 1 — COVER · 0:00–0:15]**
Crypto is a two-and-a-half-trillion-dollar asset class, and roughly one to three percent of it is insured. Not because people do not want cover — but because every incumbent makes you choose between two losing doors.

**[SLIDE 2 — THE PROBLEM · 0:15–0:40]**
Door one: hand an insurer your full identity and full wallet map, turning them into a honeypot. Door two: let the insurer co-sign inside your wallet, giving up self-custody. Small businesses and individuals holding crypto in their own wallets have nowhere to go.

**[SLIDE 3 — THE THIRD WAY · 0:40–1:10]**
CryptoSure is the third way, built on Midnight. We verify the wallet with zero-knowledge proofs — without collecting raw identity and without ever holding a key.

Five swappable check contracts — sanctions, wallet control, jurisdiction, trusted-issuer KYC, and security hygiene — feed a `ClearanceRegistry` that issues an anonymous, expiring ticket. That single clearance powers two products: **`PairReceipt`**, an advisory sender-and-receiver check that never touches or blocks funds, and **`PolicyBinder`**, which binds a cleared wallet to defined coverage.

**[SLIDE 4 — HONEST BOUNDARIES · 1:10–1:30]**
Testing taught us to lead with honesty. We are pre-licensing — zero policies have been sold. When we launch with a licensed carrier, coverage is narrow by design: verified unauthorized compromise under defined wallet controls. Voluntary transfers, phishing signatures, and market drops are explicitly excluded upfront, and we publish our exact chain-versus-operator privacy boundary right on the front door.

**[SLIDE 5 & 6 — WHAT CHANGED SINCE WEEK 3 · 1:30–2:00]**
In Week 3, we had one local contract. Today, **nine contracts are live and verified on Midnight Preprod** across blocks 3,778,195 to 3,778,667 — all nineteen wiring steps, zero failures, and **201 of 201 tests passing**. We closed two independent mentor security reviews on-chain: self-service key rotation after device theft, a live in-place verifier-key upgrade under an external maintenance key, and full binder succession through a cross-contract mark gate. You can watch our overview video, inspect every Preprod transaction in our public repo, or click through `demo.cryptosure.pro`.

**[SLIDE 7 & 8 — BUSINESS MODEL & HONEST RUNWAY · 2:00–2:25]**
We separate our operating P&L strictly from insurance risk. Licensed carriers hold statutory reserves and pay claims. CryptoSure earns a 20% producer commission on `PolicyBinder`, plus pure B2B software fees on `PairReceipt` that can legally launch before carrier paper signs. Today we are founder-bootstrapped at $0 company cash and ~$350 a month out of pocket. A $600k pre-seed funds the $250k regulatory, actuarial, and audit gate and reaches monthly break-even around Month 20 on under $1 million of carrier premium.

**[SLIDE 9 & 10 — NEXT 30 DAYS & THREE ASKS · 2:25–2:55]**
In the thirty days after Build Club: first, file Pennsylvania's free Keystone Smart Launch regulatory inquiry and run five specialty underwriter discovery calls with our live Preprod proof; second, ship our Lace-to-Preprod browser spike and sit quietly through five real user tests; third, open pre-seed and B2B design-partner conversations.

Three asks for the community: **warm intros** to specialty underwriters, wholesale brokers, or insurance counsel; **five to ten Lace Preprod testers** next week; and **wallet or OTC design partners** who want privacy-preserving `PairReceipt` checks. Thank you.

---

## Rapid Q&A Armor (Top 5 Pitch Day Questions)

1. **"Are you selling insurance today?"**
   No. Zero policies sold, none offered. We are building the underwriting-grade validation and binding protocol first; licensed carriers will underwrite, hold statutory reserves, and issue policies once counsel, actuarial review, and Pennsylvania licensing clear.

2. **"Why Midnight instead of Ethereum or another chain?"**
   A regulated insurer must prove every insured wallet passed sanctions, jurisdiction, and KYC — without creating a public ledger of who holds insured wallets or a centralized PII honeypot. Midnight's selective disclosure lets the carrier prove compliance while CryptoSure never collects raw identity.

3. **"What if a user's phone or key is stolen?"**
   We already proved self-service recovery live on Midnight Preprod: holders receive a single-use recovery kit that rotates their `PolicyBinder` binding (`rotate_binding`) to a fresh key without revealing the old key, and we proved live multi-generation binder succession (`PolicyBinder` gen-1 → gen-2).

4. **"What if carrier onboarding takes 18 months instead of 9?"**
   Two defenses: (1) our B2B Validation API (`ClearanceRegistry` + `PairReceipt`) is non-insurance compliance software that can generate revenue months before carrier paper signs, and (2) our interactive Week 6 financial simulator models a +4-month carrier slip + 72% loss stress case openly so we know our exact cash gate before spending equity.

5. **"Where is the weakest link in your privacy model?"**
   We put it right on the front door of our README: while the Midnight ledger sees zero names or wallet addresses, screening and wallet-control operators do see the wallet address during verification, and an off-chain directory maps addresses to tickets for pair checks. We disclose that upfront instead of hand-waving "100% anonymous."
