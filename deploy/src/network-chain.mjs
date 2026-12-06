// ============================================================================
// network-chain.mjs — the compiled contracts, run on a REAL Midnight network
// ============================================================================
// WHAT THIS IS
//   The network twin of protocol/local-chain.mjs. It offers the same small
//   set of operations (deploy, call, publicLedger, pureCircuits, now), so the
//   protocol code written for the local stand-in (protocol/clearance.mjs,
//   protocol/bind-policy.mjs) runs UNCHANGED against a network. That file's
//   header names this as the intended seam.
//
// WHAT IS DIFFERENT FROM THE LOCAL STAND-IN
//   - Every deploy and every call is a real transaction: the circuit is run
//     locally, a zero-knowledge proof is produced by the proof server, the
//     wallet pays the fee in DUST, the node receives it, and we wait until
//     the INDEXER reports it in a block. Each takes tens of seconds.
//   - call() also returns the transaction id and block height.
//   - publicLedger() must stay synchronous (the protocol code calls it that
//     way), so this class keeps a cached copy of each contract's public state
//     and refreshes ALL of them from the indexer after every call it makes.
//   - `now` is the computer's clock minus a small safety margin. Contracts
//     assert "issued_at is not in the future" against the BLOCK's time, and
//     our clock may run slightly ahead of the chain's.
//   - There is no advanceTime(): nobody can move a real chain's clock.
//
// HOW AN ACTOR'S PRIVATE INPUTS REACH THE WITNESSES
//   Midnight.js reads private state from the private-state provider under an
//   id. Before each call we store the caller's private inputs under one fixed
//   id for that contract, then make the call with that id. Calls are made one
//   at a time, so one slot is enough.
//
// REFERENCES (installed type definitions)
//   @midnight-ntwrk/midnight-js-contracts: deployContract,
//     createCircuitCallTxInterface, TxFailedError (README "Handling Errors")
//   @midnight-ntwrk/midnight-js-contracts README "State Queries": decode a
//     contract state with YOUR OWN runtime's ContractState.
//
// IDEAS, NOT BUILT
//   IDEA: submit independent calls in parallel (needs several DUST coins).
//   IDEA: retry a call once when the node rejects it for a stale state.
// ============================================================================

import { ContractState, encodeContractAddress, signatureVerifyingKey } from '@midnight-ntwrk/compact-runtime';
import { createCircuitCallTxInterface, deployContract } from '@midnight-ntwrk/midnight-js-contracts';
// The SAME error class the protocol code catches, so `instanceof` works there.
// (Importing this file also loads the repository root's copy of the Compact
// runtime; that copy is not used for anything here.)
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ContractRejectedError } from '../../protocol/local-chain.mjs';
import { loadCompiledContract } from './compiled-contracts.mjs';

export { ContractRejectedError };

// The slot in the private-state database that holds "whoever is calling now".
const CALLER_PRIVATE_STATE_ID = 'cryptosure-current-caller';

// How far behind the computer's clock `now` is reported (see header).
const CLOCK_SAFETY_MARGIN_SECONDS = 30;

// A contract `assert` that fails while the circuit runs locally arrives
// wrapped by the runtime as "... failed assert: <the contract's sentence>".
const FAILED_ASSERT_PATTERN = /failed assert:\s*/i;

// ----------------------------------------------------------------------------
// The block-write limit: explain it once, never retry it
// ----------------------------------------------------------------------------
// A Midnight node refuses an oversized transaction AT VALIDATION with
// "1010: Invalid Transaction: Transaction would exhaust the block limits".
// That is the per-block `bytesWritten` budget (50,000), NOT a per-account
// rate limit: the account throttle cannot even apply here, because our
// transactions reach the node unsigned and the throttle skips unsigned
// ones. The same transaction is the same size every time, so retrying can
// only produce the same refusal — an earlier version of this file retried
// it fifteen times (~15 minutes) on the mistaken diagnosis that it was
// throttling. The mentor review of 4b06936 measured that; deploy/THROTTLE.md
// has the corrected numbers. The right answer is to fail at once, saying
// what the limit is and what to do.
const BLOCK_LIMIT_REJECTION_PATTERN = /exhaust the block limits/i;

/** Every message in an error's cause chain, concatenated, for pattern checks. */
function deepErrorText(error) {
  const parts = [];
  for (let current = error; current; current = current.cause) {
    if (current.message) parts.push(String(current.message));
  }
  return parts.join(' | ');
}

/** The block-limit refusal, identifiable at a call site (its cause is the node's error). */
export class BlockLimitRejectionError extends Error {}

// A marker written beside the private-state database for the span between
// "deploy sent with the maintenance key" and "stored copy removed". If a
// run finds it, a previous run died inside that span and the key MAY be in
// the database against an address nobody recorded (second mentor review,
// 5d). The store cannot list its keys, so the only safe answer is to drop
// the whole database: it holds nothing that is needed between runs — caller
// state is removed after every call and the key file is the only key copy.
const MAINTENANCE_KEY_IN_FLIGHT_FILE = 'maintenance-key-in-flight.json';

function refuseIfMaintenanceKeyInFlight(databaseFolder) {
  const marker = path.join(databaseFolder, MAINTENANCE_KEY_IN_FLIGHT_FILE);
  if (!existsSync(marker)) return;
  const { contractName, startedAt } = JSON.parse(readFileSync(marker, 'utf8'));
  throw new Error(
    `A previous deploy of ${contractName} (started ${startedAt}) was interrupted after the maintenance key may have been ` +
    `stored in the private-state database, and before the stored copy was removed.\n` +
    `Next step: delete the database folder ${path.join(databaseFolder, 'midnight-level-db')} and the marker ${marker}, ` +
    `then run again. Nothing needed between runs lives in that database; the maintenance key file is the only copy that matters.`
  );
}

// Remove the SDK's stored copy of the maintenance key and confirm it is gone.
async function removeMaintenanceKeyCopy(privateStateProvider, contractAddress, contractName) {
  await privateStateProvider.removeSigningKey(contractAddress);
  const stillStored = await privateStateProvider.getSigningKey(contractAddress);
  if (stillStored !== null && stillStored !== undefined) {
    throw new Error(
      `The maintenance key for ${contractName} could not be removed from the private-state database.\n` +
      'Next step: check the store under deploy/.local-state; the on-disk copy must not remain.'
    );
  }
}

// Remove the caller's private state after a call and confirm it is gone.
// Called from `finally`. If this throws while the call itself also failed,
// this error wins — a secret left on disk matters more than a refused call.
async function forgetCallerState(callerStates, callLabel) {
  await callerStates.remove(CALLER_PRIVATE_STATE_ID);
  const stillStored = await callerStates.get(CALLER_PRIVATE_STATE_ID);
  if (stillStored !== null && stillStored !== undefined) {
    throw new Error(
      `The caller's private state for ${callLabel} could not be removed from the private-state database.\n` +
      'Next step: check the store under deploy/.local-state; a role key or recovery secret must not remain there.'
    );
  }
}

/**
 * Run `operation` exactly ONCE. If it fails with the "exhaust the block
 * limits" refusal, throw a BlockLimitRejectionError that explains what the
 * limit really is and where the remedy lives — keeping the node's error as
 * `cause` so nothing is hidden. Any other error passes through untouched.
 */
export async function withBlockLimitDiagnosis(label, operation) {
  try {
    return await operation();
  } catch (error) {
    if (!BLOCK_LIMIT_REJECTION_PATTERN.test(deepErrorText(error))) throw error;
    throw new BlockLimitRejectionError(
      `The node refused ${label} at validation: "1010: Invalid Transaction: Transaction would exhaust the block limits".\n` +
      'Retrying cannot help: the same transaction is the same size every time. This is the per-block `bytesWritten`\n' +
      'limit (50,000), not rate limiting. For a deploy the usual cause is too many exported circuits, since each one\n' +
      'adds a verifier key to the deploy transaction.\n' +
      'Next step: see deploy/THROTTLE.md (merge near-duplicate circuits, or deploy with fewer keys and insert the\n' +
      'rest by maintenance transactions).',
      { cause: error }
    );
  }
}

function contractRejectionMessage(error) {
  return String(error?.message ?? error).replace(/^.*failed assert:\s*/is, '').trim();
}

// Walk an error's `cause` chain looking for a failed contract assert.
function findFailedAssert(error) {
  for (let current = error, depth = 0; current != null && depth < 8; current = current.cause, depth += 1) {
    if (FAILED_ASSERT_PATTERN.test(String(current.message ?? current))) return current;
  }
  return null;
}

export class NetworkChain {
  #providerFactory;
  // address -> { name, loaded contract, cached public ledger }
  #deployed = new Map();
  #onTransaction;

  /** Every transaction this object has sent, in order: what a block explorer would show. */
  transcript = [];

  /**
   * @param {{providerFactory: object, onTransaction?: (entry: object) => void}} input
   *        providerFactory from providers.mjs createProviderFactory()
   */
  constructor({ providerFactory, onTransaction = () => {} }) {
    this.#providerFactory = providerFactory;
    this.#onTransaction = onTransaction;
  }

  /** "Now" in unix seconds, as safe to hand to a contract (see header). */
  get now() {
    return Math.floor(Date.now() / 1000) - CLOCK_SAFETY_MARGIN_SECONDS;
  }

  /** The value a contract stores or receives when it refers to another contract. */
  static contractReference(address) {
    return { bytes: encodeContractAddress(address) };
  }

  /** The pure helper circuits of a contract that need not be deployed yet. */
  static async pureCircuitsOf(contractName) {
    return (await loadCompiledContract(contractName)).module.pureCircuits;
  }

  #entry(address) {
    const entry = this.#deployed.get(address);
    if (entry === undefined) throw new TypeError(`This program has no contract at address ${address}.`);
    return entry;
  }

  // address -> compiled module, for every contract we know, so a call that
  // reaches into another contract can find its code.
  #modulesByAddress() {
    return new Map([...this.#deployed].map(([address, entry]) => [address, entry.loaded.module]));
  }

  #providersFor(entry) {
    return this.#providerFactory.withContractModules(this.#providerFactory.forContract(entry.loaded), this.#modulesByAddress());
  }

  #record(entry) {
    this.transcript.push(entry);
    this.#onTransaction(entry);
  }

  /**
   * Deploy one contract. Returns its address and the deploy transaction.
   * Every CryptoSure contract's constructor takes one argument: the first
   * admin's role key.
   *
   * `maintenanceSigningKey` is the contract maintenance authority key
   * (maintenance-key.mjs). When one is supplied the SDK's stored copy is
   * REMOVED from the private-state database straight after the deploy —
   * the key file must stay the only copy — and getSigningKey is checked
   * to confirm the removal landed. When undefined (the local rehearsal
   * chain) the SDK samples and stores a key, as before.
   */
  async deploy(contractName, maintenanceSigningKey, ...constructorArguments) {
    const loaded = await loadCompiledContract(contractName);
    const providers = this.#providerFactory.forContract(loaded);
    const inFlightMarker = path.join(this.#providerFactory.databaseFolder, MAINTENANCE_KEY_IN_FLIGHT_FILE);
    if (maintenanceSigningKey !== undefined) {
      // The SDK will store the key against the new address (submitLedger9DeployTx
      // always does), and the address is only known once the deploy returns.
      // If this process died in between, the key would be stranded in the
      // database against a contract with no record. The marker makes the
      // next run notice (refuseIfMaintenanceKeyInFlight).
      refuseIfMaintenanceKeyInFlight(this.#providerFactory.databaseFolder);
      writeFileSync(inFlightMarker, JSON.stringify({ contractName, startedAt: new Date().toISOString() }));
    }
    let deployed;
    try {
      deployed = await withBlockLimitDiagnosis(`deploy ${contractName}`, () => deployContract(providers, {
        compiledContract: loaded.compiledContract,
        // The constructor reads no witnesses; an empty private state is stored
        // so later calls have a slot to overwrite.
        privateStateId: CALLER_PRIVATE_STATE_ID,
        initialPrivateState: {},
        args: constructorArguments,
        // undefined is safe here: the SDK samples a key when none is given.
        signingKey: maintenanceSigningKey
      }));
    } finally {
      // Whether the deploy landed or threw, no copy of the maintenance key may
      // stay in the database. On success the address is known and its slot is
      // removed directly; on failure (or a crash) the sweep below finds it.
      if (maintenanceSigningKey !== undefined && deployed !== undefined) {
        await removeMaintenanceKeyCopy(providers.privateStateProvider, deployed.deployTxData.public.contractAddress, contractName);
        rmSync(inFlightMarker, { force: true });
      }
    }
    const { contractAddress, txId, blockHeight, status } = deployed.deployTxData.public;
    if (status !== 'SucceedEntirely') {
      throw new Error(`Deploying ${contractName} was included in block ${blockHeight} but did NOT succeed (status "${status}", tx ${txId}).`);
    }
    this.#deployed.set(contractAddress, { name: contractName, loaded, ledger: null });
    await this.refreshPublicLedger(contractAddress);
    const entry = { kind: 'deploy', contract: contractName, address: contractAddress, transactionId: txId, blockHeight };
    this.#record(entry);
    return {
      ...entry,
      // The PUBLIC verifying key of the authority the chain recorded. For an
      // SDK-sampled key this is how the deployment record learns it.
      maintenanceVerifyingKey: signatureVerifyingKey(deployed.deployTxData.private.signingKey).value
    };
  }

  /**
   * Tell this object about a contract that is ALREADY deployed (from the
   * deployment record). Confirms with the indexer that it exists.
   */
  async attach(contractName, address) {
    const loaded = await loadCompiledContract(contractName);
    this.#deployed.set(address, { name: contractName, loaded, ledger: null });
    await this.refreshPublicLedger(address);
  }

  /** Re-read one contract's public state from the indexer into the cache. */
  async refreshPublicLedger(address) {
    const entry = this.#entry(address);
    const read = await this.#providerFactory.shared.publicDataProvider.queryContractState(address);
    if (read === null) {
      throw new Error(
        `The indexer knows no contract at ${address} (expected ${entry.name}).\n` +
        'Next step: check that deployments/<network>.json belongs to this network and that the indexer is caught up.'
      );
    }
    // Decoded with deploy/'s own runtime copy, the one the contract module uses.
    entry.ledger = entry.loaded.module.ledger(read.contractState.deserialize({ v9: ContractState }).data);
    return entry.ledger;
  }

  async #refreshAllPublicLedgers() {
    for (const address of this.#deployed.keys()) await this.refreshPublicLedger(address);
  }

  /**
   * Run one circuit of one contract as one actor, as a real transaction.
   *
   * @param {string} address            where the contract is deployed
   * @param {object} actorPrivateState  the caller's private inputs (see witnesses.mjs)
   * @param {string} circuitName        the exported circuit to run
   * @returns {{result: any, callTrace: string[], transactionId: string, blockHeight: number}}
   * @throws ContractRejectedError if a contract assert fails (nothing is sent)
   */
  async call(address, actorPrivateState, circuitName, ...circuitArguments) {
    const entry = this.#entry(address);
    const providers = this.#providersFor(entry);

    const callTransaction = createCircuitCallTxInterface(providers, entry.loaded.compiledContract, address, CALLER_PRIVATE_STATE_ID)[circuitName];
    if (callTransaction === undefined) throw new TypeError(`${entry.name} has no circuit named "${circuitName}".`);

    // The SDK reads the caller's private state from the private-state
    // database, so it has to be written there for the call — and that state
    // is a SECRET: the admin's or operator's role key, or during a rotation
    // the holder's recovery secret. It must not outlive the call. The slot
    // is removed in `finally`, whatever the call did, and the removal is
    // checked (second mentor review, finding 1).
    const callerStates = providers.privateStateProvider.forContract(address);
    await callerStates.set(CALLER_PRIVATE_STATE_ID, actorPrivateState);
    let finalized;
    try {
      finalized = await withBlockLimitDiagnosis(`${entry.name}.${circuitName}`, () => callTransaction(...circuitArguments));
    } catch (error) {
      // The block-limit diagnosis is already the message a person needs;
      // rethrow it as-is. The node's error is still reachable via `cause`.
      if (error instanceof BlockLimitRejectionError) throw error;
      const failedAssert = findFailedAssert(error);
      if (failedAssert !== null) throw new ContractRejectedError(contractRejectionMessage(failedAssert));
      // Anything else (no DUST, proof server down, node refused) is NOT the
      // contract saying no. Say which call it was and keep the cause.
      throw new Error(`${entry.name}.${circuitName} could not be sent: ${error.message}`, { cause: error });
    } finally {
      await forgetCallerState(callerStates, `${entry.name}.${circuitName}`);
    }

    // The indexer reports how the chain judged the transaction. Anything
    // other than complete success means its effects did not (all) happen.
    if (finalized.public.status !== 'SucceedEntirely') {
      throw new Error(
        `${entry.name}.${circuitName} was included in block ${finalized.public.blockHeight} but did NOT succeed ` +
        `(status "${finalized.public.status}", tx ${finalized.public.txId}).`
      );
    }

    await this.#refreshAllPublicLedgers();
    const transcriptEntry = {
      kind: 'call',
      contract: entry.name,
      circuit: circuitName,
      address,
      transactionId: finalized.public.txId,
      blockHeight: finalized.public.blockHeight,
      status: finalized.public.status
    };
    this.#record(transcriptEntry);
    return {
      result: finalized.private.result,
      callTrace: this.#callTraceOf(finalized, entry, circuitName),
      transactionId: finalized.public.txId,
      blockHeight: finalized.public.blockHeight
    };
  }

  // Which circuits ran, across all contracts, as "Contract.circuit".
  // Midnight.js lists every contract call made while the circuit ran in
  // `calls`: cross-contract callees first, the circuit we called last.
  // Reference: @midnight-ntwrk/midnight-js-contracts, Ledger9CallResult.calls.
  #callTraceOf(finalized, entry, circuitName) {
    if (!Array.isArray(finalized.calls)) return [`${entry.name}.${circuitName}`];
    return finalized.calls.map((step) => `${this.#deployed.get(step.contractAddress)?.name ?? '?'}.${step.circuitId}`);
  }

  /** Read-only view of one contract's public ledger, as of the last refresh. */
  publicLedger(address) {
    const entry = this.#entry(address);
    if (entry.ledger === null) throw new Error(`The public state of ${entry.name} has not been read yet.`);
    return entry.ledger;
  }

  /** The pure helper circuits a contract exports (hashes and commitments). */
  pureCircuits(address) {
    return this.#entry(address).loaded.module.pureCircuits;
  }
}
