// ============================================================================
// bind-policy.mjs — bind an insurance policy to a cleared wallet
// ============================================================================
// THE FLOW
//   1. ACKNOWLEDGE  the holder signs, with the insured wallet, a statement
//                   naming the cover class, the wallet and a fingerprint of
//                   the exact terms.
//   2. BIND         PolicyBinder looks up which clearance profile the cover
//                   class requires, asks the ClearanceRegistry whether this
//                   ticket holds it, and if so records the binding.
//   3. PROVE        the holder proves the binding exists (as they would
//                   when making a claim).
//
// WHAT IS PRIVATE
//   The policy document: its terms and the signed acknowledgment. It never
//   leaves the holder and the insurer. The contract receives only
//   `policyRef`, a fingerprint of the completed document, and seals even
//   that inside a commitment.
//
// WHAT THE CALLER CANNOT FAKE
//   The required profile is read from the ledger by the contract. A holder
//   cleared for an easy profile cannot bind a class that demands a strict
//   one by passing a friendlier number.
//
// IDEAS, NOT BUILT
//   - the underwriter counter-signing the agreement
//   - premium payment as part of binding
//   - ending a policy and releasing the wallet automatically at expiry
// ============================================================================

import { buildAcknowledgmentStatement } from './acknowledgment.mjs';
import { ContractRejectedError } from './local-chain.mjs';
import { bytesToHex, derivePolicyRef, padTo32Bytes, random32Bytes } from './encoding.mjs';

/**
 * @param {{coverClass: string, policyTerms: object, walletSigner: {sign(text): Promise<string>}|null}} request
 *        walletSigner null means the holder declined to sign.
 * @returns {Promise<{bound: boolean, stoppedAt: string|null, steps: object[], receipt?: object,
 *                    holderRecord?: object, insurerRecord?: object}>}
 *        holderRecord  is for the HOLDER ONLY: it carries the device's
 *                      private state (secret key, wallet hash, salt), so
 *                      it must never be sent to anyone else.
 *        insurerRecord is what the INSURER keeps: only public values (the
 *                      commitment and nullifier as they appear on chain,
 *                      the two public keys, the policy reference and cover
 *                      class). No secret key, no salt, no wallet hash.
 */
export async function bindPolicy(program, providers, holder, { coverClass, policyTerms, walletSigner, binderAddress }) {
  if (!(coverClass in program.config.coverClasses) || coverClass.startsWith('_')) throw new TypeError(`There is no cover class "${coverClass}".`);
  const steps = [];
  const stop = (step, detail) => {
    steps.push({ step, passed: false, detail });
    return { bound: false, stoppedAt: step, steps };
  };

  // ---- 1. Acknowledge -------------------------------------------------------
  if (walletSigner === null) return stop('acknowledge-agreement', 'The holder did not sign the acknowledgment');
  const statement = buildAcknowledgmentStatement({ coverClass, policyTerms, wallet: holder.wallet });
  const walletSignature = await walletSigner.sign(statement);
  // Checked against the statement WE built, never text the holder supplied.
  if (!(await providers.walletControl.verifyMessage({ wallet: holder.wallet, messageText: statement, signatureHex: walletSignature }))) {
    return stop('acknowledge-agreement', 'The acknowledgment was not signed by the insured wallet');
  }
  steps.push({ step: 'acknowledge-agreement', passed: true, detail: 'The insured wallet signed "I understand this agreement"' });

  // ---- 2. Bind --------------------------------------------------------------
  const policyDocument = { coverClass, terms: policyTerms, acknowledgment: { statement, walletSignature } };
  const policyRef = derivePolicyRef(policyDocument);
  const bindingState = { ...holder.privateState, bindingSalt: random32Bytes() };
  // Default: the program's ACTIVE binder. A binder address can be given
  // explicitly for unusual flows (never needed in the ordinary path).
  const binder = binderAddress ?? program.addresses.PolicyBinder;

  // The holder's device works out its own binding commitment. The contract
  // computes the same value and stores it, but does not hand it back.
  const pure = program.chain.pureCircuits(binder);
  const bindingCommitment = pure.commit_binding(
    { holderPk: holder.holderPublicKey, walletHash: holder.privateState.walletHash, policyRef, coverClass: padTo32Bytes(coverClass), recoveryPk: holder.recoveryPk },
    bindingState.bindingSalt
  );
  // The wallet's binding nullifier for this holder key: the value the admin
  // must be told to release the binding, and the value successors refuse.
  const bindingNullifier = pure.derive_binding_nullifier(
    holder.privateState.walletHash,
    pure.derive_binding_key(holder.privateState.secretKey)
  );
  try {
    await program.chain.call(binder, bindingState, 'bind_policy', holder.ticket, padTo32Bytes(coverClass), policyRef);
  } catch (error) {
    if (!(error instanceof ContractRejectedError)) throw error;
    return stop('bind-policy', `The contract refused the binding: ${error.message}`);
  }
  steps.push({ step: 'bind-policy', passed: true, detail: `PolicyBinder confirmed the "${program.config.coverClasses[coverClass]}" clearance and recorded the binding` });

  // ---- 3. Prove -------------------------------------------------------------
  const proven = await program.chain.call(binder, bindingState, 'prove_binding', padTo32Bytes(coverClass), policyRef);
  steps.push({ step: 'prove-binding', passed: true, detail: 'The holder proved this wallet is bound to this policy' });

  return {
    bound: true,
    stoppedAt: null,
    steps,
    receipt: {
      coverClass,
      policyRef: bytesToHex(policyRef),
      bindingCommitment: bytesToHex(bindingCommitment),
      bindingProven: proven.result,
      totalBindingsOnLedger: Number(program.chain.publicLedger(binder).bindingCount)
    },
    // Kept by the HOLDER ONLY. Never on-chain, never shared: bindingState
    // is the device's private state (secret key, wallet hash, salt).
    // Everything a later prove_binding or rotate_binding needs is here: the
    // commitment, the nullifier, the salt, the two public keys and the
    // wallet hash.
    holderRecord: {
      policyDocument,
      policyRef,
      bindingState,
      bindingCommitment,
      bindingNullifier,
      holderPk: holder.holderPublicKey,
      recoveryPk: holder.recoveryPk,
      walletHash: holder.privateState.walletHash,
      coverClass
    },
    // Kept by the INSURER. Only values that are public, or that the
    // insurer needs to act on the binding later: the commitment and
    // nullifier (what the admin quotes to release_binding), the holder's
    // two public keys, the policy reference and the cover class. Nothing
    // here lets anyone prove or rotate the binding. The insurer already
    // holds the policy document, so it is not repeated.
    insurerRecord: {
      policyRef,
      bindingCommitment,
      bindingNullifier,
      holderPk: holder.holderPublicKey,
      recoveryPk: holder.recoveryPk,
      coverClass
    }
  };
}
