// ============================================================================
// rotate-holder-key.mjs — move a binding to a new holder key, on a new device
// ============================================================================
// THE FLOW
//   A holder's secret key lives on one device. Lose the device and the
//   binding is stranded; have it stolen and whoever holds it can prove the
//   binding. The recovery secret — kept apart from the device — is what a
//   new device presents instead of the old key. rotate_binding:
//     1. rebuilds the OLD commitment from the recovery kit's copy of the
//        device data (prior holder key, prior binding salt) plus the
//        recovery secret, and checks it really is a leaf on the tree;
//     2. releases the old binding, so the old key can never prove again;
//     3. seals a NEW binding under the new holder key, carrying the NEXT
//        recovery public key — each recovery secret opens exactly one
//        binding, so a kit is single-use and a new one must be made.
//
// WHAT THE CALLER SUPPLIES
//   Everything the contract asks its witnesses for, spelled out:
//     priorHolderPk      the old holder public key (from the kit)
//     walletHash|wallet  the bound wallet's hash, or the wallet to derive it
//     policyRef          fingerprint of the private agreement
//     coverClass         the cover class the binding named
//     priorBindingSalt   the salt the old commitment was sealed with
//     recoverySecret     the recovery secret matching the sealed recoveryPk
//     newSecretKey       a FRESH holder secret key, generated on the new device
//     nextRecoverySecret a NEW recovery secret for the binding being made
//
// THE OLD SECRET KEY IS NEVER NEEDED. That is the point: the device it was
// on may be gone.
//
// WHAT THE CHAIN SEES
//   Old commitment, new commitment, new nullifier, cover class — a rotation
//   is publicly linkable to the bind it follows. Named honestly in the
//   contract's header.
// ============================================================================

import { ContractRejectedError } from './local-chain.mjs';
import { bytesToHex, deriveWalletHash, padTo32Bytes, random32Bytes } from './encoding.mjs';

/**
 * Rotate a binding to a new holder key against a deployed PolicyBinder.
 *
 * @param program   a deployed program (local stand-in or network chain)
 * @param providers accepted for symmetry with bindPolicy(); unused, because
 *                  rotation consults no outside provider
 * @param input     the recovery kit's contents — see the header
 * @returns the NEW holder record: what the new device keeps, plus what the
 *          new recovery kit must carry to rotate again
 * @throws ContractRejectedError if the contract refuses (wrong recovery
 *         secret, released or unknown binding, reused nullifier)
 */
export async function rotateHolderKey(program, providers, input) {
  const {
    priorHolderPk,
    walletHash,
    wallet,
    policyRef,
    coverClass,
    priorBindingSalt,
    recoverySecret,
    newSecretKey,
    nextRecoverySecret
  } = input ?? {};
  if (!(priorHolderPk instanceof Uint8Array)) throw new TypeError('rotateHolderKey needs priorHolderPk, the old holder public key from the recovery kit.');
  if (!(priorBindingSalt instanceof Uint8Array)) throw new TypeError('rotateHolderKey needs priorBindingSalt from the recovery kit.');
  if (!(recoverySecret instanceof Uint8Array)) throw new TypeError('rotateHolderKey needs the recovery secret.');
  if (!(newSecretKey instanceof Uint8Array)) throw new TypeError('rotateHolderKey needs a fresh newSecretKey.');
  if (!(nextRecoverySecret instanceof Uint8Array)) throw new TypeError('rotateHolderKey needs a new nextRecoverySecret.');
  const boundWalletHash = walletHash ?? (wallet !== undefined ? deriveWalletHash(program.walletHashKey, wallet) : undefined);
  if (!(boundWalletHash instanceof Uint8Array)) throw new TypeError('rotateHolderKey needs walletHash, or wallet to derive it from.');

  // Default: the program's ACTIVE binder. A binding that lives in a
  // RETIRED binder is rotated by passing that binder's address explicitly —
  // the deploy scripts do exactly that from the holder kit's binderAddress.
  const binder = input.binderAddress ?? program.addresses.PolicyBinder;
  const pure = program.chain.pureCircuits(binder);
  const coverClassBytes = padTo32Bytes(coverClass);
  const nextRecoveryPk = pure.derive_recovery_key(nextRecoverySecret);

  // The private state the contract's witnesses read during the rotation.
  // `secretKey` is the NEW key: local_secret_key() answers with it, so the
  // new binding and nullifier are derived for the new device. The rest is
  // the kit's copy of the old device's data plus the two recovery values.
  const bindingSalt = random32Bytes();
  const rotationState = {
    secretKey: newSecretKey,
    walletHash: boundWalletHash,
    priorHolderPk,
    priorBindingSalt,
    recoverySecret,
    nextRecoveryPk,
    bindingSalt
  };

  // The device computes the new commitment itself; the contract does not
  // hand it back (a returned value would be public anyway).
  const newHolderPk = pure.derive_holder_key(newSecretKey);
  const bindingCommitment = pure.commit_binding(
    { holderPk: newHolderPk, walletHash: boundWalletHash, policyRef, coverClass: coverClassBytes, recoveryPk: nextRecoveryPk },
    bindingSalt
  );
  const bindingNullifier = pure.derive_binding_nullifier(boundWalletHash, pure.derive_binding_key(newSecretKey));

  const rotated = await program.chain.call(binder, rotationState, 'rotate_binding', coverClassBytes, policyRef);
  return {
    rotated: true,
    callTrace: rotated.callTrace,
    // The NEW device's routine private state (what prove_binding reads):
    // the new key, the wallet hash, the new binding's salt and recovery key.
    privateState: { secretKey: newSecretKey, walletHash: boundWalletHash, bindingSalt, recoveryPk: nextRecoveryPk },
    // Everything a later prove_binding or the NEXT rotation needs.
    holderRecord: {
      holderPk: newHolderPk,
      recoverySecret: nextRecoverySecret,
      recoveryPk: nextRecoveryPk,
      walletHash: boundWalletHash,
      policyRef,
      coverClass,
      bindingSalt,
      bindingCommitment,
      bindingNullifier
    },
    receipt: {
      bindingCommitment: bytesToHex(bindingCommitment),
      bindingNullifier: bytesToHex(bindingNullifier),
      totalRotationsOnLedger: Number(program.chain.publicLedger(binder).rotationCount)
    }
  };
}
