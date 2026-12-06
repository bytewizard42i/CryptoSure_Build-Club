// ============================================================================
// upgrade-verifier-keys.test.mjs — offline test of the upgrade plan
// ============================================================================
// planUpgrade() decides which circuits to touch by comparing key bytes. It
// must leave matching keys alone, replace differing ones, and insert
// absent ones — against real build/ key files and a fake chain state.
// ============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadVerifierKeyBytes, planUpgrade } from '../src/maintenance-exercise.mjs';

const fakeChainState = (keysByCircuit) => ({ operation: (circuitId) => (circuitId in keysByCircuit ? { verifierKey: keysByCircuit[circuitId] } : undefined) });

test('planUpgrade: same bytes -> nothing; different bytes -> replace; absent -> insert', () => {
  const rotate = loadVerifierKeyBytes('PolicyBinder', 'rotate_binding');
  const bind = loadVerifierKeyBytes('PolicyBinder', 'bind_policy');
  const tampered = Uint8Array.from(rotate); tampered[10] ^= 0xff;
  const plan = planUpgrade(fakeChainState({ rotate_binding: tampered, bind_policy: bind }), 'PolicyBinder', ['bind_policy', 'rotate_binding', 'retire']);
  assert.deepEqual(plan.map((step) => [step.circuitId, step.presentOnChain]), [['rotate_binding', true], ['retire', false]]);
  assert.equal(plan[0].oldHash !== plan[0].newHash, true);
  assert.equal(plan[1].oldHash, null);
  assert.deepEqual(plan[0].buildBytes, rotate);
});
