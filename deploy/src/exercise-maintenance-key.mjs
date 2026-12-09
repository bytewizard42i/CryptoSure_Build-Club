// ============================================================================
// exercise-maintenance-key.mjs — prove the external key really is the authority
// ============================================================================
// WHAT IT PROVES (against a program already deployed with an external
// maintenance key — see maintenance-key.mjs)
//   That the key in CRYPTOSURE_MAINTENANCE_KEY_FILE is the contract
//   maintenance authority the CHAIN records, by using it for real: one
//   circuit's verifier key is REMOVED (the circuit becomes unprovable),
//   then the SAME key bytes are INSERTED back (the circuit works again).
//   Both transactions are signed with the external key, not with anything
//   left in the private-state database — the stored copy is removed again
//   before the script exits, whatever happens.
//
// THE RISK, NAMED
//   Between the remove and the insert the circuit cannot be called by
//   ANYONE. That window is why the default target is PairReceipt's
//   set_receipt_life: an admin-only circuit nothing depends on minute to
//   minute. Do not point this at a circuit holders use without meaning to.
//
// WHAT IT NEEDS
//   - the maintenance key file (CRYPTOSURE_MAINTENANCE_KEY_FILE): the
//     authority signature. Refuses an SDK-sampled deployment, which has no
//     file to exercise.
//   - the role keys (CRYPTOSURE_ROLE_KEYS_FOLDER): the admin calls the
//     circuit before and after to prove it dead and alive.
//
// RESUMABLE
//   If a previous run died between remove and insert, the verifier key is
//   already absent on-chain: the script skips the remove and goes straight
//   to the insert. The end state is always "key back in place, circuit
//   working, nothing stored".
//
// RUN
//   npm run exercise-maintenance-key                             PairReceipt.set_receipt_life
//   npm run exercise-maintenance-key -- --contract X --circuit Y --network local
// ============================================================================

import { ContractState, sampleSigningKey, signatureVerifyingKey } from '@midnight-ntwrk/compact-runtime';
import { submitInsertVerifierKeyTx, submitRemoveVerifierKeyTx } from '@midnight-ntwrk/midnight-js-contracts';
import { createVerifierKey } from '@midnight-ntwrk/midnight-js-types';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BUILD_FOLDER, REPOSITORY_ROOT, resolveSecretPathSetting } from './config.mjs';
import { readDeploymentRecord, saveDeploymentRecord } from './deployment-record.mjs';
import { loadDeployedProgram } from './network-program.mjs';
import { readRoleKeysForNetwork } from './role-keys.mjs';
import { MAINTENANCE_KEY_FILE_ENV, assertRecordMatchesMaintenanceAuthority, readMaintenanceKeyFile } from './maintenance-key.mjs';
import { loadCompiledContract } from './compiled-contracts.mjs';
import { openNetworkSession, runAsScript } from './session.mjs';
import { authorityVerifyingKeysHex, loadVerifierKeyBytes, readChainContractState, verifierKeyOnChain } from './maintenance-exercise.mjs';

const readJson = (relativePath) => JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, relativePath), 'utf8'));

function commandLineValue(flag, fallback) {
  const position = process.argv.indexOf(flag);
  const value = position === -1 ? undefined : process.argv[position + 1];
  return value !== undefined && !value.startsWith('--') ? value : fallback;
}

/** txId/blockHeight out of a maintenance transaction result, whatever the exact casing. */
function transactionDetails(result) {
  const pub = result.public ?? result;
  return { transactionId: pub.txId ?? pub.transactionId, blockHeight: pub.blockHeight };
}

async function main() {
  const contractName = commandLineValue('--contract', 'PairReceipt');
  const circuitId = commandLineValue('--circuit', 'set_receipt_life');
  console.log(`Exercising the maintenance authority on ${contractName}.${circuitId}`);

  const session = await openNetworkSession({ onTransaction: (entry) => console.log(`    tx ${entry.transactionId}  block ${entry.blockHeight}  ${entry.contract}.${entry.circuit}`) });
  try {
    const record = readDeploymentRecord(session.network.name);
    if (record === null) throw new Error(`Nothing is deployed on "${session.network.name}" yet. Next step: npm run deploy`);
    const entry = record.contracts[contractName];
    if (entry === undefined) throw new Error(`The record has no ${contractName}. Known: ${Object.keys(record.contracts).join(', ')}.`);

    // The exercise is only meaningful for a deployment made with an
    // EXTERNAL key: an SDK-sampled authority has no file to prove anything about.
    if (record.maintenanceAuthority?.source !== 'external-file') {
      throw new Error(
        `The "${session.network.name}" deployment's maintenance authority is "${record.maintenanceAuthority?.source ?? 'unrecorded'}", not external-file.\n` +
        'Next step: exercise the key against a deployment made with CRYPTOSURE_MAINTENANCE_KEY_FILE set.'
      );
    }
    const { value: keyFile, envName } = resolveSecretPathSetting(MAINTENANCE_KEY_FILE_ENV, session.network);
    if (!keyFile) {
      throw new Error(`${envName} is not set.\nNext step: point it at the key file this deployment was made with.`);
    }
    const signingKey = readMaintenanceKeyFile(keyFile);
    const fileVerifyingKeyHex = signatureVerifyingKey(signingKey).value;
    assertRecordMatchesMaintenanceAuthority(record, { signingKey, source: 'external-file' });

    const roleKeys = readRoleKeysForNetwork(session.network);
    const program = await loadDeployedProgram({ chain: session.chain, record, programConfig: readJson('config/program.json'), roleKeys });
    const loaded = await loadCompiledContract(contractName);
    const providers = session.providerFactory.forContract(loaded);
    const publicDataProvider = session.providerFactory.shared.publicDataProvider;

    // ---- 1. three public values must agree --------------------------------
    const chainState = await readChainContractState(publicDataProvider, entry.address);
    const chainKeysHex = authorityVerifyingKeysHex(chainState);
    console.log('  verifying key in the file        :', fileVerifyingKeyHex);
    console.log('  verifying key in the record      :', record.maintenanceAuthority.verifyingKey);
    console.log('  authority the CHAIN holds        :', chainKeysHex.join(', '));
    if (!chainKeysHex.includes(fileVerifyingKeyHex)) {
      throw new Error(
        'The chain records a DIFFERENT maintenance authority for this contract than the key file.\n' +
        'Next step: do not exercise; find out which key deployed this contract before touching it.'
      );
    }

    // ---- 2. NEGATIVE: a random key must be refused -------------------------
    console.log('\n  Negative control: a random wrong key attempts removeVerifierKey');
    const wrongKey = sampleSigningKey();
    await providers.privateStateProvider.setSigningKey(entry.address, wrongKey);
    try {
      await submitRemoveVerifierKeyTx(providers, loaded.compiledContract, entry.address, circuitId);
      // Reaching here means the chain accepted a maintenance transaction
      // signed by a key that is NOT the authority. That must never happen.
      console.log('  !! the wrong key was NOT refused — restoring before anything else');
      await providers.privateStateProvider.setSigningKey(entry.address, signingKey);
      throw new Error('A random key was accepted as the maintenance authority. STOP: the deployment is not safe; investigate before any further maintenance.');
    } catch (error) {
      if (error.message.startsWith('A random key was accepted')) throw error;
      console.log(`    ok  refused, as it must be (${error.constructor.name}: ${String(error.message).split('\n')[0].slice(0, 110)})`);
    } finally {
      await providers.privateStateProvider.removeSigningKey(entry.address);
    }

    // ---- 3-5. remove, prove dead, insert, prove alive ----------------------
    // From here the REAL key is in the store; the finally puts nothing back
    // but removes whatever is there, so the file stays the only copy even if
    // the script dies mid-flow.
    await providers.privateStateProvider.setSigningKey(entry.address, signingKey);
    const exercise = { contract: contractName, circuit: circuitId, at: new Date().toISOString() };
    try {
      const before = verifierKeyOnChain(await readChainContractState(publicDataProvider, entry.address), circuitId);
      const buildKeyBytes = loadVerifierKeyBytes(contractName, circuitId);

      if (before.present) {
        console.log('\n  Removing the verifier key (signed with the external file key)');
        const removed = await submitRemoveVerifierKeyTx(providers, loaded.compiledContract, entry.address, circuitId);
        Object.assign(exercise, { removeTransactionId: transactionDetails(removed).transactionId, removeBlockHeight: transactionDetails(removed).blockHeight });
        const afterRemove = verifierKeyOnChain(await readChainContractState(publicDataProvider, entry.address), circuitId);
        if (afterRemove.present) throw new Error('The verifier key is still present on-chain after removeVerifierKey confirmed. Not continuing.');
        console.log(`    ok  gone from the chain state (tx ${exercise.removeTransactionId}, block ${exercise.removeBlockHeight})`);
      } else {
        console.log('\n  The verifier key is already absent on-chain — a previous run must have died mid-flow. Skipping to the insert.');
      }

      if (before.present) {
        // The circuit should now be uncallable. Pass the CURRENT value so a
        // success would change nothing — we only care whether it is refused.
        const currentLedger = await session.chain.publicLedger(entry.address);
        const currentValue = BigInt(currentLedger.receiptLifeSeconds ?? currentLedger.receiptLife ?? 0n);
        try {
          await session.chain.call(entry.address, roleKeys.admin, circuitId, currentValue);
          console.log('    !! the circuit still ANSWERED with its verifier key removed — unexpected; investigate');
          exercise.callWhileRemoved = 'unexpectedly succeeded';
        } catch (error) {
          exercise.callWhileRemoved = `${error.constructor.name}: ${String(error.message).split('\n')[0].slice(0, 140)}`;
          console.log(`    ok  calling it now fails (${exercise.callWhileRemoved})`);
        }
      }

      console.log('\n  Inserting the same verifier key back (signed with the external file key)');
      const inserted = await submitInsertVerifierKeyTx(providers, loaded.compiledContract, entry.address, circuitId, createVerifierKey(buildKeyBytes));
      Object.assign(exercise, { insertTransactionId: transactionDetails(inserted).transactionId, insertBlockHeight: transactionDetails(inserted).blockHeight });
      const afterInsert = verifierKeyOnChain(await readChainContractState(publicDataProvider, entry.address), circuitId);
      if (!afterInsert.present) throw new Error('The verifier key did not come back on-chain after insertVerifierKey confirmed.');
      const sameBytes = Buffer.from(afterInsert.bytes).equals(Buffer.from(buildKeyBytes));
      console.log(`    ok  back on-chain (tx ${exercise.insertTransactionId}, block ${exercise.insertBlockHeight}), byte-equal to build/: ${sameBytes}`);
      if (!sameBytes) throw new Error('The verifier key on-chain differs from build/ — the deployed artifacts may have drifted. STOP.');
      exercise.bytesEqualToBuild = true;

      // And the circuit works again: same harmless call, expecting success.
      const currentLedger = await session.chain.publicLedger(entry.address);
      const currentValue = BigInt(currentLedger.receiptLifeSeconds ?? currentLedger.receiptLife ?? 0n);
      const restored = await session.chain.call(entry.address, roleKeys.admin, circuitId, currentValue);
      exercise.callAfterTransactionId = restored.transactionId;
      exercise.callAfterBlockHeight = restored.blockHeight;
      console.log(`    ok  the circuit answers again (tx ${restored.transactionId}, block ${restored.blockHeight})`);

      if (exercise.removeBlockHeight !== undefined) {
        console.log(`\n  WINDOW: ${contractName}.${circuitId} was unusable between block ${exercise.removeBlockHeight} and block ${exercise.insertBlockHeight}.`);
      }
      record.maintenanceExercises = [...(record.maintenanceExercises ?? []), exercise];
      saveDeploymentRecord(record);
      console.log('  Recorded under maintenanceExercises in the deployment record.');
    } finally {
      await providers.privateStateProvider.removeSigningKey(entry.address);
      const stillStored = await providers.privateStateProvider.getSigningKey(entry.address);
      console.log(`  stored signing key after cleanup: ${stillStored == null ? 'null (the file is the only copy)' : 'STILL PRESENT — CHECK .local-state'}`);
    }
  } finally {
    await session.close();
  }
}

runAsScript(main);
