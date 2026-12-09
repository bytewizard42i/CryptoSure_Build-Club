// ============================================================================
// upgrade-verifier-keys.mjs — bring a deployed contract's circuits up to build/
// ============================================================================
// WHAT IT DOES
//   Compares every verifier key the CHAIN holds for a contract with the one
//   in build/<Contract>/keys/. For each circuit whose key differs it REMOVES
//   the old key and INSERTS the new one, both signed with the external
//   maintenance key. Circuits whose keys already match are left alone.
//
//   This is how a contract is fixed in place when a circuit changes but the
//   ledger shape does not (first use: the second mentor review's
//   require_unbound mark and the single-use recovery key in rotate_binding,
//   which changed two of PolicyBinder's ten keys and nothing else).
//
// WHY REMOVE FIRST
//   A proof made against the OLD key stays valid for as long as the old key
//   is on-chain (CertiK, Ledger 9 masterclass). Replacing a key therefore
//   means removing it, not adding beside it.
//
// THE RISK, NAMED
//   Between the remove and the insert the circuit cannot be called by
//   anyone, and — for PolicyBinder.require_unbound — neither can any
//   successor's bind_policy, because it calls here. The window is one or
//   two blocks per circuit. Do it when no holder is mid-flow.
//
// WHAT IT RECORDS
//   Under `verifierKeyUpgrades` in the deployment record: the contract,
//   address, each circuit changed, the sha256 of the old and new key bytes,
//   the transactions, and the git commit build/ was made from — so a reader
//   can tie what is on-chain to a source revision.
//
// RUN
//   npm run upgrade-verifier-keys -- --contract PolicyBinder                  (all binders in the record)
//   npm run upgrade-verifier-keys -- --contract PolicyBinder --address <hex>  (one address)
//   npm run upgrade-verifier-keys -- --contract PolicyBinder --dry-run        (compare only, send nothing)
// ============================================================================
import { signatureVerifyingKey } from '@midnight-ntwrk/compact-runtime';
import { submitInsertVerifierKeyTx, submitRemoveVerifierKeyTx } from '@midnight-ntwrk/midnight-js-contracts';
import { createVerifierKey } from '@midnight-ntwrk/midnight-js-types';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { BUILD_FOLDER, REPOSITORY_ROOT, resolveSecretPathSetting } from './config.mjs';
import { allBinderAddresses, readDeploymentRecord, saveDeploymentRecord } from './deployment-record.mjs';
import { MAINTENANCE_KEY_FILE_ENV, assertRecordMatchesMaintenanceAuthority, readMaintenanceKeyFile } from './maintenance-key.mjs';
import { loadCompiledContract } from './compiled-contracts.mjs';
import { openNetworkSession, runAsScript } from './session.mjs';
import { authorityVerifyingKeysHex, planUpgrade, readChainContractState, sha256Hex, verifierKeyOnChain } from './maintenance-exercise.mjs';

function commandLineValue(flag, fallback) {
  const position = process.argv.indexOf(flag);
  const value = position === -1 ? undefined : process.argv[position + 1];
  return value !== undefined && !value.startsWith('--') ? value : fallback;
}

function transactionDetails(result) {
  const pub = result.public ?? result;
  return { transactionId: pub.txId ?? pub.transactionId, blockHeight: pub.blockHeight };
}

/** The exported circuits of a contract, from the key files build/ holds. */
function circuitIdsInBuild(contractName) {
  return readdirSync(path.join(BUILD_FOLDER, contractName, 'keys'))
    .filter((fileName) => fileName.endsWith('.verifier'))
    .map((fileName) => fileName.slice(0, -'.verifier'.length))
    .sort();
}

function gitCommitOfBuild() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPOSITORY_ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

async function upgradeOneAddress({ session, record, contractName, address, loaded, signingKey, dryRun }) {
  const providers = session.providerFactory.forContract(loaded);
  const publicDataProvider = session.providerFactory.shared.publicDataProvider;
  const fileVerifyingKeyHex = signatureVerifyingKey(signingKey).value;

  const chainState = await readChainContractState(publicDataProvider, address);
  const chainKeysHex = authorityVerifyingKeysHex(chainState);
  if (!chainKeysHex.includes(fileVerifyingKeyHex)) {
    throw new Error(
      `The chain records a DIFFERENT maintenance authority for ${contractName} at ${address} than the key file.\n` +
      'Next step: do not upgrade; find out which key deployed this contract before touching it.'
    );
  }

  const circuitIds = circuitIdsInBuild(contractName);
  const plan = planUpgrade(chainState, contractName, circuitIds);
  console.log(`\n  ${contractName} at ${address.slice(0, 16)}…: ${circuitIds.length} circuits, ${plan.length} differ from build/`);
  for (const step of plan) {
    console.log(`    ${step.circuitId}: on-chain ${step.oldHash?.slice(0, 12) ?? 'ABSENT'} -> build ${step.newHash.slice(0, 12)}`);
  }
  if (plan.length === 0 || dryRun) return null;

  const upgrade = { contract: contractName, address, buildCommit: gitCommitOfBuild(), at: new Date().toISOString(), circuits: [] };
  // The real key goes into the store only for the span of the transactions;
  // the finally removes it again whatever happens, so the file stays the
  // only copy.
  await providers.privateStateProvider.setSigningKey(address, signingKey);
  try {
    for (const step of plan) {
      const change = { circuitId: step.circuitId, oldKeySha256: step.oldHash, newKeySha256: step.newHash };
      if (step.presentOnChain) {
        console.log(`\n  Removing the old ${step.circuitId} key`);
        const removed = transactionDetails(await submitRemoveVerifierKeyTx(providers, loaded.compiledContract, address, step.circuitId));
        Object.assign(change, { removeTransactionId: removed.transactionId, removeBlockHeight: removed.blockHeight });
        const afterRemove = verifierKeyOnChain(await readChainContractState(publicDataProvider, address), step.circuitId);
        if (afterRemove.present) throw new Error(`The old ${step.circuitId} key is still on-chain after removeVerifierKey confirmed. Not continuing.`);
        console.log(`    ok  removed (tx ${removed.transactionId}, block ${removed.blockHeight})`);
      }
      console.log(`  Inserting the new ${step.circuitId} key`);
      const inserted = transactionDetails(await submitInsertVerifierKeyTx(providers, loaded.compiledContract, address, step.circuitId, createVerifierKey(step.buildBytes)));
      Object.assign(change, { insertTransactionId: inserted.transactionId, insertBlockHeight: inserted.blockHeight });
      const afterInsert = verifierKeyOnChain(await readChainContractState(publicDataProvider, address), step.circuitId);
      if (!afterInsert.present || sha256Hex(afterInsert.bytes) !== step.newHash) {
        throw new Error(`The new ${step.circuitId} key is not what the chain holds after insertVerifierKey confirmed. STOP and inspect before any further maintenance.`);
      }
      console.log(`    ok  on-chain and byte-equal to build/ (tx ${inserted.transactionId}, block ${inserted.blockHeight})`);
      upgrade.circuits.push(change);
      // Save after every circuit so a crash mid-way leaves an honest record.
      record.verifierKeyUpgrades = [...(record.verifierKeyUpgrades ?? []).filter((u) => u !== upgrade), upgrade];
      saveDeploymentRecord(record);
    }
  } finally {
    await providers.privateStateProvider.removeSigningKey(address);
    const stillStored = await providers.privateStateProvider.getSigningKey(address);
    console.log(`  stored signing key after cleanup: ${stillStored == null ? 'null (the file is the only copy)' : 'STILL PRESENT — CHECK .local-state'}`);
  }
  return upgrade;
}

async function main() {
  const contractName = commandLineValue('--contract', 'PolicyBinder');
  const onlyAddress = commandLineValue('--address', undefined);
  const dryRun = process.argv.includes('--dry-run');
  console.log(`${dryRun ? 'Comparing' : 'Upgrading'} ${contractName} verifier keys against build/`);

  const session = await openNetworkSession({ onTransaction: (entry) => console.log(`    tx ${entry.transactionId}  block ${entry.blockHeight}  ${entry.contract}.${entry.circuit}`) });
  try {
    const record = readDeploymentRecord(session.network.name);
    if (record === null) throw new Error(`Nothing is deployed on "${session.network.name}" yet. Next step: npm run deploy`);
    if (record.maintenanceAuthority?.source !== 'external-file') {
      throw new Error(`The "${session.network.name}" deployment's maintenance authority is "${record.maintenanceAuthority?.source ?? 'unrecorded'}", not external-file. Next step: only external-key deployments can be upgraded by this script.`);
    }
    const { value: keyFile, envName } = resolveSecretPathSetting(MAINTENANCE_KEY_FILE_ENV, session.network);
    if (!keyFile) throw new Error(`${envName} is not set.\nNext step: point it at the key file this deployment was made with.`);
    const signingKey = readMaintenanceKeyFile(keyFile);
    assertRecordMatchesMaintenanceAuthority(record, { signingKey, source: 'external-file' });

    // Every address the contract lives at: all binder generations for
    // PolicyBinder (a retired binder still answers require_unbound and
    // rotate_binding, so it must be upgraded too), otherwise the one entry.
    const addresses = onlyAddress !== undefined
      ? [onlyAddress]
      : contractName === 'PolicyBinder' ? allBinderAddresses(record) : [record.contracts[contractName]?.address].filter(Boolean);
    if (addresses.length === 0) throw new Error(`The record has no ${contractName}. Known: ${Object.keys(record.contracts).join(', ')}.`);

    const loaded = await loadCompiledContract(contractName);
    const done = [];
    for (const address of addresses) {
      const upgrade = await upgradeOneAddress({ session, record, contractName, address, loaded, signingKey, dryRun });
      if (upgrade !== null) done.push(upgrade);
    }
    console.log(dryRun ? '\nDry run: nothing was sent.' : `\n${done.length} address(es) upgraded; recorded under verifierKeyUpgrades in the deployment record.`);
  } finally {
    await session.close();
  }
}

runAsScript(main);
