// ============================================================================
// binder-rotation-and-succession.test.mjs
// ============================================================================
// TWO FEATURES OF PolicyBinder, exercised end to end on the local stand-in:
//
//   ROTATION    a holder moves their binding to a NEW secret key using the
//               recovery secret they kept apart from the device — the old
//               secret key is never needed, so the device it was on may be
//               lost or stolen.
//
//   SUCCESSION  a binder that fills (or must be replaced) is retired in
//               favour of a successor. The successor is pointed back with
//               set_predecessor, so "one wallet, one binding" holds across
//               generations while old bindings keep proving where they are.
//
// The tests drive the contract circuits DIRECTLY (chain.call), the same way
// tests/contracts.test.mjs does, so they can supply exactly the private
// state a recovery kit would carry.
// ============================================================================

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ContractRejectedError, LocalChain } from '../protocol/local-chain.mjs';
import { deployAdditionalBinder } from '../protocol/program.mjs';
import { rotateHolderKey } from '../protocol/rotate-holder-key.mjs';
import { createHolder } from '../protocol/clearance.mjs';
import { padTo32Bytes, random32Bytes } from '../protocol/encoding.mjs';
import { ALL_CHECKS, freshProgram, givePasses, holderFor } from './helpers.mjs';

const refuses = (promise, messagePattern) => assert.rejects(promise, (error) => error instanceof ContractRejectedError && messagePattern.test(error.message));
const grant = (program, ticket, profile) =>
  program.chain.call(program.addresses.ClearanceRegistry, {}, 'grant_clearance', ticket, padTo32Bytes(profile), BigInt(program.chain.now));

// A wallet+holder fully cleared for `profile`, then bound to `coverClass`
// on `binder` (default: the program's own PolicyBinder). Returns everything
// a recovery kit would hold.
async function clearedAndBoundHolder({ program, subjectId = 'mei-lin-zhao', profile = 'standard', coverClass = 'cover-standard', binder }) {
  const target = binder ?? program.addresses.PolicyBinder;
  const { holder } = holderFor(program, subjectId);
  await givePasses(program, holder, ALL_CHECKS);
  await grant(program, holder.ticket, profile);
  const pure = program.chain.pureCircuits(target);
  const policyRef = random32Bytes();
  const bindingSalt = random32Bytes();
  const coverClassBytes = padTo32Bytes(coverClass);
  await program.chain.call(target, { ...holder.privateState, bindingSalt }, 'bind_policy', holder.ticket, coverClassBytes, policyRef);
  const bindingCommitment = pure.commit_binding(
    { holderPk: holder.holderPublicKey, walletHash: holder.privateState.walletHash, policyRef, coverClass: coverClassBytes, recoveryPk: holder.recoveryPk },
    bindingSalt
  );
  return { program, holder, binder: target, pure, policyRef, coverClass, coverClassBytes, bindingSalt, bindingCommitment };
}

// The arguments rotateHolderKey needs, from a boundHolder() result.
const kitFor = (bound, overrides = {}) => ({
  priorHolderPk: bound.holder.holderPublicKey,
  walletHash: bound.holder.privateState.walletHash,
  policyRef: bound.policyRef,
  coverClass: bound.coverClass,
  priorBindingSalt: bound.bindingSalt,
  recoverySecret: bound.holder.recoverySecret,
  newSecretKey: random32Bytes(),
  nextRecoverySecret: random32Bytes(),
  ...overrides
});

// prove_binding as one holder key: the device's routine private state.
const prove = (program, binder, { secretKey, walletHash, bindingSalt, recoveryPk }, coverClassBytes, policyRef) =>
  program.chain.call(binder, { secretKey, walletHash, bindingSalt, recoveryPk }, 'prove_binding', coverClassBytes, policyRef);

// rotateHolderKey against a SPECIFIC binder (not the program default).
async function rotateOn(program, binder, kit) {
  const pure = program.chain.pureCircuits(binder);
  const nextRecoveryPk = pure.derive_recovery_key(kit.nextRecoverySecret);
  const newHolderPk = pure.derive_holder_key(kit.newSecretKey);
  const bindingSalt = random32Bytes();
  const coverClassBytes = padTo32Bytes(kit.coverClass);
  const state = {
    secretKey: kit.newSecretKey,
    walletHash: kit.walletHash,
    priorHolderPk: kit.priorHolderPk,
    priorBindingSalt: kit.priorBindingSalt,
    recoverySecret: kit.recoverySecret,
    nextRecoveryPk,
    bindingSalt
  };
  const newPrivateState = { secretKey: kit.newSecretKey, walletHash: kit.walletHash, bindingSalt, recoveryPk: nextRecoveryPk };
  const commitment = pure.commit_binding(
    { holderPk: newHolderPk, walletHash: kit.walletHash, policyRef: kit.policyRef, coverClass: coverClassBytes, recoveryPk: nextRecoveryPk },
    bindingSalt
  );
  const nullifier = pure.derive_binding_nullifier(kit.walletHash, pure.derive_binding_key(kit.newSecretKey));
  await program.chain.call(binder, state, 'rotate_binding', coverClassBytes, kit.policyRef);
  return {
    privateState: newPrivateState,
    holderRecord: { holderPk: newHolderPk, recoverySecret: kit.nextRecoverySecret, recoveryPk: nextRecoveryPk, walletHash: kit.walletHash, policyRef: kit.policyRef, coverClass: kit.coverClass, bindingSalt, bindingCommitment: commitment, bindingNullifier: nullifier }
  };
}

const STRANGER = { secretKey: random32Bytes() };
const walletW_hash = (bound) => bound.holder.privateState.walletHash;

describe('rotate_binding: moving a binding to a new holder key', () => {
  test('after a correct rotation the new key proves and the old key is released', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    const rotated = await rotateOn(program, bound.binder, kitFor(bound));

    assert.equal((await prove(program, bound.binder, rotated.privateState, bound.coverClassBytes, bound.policyRef)).result, true);
    const oldKeyStillKnowsTheBinding = { secretKey: bound.holder.privateState.secretKey, walletHash: bound.holder.privateState.walletHash, bindingSalt: bound.bindingSalt, recoveryPk: bound.holder.recoveryPk };
    await refuses(prove(program, bound.binder, oldKeyStillKnowsTheBinding, bound.coverClassBytes, bound.policyRef), /has been released/);
  });

  test('the wrong recovery secret finds no binding to rotate', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    await refuses(rotateOn(program, bound.binder, kitFor(bound, { recoverySecret: random32Bytes() })), /no such binding/);
    // And the real binding is untouched: the old key still proves it.
    const state = { secretKey: bound.holder.privateState.secretKey, walletHash: bound.holder.privateState.walletHash, bindingSalt: bound.bindingSalt, recoveryPk: bound.holder.recoveryPk };
    assert.equal((await prove(program, bound.binder, state, bound.coverClassBytes, bound.policyRef)).result, true);
  });

  test('a thief holding the old secret key and all device data cannot rotate without the recovery secret', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    // Everything the device held: secret key, wallet hash, salts, public keys.
    const looted = {
      secretKey: bound.holder.privateState.secretKey,
      walletHash: bound.holder.privateState.walletHash,
      priorHolderPk: bound.holder.holderPublicKey,
      priorBindingSalt: bound.bindingSalt,
      recoverySecret: random32Bytes(),   // the one thing they do NOT have
      nextRecoveryPk: random32Bytes(),
      bindingSalt: random32Bytes()
    };
    await refuses(program.chain.call(bound.binder, looted, 'rotate_binding', bound.coverClassBytes, bound.policyRef), /no such binding/);
  });

  test('the same old binding cannot be rotated twice', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    await rotateOn(program, bound.binder, kitFor(bound));
    // Replaying the same kit: the old commitment is now in releasedBindings.
    await refuses(rotateOn(program, bound.binder, kitFor(bound)), /has been released/);
  });

  test('after rotation the new key cannot bind the same wallet again', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    const newSecretKey = random32Bytes();
    await rotateOn(program, bound.binder, kitFor(bound, { newSecretKey }));
    // The new key needs its own ticket for the same wallet, fully cleared
    // again, before bind_policy even reaches the nullifier check.
    const newHolder = createHolder(program, { subjectId: bound.holder.subjectId, wallet: bound.holder.wallet, secretKey: newSecretKey, recoverySecret: random32Bytes() });
    await givePasses(program, newHolder, ALL_CHECKS);
    await grant(program, newHolder.ticket, 'standard');
    await refuses(
      program.chain.call(bound.binder, { ...newHolder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', newHolder.ticket, bound.coverClassBytes, random32Bytes()),
      /already bound/
    );
  });

  test('rotation works for a caller who never had the old secret key', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    // Everything rotateHolderKey is given is public data plus the kit's
    // secrets — no old secretKey field exists to pass.
    const rotated = await rotateHolderKey(program, undefined, kitFor(bound));
    assert.equal(rotated.rotated, true);
    assert.equal((await prove(program, bound.binder, rotated.privateState, bound.coverClassBytes, bound.policyRef)).result, true);
  });

  test('a second rotation needs the NEXT recovery secret, not the first', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    const first = await rotateOn(program, bound.binder, kitFor(bound));

    // Rotating again with the FIRST recovery secret: the new binding sealed
    // the next recovery key, so the old secret opens nothing.
    await refuses(rotateOn(program, bound.binder, {
      ...kitFor(bound),
      priorHolderPk: first.holderRecord.holderPk,
      priorBindingSalt: first.holderRecord.bindingSalt,
      recoverySecret: bound.holder.recoverySecret
    }), /no such binding/);

    // With the NEXT recovery secret it works, and the newest key proves.
    const second = await rotateOn(program, bound.binder, {
      ...kitFor(bound),
      priorHolderPk: first.holderRecord.holderPk,
      priorBindingSalt: first.holderRecord.bindingSalt,
      recoverySecret: first.holderRecord.recoverySecret
    });
    assert.equal((await prove(program, bound.binder, second.privateState, bound.coverClassBytes, bound.policyRef)).result, true);
    await refuses(prove(program, bound.binder, first.privateState, bound.coverClassBytes, bound.policyRef), /has been released/);
  });

  test('an admin release of the NEW binding stops it proving', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    const rotated = await rotateOn(program, bound.binder, kitFor(bound));
    await program.chain.call(bound.binder, program.admin, 'release_binding', rotated.holderRecord.bindingNullifier, rotated.holderRecord.bindingCommitment);
    await refuses(prove(program, bound.binder, rotated.privateState, bound.coverClassBytes, bound.policyRef), /has been released/);
  });

  test('rotating to the SAME holder key is refused', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    await refuses(rotateOn(program, bound.binder, kitFor(bound, { newSecretKey: bound.holder.privateState.secretKey })), /same as the old one/);
  });

  test('re-using the recovery secret just spent as the NEXT recovery secret is refused', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    // The recovery secret is revealed to the prover the moment it is used
    // (it opens the old commitment). Sealing the SAME secret into the new
    // binding would let anyone who watched that rotation rotate again, so
    // the contract insists the next recovery key differs.
    await refuses(
      rotateOn(program, bound.binder, kitFor(bound, { nextRecoverySecret: bound.holder.recoverySecret })),
      /same as the one just used/
    );
    // The binding is untouched: the old key still proves it.
    const state = { secretKey: bound.holder.privateState.secretKey, walletHash: bound.holder.privateState.walletHash, bindingSalt: bound.bindingSalt, recoveryPk: bound.holder.recoveryPk };
    assert.equal((await prove(program, bound.binder, state, bound.coverClassBytes, bound.policyRef)).result, true);
  });
});

describe('succession: retiring a binder and chaining the next one', () => {
  test('retire: admin only; binds stop, proofs and rotations keep working; retires once', async () => {
    const program = await freshProgram();
    const bound = await clearedAndBoundHolder({ program });
    const binder = bound.binder;
    const successor = await deployAdditionalBinder(program);

    await refuses(program.chain.call(binder, STRANGER, 'retire', LocalChain.contractReference(successor)), /not an admin/);
    await program.chain.call(binder, program.admin, 'retire', LocalChain.contractReference(successor));
    await refuses(program.chain.call(binder, program.admin, 'retire', LocalChain.contractReference(successor)), /already retired/);

    // New binds are turned away toward the successor.
    const { holder: newcomer } = holderFor(program, 'theo-brandt');
    await givePasses(program, newcomer, ALL_CHECKS);
    await grant(program, newcomer.ticket, 'standard');
    await refuses(
      program.chain.call(binder, { ...newcomer.privateState, bindingSalt: random32Bytes() }, 'bind_policy', newcomer.ticket, padTo32Bytes('cover-standard'), random32Bytes()),
      /retired/
    );

    // What is already bound still proves, and can still be rotated: a
    // holder's binding lives in the tree it was made in, so this is the
    // only place it can be moved. (What keeps that safe across generations
    // is the attack test below.)
    const oldState = { secretKey: bound.holder.privateState.secretKey, walletHash: bound.holder.privateState.walletHash, bindingSalt: bound.bindingSalt, recoveryPk: bound.holder.recoveryPk };
    assert.equal((await prove(program, binder, oldState, bound.coverClassBytes, bound.policyRef)).result, true);
    const rotated = await rotateOn(program, binder, kitFor(bound));
    assert.equal((await prove(program, binder, rotated.privateState, bound.coverClassBytes, bound.policyRef)).result, true);
  });

  test('the retired-rotation attack is closed: a gen1 binding cannot rotate onto a key that bound the same wallet in gen2', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));

    // Wallet W bound in gen1 under holder key A, then the handover to gen2.
    const boundA = await clearedAndBoundHolder({ program, subjectId: 'mei-lin-zhao' });
    const walletW = boundA.holder.wallet;
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));

    // A DIFFERENT holder key K binds the SAME wallet W in gen2. Allowed:
    // the (wallet, K) nullifier is fresh in both generations.
    const holderK = createHolder(program, { subjectId: 'anya-petrova', wallet: walletW });
    await givePasses(program, holderK, ALL_CHECKS);
    await grant(program, holderK.ticket, 'standard');
    await program.chain.call(gen2, { ...holderK.privateState, bindingSalt: random32Bytes() }, 'bind_policy', holderK.ticket, padTo32Bytes('cover-standard'), random32Bytes());

    // gen2's bind asked gen1 "is (W, K) free?" — and gen1 kept a MARK of
    // the answer in its own nullifier set. That mark is what closes the
    // attack without gen1 ever calling upward.
    const pure = program.chain.pureCircuits(gen1);
    const nullifierWK = pure.derive_binding_nullifier(walletW_hash(boundA), pure.derive_binding_key(holderK.privateState.secretKey));
    assert.equal(program.chain.publicLedger(gen1).bindingNullifiers.member(nullifierWK), true, 'gen1 holds the mark left by the gen2 bind');

    // The attack: A's recovery kit rotates the gen1 binding onto key K.
    // gen1 checks only itself and below — and finds (W, K) already taken.
    await refuses(
      rotateOn(program, gen1, kitFor(boundA, { newSecretKey: holderK.privateState.secretKey })),
      /already bound/
    );

    // Nothing moved: A still proves the gen1 binding it had, and a rotation
    // onto a FRESH key still works on the retired binder.
    const stateA = { secretKey: boundA.holder.privateState.secretKey, walletHash: boundA.holder.privateState.walletHash, bindingSalt: boundA.bindingSalt, recoveryPk: boundA.holder.recoveryPk };
    assert.equal((await prove(program, gen1, stateA, boundA.coverClassBytes, boundA.policyRef)).result, true);
    const rotated = await rotateOn(program, gen1, kitFor(boundA));
    assert.equal((await prove(program, gen1, rotated.privateState, boundA.coverClassBytes, boundA.policyRef)).result, true);
  });

  test('the attack in the other order is closed too: a key rotated onto in retired gen1 cannot then bind the same wallet in gen2', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));
    const boundA = await clearedAndBoundHolder({ program, subjectId: 'mei-lin-zhao' });
    const walletW = boundA.holder.wallet;
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));

    // First the rotation in retired gen1, onto key K.
    const holderK = createHolder(program, { subjectId: 'anya-petrova', wallet: walletW });
    const rotated = await rotateOn(program, gen1, kitFor(boundA, { newSecretKey: holderK.privateState.secretKey }));
    assert.equal((await prove(program, gen1, rotated.privateState, boundA.coverClassBytes, boundA.policyRef)).result, true);

    // Then K, cleared afresh, tries to bind W in gen2: the chain walk meets
    // gen1's nullifier for (W, K) and refuses.
    await givePasses(program, holderK, ALL_CHECKS);
    await grant(program, holderK.ticket, 'standard');
    await refuses(
      program.chain.call(gen2, { ...holderK.privateState, bindingSalt: random32Bytes() }, 'bind_policy', holderK.ticket, padTo32Bytes('cover-standard'), random32Bytes()),
      /already bound/
    );
  });

  test('only the successor may ask: a stranger calling require_unbound directly cannot plant a mark', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));

    // The front-running attack from the mentor follow-up: a holder's
    // nullifier is public in their pending bind_policy, so a watcher calls
    // require_unbound(n) on the retired binder FIRST, hoping the real bind
    // then fails with "already bound". A top-level call is never the
    // successor contract, so the retired binder refuses to write the mark.
    const { holder } = holderFor(program, 'mei-lin-zhao');
    await givePasses(program, holder, ALL_CHECKS);
    await grant(program, holder.ticket, 'standard');
    const pure = program.chain.pureCircuits(gen1);
    const nullifier = pure.derive_binding_nullifier(holder.privateState.walletHash, pure.derive_binding_key(holder.privateState.secretKey));
    await refuses(program.chain.call(gen1, STRANGER, 'require_unbound', nullifier), /Only this binder's successor can ask/);
    assert.equal(program.chain.publicLedger(gen1).bindingNullifiers.member(nullifier), false, 'no mark was planted');

    // The honest holder's bind in gen2 then succeeds, and THAT is what
    // leaves the mark in gen1 (the call arrives from the successor contract).
    await program.chain.call(gen2, { ...holder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', holder.ticket, padTo32Bytes('cover-standard'), random32Bytes());
    assert.equal(program.chain.publicLedger(gen1).bindingNullifiers.member(nullifier), true, 'the successor bind left its mark');
  });

  test('three generations: a bind in gen3 leaves its mark in gen2 AND gen1', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    const gen3 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));
    await program.chain.call(gen3, program.admin, 'set_predecessor', LocalChain.contractReference(gen2));
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));
    await program.chain.call(gen2, program.admin, 'retire', LocalChain.contractReference(gen3));

    const bound = await clearedAndBoundHolder({ program, subjectId: 'mei-lin-zhao', binder: gen3 });
    const pure = program.chain.pureCircuits(gen3);
    const nullifier = pure.derive_binding_nullifier(bound.holder.privateState.walletHash, pure.derive_binding_key(bound.holder.privateState.secretKey));
    for (const generation of [gen1, gen2, gen3]) {
      assert.equal(program.chain.publicLedger(generation).bindingNullifiers.member(nullifier), true);
    }
  });

  test('set_predecessor: admin only, once, and only before the first binding', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    const gen2ref = LocalChain.contractReference(gen2);

    await refuses(program.chain.call(gen1, STRANGER, 'set_predecessor', gen2ref), /not an admin/);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));
    await refuses(program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1)), /already set/);

    // A binder with a binding on it cannot gain a predecessor: the gen1
    // binder (bound below) is refused, even pointing at a real binder.
    await clearedAndBoundHolder({ program });
    const gen3 = await deployAdditionalBinder(program);
    await refuses(program.chain.call(gen1, program.admin, 'set_predecessor', LocalChain.contractReference(gen3)), /before the first binding/);
  });

  test('with a predecessor, a wallet bound in gen1 cannot bind in gen2 until the admin releases it', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));

    const bound = await clearedAndBoundHolder({ program });   // bound on gen1
    const coverClassBytes = bound.coverClassBytes;

    // The required handover order: retire gen1 naming gen2, only then does
    // gen2 accept anything (the not-retired gate is tested separately below).
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));

    // Same wallet + same holder key in gen2: the chain-walking check refuses.
    await refuses(
      program.chain.call(gen2, { ...bound.holder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', bound.holder.ticket, coverClassBytes, random32Bytes()),
      /already bound/
    );

    // An unrelated wallet binds in gen2 without trouble.
    const other = await clearedAndBoundHolder({ program, subjectId: 'theo-brandt', binder: gen2 });
    assert.equal(
      (await program.chain.call(gen2, { ...other.holder.privateState, bindingSalt: other.bindingSalt }, 'prove_binding', coverClassBytes, other.policyRef)).result,
      true
    );

    // The admin releases the gen1 binding; the same holder key may then bind
    // in gen2.
    const pure = program.chain.pureCircuits(gen1);
    const nullifier = pure.derive_binding_nullifier(bound.holder.privateState.walletHash, pure.derive_binding_key(bound.holder.privateState.secretKey));
    await program.chain.call(gen1, program.admin, 'release_binding', nullifier, bound.bindingCommitment);
    await program.chain.call(gen2, { ...bound.holder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', bound.holder.ticket, coverClassBytes, random32Bytes());
  });

  test('three generations: gen3 refuses a wallet bound all the way back in gen1', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    const gen3 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));
    await program.chain.call(gen3, program.admin, 'set_predecessor', LocalChain.contractReference(gen2));

    const bound = await clearedAndBoundHolder({ program });
    // Hand over in order: gen1 retired in favour of gen2, gen2 in favour of
    // gen3 — only then does gen3's chain walk reach the bottom unrefused.
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));
    await program.chain.call(gen2, program.admin, 'retire', LocalChain.contractReference(gen3));
    await refuses(
      program.chain.call(gen3, { ...bound.holder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', bound.holder.ticket, bound.coverClassBytes, random32Bytes()),
      /already bound/
    );
  });

  test('a rotation in gen2 is refused when the new key already bound that wallet in gen1', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));

    // Wallet W bound in gen1 under holder key A.
    const boundA = await clearedAndBoundHolder({ program, subjectId: 'mei-lin-zhao' });
    const walletW = boundA.holder.wallet;

    // Hand over: gen2 accepts nothing until gen1 is retired.
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));

    // The SAME wallet bound in gen2 under a DIFFERENT holder key B — allowed,
    // because one-wallet-one-binding is per holder key and B's nullifier is
    // fresh. B needs a clearance on its own ticket for the same wallet.
    const holderB = createHolder(program, { subjectId: 'anya-petrova', wallet: walletW });
    await givePasses(program, holderB, ALL_CHECKS);
    await grant(program, holderB.ticket, 'standard');
    const policyRefB = random32Bytes();
    const saltB = random32Bytes();
    await program.chain.call(gen2, { ...holderB.privateState, bindingSalt: saltB }, 'bind_policy', holderB.ticket, padTo32Bytes('cover-standard'), policyRefB);

    // Now B rotates that gen2 binding to A's secret key. The new nullifier
    // is the one gen1 already holds for (wallet W, key A) — the predecessor
    // chain must refuse it.
    await refuses(rotateOn(program, gen2, {
      priorHolderPk: holderB.holderPublicKey,
      walletHash: holderB.privateState.walletHash,
      policyRef: policyRefB,
      coverClass: 'cover-standard',
      priorBindingSalt: saltB,
      recoverySecret: holderB.recoverySecret,
      newSecretKey: boundA.holder.privateState.secretKey,
      nextRecoverySecret: random32Bytes()
    }), /already bound/);
  });
});

describe('the not-retired gate: a successor stays closed until the handover', () => {
  test('while gen1 is not retired, gen2 refuses binds; after retiring, binds and rotations open', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    // NOTE: a rotation with the gate closed cannot be constructed honestly.
    // It would need a binding made in gen2 before set_predecessor — but
    // set_predecessor itself is refused once the binder has any binding.
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));

    // A holder cleared and free everywhere tries to bind in gen2: the chain
    // walk reaches gen1's exported require_unbound, which refuses because
    // gen1 is still open.
    const { holder } = holderFor(program, 'mei-lin-zhao');
    await givePasses(program, holder, ALL_CHECKS);
    await grant(program, holder.ticket, 'standard');
    await refuses(
      program.chain.call(gen2, { ...holder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', holder.ticket, padTo32Bytes('cover-standard'), random32Bytes()),
      /not been retired/
    );

    // The handover: gen1 retires naming gen2, and both circuits now open.
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));
    const salt = random32Bytes();
    const policyRef = random32Bytes();
    await program.chain.call(gen2, { ...holder.privateState, bindingSalt: salt }, 'bind_policy', holder.ticket, padTo32Bytes('cover-standard'), policyRef);

    // And a rotation on that new gen2 binding succeeds too.
    const rotated = await rotateOn(program, gen2, {
      priorHolderPk: holder.holderPublicKey,
      walletHash: holder.privateState.walletHash,
      policyRef,
      coverClass: 'cover-standard',
      priorBindingSalt: salt,
      recoverySecret: holder.recoverySecret,
      newSecretKey: random32Bytes(),
      nextRecoverySecret: random32Bytes()
    });
    assert.equal((await prove(program, gen2, rotated.privateState, padTo32Bytes('cover-standard'), policyRef)).result, true);
  });

  test('the double-bind attack is closed: retired gen1 takes no bind for a wallet bound in gen2', async () => {
    const program = await freshProgram();
    const gen1 = program.addresses.PolicyBinder;
    const gen2 = await deployAdditionalBinder(program);
    await program.chain.call(gen2, program.admin, 'set_predecessor', LocalChain.contractReference(gen1));

    // Complete the handover FIRST, then bind wallet+key in gen2 only.
    await program.chain.call(gen1, program.admin, 'retire', LocalChain.contractReference(gen2));
    const bound = await clearedAndBoundHolder({ program, subjectId: 'mei-lin-zhao', binder: gen2 });

    // Now try the attack: bind the same wallet with the same key in gen1.
    // gen1 is retired, so it turns the bind away — the two live bindings
    // this contract pair would otherwise allow never exist.
    await refuses(
      program.chain.call(gen1, { ...bound.holder.privateState, bindingSalt: random32Bytes() }, 'bind_policy', bound.holder.ticket, bound.coverClassBytes, random32Bytes()),
      /retired/
    );
  });
});
