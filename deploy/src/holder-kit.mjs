// ============================================================================
// holder-kit.mjs — one file per holder, holding what a holder must keep
// ============================================================================
// WHAT A HOLDER KIT IS
//   protocol/clearance.mjs createHolder derives the holder secret key (and
//   the recovery secret) from the subject id — fine for rehearsals, fatal on
//   a public network, where anyone who has read this repository could
//   rebuild every holder's key. A HOLDER KIT is the real thing: one small
//   JSON file per holder, OUTSIDE the repository, holding freshly random
//   secrets plus (after a bind) everything needed to prove or rotate the
//   binding later.
//
//       <folder>/<subjectId>.holder-kit.json
//
//   secrets     secretKey, recoverySecret    (created random on first use)
//   binding     holderPk, recoveryPk, walletHash, bindingSalt, policyRef,
//               coverClass, bindingCommitment, bindingNullifier, binderAddress
//               (written once bind_policy has landed on-chain; binderAddress
//               is WHICH binder the binding lives in — after a succession the
//               active binder moves on and the binding stays behind)
//
// THE RULE
//   On a PUBLIC network run-one-clearance.mjs and rotate-holder-key.mjs
//   REQUIRE the folder, named by CRYPTOSURE_HOLDER_KITS_FOLDER (no default).
//   On the local rehearsal chain the variable may stay unset and the demo
//   label-derived secrets are used, as before.
//
// DEMO CONVENIENCE, STATED PLAINLY
//   Keeping the recovery secret in the same file as the holder key defeats
//   half the point of having one (a stolen device file would hold both). For
//   a REAL holder the recovery secret lives apart from the device — in the
//   kit only as long as this is a demo. The contract does not care where it
//   comes from.
//
// RULES THIS FILE KEEPS
//   - Secrets are never printed, logged, or put in an error message.
//     Errors name the FILE and the problem, never contents.
//   - Folder mode 700, kit files mode 600, never inside the repository,
//     never overwritten silently.
// ============================================================================

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { REPOSITORY_ROOT, resolveSecretPathSetting } from './config.mjs';
import { bytesToHex, hexToBytes } from '../../protocol/encoding.mjs';

// The environment variable that names the kit folder. No default.
export const HOLDER_KITS_FOLDER_ENV = 'CRYPTOSURE_HOLDER_KITS_FOLDER';

const SECRET_HEX_PATTERN = /^[0-9a-f]{64}$/;
const PUBLIC_HEX_FIELDS = ['holderPk', 'recoveryPk', 'walletHash', 'bindingSalt', 'policyRef', 'bindingCommitment', 'bindingNullifier'];
const COVER_CLASS_PATTERN = /^[ -~]{1,32}$/;

/** Refuse a folder inside the repository: secrets never live next to code. */
function assertFolderIsOutsideRepository(folderPath) {
  const resolved = path.resolve(folderPath);
  if (resolved === REPOSITORY_ROOT || resolved.startsWith(`${REPOSITORY_ROOT}${path.sep}`)) {
    throw new Error(
      `Holder kits must live OUTSIDE the repository; "${folderPath}" resolves inside it.\n` +
      'Next step: pick a folder elsewhere on this computer (for example under your home directory).'
    );
  }
  return resolved;
}

function kitFileName(subjectId) {
  if (!/^[a-z0-9-]+$/.test(subjectId)) throw new TypeError(`"${subjectId}" is not a usable holder id for a file name.`);
  return `${subjectId}.holder-kit.json`;
}

export function holderKitPath(folder, subjectId) {
  return path.join(assertFolderIsOutsideRepository(folder), kitFileName(subjectId));
}

function assertPrivateMode(filePath) {
  const mode = statSync(filePath).mode & 0o777;
  if (mode & 0o077) {
    throw new Error(
      `${filePath} can be read by group or other users (mode ${mode.toString(8)}); a holder kit must be private to its owner.\n` +
      `Next step: chmod 600 "${filePath}"`
    );
  }
}

function readKitFile(filePath) {
  let kit;
  try {
    kit = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`${filePath} is not valid JSON (${error.message}). Next step: fix or restore the holder kit; do not edit secrets by hand.`);
  }
  if (kit?.version !== 1 || !SECRET_HEX_PATTERN.test(kit.secretKey ?? '') || !SECRET_HEX_PATTERN.test(kit.recoverySecret ?? '')) {
    // Deliberately does NOT echo any field.
    throw new Error(
      `${filePath} is not a usable holder kit: it must be the file this tool wrote (version 1, two 64-hex secrets).\n` +
      'Next step: restore it, or remove it and let the tool mint a fresh one on the next run.'
    );
  }
  return kit;
}

function writeKitAtomically(filePath, kit) {
  const temporaryPath = `${filePath}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(kit, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporaryPath, filePath);
}

/**
 * Load the holder's kit, or mint one with fresh random secrets.
 * Returns { kit, filePath, created } where kit.secrets are hex STRINGS on
 * disk; use kitSecretBytes() for the Uint8Array forms the contracts need.
 */
export function loadOrCreateHolderKit(folder, subjectId) {
  const checkedFolder = assertFolderIsOutsideRepository(folder);
  const filePath = path.join(checkedFolder, kitFileName(subjectId));
  if (existsSync(filePath)) {
    assertPrivateMode(filePath);
    return { kit: readKitFile(filePath), filePath, created: false };
  }
  mkdirSync(checkedFolder, { recursive: true, mode: 0o700 });
  const kit = {
    version: 1,
    subjectId,
    createdAt: new Date().toISOString(),
    // DEMO CONVENIENCE (see header): the recovery secret beside the holder
    // key. For a real holder it would live apart from the device entirely.
    secretKey: randomBytes(32).toString('hex'),
    recoverySecret: randomBytes(32).toString('hex'),
    binding: null
  };
  // 'wx': create or fail — a kit that exists is never overwritten silently.
  writeFileSync(filePath, `${JSON.stringify(kit, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  return { kit, filePath, created: true };
}

/** The kit's secrets as the byte arrays createHolder() takes. */
export function kitSecrets(kit) {
  return { secretKey: hexToBytes(kit.secretKey), recoverySecret: hexToBytes(kit.recoverySecret) };
}

/**
 * Record a landed binding into the kit: everything a later prove_binding or
 * rotate_binding needs (see rotate-holder-key.mjs for how it is read back).
 *
 * @param binding  hex-valued fields from the bindPolicy() holderRecord
 */
export function saveBindingToHolderKit(folder, subjectId, binding) {
  const filePath = holderKitPath(folder, subjectId);
  if (!existsSync(filePath)) {
    throw new Error(`No holder kit at ${filePath} to save the binding into.\nNext step: run the clearance flow, which creates the kit first.`);
  }
  assertPrivateMode(filePath);
  const kit = readKitFile(filePath);
  for (const field of PUBLIC_HEX_FIELDS) {
    if (!SECRET_HEX_PATTERN.test(binding?.[field] ?? '')) {
      throw new TypeError(`saveBindingToHolderKit needs binding.${field} as a 64-hex string.`);
    }
  }
  if (!COVER_CLASS_PATTERN.test(binding?.coverClass ?? '')) {
    throw new TypeError('saveBindingToHolderKit needs binding.coverClass as a printable name of at most 32 characters.');
  }
  // binderAddress is OPTIONAL in the input for backwards compatibility, but
  // required going forward: a binding lives in exactly one binder, and after
  // a succession that binder is retired while prove/rotate must still find it.
  if (binding?.binderAddress !== undefined && !SECRET_HEX_PATTERN.test(binding.binderAddress)) {
    throw new TypeError('saveBindingToHolderKit needs binding.binderAddress as a 64-hex contract address.');
  }
  kit.binding = { ...binding, savedAt: new Date().toISOString() };
  writeKitAtomically(filePath, kit);
  return kit;
}

/**
 * Retire the kit's current contents to a superseded copy and install the
 * rotated kit (new secrets, new binding). Called only AFTER the rotation
 * transaction is confirmed, so a failed rotation never strands a kit.
 * Returns the path of the superseded file for the log line.
 */
export function supersedeHolderKit(folder, subjectId, rotatedKit) {
  const filePath = holderKitPath(folder, subjectId);
  assertPrivateMode(filePath);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const supersededPath = filePath.replace(/\.holder-kit\.json$/, `.holder-kit.${stamp}.superseded.json`);
  renameSync(filePath, supersededPath);
  writeFileSync(filePath, `${JSON.stringify(rotatedKit, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  return supersededPath;
}

/**
 * Where holder kits live for a given network, or null on the local chain
 * (demo secrets stay legal there). Any public network without the variable
 * is refused, like the role keys.
 *
 * @param {object} network  from config.mjs getNetworkConfig()
 */
export function holderKitsFolderForNetwork(network) {
  const { value: folder } = resolveSecretPathSetting(HOLDER_KITS_FOLDER_ENV, network);
  if (folder) return assertFolderIsOutsideRepository(folder);
  if (network.wellKnownGenesisSeedHex !== undefined) return null;
  throw new Error(
    `${HOLDER_KITS_FOLDER_ENV} is not set, and "${network.name}" is a public network, so holders need real secrets.\n` +
    'The holder keys derived from subject ids in this repository are public knowledge; anyone could prove or rotate their bindings.\n' +
    `Next step: set ${HOLDER_KITS_FOLDER_ENV} to a folder outside the repository in deploy/.env (kit files are created on first use).`
  );
}
