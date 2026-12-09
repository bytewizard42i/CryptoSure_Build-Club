// ============================================================================
// succeed-binder.mjs — retire the active PolicyBinder and seat its successor
// ============================================================================
// WHAT A SUCCESSION IS (see contracts/PolicyBinder.compact, "SUCCESSION")
//   A binder's Merkle tree is finite (65,536 inserts for its whole life,
//   binds plus rotations). When it fills — or must be replaced for any
//   reason — a NEW binder takes over new bindings while the old one keeps
//   proving, rotating and releasing everything already in it. Nothing is
//   copied. The enforced order, mirrored in the steps below:
//
//     1. deploy the successor
//     2. wire IT: set_clearance_registry, define_cover_class per class,
//        set_predecessor (pointing back)
//     3. retire the OLD one, naming the successor — one-way
//     4. the record moves the old binder into retiredBinders and seats the
//        successor as contracts.PolicyBinder, atomically
//
//   Until step 3 lands the successor accepts NOTHING: the predecessor's
//   exported require_unbound refuses while it is unretired, and the check
//   walks the whole chain. That is the double-binding gate, exercised in
//   tests/binder-rotation-and-succession.test.mjs.
//
// RESUMABLE, LIKE deploy-program
//   Every step is recorded in deployments/<network>.json under
//   pendingSuccession.steps as soon as it lands; a rerun skips what is
//   already there. A completed succession leaves no pendingSuccession: the
//   steps move to retiredBinders[].successionSteps so the successor's
//   wiring transactions stay on record. Rerunning then prints "nothing to
//   do" (unless --again is passed, which starts the NEXT generation).
//
// WHAT IT NEEDS
//   The role keys (admin signs every step) and the maintenance key file
//   (the successor is a DEPLOY: on a public network the external authority
//   is required exactly as in deploy-program; the SDK's stored copy is
//   removed after the deploy, as chain.deploy already does).
//
// RUN
//   npm run succeed-binder -- --network local
//   npm run succeed-binder                (on the network .env names)
// ============================================================================

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPOSITORY_ROOT } from './config.mjs';
import { readContractArtifactManifest } from './compiled-contracts.mjs';
import { completeSuccessionInRecord, readDeploymentRecord, saveDeploymentRecord } from './deployment-record.mjs';
import { createRoleKeyFunction } from './network-program.mjs';
import { readRoleKeysForNetwork } from './role-keys.mjs';
import { MAINTENANCE_KEY_FILE_ENV, assertRecordMatchesMaintenanceAuthority, readMaintenanceKeyFile, readMaintenanceKeyForNetwork } from './maintenance-key.mjs';
import { NetworkChain } from './network-chain.mjs';
import { openNetworkSession, runAsScript } from './session.mjs';
import { padTo32Bytes } from '../../protocol/encoding.mjs';

const readJson = (relativePath) => JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, relativePath), 'utf8'));

// Entries of a config section, skipping "_comment" keys.
const namedEntries = (section) => Object.entries(section).filter(([name]) => !name.startsWith('_'));

/** The ledger values the handover must end in, read back off the chain. */
async function readSuccessionLedgers(chain, oldAddress, newAddress) {
  await chain.refreshPublicLedger(oldAddress);
  await chain.refreshPublicLedger(newAddress);
  const oldLedger = chain.publicLedger(oldAddress);
  const newLedger = chain.publicLedger(newAddress);
  return {
    oldRetired: Boolean(oldLedger.retired),
    // ContractAddress decodes to its bytes; hex-encode for comparison.
    oldSuccessor: oldLedger.successor?.is_some === true ? Buffer.from(oldLedger.successor.value.bytes).toString('hex') : null,
    newPredecessorSet: typeof newLedger.predecessor?.member === 'function' ? newLedger.predecessor.member(0n) : undefined,
    newBindingCount: Number(newLedger.bindingCount)
  };
}

async function main() {
  const again = process.argv.includes('--again');
  const session = await openNetworkSession({ onTransaction: (entry) => console.log(`    tx ${entry.transactionId}  block ${entry.blockHeight}  ${entry.contract}.${entry.circuit}`) });
  try {
    const record = readDeploymentRecord(session.network.name);
    if (record === null) throw new Error(`Nothing is deployed on "${session.network.name}" yet. Next step: npm run deploy`);
    const programConfig = readJson('config/program.json');
    const roleKeys = readRoleKeysForNetwork(session.network);
    const roleKeyOf = await createRoleKeyFunction();

    // Up-front refusals, same as a deploy: the keys must be the ones the
    // record was made with, checked before ANY transaction.
    const { assertRecordMatchesRoleKeys } = await import('./role-keys.mjs');
    assertRecordMatchesRoleKeys(record, roleKeys, roleKeyOf);
    const maintenance = readMaintenanceKeyForNetwork(session.network);
    assertRecordMatchesMaintenanceAuthority(record, maintenance);
    if (maintenance.signingKey === undefined && record.maintenanceAuthority?.source === 'external-file') {
      throw new Error(
        `This deployment's authority is external-file but ${MAINTENANCE_KEY_FILE_ENV} is unset, and a succession DEPLOYS a contract.\n` +
        'Next step: set the variable to the key file this deployment was made with.'
      );
    }

    // The pending state decides where the run starts.
    let pending = record.pendingSuccession;
    if (pending !== undefined && pending.predecessorAddress !== undefined && pending.predecessorAddress !== record.contracts.PolicyBinder.address) {
      throw new Error(
        'A succession is pending for a DIFFERENT active binder than the record now seats. Refusing to mix two successions.\n' +
        'Next step: inspect deployments/' + record.network + '.json by hand; pendingSuccession belongs to an older generation.'
      );
    }
    if (pending === undefined && (record.retiredBinders ?? []).length > 0 && !again) {
      // A completed succession leaves nothing pending; rerunning then is a
      // no-op unless the operator explicitly starts the NEXT generation.
      console.log(`Nothing to do: the active binder is generation ${(record.retiredBinders ?? []).length + 1} and no succession is pending. Pass --again to start the next one.`);
      return;
    }

    const adminState = roleKeys.admin;
    const currentActive = record.contracts.PolicyBinder;

    // ---- 1. deploy the successor ------------------------------------------
    if (pending === undefined) {
      const manifest = readContractArtifactManifest('PolicyBinder');
      console.log(`\nDeploying the successor PolicyBinder (the active binder stays live until step 3):`);
      const deployed = await session.chain.deploy('PolicyBinder', maintenance.signingKey, roleKeyOf(roleKeys.admin));
      pending = {
        predecessorAddress: currentActive.address,
        address: deployed.address,
        deployTransactionId: deployed.transactionId,
        blockHeight: deployed.blockHeight,
        deployedAt: new Date().toISOString(),
        manifestSha256: manifest.manifestSha256,
        verifierKeySha256: manifest.verifierKeySha256,
        steps: {}
      };
      record.pendingSuccession = pending;
      saveDeploymentRecord(record);
      console.log(`    successor at ${deployed.address} (tx ${deployed.transactionId}, block ${deployed.blockHeight})`);
    } else {
      console.log(`\nResuming: successor already deployed at ${pending.address} (block ${pending.blockHeight})`);
      await session.chain.attach('PolicyBinder', pending.address);
    }
    await session.chain.attach('PolicyBinder', currentActive.address);

    // ---- 2. wire the successor --------------------------------------------
    const successorWiring = [
      { id: 'successor:set-clearance-registry', circuit: 'set_clearance_registry', args: () => [NetworkChain.contractReference(record.contracts.ClearanceRegistry.address)] },
      ...namedEntries(programConfig.coverClasses).map(([coverClass, requiredProfile]) => ({
        id: `successor:define-cover-class:${coverClass}`,
        circuit: 'define_cover_class',
        args: () => [padTo32Bytes(coverClass), padTo32Bytes(requiredProfile)]
      })),
      { id: 'successor:set-predecessor', circuit: 'set_predecessor', args: () => [NetworkChain.contractReference(currentActive.address)] }
    ];
    for (const step of successorWiring) {
      if (pending.steps[step.id] !== undefined) {
        console.log(`  skip    ${step.id} (already done at block ${pending.steps[step.id].blockHeight})`);
        continue;
      }
      console.log(`  send    ${step.id} ...`);
      const done = await session.chain.call(pending.address, adminState, step.circuit, ...step.args());
      pending.steps[step.id] = { transactionId: done.transactionId, blockHeight: done.blockHeight, completedAt: new Date().toISOString() };
      saveDeploymentRecord(record);
    }

    // ---- 3. retire the old binder, naming the successor -------------------
    if (pending.steps['retire-predecessor'] === undefined) {
      console.log('  send    retire-predecessor (the one-way step) ...');
      const retired = await session.chain.call(currentActive.address, adminState, 'retire', NetworkChain.contractReference(pending.address));
      pending.steps['retire-predecessor'] = { transactionId: retired.transactionId, blockHeight: retired.blockHeight, completedAt: new Date().toISOString() };
      saveDeploymentRecord(record);
    }

    // ---- 4. atomically re-seat the record ----------------------------------
    const successorEntry = {
      address: pending.address,
      deployTransactionId: pending.deployTransactionId,
      blockHeight: pending.blockHeight,
      deployedAt: pending.deployedAt,
      ...(pending.manifestSha256 ? { manifestSha256: pending.manifestSha256 } : {}),
      ...(pending.verifierKeySha256 ? { verifierKeySha256: pending.verifierKeySha256 } : {})
    };
    completeSuccessionInRecord(record, {
      successorEntry,
      retireTransactionId: pending.steps['retire-predecessor'].transactionId,
      retireBlockHeight: pending.steps['retire-predecessor'].blockHeight
    });
    saveDeploymentRecord(record);
    console.log('  record  the successor is now contracts.PolicyBinder; the old binder and the handover transactions are in retiredBinders');

    // ---- 5. read both ledgers back off the chain ---------------------------
    const ledgers = await readSuccessionLedgers(session.chain, currentActive.address, pending.address);
    console.log('\n  Read back from the chain:');
    console.log(`    old binder retired          : ${ledgers.oldRetired}`);
    console.log(`    old binder successor        : ${ledgers.oldSuccessor} ${ledgers.oldSuccessor === pending.address ? '(the new binder)' : '— MISMATCH'}`);
    console.log(`    new binder predecessor set  : ${ledgers.newPredecessorSet}`);
    console.log(`    new binder bindingCount     : ${ledgers.newBindingCount}`);
    if (!ledgers.oldRetired || ledgers.oldSuccessor !== pending.address || ledgers.newPredecessorSet !== true) {
      throw new Error('The chain state after succession does not read back as expected. STOP and inspect before any further step.');
    }
    console.log('\n  SUCCESSION COMPLETE. New bindings go to the successor; everything already bound still proves in the retired binder.');
  } finally {
    await session.close();
  }
}

runAsScript(main);
