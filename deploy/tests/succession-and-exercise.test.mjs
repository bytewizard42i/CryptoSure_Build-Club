// ============================================================================
// succession-and-exercise.test.mjs — offline tests for the new tooling
// ============================================================================
// Pure helpers only, no network, throwaway folders in os.tmpdir():
//   - the deployment record's succession bookkeeping (records written
//     before succession existed stay valid)
//   - the verifier-key helpers of the maintenance exercise
//   - the holder kit's binderAddress rules
// ============================================================================

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { allBinderAddresses, completeSuccessionInRecord, createDeploymentRecord, isBinderAddress } from '../src/deployment-record.mjs';
import { loadVerifierKeyBytes, verifyingKeyHexOfCommitteeEntry } from '../src/maintenance-exercise.mjs';
import { saveBindingToHolderKit, loadOrCreateHolderKit } from '../src/holder-kit.mjs';

const hex = (seed) => seed.toString(16).padStart(64, '0');

function recordWithBinder(address) {
  const record = createDeploymentRecord({ networkName: 'local', deployerAddress: 'x', versions: {}, roleKeys: {}, maintenanceAuthority: { source: 'external-file', verifyingKey: null } });
  record.contracts.PolicyBinder = { address, deployTransactionId: 't', blockHeight: 1, deployedAt: 'd' };
  return record;
}

describe('deployment record succession bookkeeping', () => {
  test('a record without retiredBinders or pendingSuccession is valid and has just the active binder', () => {
    const record = recordWithBinder(hex(1));
    assert.deepEqual(allBinderAddresses(record), [hex(1)]);
    assert.equal(isBinderAddress(record, hex(1)), true);
    assert.equal(isBinderAddress(record, hex(2)), false);
  });

  test('completeSuccessionInRecord moves the active binder into retiredBinders and seats the successor', () => {
    const record = recordWithBinder(hex(1));
    record.pendingSuccession = { address: hex(2), deployTransactionId: 't2', blockHeight: 2, deployedAt: 'd2', steps: {} };
    completeSuccessionInRecord(record, { successorEntry: { address: hex(2), deployTransactionId: 't2', blockHeight: 2, deployedAt: 'd2' }, retireTransactionId: 'rt', retireBlockHeight: 3 });
    assert.equal(record.contracts.PolicyBinder.address, hex(2));
    assert.equal(record.pendingSuccession, undefined);
    assert.equal(record.retiredBinders.length, 1);
    assert.equal(record.retiredBinders[0].address, hex(1));
    assert.equal(record.retiredBinders[0].successorAddress, hex(2));
    assert.equal(record.retiredBinders[0].retireTransactionId, 'rt');
    assert.deepEqual(allBinderAddresses(record), [hex(1), hex(2)]);
  });

  test('completeSuccessionInRecord keeps the handover transactions under the retired binder instead of deleting them', () => {
    const record = recordWithBinder(hex(1));
    const steps = {
      'successor:set-clearance-registry': { transactionId: 'w1', blockHeight: 2, completedAt: 'c1' },
      'successor:define-cover-class:cover-standard': { transactionId: 'w2', blockHeight: 3, completedAt: 'c2' },
      'successor:set-predecessor': { transactionId: 'w3', blockHeight: 4, completedAt: 'c3' },
      'retire-predecessor': { transactionId: 'rt', blockHeight: 5, completedAt: 'c4' }
    };
    record.pendingSuccession = { address: hex(2), deployTransactionId: 't2', blockHeight: 2, deployedAt: 'd2', steps };
    completeSuccessionInRecord(record, { successorEntry: { address: hex(2), deployTransactionId: 't2', blockHeight: 2, deployedAt: 'd2' }, retireTransactionId: 'rt', retireBlockHeight: 5 });
    // Nothing pending any more, but every wiring transaction is still there.
    assert.equal(record.pendingSuccession, undefined);
    assert.deepEqual(record.retiredBinders[0].successionSteps, steps);
    // And it is a copy: the pending object going away cannot take it along.
    assert.notEqual(record.retiredBinders[0].successionSteps, steps);
    // The record survives a JSON round trip with the steps intact.
    assert.deepEqual(JSON.parse(JSON.stringify(record)).retiredBinders[0].successionSteps, steps);
  });

  test('a second succession stacks oldest-first', () => {
    const record = recordWithBinder(hex(1));
    record.pendingSuccession = { address: hex(2), steps: {} };
    completeSuccessionInRecord(record, { successorEntry: { address: hex(2), deployTransactionId: 't2', blockHeight: 2, deployedAt: 'd2' }, retireTransactionId: 'rt', retireBlockHeight: 3 });
    record.pendingSuccession = { address: hex(3), steps: {} };
    completeSuccessionInRecord(record, { successorEntry: { address: hex(3), deployTransactionId: 't3', blockHeight: 4, deployedAt: 'd3' }, retireTransactionId: 'rt2', retireBlockHeight: 5 });
    assert.deepEqual(allBinderAddresses(record), [hex(1), hex(2), hex(3)]);
    assert.equal(record.contracts.PolicyBinder.address, hex(3));
  });

  test('completing with nothing pending is a TypeError, not a silent write', () => {
    const record = recordWithBinder(hex(1));
    assert.throws(() => completeSuccessionInRecord(record, { successorEntry: { address: hex(2) }, retireTransactionId: 'r', retireBlockHeight: 1 }), TypeError);
    assert.equal(record.contracts.PolicyBinder.address, hex(1));
    assert.equal(record.retiredBinders, undefined);
  });
});

describe('verifier key helpers', () => {
  test('loadVerifierKeyBytes reads the real compiled key for PairReceipt.set_receipt_life', () => {
    const bytes = loadVerifierKeyBytes('PairReceipt', 'set_receipt_life');
    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.length > 100, `expected a real key, got ${bytes.length} bytes`);
  });

  test('loadVerifierKeyBytes names the file when the circuit is unknown', () => {
    assert.throws(() => loadVerifierKeyBytes('PairReceipt', 'no_such_circuit'), /set_receipt_life|no_such_circuit|verifier/);
  });

  test('verifyingKeyHexOfCommitteeEntry strips the runtime tag and passes bare keys through', () => {
    const key = 'aa'.repeat(32);
    const tagged = Buffer.concat([Buffer.from('midnight:signature-verifying-key[v1]:', 'latin1'), Buffer.from(key, 'hex')]);
    assert.equal(verifyingKeyHexOfCommitteeEntry(new Uint8Array(tagged)), key);
    assert.equal(verifyingKeyHexOfCommitteeEntry(new Uint8Array(Buffer.from(key, 'hex'))), key);
    // The shape the decoded chain state actually hands over (seen on the live local node).
    assert.equal(verifyingKeyHexOfCommitteeEntry({ tag: 'schnorr', value: key }), key);
  });
});

describe('holder kit binderAddress', () => {
  test('binderAddress round-trips and is validated as a 64-hex address', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'cryptosure-kit-test-'));
    try {
      loadOrCreateHolderKit(folder, 'test-holder');
      const binding = Object.fromEntries(['holderPk', 'recoveryPk', 'walletHash', 'bindingSalt', 'policyRef', 'bindingCommitment', 'bindingNullifier'].map((field, index) => [field, hex(index + 1)]));
      assert.throws(() => saveBindingToHolderKit(folder, 'test-holder', { ...binding, coverClass: 'cover-standard', binderAddress: 'not-hex' }), /binderAddress/);
      saveBindingToHolderKit(folder, 'test-holder', { ...binding, coverClass: 'cover-standard', binderAddress: hex(9) });
      const { kit } = loadOrCreateHolderKit(folder, 'test-holder');
      assert.equal(kit.binding.binderAddress, hex(9));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
