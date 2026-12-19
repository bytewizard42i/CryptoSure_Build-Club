/**
 * witnesses.ts — STRICTLY BROWSER-SAFE witness builder for ThothBanListCheck.
 *
 * BOUNDARY INVARIANT (Plan Section 1, Rule 6):
 * This module MUST NEVER import `@txpipe/thoth-zk-tls`, `@txpipe/thoth-attestor`,
 * or any `node:*` API. Browser wallets/dApps can safely import this module to
 * build private state and prove `submit_screening_claim` / `prove_not_listed`
 * using a `(claim, signatures)` bundle returned by the Node collector.
 */

import type { JubjubPoint, JubjubSchnorrSignature } from '@midnight-ntwrk/compact-runtime';
import type { A_Claim } from '../artifacts/thoth_ban_list_check/contract/index.js';

/** One named attestor signature referencing a sealed registry slot index. */
export interface SlotSignature {
  registryIndex: bigint;
  signature: JubjubSchnorrSignature;
}

/** Private state held exclusively on the caller's device (never leaves locally). */
export interface ThothBanListPrivateState {
  /** CryptoSure caller secret key (used by Common.compact + Ticket.compact). */
  localSecretKey: Uint8Array;
  /** Keyed 32-byte walletHash sealed inside the caller's Ticket. */
  walletHash: Uint8Array;
  /** 32-byte salt sealing the caller's TicketBody. */
  ticketSalt: Uint8Array;
  /** Thoth holder secret committing to `claim.holder` (may differ from localSecretKey). */
  thothHolderSecret: Uint8Array;
  /** Attested Thoth claim returned by the Node collector for Tx 1 & Tx 2. */
  claim?: A_Claim;
  /** Exactly N=2 attestor signatures in strictly increasing registryIndex order. */
  signatures: SlotSignature[];
}

/** Deploy-time values sealed once inside `ThothBanListCheck`'s constructor. */
export interface ThothBanListDeploySeals {
  registryKeys: [JubjubPoint, JubjubPoint, JubjubPoint];
  appId: Uint8Array;
  freshnessWindow: bigint;
  maxWindow: bigint;
  screeningPolicyHash: Uint8Array;
}

type WitnessContextLike = {
  readonly privateState: ThothBanListPrivateState;
};

/**
 * Create the witness object passed to `new Contract(makeThothBanListWitnesses(seals))`.
 *
 * Notice how clean the separation is:
 * - CryptoSure Ticket/Role witnesses read `localSecretKey`, `walletHash`, `ticketSalt`.
 * - Thoth attestation witnesses read `claim`, `signatures`, `thothHolderSecret`.
 * - Deploy-time witnesses supply the sealed values only during constructor execution.
 */
export function makeThothBanListWitnesses(seals: ThothBanListDeploySeals) {
  return {
    // CryptoSure lib/Common + lib/Ticket witnesses
    local_secret_key: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, Uint8Array] => [
      privateState,
      privateState.localSecretKey,
    ],
    get_wallet_hash: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, Uint8Array] => [
      privateState,
      privateState.walletHash,
    ],
    get_ticket_salt: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, Uint8Array] => [
      privateState,
      privateState.ticketSalt,
    ],

    // Thoth attestation module witnesses
    getAttestationWitness: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, A_Claim] => {
      if (!privateState.claim) {
        throw new Error('getAttestationWitness: no Thoth screening claim loaded in privateState');
      }
      return [privateState, privateState.claim];
    },
    getSignatures: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, SlotSignature[]] => [
      privateState,
      [...privateState.signatures],
    ],
    getHolderSecret: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, Uint8Array] => [
      privateState,
      privateState.thothHolderSecret,
    ],

    // Deploy-time sealed witnesses (used only by constructor)
    seedKeys: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, JubjubPoint[]] => [
      privateState,
      [...seals.registryKeys],
    ],
    seedAppId: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, Uint8Array] => [
      privateState,
      seals.appId,
    ],
    seedFreshnessWindow: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, bigint] => [
      privateState,
      seals.freshnessWindow,
    ],
    seedMaxWindow: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, bigint] => [
      privateState,
      seals.maxWindow,
    ],
    seedPolicies: ({ privateState }: WitnessContextLike): [ThothBanListPrivateState, Uint8Array[]] => [
      privateState,
      [seals.screeningPolicyHash],
    ],
  };
}
