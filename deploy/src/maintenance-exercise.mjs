// ============================================================================
// maintenance-exercise.mjs — the pure, testable helpers of the key exercise
// ============================================================================
// Everything exercise-maintenance-key.mjs does that does NOT itself send a
// transaction, kept apart so tests can import it: loading verifier key bytes
// off disk, decoding the chain's maintenance authority and the presence of a
// verifier key from a decoded contract state. Public values only — no
// secret ever passes through here.
// ============================================================================

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { BUILD_FOLDER } from './config.mjs';

// The ASCII tag the runtime puts in front of a verifying key inside a
// maintenance authority committee entry (seen on the indexer and in the
// decoded contract state alike).
const VERIFYING_KEY_TAG = 'midnight:signature-verifying-key[v1]:';

/**
 * The verifier key bytes of one compiled circuit, exactly as the insert
 * transaction takes them. Pure file loading, no network.
 */
export function loadVerifierKeyBytes(contractName, circuitId) {
  const keyFile = path.join(BUILD_FOLDER, contractName, 'keys', `${circuitId}.verifier`);
  let bytes;
  try {
    bytes = readFileSync(keyFile);
  } catch {
    throw new Error(`No verifier key file at ${keyFile}.\nNext step: check the contract and circuit names; the keys live under build/<Contract>/keys/.`);
  }
  return new Uint8Array(bytes);
}

/**
 * One committee entry as lowercase hex, with the runtime's tag stripped if
 * present. Entries arrive as byte arrays; some shapes tag the key, some
 * carry it bare — both decode to the same 64-hex key.
 */
export function verifyingKeyHexOfCommitteeEntry(entry) {
  // The runtime's decoded ContractState hands each member over as
  // `{ tag: 'schnorr', value: '<64 hex>' }` — the hex is the key itself.
  if (entry && typeof entry === 'object' && !(entry instanceof Uint8Array) && typeof entry.value === 'string') {
    return entry.value.toLowerCase();
  }
  const raw = entry instanceof Uint8Array ? entry : new Uint8Array(entry);
  const text = Buffer.from(raw.slice(0, VERIFYING_KEY_TAG.length)).toString('latin1');
  const hex = Buffer.from(raw).toString('hex');
  return text === VERIFYING_KEY_TAG ? hex.slice(VERIFYING_KEY_TAG.length * 2) : hex;
}

/**
 * The verifying keys the chain records as one contract's maintenance
 * authority, as lowercase hex strings, from the runtime's decoded
 * ContractState. Public values only.
 */
export function authorityVerifyingKeysHex(contractState) {
  const keys = [];
  for (const member of contractState.maintenanceAuthority.committee) {
    keys.push(verifyingKeyHexOfCommitteeEntry(member));
  }
  return keys;
}

/** The contract's decoded on-chain state, read through the public data provider. */
export async function readChainContractState(publicDataProvider, contractAddress) {
  const read = await publicDataProvider.queryContractState(contractAddress);
  if (read === null) {
    throw new Error(`The indexer knows no contract at ${contractAddress}.\nNext step: check the deployment record belongs to this network and the indexer is caught up.`);
  }
  return read.contractState.deserialize({ v9: ContractState });
}

/** Whether the circuit currently carries a verifier key on-chain, plus the bytes when it does. */
export function verifierKeyOnChain(contractState, circuitId) {
  const operation = contractState.operation(circuitId);
  if (operation === undefined || operation === null) return { present: false, bytes: null };
  const key = operation.verifierKey;
  if (key === undefined || key === null || key.length === 0) return { present: false, bytes: null };
  return { present: true, bytes: new Uint8Array(key) };
}

export const sha256Hex = (bytes) => createHash('sha256').update(Buffer.from(bytes)).digest('hex');

/** Which circuits differ between the chain and build/, with both hashes. */
export function planUpgrade(chainState, contractName, circuitIds) {
  return circuitIds.flatMap((circuitId) => {
    const buildBytes = loadVerifierKeyBytes(contractName, circuitId);
    const onChain = verifierKeyOnChain(chainState, circuitId);
    const oldHash = onChain.present ? sha256Hex(onChain.bytes) : null;
    const newHash = sha256Hex(buildBytes);
    return oldHash === newHash ? [] : [{ circuitId, oldHash, newHash, buildBytes, presentOnChain: onChain.present }];
  });
}
