// ============================================================================
// maintenance-key.mjs — the contract maintenance authority key, held apart
// ============================================================================
// WHAT A MAINTENANCE AUTHORITY KEY IS
//   Every deployed contract carries a "maintenance authority" (one key,
//   threshold 1): whoever holds its secret can insert, remove or replace
//   verifier keys in that contract — effectively rewrite what the contract
//   enforces. Deploying sets the authority from a "signing key".
//
// THE PROBLEM THIS FIXES
//   When deployContract is given no signing key the SDK SAMPLES one and
//   stores it in the level private-state database under deploy/.local-state,
//   which is encrypted with a password derived from the deployer seed
//   (providers.mjs). Whoever holds the deployer seed can therefore open the
//   database and hold the power to re-key every contract the program is made
//   of. The deployer seed already controls the fee wallet; it should not
//   also quietly control every contract's future.
//
// THE RULE
//   On a PUBLIC network the deploy requires ONE maintenance key in a file
//   OUTSIDE the repository, named by CRYPTOSURE_MAINTENANCE_KEY_FILE (no
//   default), and the same key is passed for all eight contracts — one
//   authority, one file. After each deploy lands, the copy the SDK stored in
//   the private-state database is removed, so the file stays the only copy.
//   On the local rehearsal chain the SDK-sampled-and-stored behaviour is
//   kept when the variable is unset (nothing real can be lost there).
//
// FILE FORMAT (same convention as the deployer seed and the role keys)
//   The secret is the LAST non-empty line: 64 hex characters (the schnorr
//   secret of a Midnight SigningKey). Lines above are comments.
//
// WHAT THE SDK DOES (verified against midnight-js-contracts 5.0.1, dist)
//   - options.signingKey is honoured: createDeployTxOptions uses
//     `options.signingKey ?? sampleSigningKey()`, so a supplied key becomes
//     the contract's maintenance authority.
//   - submitLedger9DeployTx stores it: setSigningKey(contractAddress, key)
//     runs after every successful deploy, supplied or sampled alike.
//   - Ordinary CALLS never read it: getSigningKey is used only by the
//     maintenance interfaces (insert/remove verifier key, replace
//     authority). Removing the stored copy leaves attach and every call
//     untouched — and is exactly what makes this separation real.
//   (findDeployedContract, which these scripts do not use, would silently
//   sample-and-store a fresh key on attach when none is supplied or stored.)
//
// RULES THIS FILE KEEPS
//   - The key is read at run time and never printed, logged, or put in an
//     error message. Errors name the FILE and the problem, never contents.
//   - The file must be private to its owner (no group/other bits).
// ============================================================================

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sampleSigningKey, signatureVerifyingKey } from '@midnight-ntwrk/compact-runtime';
import { REPOSITORY_ROOT, resolveSecretPathSetting } from './config.mjs';

// The environment variable that names the external key file. No default.
export const MAINTENANCE_KEY_FILE_ENV = 'CRYPTOSURE_MAINTENANCE_KEY_FILE';

const KEY_HEX_PATTERN = /^[0-9a-fA-F]{64}$/;

/** Refuse a file inside the repository: secrets never live next to code. */
function assertFileIsOutsideRepository(filePath) {
  const resolved = path.resolve(filePath);
  if (resolved === REPOSITORY_ROOT || resolved.startsWith(`${REPOSITORY_ROOT}${path.sep}`)) {
    throw new Error(
      `The maintenance key file must live OUTSIDE the repository; "${filePath}" resolves inside it.\n` +
      'Next step: pick a file elsewhere on this computer (for example under your home directory).'
    );
  }
  return resolved;
}

/**
 * Read the maintenance signing key from a file OUTSIDE the repository.
 * Returns a Midnight SigningKey ({ tag: 'schnorr', value: <hex> }), the
 * shape deployContract's options.signingKey takes.
 */
export function readMaintenanceKeyFile(filePath) {
  const file = assertFileIsOutsideRepository(filePath);
  if (!existsSync(file)) {
    throw new Error(
      `Expected maintenance key file ${file} is missing.\n` +
      'Next step: create it with "npm run generate-maintenance-key -- --file <path outside the repo>".'
    );
  }
  const mode = statSync(file).mode & 0o777;
  if (mode & 0o077) {
    throw new Error(
      `${file} can be read by group or other users (mode ${mode.toString(8)}); a maintenance key must be private to its owner.\n` +
      `Next step: chmod 600 "${file}"`
    );
  }
  const nonEmptyLines = readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const lastLine = nonEmptyLines.at(-1);
  if (!KEY_HEX_PATTERN.test(lastLine ?? '')) {
    // Deliberately does NOT echo the line.
    throw new Error(
      `The last line of ${file} is not a 64-character hexadecimal key.\n` +
      'Next step: check the file by eye (do not paste it anywhere). The key must be alone on the last line.'
    );
  }
  return { tag: 'schnorr', value: lastLine.toLowerCase() };
}

/**
 * The maintenance signing key a deploy should use on a given network.
 *   CRYPTOSURE_<NETWORK>_MAINTENANCE_KEY_FILE or CRYPTOSURE_MAINTENANCE_KEY_FILE set
 *                                       -> the external file (a path naming
 *                                          another public network is refused)
 *   the local rehearsal chain           -> undefined (the SDK samples one
 *                                          and stores it, as before)
 *   any public network                  -> refused, with the how-to
 *
 * @param {object} network  from config.mjs getNetworkConfig()
 * @returns {{signingKey: object|undefined, source: 'external-file'|'sdk-sampled'}}
 */
export function readMaintenanceKeyForNetwork(network) {
  const { value: file } = resolveSecretPathSetting(MAINTENANCE_KEY_FILE_ENV, network);
  if (file) return { signingKey: readMaintenanceKeyFile(file), source: 'external-file' };
  if (network.wellKnownGenesisSeedHex !== undefined) {
    return { signingKey: undefined, source: 'sdk-sampled' };
  }
  throw new Error(
    `${MAINTENANCE_KEY_FILE_ENV} is not set, and "${network.name}" is a public network, so the deploy needs a maintenance authority key.\n` +
    'Without one the SDK samples a key and leaves it in the private-state database, where the deployer seed alone can recover it —\n' +
    'whoever holds that key can rewrite what every deployed contract enforces.\n' +
    'Next step: npm run generate-maintenance-key -- --file <path outside the repo>\n' +
    `then set ${MAINTENANCE_KEY_FILE_ENV} to that file in deploy/.env.`
  );
}

/**
 * Write one maintenance key file with a fresh SDK-sampled signing key.
 * Refuses inside the repository and NEVER overwrites ('wx').
 *
 * @param {string} filePath  a file OUTSIDE the repository
 * @returns {string} the file path written (never its contents)
 */
export function generateMaintenanceKeyFile(filePath) {
  const file = assertFileIsOutsideRepository(filePath);
  if (existsSync(file)) {
    throw new Error(
      `Not writing: ${file} already exists. A key file is never overwritten silently.\n` +
      'Next step: pick a different file name, or move the existing file aside deliberately if it is really being replaced.'
    );
  }
  const signingKey = sampleSigningKey();
  const contents =
    '# ROLE : contract maintenance authority (one key for all eight contracts)\n' +
    `# CREATED : ${new Date().toISOString()}\n` +
    '# Everything above the last line is public. The last line is the secret.\n' +
    `${signingKey.value}\n`;
  // 'wx': create or fail — never overwrite an existing key file.
  writeFileSync(file, contents, { mode: 0o600, flag: 'wx' });
  return file;
}

/**
 * The PUBLIC face of the maintenance authority, as stored in a deployment
 * record: the key's source and its public VERIFYING key (the value the
 * chain actually records as the authority). Never the secret.
 */
export function maintenanceAuthorityForRecord(source, signingKey) {
  return { source, verifyingKey: signingKey === undefined ? null : signatureVerifyingKey(signingKey).value };
}

/**
 * Refuse to resume a deployment under a different maintenance authority.
 * Called BEFORE any transaction is sent, like assertRecordMatchesRoleKeys.
 * Only runs when an external key was loaded: an SDK-sampled deployment has
 * no loaded key to compare (its verifying key is read off the record).
 */
export function assertRecordMatchesMaintenanceAuthority(record, maintenance) {
  if (maintenance.signingKey === undefined) return;
  const recorded = record.maintenanceAuthority;
  if (recorded === undefined) {
    throw new Error(
      `The deployment record for "${record.network}" has no "maintenanceAuthority" field: it was written before the ` +
      'maintenance key was kept outside the repository, so its authority key is whatever the SDK sampled and stored.\n' +
      'Next step: move the record to deploy/deployments/archive/ (it is history, not a working program) and deploy afresh.'
    );
  }
  const expected = maintenanceAuthorityForRecord(maintenance.source, maintenance.signingKey);
  if (recorded.verifyingKey !== expected.verifyingKey) {
    throw new Error(
      `The deployment record for "${record.network}" was made under a different maintenance authority. ` +
      'The authority is fixed at deploy time, so resuming with another key can only strand the contracts.\n' +
      `Next step: set ${MAINTENANCE_KEY_FILE_ENV} to the file used for that deployment, or move the record to deploy/deployments/archive/.`
    );
  }
}
