// ============================================================================
// prove-binding.mjs — prove one holder's binding against the RIGHT binder
// ============================================================================
// WHAT IT DOES
//   Runs prove_binding for one holder kit against the binder the kit's
//   binding lives in (binding.binderAddress) and prints the result, saying
//   whether that binder is the ACTIVE one or a retired predecessor.
//
// WHY IT EXISTS
//   A binding never moves: when the active binder is retired in favour of a
//   successor (succeed-binder.mjs) every binding already in it STAYS there,
//   and proving means asking that retired contract, not the successor. The
//   kit records which binder that is; kits written before the field existed
//   can be repaired here with --binder <address>, and the address is then
//   written into the kit — but only after the proof SUCCEEDS, so a wrong
//   guess cannot poison the kit.
//
// RUN
//   npm run prove-binding -- --subject <id>                        (kit has binderAddress)
//   npm run prove-binding -- --subject <id> --binder <address>     (repair an old kit)
//   npm run prove-binding -- --subject <id> --network local
// ============================================================================

import { readDeploymentRecord, isBinderAddress } from './deployment-record.mjs';
import { loadDeployedProgram } from './network-program.mjs';
import { readRoleKeysForNetwork } from './role-keys.mjs';
import { holderKitsFolderForNetwork, loadOrCreateHolderKit, saveBindingToHolderKit } from './holder-kit.mjs';
import { openNetworkSession, runAsScript } from './session.mjs';
import { hexToBytes, padTo32Bytes } from '../../protocol/encoding.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPOSITORY_ROOT } from './config.mjs';

const readJson = (relativePath) => JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, relativePath), 'utf8'));

function commandLineValue(flag) {
  const position = process.argv.indexOf(flag);
  const value = position === -1 ? undefined : process.argv[position + 1];
  return value !== undefined && value.startsWith('--') ? undefined : value;
}

async function main() {
  const subjectId = commandLineValue('--subject');
  if (subjectId === undefined) {
    throw new Error('Usage: npm run prove-binding -- --subject <id> [--binder <address>]\nNext step: name a subject that has a holder kit with a binding.');
  }
  const explicitBinder = commandLineValue('--binder');
  const session = await openNetworkSession({ onTransaction: (entry) => console.log(`    tx ${entry.transactionId}  block ${entry.blockHeight}  ${entry.contract}.${entry.circuit}`) });
  try {
    const record = readDeploymentRecord(session.network.name);
    if (record === null) throw new Error(`Nothing is deployed on "${session.network.name}" yet. Next step: npm run deploy`);
    const program = await loadDeployedProgram({ chain: session.chain, record, programConfig: readJson('config/program.json'), roleKeys: readRoleKeysForNetwork(session.network) });

    const holderKitsFolder = holderKitsFolderForNetwork(session.network);
    if (holderKitsFolder === null) {
      throw new Error(
        'There is no holder kit on the local rehearsal chain unless CRYPTOSURE_HOLDER_KITS_FOLDER is set.\n' +
        'Next step: set the variable to a throwaway folder outside the repository for a local rehearsal.'
      );
    }
    const { kit } = loadOrCreateHolderKit(holderKitsFolder, subjectId);
    if (kit.binding === null) {
      throw new Error(`The holder kit for "${subjectId}" records no binding yet.\nNext step: run "npm run clearance -- --bind-policy --subject ${subjectId}" first.`);
    }

    // Which binder: the kit's own record wins; --binder is the repair path
    // for a kit that predates the field. Either way it must be a binder this
    // record actually knows, active or retired — never a caller's invention.
    const binderAddress = kit.binding.binderAddress ?? explicitBinder;
    if (binderAddress === undefined) {
      throw new Error(
        `The holder kit for "${subjectId}" does not say which binder its binding lives in.\n` +
        'Next step: rerun with "--binder <address>" naming the binder (the deployment record lists them).'
      );
    }
    if (!isBinderAddress(record, binderAddress)) {
      throw new Error(
        `${binderAddress} is not a binder of the program on "${record.network}" — refusing to prove against an arbitrary contract.\n` +
        'Next step: check deployments/<network>.json: contracts.PolicyBinder is the active one, retiredBinders the rest.'
      );
    }
    const whichBinder = binderAddress === record.contracts.PolicyBinder.address ? 'the ACTIVE binder' : 'a RETIRED binder';

    console.log(`\nProving ${subjectId}'s binding against ${whichBinder} (${binderAddress}):`);
    const proven = await program.chain.call(
      binderAddress,
      {
        secretKey: hexToBytes(kit.secretKey),
        walletHash: hexToBytes(kit.binding.walletHash),
        bindingSalt: hexToBytes(kit.binding.bindingSalt),
        recoveryPk: hexToBytes(kit.binding.recoveryPk)
      },
      'prove_binding',
      padTo32Bytes(kit.binding.coverClass),
      hexToBytes(kit.binding.policyRef)
    );

    console.log(`\n  RESULT: prove_binding returned ${proven.result} against ${whichBinder}`);
    if (proven.result === true && kit.binding.binderAddress === undefined) {
      // The repair: only now that the proof succeeded is the guess trusted.
      saveBindingToHolderKit(holderKitsFolder, subjectId, { ...kit.binding, binderAddress });
      console.log('    the kit now records this binder address (written after the proof, never before)');
    }
    if (proven.result !== true) process.exitCode = 1;
  } finally {
    await session.close();
  }
}

runAsScript(main);
