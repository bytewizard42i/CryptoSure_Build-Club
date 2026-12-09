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
//     "roleKeys": { "source", "admin": "<public role key hex>", "operators": { "<check>": "<hex>" },
//                   "walletHashKeyFingerprint": "<sha256 hex, see role-keys.mjs>" },
//     "maintenanceAuthority": { "source": "external-file"|"sdk-sampled", "verifyingKey": "<public verifying key hex>" },
//     "contracts": { "BanListCheck": { "address", "deployTransactionId", "blockHeight", "deployedAt",
//                                      "manifestSha256", "verifierKeySha256": { "<circuit>": "<sha256>" } }, ... },
//     "wiringSteps": { "<step id>": { "transactionId", "blockHeight", "completedAt" }, ... },
//     "retiredBinders": [ { "address", "deployTransactionId", "blockHeight", "deployedAt",
//                           "retiredAt", "retireTransactionId", "retireBlockHeight",
//                           "successorAddress",
//                           "successionSteps": { "<step id>": { "transactionId", "blockHeight", "completedAt" } } } ],
//                                                            oldest first; absent means none
//                         successionSteps is every transaction of the handover that retired
//                         this binder: the SUCCESSOR's wiring (set_clearance_registry,
//                         define_cover_class..., set_predecessor) and retire-predecessor.
//                         Kept so the successor's wiring is auditable after the fact, the
//                         way wiringSteps is for the first generation.
//     "pendingSuccession": { "address", "deployTransactionId", "blockHeight", "deployedAt",
//                            "steps": { "<step id>": {...} } },   present only mid-run
//     "maintenanceExercises": [ { contract, circuit, remove/insert/call transaction ids
//                                 and blocks, at } ]              absent means never exercised
//   }
//
//   contracts.PolicyBinder is ALWAYS the ACTIVE binder: when a binder is
//   retired in favour of a successor (succeed-binder.mjs), the old entry
//   moves into retiredBinders and the successor takes the PolicyBinder slot,
//   so every reader that only knows "the program's binder" keeps working.
//   Records written before succession existed have neither field and are
//   valid: they simply have no retired binders and nothing pending.
//
//   "roleKeys" records WHICH keys control the program: their source and
//   their PUBLIC derived values, so a later run can refuse to resume a
//   deployment with the wrong keys (assertRecordMatchesRoleKeys in
//   role-keys.mjs). Public role keys are on-chain values; a SECRET key is
//   never recorded. The wallet-hash key leaves no on-chain trace, so a
//   one-way FINGERPRINT of it (sha256 under a fixed label) is recorded
//   instead: enough to catch a different key, useless for recovering it.
//   Records older than the fingerprint have no such field; the check warns
//   and continues until a redeploy writes one.
//
//   "maintenanceAuthority" does the same for the contract maintenance key:
//   its source and the PUBLIC verifying key the chain recorded, so a later
//   run can refuse to resume under a different one. The secret key itself
//   is never stored (maintenance-key.mjs). For an SDK-sampled authority
//   (local chain) verifyingKey starts null and is filled in when the first
//   deploy lands.
//
//   "manifestSha256" and "verifierKeySha256" on each contract entry record
//   the SHA-256 of build/<Contract>/compiler/contract-manifest.json and of
//   each circuit's .verifier key at deploy time, so later runs and external
//   auditors can verify that build/ (and its archive) still match on-chain.
//   Earlier records (such as Preview's initial deploy) omit these fields and
//   remain valid.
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

/** Every binder address the record knows, oldest first: retired, then active. */
export function allBinderAddresses(record) {
  return [...(record.retiredBinders ?? []).map((binder) => binder.address), record.contracts.PolicyBinder?.address].filter((address) => address !== undefined);
}

/** True when the address is one of the record's binders, active or retired. */
export function isBinderAddress(record, address) {
  return allBinderAddresses(record).includes(address);
}

/**
 * Finish a succession atomically in the record: the currently ACTIVE binder
 * becomes the newest retiredBinders entry (with its retire transaction
 * details, its successor, and every transaction of the handover under
 * successionSteps), the successor takes contracts.PolicyBinder, and the
 * pending record is gone. Called only after retire has landed on-chain.
 *
 * WHY THE STEPS ARE KEPT: pendingSuccession.steps holds the transaction id
 * and block of each wiring call made on the successor. Dropping them with
 * the pending entry would leave the successor the only contract in the
 * record whose wiring cannot be traced, so they move to the retired entry
 * instead of being deleted.
 */
export function completeSuccessionInRecord(record, { successorEntry, retireTransactionId, retireBlockHeight }) {
  const active = record.contracts.PolicyBinder;
  if (active === undefined) throw new TypeError('completeSuccessionInRecord: the record has no active PolicyBinder.');
  if (record.pendingSuccession === undefined) throw new TypeError('completeSuccessionInRecord: nothing is pending.');
  record.retiredBinders = [...(record.retiredBinders ?? []), {
    ...active,
    retiredAt: new Date().toISOString(),
    retireTransactionId,
    retireBlockHeight,
    successorAddress: successorEntry.address,
    // A copy, so the caller's pending object can be dropped freely.
    successionSteps: { ...(record.pendingSuccession.steps ?? {}) }
  }];
  record.contracts.PolicyBinder = successorEntry;
  delete record.pendingSuccession;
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
