// ============================================================================
// deployment-record.mjs — the written record of what is deployed where
// ============================================================================
// WHAT THIS IS
//   deployments/<network>.json: one file per network listing each contract's
//   address, the id of every transaction we sent, the versions used and when.
//   It contains only PUBLIC information and is meant to be committed.
//
// WHY IT MATTERS: RESUMING
//   Deploying eight contracts and ~20 wiring transactions takes many minutes
//   and any step can fail (network hiccup, out of DUST). The record is saved
//   after EVERY successful step, so running the script again skips what is
//   already there and carries on from the first missing step.
//
// SHAPE
//   {
//     "network": "preview",
//     "createdAt": "...", "updatedAt": "...",
//     "deployerAddress": "mn_addr_preview1...",
//     "versions": { compiler..., sdk packages... },
//     "roleKeys": { "source", "admin": "<public role key hex>", "operators": { "<check>": "<hex>" } },
//     "maintenanceAuthority": { "source": "external-file"|"sdk-sampled", "verifyingKey": "<public verifying key hex>" },
//     "contracts": { "BanListCheck": { "address", "deployTransactionId", "blockHeight", "deployedAt" }, ... },
//     "wiringSteps": { "<step id>": { "transactionId", "blockHeight", "completedAt" }, ... }
//   }
//
//   "roleKeys" records WHICH keys control the program: their source and
//   their PUBLIC derived values, so a later run can refuse to resume a
//   deployment with the wrong keys (assertRecordMatchesRoleKeys in
//   role-keys.mjs). Public role keys are on-chain values; a SECRET key is
//   never recorded, and nothing derived from wallet-hash.key is recorded.
//
//   "maintenanceAuthority" does the same for the contract maintenance key:
//   its source and the PUBLIC verifying key the chain recorded, so a later
//   run can refuse to resume under a different one. The secret key itself
//   is never stored (maintenance-key.mjs). For an SDK-sampled authority
//   (local chain) verifyingKey starts null and is filled in when the first
//   deploy lands.
//
// IDEAS, NOT BUILT
//   IDEA: record the hash of each contract's verifier keys, so a later run can
//         warn when build/ no longer matches what is on-chain.
// ============================================================================

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEPLOYMENTS_FOLDER } from './config.mjs';

export function deploymentRecordPath(networkName) {
  if (!/^[a-z0-9-]+$/.test(networkName)) throw new TypeError(`"${networkName}" is not a valid network name for a file.`);
  return path.join(DEPLOYMENTS_FOLDER, `${networkName}.json`);
}

/** The record for a network, or null if nothing has been deployed there by us. */
export function readDeploymentRecord(networkName) {
  const recordPath = deploymentRecordPath(networkName);
  if (!existsSync(recordPath)) return null;
  let record;
  try {
    record = JSON.parse(readFileSync(recordPath, 'utf8'));
  } catch (error) {
    throw new Error(`${recordPath} is not valid JSON (${error.message}). Next step: fix or restore the file; do not delete it, it is the only list of deployed addresses.`);
  }
  if (record.network !== networkName || typeof record.contracts !== 'object' || typeof record.wiringSteps !== 'object') {
    throw new Error(`${recordPath} does not look like a deployment record for "${networkName}".`);
  }
  return record;
}

/**
 * A new, empty record.
 * @param {{networkName: string, deployerAddress: string, versions: object, roleKeys: object,
 *          maintenanceAuthority: object}} input
 *        roleKeys is the PUBLIC description from role-keys.mjs
 *        publicRoleKeysForRecord(): who the admin and operators are,
 *        as the contracts will store them. maintenanceAuthority is the
 *        PUBLIC description from maintenance-key.mjs
 *        maintenanceAuthorityForRecord().
 */
export function createDeploymentRecord({ networkName, deployerAddress, versions, roleKeys, maintenanceAuthority }) {
  const now = new Date().toISOString();
  return { network: networkName, createdAt: now, updatedAt: now, deployerAddress, versions, roleKeys, maintenanceAuthority, contracts: {}, wiringSteps: {} };
}

/**
 * Save the record. Written to a temporary file first and then renamed, so a
 * crash half-way through cannot leave a broken file behind.
 */
export function saveDeploymentRecord(record) {
  mkdirSync(DEPLOYMENTS_FOLDER, { recursive: true });
  record.updatedAt = new Date().toISOString();
  const recordPath = deploymentRecordPath(record.network);
  const temporaryPath = `${recordPath}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(temporaryPath, recordPath);
}
