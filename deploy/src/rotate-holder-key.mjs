// ============================================================================
// rotate-holder-key.mjs — move one holder's binding to a fresh secret key
// ============================================================================
// WHAT IT DOES (against a program already deployed by deploy-program.mjs)
//   1. loads the holder's kit (<subjectId>.holder-kit.json) for the secrets
//      and the recorded binding
//   2. generates a FRESH holder secret key and a NEXT recovery secret
//   3. calls rotate_binding on the deployed PolicyBinder — the OLD secret
//      key is never needed; the kit's recovery secret is the authorisation
//   4. runs prove_binding with the NEW key against the chain
//   5. only then rewrites the kit: the old file is kept as
//      <subjectId>.holder-kit.<date>.superseded.json
//
// The kit is rewritten only AFTER the rotation transaction is confirmed —
// a failed rotation leaves the kit (and the old binding) untouched.
//
// DEMO CONVENIENCE, STATED PLAINLY
//   The kit keeps the recovery secret in the same file as the holder key.
//   That undoes half of what a recovery secret is for: a stolen kit file
//   holds both. For a REAL holder the recovery secret lives apart from the
//   device — ask for it at rotation time rather than reading it from the
//   kit. It is stored together here because this is still a demo.
//
// RUN
//   npm run rotate-holder-key -- --subject <id>            on Preview
//   npm run rotate-holder-key -- --subject <id> --network local
// ============================================================================

import { randomBytes } from 'node:crypto';
import { readDeploymentRecord } from './deployment-record.mjs';
import { loadDeployedProgram } from './network-program.mjs';
import { readRoleKeysForNetwork } from './role-keys.mjs';
import { holderKitsFolderForNetwork, loadOrCreateHolderKit, supersedeHolderKit } from './holder-kit.mjs';
import { openNetworkSession, runAsScript } from './session.mjs';
import { rotateHolderKey } from '../../protocol/rotate-holder-key.mjs';
import { bytesToHex, hexToBytes, padTo32Bytes } from '../../protocol/encoding.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPOSITORY_ROOT } from './config.mjs';

const readJson = (relativePath) => JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, relativePath), 'utf8'));

function subjectArgument() {
  const position = process.argv.indexOf('--subject');
  const value = position === -1 ? undefined : process.argv[position + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error('Usage: npm run rotate-holder-key -- --subject <id>\nNext step: name a subject that has a holder kit (see CRYPTOSURE_HOLDER_KITS_FOLDER).');
  }
  return value;
}

async function main() {
  const subjectId = subjectArgument();
  const session = await openNetworkSession({ onTransaction: (entry) => console.log(`    tx ${entry.transactionId}  block ${entry.blockHeight}  ${entry.contract}.${entry.circuit}`) });
  try {
    const record = readDeploymentRecord(session.network.name);
    if (record === null) throw new Error(`Nothing is deployed on "${session.network.name}" yet. Next step: npm run deploy`);
    const program = await loadDeployedProgram({ chain: session.chain, record, programConfig: readJson('config/program.json'), roleKeys: readRoleKeysForNetwork(session.network) });

    const holderKitsFolder = holderKitsFolderForNetwork(session.network);
    if (holderKitsFolder === null) {
      throw new Error(
        'There is no holder kit on the local rehearsal chain: demo holders derive their secrets from the subject id.\n' +
        'Next step: rotate against a deployed program on a public network, or drive protocol/rotate-holder-key.mjs locally.'
      );
    }
    const { kit, filePath } = loadOrCreateHolderKit(holderKitsFolder, subjectId);
    if (kit.binding === null) {
      throw new Error(`The holder kit for "${subjectId}" records no binding yet.\nNext step: run "npm run clearance -- --bind-policy --subject ${subjectId}" first.`);
    }
    // A binding lives in exactly ONE binder, and after a succession that is
    // a RETIRED binder — not the active one. The kit says which; kits from
    // before this field existed are refused rather than guessed, because
    // rotating against the wrong binder proves nothing.
    const binderAddress = kit.binding.binderAddress;
    if (binderAddress === undefined) {
      throw new Error(
        `The holder kit for "${subjectId}" does not say which binder its binding lives in (it predates binderAddress).\n` +
        'Next step: run "npm run prove-binding -- --subject ' + subjectId + ' --binder <address>" once, naming the binder; the proof writes it into the kit.'
      );
    }

    console.log(`\nRotating ${subjectId}'s binding to a fresh holder key on ${session.network.name}:`);
    const newSecretKey = randomBytes(32);
    const nextRecoverySecret = randomBytes(32);
    const rotated = await rotateHolderKey(program, undefined, {
      binderAddress,
      priorHolderPk: hexToBytes(kit.binding.holderPk),
      walletHash: hexToBytes(kit.binding.walletHash),
      policyRef: hexToBytes(kit.binding.policyRef),
      coverClass: kit.binding.coverClass,
      priorBindingSalt: hexToBytes(kit.binding.bindingSalt),
      recoverySecret: hexToBytes(kit.recoverySecret),
      newSecretKey: Uint8Array.from(newSecretKey),
      nextRecoverySecret: Uint8Array.from(nextRecoverySecret)
    });
    console.log('    ok  rotate_binding accepted by PolicyBinder');

    // Prove with the NEW key before trusting the rotation (and to show it).
    const proven = await program.chain.call(binderAddress, rotated.privateState, 'prove_binding', padTo32Bytes(kit.binding.coverClass), hexToBytes(kit.binding.policyRef));
    if (proven.result !== true) throw new Error('prove_binding did not confirm the rotated binding.');
    console.log('    ok  prove_binding confirmed under the new key');

    // Only now does the kit change hands. The superseded copy stays on
    // disk beside it, mode 600.
    const rotatedKit = {
      version: 1,
      subjectId,
      createdAt: new Date().toISOString(),
      secretKey: newSecretKey.toString('hex'),
      recoverySecret: nextRecoverySecret.toString('hex'),
      binding: {
        holderPk: bytesToHex(rotated.holderRecord.holderPk),
        recoveryPk: bytesToHex(rotated.holderRecord.recoveryPk),
        walletHash: kit.binding.walletHash,
        bindingSalt: bytesToHex(rotated.holderRecord.bindingSalt),
        policyRef: kit.binding.policyRef,
        coverClass: kit.binding.coverClass,
        bindingCommitment: bytesToHex(rotated.holderRecord.bindingCommitment),
        bindingNullifier: bytesToHex(rotated.holderRecord.bindingNullifier),
        binderAddress,
        savedAt: new Date().toISOString()
      }
    };
    const supersededPath = supersedeHolderKit(holderKitsFolder, subjectId, rotatedKit);
    console.log(`    ok  kit rewritten at ${filePath}; the previous kit is ${supersededPath}`);
    console.log(`\n  RESULT: ROTATED (rotations on ledger: ${rotated.receipt.totalRotationsOnLedger})`);
  } finally {
    await session.close();
  }
}

runAsScript(main);
