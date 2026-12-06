// ============================================================================
// Tests for the role-key rules: external keys on public networks
// ============================================================================
// What is checked here (all offline, all in throwaway folders):
//   - generate-role-keys writes exactly the seven private files
//   - the folder reader refuses everything unsafe (missing, malformed,
//     readable-by-others, duplicated, or a public demo key)
//   - public networks REFUSE to run without CRYPTOSURE_ROLE_KEYS_FOLDER;
//     the local rehearsal chain may use the demo keys
//   - the deployer seed path is explicit, with no machine-specific default
//   - a block-limit refusal is explained once, not retried
//   - a deployment record records WHICH keys were used, and mismatches refuse
//   - the wallet-hash key is checked by a one-way fingerprint: match passes,
//     mismatch refuses, an older record without one warns and continues
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPOSITORY_ROOT, deployerSeedFilePath, getNetworkConfig } from '../src/config.mjs';
import { readSeedHexForNetwork } from '../src/seed-file.mjs';
import { createRoleKeyFunction } from '../src/network-program.mjs';
import { BlockLimitRejectionError, withBlockLimitDiagnosis } from '../src/network-chain.mjs';
import {
  ROLE_KEYS_FOLDER_ENV,
  assertRecordMatchesRoleKeys,
  createDemoRoleKeys,
  generateRoleKeyFiles,
  publicRoleKeysForRecord,
  readRoleKeysForNetwork,
  readRoleKeysFromFolder,
  walletHashKeyFingerprint
} from '../src/role-keys.mjs';
import { CHECK_NAMES } from '../../protocol/program.mjs';
import { bytesToHex, deriveDemoSecretKey } from '../../protocol/encoding.mjs';

const ROLE_KEY_FILE_NAMES = ['admin.key', ...CHECK_NAMES.map((checkName) => `operator-${checkName}.key`), 'wallet-hash.key'];

/** A fresh throwaway folder, removed when the callback finishes. */
function withTempFolder(work) {
  const folder = mkdtempSync(path.join(tmpdir(), 'cryptosure-role-keys-test-'));
  try {
    return work(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Save an env var, run the callback with it removed, then restore it. */
function withoutEnv(name, work) {
  const saved = process.env[name];
  delete process.env[name];
  try {
    return work();
  } finally {
    if (saved !== undefined) process.env[name] = saved;
  }
}

/** Write one key file with private permissions (mode 600), like the generator. */
function writeKeyFile(folder, fileName, lastLine) {
  const filePath = path.join(folder, fileName);
  writeFileSync(filePath, `# a comment line\n${lastLine}\n`, { mode: 0o600 });
  return filePath;
}

test('generateRoleKeyFiles writes exactly the seven files, all private, and the folder reads back', () => {
  withTempFolder((parent) => {
    const folder = path.join(parent, 'role-keys');
    const written = generateRoleKeyFiles(folder);
    assert.deepEqual(written.sort(), [...ROLE_KEY_FILE_NAMES].sort());
    assert.equal(statSync(folder).mode & 0o777, 0o700);
    for (const fileName of readdirSync(folder)) {
      assert.equal(statSync(path.join(folder, fileName)).mode & 0o777, 0o600, `${fileName} must be mode 600`);
    }

    const roleKeys = readRoleKeysFromFolder(folder);
    assert.equal(roleKeys.source, 'external-files');
    const allKeys = [roleKeys.admin.secretKey, ...Object.values(roleKeys.operators).map((operator) => operator.secretKey), roleKeys.walletHashKey];
    assert.equal(allKeys.length, 7);
    for (const key of allKeys) assert.equal(key.length, 32);
    // Seven DIFFERENT keys (hex is only compared, never shown).
    assert.equal(new Set(allKeys.map(bytesToHex)).size, 7);
  });
});

test('generateRoleKeyFiles refuses a second run and a folder inside the repository', () => {
  withTempFolder((parent) => {
    const folder = path.join(parent, 'role-keys');
    generateRoleKeyFiles(folder);
    const before = Object.fromEntries(ROLE_KEY_FILE_NAMES.map((fileName) => [fileName, readFileSync(path.join(folder, fileName))]));
    assert.throws(() => generateRoleKeyFiles(folder), /already contains/);
    for (const fileName of ROLE_KEY_FILE_NAMES) {
      assert.deepEqual(readFileSync(path.join(folder, fileName)), before[fileName], `${fileName} changed after a refused run`);
    }
  });
  assert.throws(
    () => generateRoleKeyFiles(path.join(REPOSITORY_ROOT, 'role-keys-must-never-live-here')),
    /outside the repository/i
  );
});

test('readRoleKeysFromFolder refuses a missing file, a malformed line, group-readable files, duplicates and demo keys', () => {
  withTempFolder((parent) => {
    const folder = path.join(parent, 'role-keys');
    generateRoleKeyFiles(folder);

    // A missing file names the file, and suggests the generator.
    const operatorFile = path.join(folder, 'operator-banList.key');
    const operatorContents = readFileSync(operatorFile);
    rmSync(operatorFile);
    assert.throws(() => readRoleKeysFromFolder(folder), /operator-banList\.key is missing/);
    writeFileSync(operatorFile, operatorContents, { mode: 0o600 });

    // A malformed last line is refused WITHOUT echoing its text.
    const badLine = 'this-text-must-never-leak-9f8e';
    const adminFile = path.join(folder, 'admin.key');
    const adminContents = readFileSync(adminFile);
    writeFileSync(adminFile, `# note\n${badLine}\n`, { mode: 0o600 });
    assert.throws(
      () => readRoleKeysFromFolder(folder),
      (error) => /not a 64-character hexadecimal key/.test(error.message) && !error.message.includes(badLine)
    );
    writeFileSync(adminFile, adminContents, { mode: 0o600 });

    // Group/other permissions are refused with the chmod fix.
    chmodSync(adminFile, 0o644);
    assert.throws(() => readRoleKeysFromFolder(folder), /chmod 600/);
    chmodSync(adminFile, 0o600);

    // Two identical keys are refused.
    const banListFile = path.join(folder, 'operator-banList.key');
    const banListContents = readFileSync(banListFile);
    writeFileSync(banListFile, adminContents, { mode: 0o600 });
    assert.throws(() => readRoleKeysFromFolder(folder), /the same key/);
    writeFileSync(banListFile, banListContents, { mode: 0o600 });

    // A file containing the public demo admin key is refused.
    writeFileSync(adminFile, `# note\n${bytesToHex(deriveDemoSecretKey('program-admin'))}\n`, { mode: 0o600 });
    assert.throws(() => readRoleKeysFromFolder(folder), /demo key/);
  });
});

test('readRoleKeysFromFolder refuses a folder that is missing or inside the repository', () => {
  withTempFolder((parent) => {
    assert.throws(() => readRoleKeysFromFolder(path.join(parent, 'no-such-folder')), /does not exist/);
  });
  assert.throws(() => readRoleKeysFromFolder(REPOSITORY_ROOT), /OUTSIDE the repository/);
  assert.throws(() => readRoleKeysFromFolder(path.join(REPOSITORY_ROOT, 'deploy')), /OUTSIDE the repository/);
});

test('readRoleKeysForNetwork: public networks demand the folder, local gets demo keys', () => {
  withoutEnv(ROLE_KEYS_FOLDER_ENV, () => {
    assert.throws(() => readRoleKeysForNetwork(getNetworkConfig('preview')), /CRYPTOSURE_ROLE_KEYS_FOLDER/);
    const local = readRoleKeysForNetwork(getNetworkConfig('local'));
    assert.equal(local.source, 'demo-labels');
    assert.equal(local.admin.secretKey.length, 32);
  });
});

test('readRoleKeysForNetwork uses the folder when the env var is set', () => {
  withTempFolder((parent) => {
    const folder = path.join(parent, 'role-keys');
    generateRoleKeyFiles(folder);
    const saved = process.env[ROLE_KEYS_FOLDER_ENV];
    process.env[ROLE_KEYS_FOLDER_ENV] = folder;
    try {
      assert.equal(readRoleKeysForNetwork(getNetworkConfig('preview')).source, 'external-files');
    } finally {
      if (saved === undefined) delete process.env[ROLE_KEYS_FOLDER_ENV];
      else process.env[ROLE_KEYS_FOLDER_ENV] = saved;
    }
  });
});

test('the deployer seed path is explicit; the local chain still needs no seed file', () => {
  withoutEnv('CRYPTOSURE_DEPLOYER_SEED_FILE', () => {
    assert.throws(() => deployerSeedFilePath(), /CRYPTOSURE_DEPLOYER_SEED_FILE is not set/);
    // The local rehearsal chain has its own public genesis seed.
    assert.match(readSeedHexForNetwork(getNetworkConfig('local')), /^[0-9a-f]{64}$/);
  });
});

test('withBlockLimitDiagnosis runs once, explains the real limit, and keeps the cause', async () => {
  const blockLimitError = new Error('RPC error', {
    cause: new Error('1010: Invalid Transaction: Transaction would exhaust the block limits')
  });
  let attempts = 0;
  await assert.rejects(
    () => withBlockLimitDiagnosis('deploy RegionCheck', async () => { attempts += 1; throw blockLimitError; }),
    (error) => {
      assert.equal(error.cause, blockLimitError);
      assert.match(error.message, /verifier key/);
      assert.match(error.message, /THROTTLE\.md/);
      assert.match(error.message, /same size every time/);
      return true;
    }
  );
  assert.equal(attempts, 1, 'a block-limit refusal must never be retried');

  // An unrelated error passes through as the SAME object.
  const unrelated = new Error('proof server not answering');
  await assert.rejects(
    () => withBlockLimitDiagnosis('anything', async () => { throw unrelated; }),
    (error) => error === unrelated
  );

  // A success is returned untouched.
  assert.equal(await withBlockLimitDiagnosis('anything', async () => 42), 42);
});

test('the deployment record check: matching keys pass, missing or different keys refuse', async () => {
  const roleKeys = createDemoRoleKeys();
  const roleKeyOf = await createRoleKeyFunction();
  const record = { network: 'local', roleKeys: publicRoleKeysForRecord(roleKeys, roleKeyOf) };

  // A record written by this key set passes.
  assert.doesNotThrow(() => assertRecordMatchesRoleKeys(record, roleKeys, roleKeyOf));

  // A record with no roleKeys field predates external keys: it is history.
  assert.throws(() => assertRecordMatchesRoleKeys({ network: 'preview' }, roleKeys, roleKeyOf), /archive/);

  // A record made with a different admin key refuses.
  const tampered = { network: 'preview', roleKeys: { ...record.roleKeys, admin: '00'.repeat(32) } };
  assert.throws(() => assertRecordMatchesRoleKeys(tampered, roleKeys, roleKeyOf), /different role keys/);

  // And a different key SOURCE refuses too (external vs demo).
  const wrongSource = { network: 'local', roleKeys: { ...record.roleKeys, source: 'external-files' } };
  assert.throws(() => assertRecordMatchesRoleKeys(wrongSource, roleKeys, roleKeyOf), /different role keys/);
});

test('the wallet-hash key fingerprint: match passes, mismatch refuses, an older record without one warns and continues', async () => {
  const roleKeys = createDemoRoleKeys();
  const roleKeyOf = await createRoleKeyFunction();
  const recorded = publicRoleKeysForRecord(roleKeys, roleKeyOf);

  // The fingerprint is 64 hex characters and is NOT the key itself, nor a
  // plain sha256 of it (the label is mixed in).
  assert.match(recorded.walletHashKeyFingerprint, /^[0-9a-f]{64}$/);
  assert.notEqual(recorded.walletHashKeyFingerprint, bytesToHex(roleKeys.walletHashKey));
  assert.equal(recorded.walletHashKeyFingerprint, walletHashKeyFingerprint(roleKeys.walletHashKey));
  // Deterministic: the same key always gives the same fingerprint.
  assert.equal(walletHashKeyFingerprint(roleKeys.walletHashKey), walletHashKeyFingerprint(new Uint8Array(roleKeys.walletHashKey)));

  // MATCH: the record made by this key set passes.
  assert.doesNotThrow(() => assertRecordMatchesRoleKeys({ network: 'preview', roleKeys: recorded }, roleKeys, roleKeyOf));

  // MISMATCH: the same admin and operators but a different wallet-hash key
  // refuses, naming the wallet-hash key, and the message has a next step.
  const otherWalletHashKey = { ...roleKeys, walletHashKey: deriveDemoSecretKey('some-other-wallet-hash-key') };
  assert.throws(
    () => assertRecordMatchesRoleKeys({ network: 'preview', roleKeys: recorded }, otherWalletHashKey, roleKeyOf),
    (error) => /wallet-hash key/.test(error.message) && /Next step/.test(error.message)
  );

  // ABSENT: a record written before the fingerprint existed has no field.
  // That is a warning, not a refusal, so an existing deployment keeps
  // working until it is redeployed with the field.
  const { walletHashKeyFingerprint: _omitted, ...withoutFingerprint } = recorded;
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    assert.doesNotThrow(() => assertRecordMatchesRoleKeys({ network: 'preview', roleKeys: withoutFingerprint }, otherWalletHashKey, roleKeyOf));
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /walletHashKeyFingerprint/);
});
