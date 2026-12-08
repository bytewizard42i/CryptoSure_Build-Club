// ============================================================================
// role-keys.mjs — the secret keys that control a deployed program
// ============================================================================
// WHAT A ROLE KEY IS
//   Who controls a deployed CryptoSure program: ONE admin secret key, ONE
//   operator secret key per check (five), and the wallet-hash key whose
//   output is stored in place of a real wallet address. A contract never
//   sees a secret key: it stores the PUBLIC "role key" derived from it
//   (ClearanceRegistry.derive_role_key), and a call is accepted when the
//   caller proves knowledge of the secret behind it.
//
// THE RULE
//   On a PUBLIC network (preview, preprod) all seven keys are read from
//   files OUTSIDE this repository. The folder is named by the environment
//   variable CRYPTOSURE_ROLE_KEYS_FOLDER and there is NO default.
//   On the local rehearsal chain the demo keys derived from fixed labels
//   (protocol/encoding.mjs deriveDemoSecretKey) are still allowed: the chain
//   is thrown away afterwards and nothing real can be lost.
//   There is no third option. Using label-derived keys on a public network
//   means anyone who has read this public repository can act as admin —
//   which is exactly what made the first Preview deployment worthless
//   (see deployments/archive/README.md).
//
// FILE FORMAT (same convention as the deployer seed file, seed-file.mjs)
//   admin.key, operator-<checkName>.key for each check name, wallet-hash.key
//   The secret is the LAST non-empty line: 64 hex characters. Lines above
//   are comments, so a key can be labelled for humans without breaking it.
//
// RULES THIS FILE KEEPS
//   - A secret key is read at run time and never printed, logged, written
//     anywhere new, or put in an error message. Errors name the FILE and
//     what is wrong with it, never its contents.
//   - A role key file must be private to its owner (no group/other bits).
//   - All seven keys must be different, and none may be a demo key.
// ============================================================================

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { REPOSITORY_ROOT, resolveSecretPathSetting } from './config.mjs';
import { CHECK_NAMES } from '../../protocol/program.mjs';
import { bytesToHex, deriveDemoSecretKey, hexToBytes } from '../../protocol/encoding.mjs';

// The environment variable that names the external key folder. No default:
// a default would be a machine-specific guess committed to a public repo.
export const ROLE_KEYS_FOLDER_ENV = 'CRYPTOSURE_ROLE_KEYS_FOLDER';

// The seven files, one per role. `purpose` is only used in comments and
// error messages; `file` is the exact expected file name.
const ROLE_KEY_FILES = [
  { role: 'admin', file: 'admin.key' },
  ...CHECK_NAMES.map((checkName) => ({ role: `operator:${checkName}`, checkName, file: `operator-${checkName}.key` })),
  { role: 'wallet-hash', file: 'wallet-hash.key' }
];

const KEY_HEX_PATTERN = /^[0-9a-fA-F]{64}$/;

// The labels deriveDemoSecretKey() is called with in the demo and on the
// local rehearsal chain. A role key equal to one of these is as good as
// publishing the key: anyone can rebuild it from this repository.
const DEMO_KEY_LABELS = ['program-admin', ...CHECK_NAMES.map((checkName) => `operator:${checkName}`), 'program-wallet-hash-key'];

function demoSecretKeyFingerprints() {
  return DEMO_KEY_LABELS.map((label) => bytesToHex(deriveDemoSecretKey(label)));
}

/** Refuse a folder inside the repository: secrets never live next to code. */
function assertFolderIsOutsideRepository(folderPath) {
  const resolved = path.resolve(folderPath);
  if (resolved === REPOSITORY_ROOT || resolved.startsWith(`${REPOSITORY_ROOT}${path.sep}`)) {
    throw new Error(
      `Role key files must live OUTSIDE the repository; "${folderPath}" resolves inside it.\n` +
      'Next step: pick a folder elsewhere on this computer (for example under your home directory).'
    );
  }
  return resolved;
}

/**
 * The secret in one key file: the last non-empty line, as bytes.
 * Errors name the file and the problem, never the contents.
 */
function secretKeyFromKeyFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(
      `Expected role key file ${filePath} is missing.\n` +
      'Next step: create the whole set with "npm run generate-role-keys -- --folder <path outside the repo>"; the seven files are made together.'
    );
  }
  const mode = statSync(filePath).mode & 0o777;
  if (mode & 0o077) {
    throw new Error(
      `${filePath} can be read by group or other users (mode ${mode.toString(8)}); a role key must be private to its owner.\n` +
      `Next step: chmod 600 "${filePath}"`
    );
  }
  const nonEmptyLines = readFileSync(filePath, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const lastLine = nonEmptyLines.at(-1);
  if (!KEY_HEX_PATTERN.test(lastLine ?? '')) {
    // Deliberately does NOT echo the line.
    throw new Error(
      `The last line of ${filePath} is not a 64-character hexadecimal key.\n` +
      'Next step: check the file by eye (do not paste it anywhere). The key must be alone on the last line.'
    );
  }
  return hexToBytes(lastLine.toLowerCase());
}

/**
 * Read all seven role keys from a folder OUTSIDE the repository.
 *
 * @param {string} folderPath  usually the value of CRYPTOSURE_ROLE_KEYS_FOLDER
 * @returns {{source: 'external-files', admin: {secretKey: Uint8Array}, operators: object, walletHashKey: Uint8Array}}
 */
export function readRoleKeysFromFolder(folderPath) {
  const folder = assertFolderIsOutsideRepository(folderPath);
  if (!existsSync(folder)) {
    throw new Error(
      `The role key folder "${folder}" does not exist.\n` +
      'Next step: create it with "npm run generate-role-keys -- --folder <path outside the repo>".'
    );
  }

  const keysByRole = new Map();
  for (const { role, checkName, file } of ROLE_KEY_FILES) {
    keysByRole.set(role, { secretKey: secretKeyFromKeyFile(path.join(folder, file)), checkName, file });
  }

  // Each role needs its OWN key. (Compared as hex so two identical byte
  // arrays are still caught; the hex itself is never shown.)
  const seenKeys = new Map();
  for (const { role, secretKey, file } of keysByRole.values()) {
    const hex = bytesToHex(secretKey);
    if (seenKeys.has(hex)) {
      throw new Error(
        `Two role key files contain the same key: ${seenKeys.get(hex)} and ${file}.\n` +
        'Next step: regenerate the folder so each of the seven roles has its own key.'
      );
    }
    seenKeys.set(hex, file);
  }

  const demoKeys = new Set(demoSecretKeyFingerprints());
  for (const { role, secretKey, file } of keysByRole.values()) {
    if (demoKeys.has(bytesToHex(secretKey))) {
      throw new Error(
        `${file} contains the well-known demo key for "${role}" — a key anyone can rebuild from this repository is no key at all.\n` +
        'Next step: regenerate the folder with "npm run generate-role-keys".'
      );
    }
  }

  return {
    source: 'external-files',
    admin: { secretKey: keysByRole.get('admin').secretKey },
    operators: Object.fromEntries(CHECK_NAMES.map((checkName) => [
      checkName, { secretKey: keysByRole.get(`operator:${checkName}`).secretKey }
    ])),
    walletHashKey: keysByRole.get('wallet-hash').secretKey
  };
}

/**
 * The DEMO role keys, derived from fixed labels in this repository.
 * Legal on the local rehearsal chain and nowhere else (see header).
 * Same shape as readRoleKeysFromFolder().
 */
export function createDemoRoleKeys() {
  return {
    source: 'demo-labels',
    admin: { secretKey: deriveDemoSecretKey('program-admin') },
    operators: Object.fromEntries(CHECK_NAMES.map((checkName) => [checkName, { secretKey: deriveDemoSecretKey(`operator:${checkName}`) }])),
    walletHashKey: deriveDemoSecretKey('program-wallet-hash-key')
  };
}

/**
 * The role keys a script should use on a given network.
 *   CRYPTOSURE_<NETWORK>_ROLE_KEYS_FOLDER or CRYPTOSURE_ROLE_KEYS_FOLDER set
 *                                    -> the external files, however named
 *                                       (a path naming another public network is refused)
 *   the local rehearsal chain        -> demo keys, with one logged line
 *   any public network               -> refused, with the how-to
 *
 * @param {object} network  from config.mjs getNetworkConfig()
 */
export function readRoleKeysForNetwork(network) {
  const { value: folder } = resolveSecretPathSetting(ROLE_KEYS_FOLDER_ENV, network);
  if (folder) return readRoleKeysFromFolder(folder);
  if (network.wellKnownGenesisSeedHex !== undefined) {
    console.log('Role keys: the built-in DEMO keys are in use. They are allowed on the local rehearsal chain only.');
    return createDemoRoleKeys();
  }
  throw new Error(
    `${ROLE_KEYS_FOLDER_ENV} is not set, and "${network.name}" is a public network, so it needs real role keys.\n` +
    'The keys derived from labels in this repository are public knowledge; contracts controlled by them can be taken over by anyone.\n' +
    'Next step: npm run generate-role-keys -- --folder <path outside the repo>\n' +
    `then set ${ROLE_KEYS_FOLDER_ENV} to that folder in deploy/.env.`
  );
}

/**
 * Write the seven key files for a new program, with fresh random keys.
 *
 * Refuses before writing anything if the folder is inside the repository
 * or if ANY of the seven files already exists ('wx' also refuses to
 * overwrite, but the pre-check means the message can say exactly which
 * files are in the way).
 *
 * @param {string} folderPath  a folder OUTSIDE the repository
 * @returns {string[]} the file names written (never their contents)
 */
export function generateRoleKeyFiles(folderPath) {
  const folder = assertFolderIsOutsideRepository(folderPath);
  const alreadyThere = ROLE_KEY_FILES.filter(({ file }) => existsSync(path.join(folder, file))).map(({ file }) => file);
  if (alreadyThere.length > 0) {
    throw new Error(
      `Not writing: ${folder} already contains ${alreadyThere.join(', ')}. A key file is never overwritten silently.\n` +
      'Next step: use a different folder, or move the existing files aside deliberately if they are really being replaced.'
    );
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const createdAt = new Date().toISOString();
  const written = [];
  for (const { role, file } of ROLE_KEY_FILES) {
    const contents =
      `# ROLE : ${role}\n` +
      `# CREATED : ${createdAt}\n` +
      '# Everything above the last line is public. The last line is the secret.\n' +
      `${randomBytes(32).toString('hex')}\n`;
    // 'wx': create or fail — never overwrite an existing key file.
    writeFileSync(path.join(folder, file), contents, { mode: 0o600, flag: 'wx' });
    written.push(file);
  }
  return written;
}

// The domain-separation prefix for the wallet-hash key fingerprint. Hashing
// the key under a label of its own means the fingerprint can never collide
// with, or be mistaken for, any other hash of the same bytes.
const WALLET_HASH_KEY_FINGERPRINT_LABEL = 'cryptosure-wallet-hash-key-fingerprint';

/**
 * A PUBLIC fingerprint of the wallet-hash key: hex of
 * sha256(label || key). The key itself is a random 32-byte secret, so the
 * fingerprint reveals nothing usable about it, yet two different keys give
 * two different fingerprints — enough to tell "the same key as at deploy
 * time" from "some other key" without ever recording the key.
 *
 * WHY THIS IS NEEDED: the admin and operator keys leave a PUBLIC trace on
 * chain (their derived role keys), so a wrong key is caught by comparing
 * those. The wallet-hash key leaves no trace at all — it is only ever
 * hashed together with a wallet inside a witness. Running with a different
 * wallet-hash key would quietly make every holder's walletHash differ from
 * the one bound on chain, so nothing would prove and nobody would know why.
 *
 * @param {Uint8Array} walletHashKey
 * @returns {string} 64 hex characters
 */
export function walletHashKeyFingerprint(walletHashKey) {
  return createHash('sha256').update(WALLET_HASH_KEY_FINGERPRINT_LABEL, 'utf8').update(walletHashKey).digest('hex');
}

/**
 * The PUBLIC face of a set of role keys, as stored in a deployment record.
 * Only the derived role keys (what the contracts store) and a one-way
 * fingerprint of the wallet-hash key are recorded — never a secret key.
 *
 * @param {object} roleKeys  from readRoleKeysFromFolder / createDemoRoleKeys
 * @param {(actor: object) => Uint8Array} roleKeyOf  the contract's derive_role_key
 * @returns {{source: string, admin: string, operators: {[checkName: string]: string}, walletHashKeyFingerprint: string}}
 */
export function publicRoleKeysForRecord(roleKeys, roleKeyOf) {
  return {
    source: roleKeys.source,
    admin: bytesToHex(roleKeyOf(roleKeys.admin)),
    operators: Object.fromEntries(CHECK_NAMES.map((checkName) => [checkName, bytesToHex(roleKeyOf(roleKeys.operators[checkName]))])),
    walletHashKeyFingerprint: walletHashKeyFingerprint(roleKeys.walletHashKey)
  };
}

/**
 * Refuse to go near a deployment made with DIFFERENT role keys.
 *
 * Called BEFORE any transaction is sent (deploy-program.mjs) or any
 * contract is attached (loadDeployedProgram). A record with no "roleKeys"
 * field predates external role keys: it was made with the public demo
 * keys, so resuming it would spend fees on a program anyone controls.
 *
 * @param {object} record     a parsed deployments/<network>.json
 * @param {object} roleKeys   the keys about to be used
 * @param {(actor: object) => Uint8Array} roleKeyOf
 */
export function assertRecordMatchesRoleKeys(record, roleKeys, roleKeyOf) {
  const recorded = record.roleKeys;
  if (recorded === undefined) {
    throw new Error(
      `The deployment record for "${record.network}" has no "roleKeys" field: it was written before external role keys ` +
      'existed, so its admin, operator and wallet-hash keys are the demo keys anyone can rebuild from this repository.\n' +
      'Next step: move the record to deploy/deployments/archive/ (it is history, not a working program) and deploy afresh.'
    );
  }
  const expected = publicRoleKeysForRecord(roleKeys, roleKeyOf);
  const differences = [];
  if (recorded.source !== expected.source) differences.push(`key source (record: "${recorded.source}", now: "${expected.source}")`);
  if (recorded.admin !== expected.admin) differences.push('the admin role key');
  for (const checkName of CHECK_NAMES) {
    if (recorded.operators?.[checkName] !== expected.operators[checkName]) differences.push(`the operator key for "${checkName}"`);
  }
  // The wallet-hash key: compared by fingerprint (see walletHashKeyFingerprint).
  // Records written before the fingerprint existed have no field; they are
  // still valid, so warn once and carry on — the next deploy run that
  // creates a record will include it.
  if (recorded.walletHashKeyFingerprint === undefined) {
    console.warn(`Warning: the deployment record for "${record.network}" has no walletHashKeyFingerprint, so the wallet-hash key cannot be checked against it; a redeploy will record one.`);
  } else if (recorded.walletHashKeyFingerprint !== expected.walletHashKeyFingerprint) {
    differences.push('the wallet-hash key (fingerprint)');
  }
  if (differences.length > 0) {
    throw new Error(
      `The deployment record for "${record.network}" was made with different role keys: ${differences.join('; ')}. ` +
      'The role keys a contract stores are fixed at deploy time, and every walletHash bound on chain was made with the deploy-time wallet-hash key, so resuming with other keys can only fail.\n' +
      `Next step: set ${ROLE_KEYS_FOLDER_ENV} to the folder used for that deployment, or move the record to deploy/deployments/archive/.`
    );
  }
}
