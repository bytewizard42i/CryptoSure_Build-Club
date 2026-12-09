// ============================================================================
// compiled-contracts.mjs — load the compiled contracts for use with Midnight.js
// ============================================================================
// WHAT THIS DOES
//   For a contract name such as "BanListCheck" it returns:
//     module            the JavaScript the Compact compiler produced
//                       (Contract class, ledger(), pureCircuits)
//     compiledContract  that module wrapped the way Midnight.js 5 wants it:
//                       with our witnesses attached and told where the
//                       proving keys are
//     assetsFolder      build/<Name>, holding keys/, zkir/ and compiler/
//
// WHY THE COMPILED JAVASCRIPT IS COPIED INTO deploy/ BEFORE LOADING
//   build/<Name>/contract/index.js starts with
//       import ... from '@midnight-ntwrk/compact-runtime'
//   Node resolves that from the file's own location, i.e. the REPOSITORY
//   ROOT's node_modules. Midnight.js, installed in deploy/node_modules, uses
//   deploy's copy of the same package. Two copies mean two separate
//   WebAssembly instances, and an object made by one is rejected by the
//   other. Copying the (small) generated file into deploy/.compiled-contracts
//   makes it resolve the SAME runtime Midnight.js uses. The copy is refreshed
//   whenever the original changes, and is git-ignored.
//   The big files (proving keys, zkir) are NOT copied; they are read in place.
//
// REFERENCES
//   @midnight-ntwrk/compact-js  dist/dts/effect/CompiledContract.d.ts
//     (make, withWitnesses, withCompiledFileAssets)
//
// IDEAS, NOT BUILT
//   IDEA: make the root package a workspace so there is one node_modules and
//         no copy is needed.
// ============================================================================

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { CompiledContract } from '@midnight-ntwrk/compact-js';
import { BUILD_FOLDER, COMPILED_CONTRACT_COPIES_FOLDER } from './config.mjs';
import { WITNESSES } from './witnesses.mjs';

// The eight contracts, in the order protocol/program.mjs deploys them:
// the five checks, then the registry, then the two consumers of clearance.
export const CONTRACT_NAMES_IN_DEPLOY_ORDER = [
  'BanListCheck',
  'RegionCheck',
  'IdentityCheck',
  'EducationCheck',
  'WalletControlCheck',
  'ClearanceRegistry',
  'PairReceipt',
  'PolicyBinder'
];

const loadedContracts = new Map();

function assertContractIsCompiledWithKeys(contractName) {
  const assetsFolder = path.join(BUILD_FOLDER, contractName);
  const required = [path.join(assetsFolder, 'contract', 'index.js'), path.join(assetsFolder, 'keys'), path.join(assetsFolder, 'zkir')];
  const missing = required.filter((requiredPath) => !existsSync(requiredPath));
  if (missing.length > 0) {
    throw new Error(
      `The contract "${contractName}" has not been compiled with proving keys (missing: ${missing.join(', ')}).\n` +
      'Next step: in the repository root run "npm run compile" (about a minute), then try again.'
    );
  }
  return assetsFolder;
}

// Copy build/<Name>/contract/index.js into deploy/.compiled-contracts/<Name>/contract/
// unless an identical copy is already there. Returns the copy's path.
function refreshLocalCopyOfContractModule(contractName, assetsFolder) {
  const originalPath = path.join(assetsFolder, 'contract', 'index.js');
  const copyFolder = path.join(COMPILED_CONTRACT_COPIES_FOLDER, contractName, 'contract');
  const copyPath = path.join(copyFolder, 'index.js');
  const upToDate = existsSync(copyPath) && readFileSync(copyPath).equals(readFileSync(originalPath));
  if (!upToDate) {
    mkdirSync(copyFolder, { recursive: true });
    copyFileSync(originalPath, copyPath);
  }
  return copyPath;
}

/**
 * Load one compiled contract (cached after the first call).
 * @param {string} contractName  one of CONTRACT_NAMES_IN_DEPLOY_ORDER
 */
export async function loadCompiledContract(contractName) {
  if (!CONTRACT_NAMES_IN_DEPLOY_ORDER.includes(contractName)) {
    throw new TypeError(`"${contractName}" is not a CryptoSure contract. Known: ${CONTRACT_NAMES_IN_DEPLOY_ORDER.join(', ')}.`);
  }
  if (loadedContracts.has(contractName)) return loadedContracts.get(contractName);

  const assetsFolder = assertContractIsCompiledWithKeys(contractName);
  const module = await import(pathToFileURL(refreshLocalCopyOfContractModule(contractName, assetsFolder)).href);

  // Midnight.js 5 takes a "CompiledContract": the class, plus witnesses, plus
  // where its keys and zkir live.
  const compiledContract = CompiledContract.make(contractName, module.Contract).pipe(
    CompiledContract.withWitnesses(WITNESSES),
    CompiledContract.withCompiledFileAssets(assetsFolder)
  );

  const loaded = { name: contractName, module, compiledContract, assetsFolder };
  loadedContracts.set(contractName, loaded);
  return loaded;
}

/** The names of the circuits a contract has proving keys for (from build/<Name>/keys). */
export function provableCircuitNames(contractName) {
  const keysFolder = path.join(assertContractIsCompiledWithKeys(contractName), 'keys');
  return readdirSync(keysFolder).filter((fileName) => fileName.endsWith('.prover')).map((fileName) => fileName.replace(/\.prover$/, ''));
}

const sha256FileHex = (filePath) => createHash('sha256').update(readFileSync(filePath)).digest('hex');

/**
 * Read and verify the compiled artifact manifest for one contract.
 *
 * Compact 0.36+ writes build/<Name>/compiler/contract-manifest.json containing
 * the SHA-256 hash and byte size of every output file (JS, ZKIR, prover keys,
 * verifier keys). Recording the manifest's own SHA-256 plus each circuit's
 * verifier-key SHA-256 in deployments/<network>.json lets any verifier confirm
 * that a build archive matches the exact artifacts deployed on-chain.
 *
 * Integrity check (runs before any transaction):
 *   - every .verifier file listed in the manifest exists and its on-disk
 *     SHA-256 matches the manifest
 *   - every .prover and .bzkir file listed in the manifest exists with the
 *     expected byte size (catches accidental --skip-zk or truncated keys
 *     without re-hashing ~1 GB of prover keys on every command)
 *
 * @param {string} contractName
 * @param {string} [buildFolder]  defaults to BUILD_FOLDER (injectable for tests)
 * @returns {{manifestSha256: string, compilerCommit: string|null, verifierKeySha256: Record<string, string>}}
 */
export function readContractArtifactManifest(contractName, buildFolder = BUILD_FOLDER) {
  const contractFolder = path.join(buildFolder, contractName);
  const manifestPath = path.join(contractFolder, 'compiler', 'contract-manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Compiled artifact manifest missing for "${contractName}" (${manifestPath}).\n` +
      'Next step: run "npm run compile" in the repository root so full keys and manifests are generated.'
    );
  }
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');

  // Verify every listed ZKIR binary exists with the recorded size.
  for (const [fileName, entry] of Object.entries(manifest.zkir ?? {})) {
    if (entry?.type !== 'file' || !fileName.endsWith('.bzkir')) continue;
    const filePath = path.join(contractFolder, 'zkir', fileName);
    if (!existsSync(filePath)) {
      throw new Error(`Artifact mismatch for "${contractName}": zkir/${fileName} is missing (was --skip-zk run?).`);
    }
    const actualSize = statSync(filePath).size;
    if (actualSize !== entry.size) {
      throw new Error(`Artifact mismatch for "${contractName}": zkir/${fileName} is ${actualSize} bytes, manifest says ${entry.size}.`);
    }
  }

  // Verify every listed prover key exists with its recorded size, and hash
  // every verifier key on disk against the manifest hash.
  const verifierKeySha256 = {};
  const keyEntries = Object.entries(manifest.keys ?? {}).filter(([, entry]) => entry?.type === 'file').sort(([a], [b]) => a.localeCompare(b));
  for (const [fileName, entry] of keyEntries) {
    const filePath = path.join(contractFolder, 'keys', fileName);
    if (!existsSync(filePath)) {
      throw new Error(`Artifact mismatch for "${contractName}": keys/${fileName} is missing (was --skip-zk run?).`);
    }
    const actualSize = statSync(filePath).size;
    if (actualSize !== entry.size) {
      throw new Error(`Artifact mismatch for "${contractName}": keys/${fileName} is ${actualSize} bytes, manifest says ${entry.size}.`);
    }
    if (fileName.endsWith('.verifier')) {
      const actualHash = sha256FileHex(filePath);
      if (actualHash !== entry.hash) {
        throw new Error(
          `Artifact mismatch for "${contractName}": keys/${fileName} SHA-256 (${actualHash}) does not match contract-manifest.json (${entry.hash}).`
        );
      }
      verifierKeySha256[fileName.replace(/\.verifier$/, '')] = actualHash;
    }
  }
  if (Object.keys(verifierKeySha256).length === 0) {
    throw new Error(`Artifact manifest for "${contractName}" lists no .verifier keys (was it compiled with --skip-zk?).`);
  }

  return {
    manifestSha256,
    compilerCommit: manifest['compiler-commit'] ?? null,
    verifierKeySha256
  };
}

/**
 * Compare a deployment record's recorded artifact hashes against the current
 * build/ folder. Contracts deployed before manifest recording existed have no
 * manifestSha256 and are skipped cleanly (checkedCount counts only those with
 * recorded hashes).
 *
 * @param {object} record
 * @param {string} [buildFolder]
 * @returns {{checkedCount: number, mismatches: Array<{contractName: string, recordedManifestSha256: string, currentManifestSha256: string, changedVerifierKeys: string[]}>}}
 */
export function checkDeploymentRecordAgainstBuild(record, buildFolder = BUILD_FOLDER) {
  let checkedCount = 0;
  const mismatches = [];
  for (const [contractName, entry] of Object.entries(record.contracts ?? {})) {
    if (!entry?.manifestSha256) continue;
    checkedCount += 1;
    const current = readContractArtifactManifest(contractName, buildFolder);
    if (current.manifestSha256 !== entry.manifestSha256) {
      const recordedKeys = entry.verifierKeySha256 ?? {};
      const allCircuits = new Set([...Object.keys(recordedKeys), ...Object.keys(current.verifierKeySha256)]);
      const changedVerifierKeys = [...allCircuits].filter((circuit) => recordedKeys[circuit] !== current.verifierKeySha256[circuit]).sort();
      mismatches.push({
        contractName,
        recordedManifestSha256: entry.manifestSha256,
        currentManifestSha256: current.manifestSha256,
        changedVerifierKeys
      });
    }
  }
  return { checkedCount, mismatches };
}
