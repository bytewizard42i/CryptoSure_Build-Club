// maintenance-key.mjs: the maintenance authority key file and the record check.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { signatureVerifyingKey } from '@midnight-ntwrk/compact-runtime';
import {
  MAINTENANCE_KEY_FILE_ENV,
  assertRecordMatchesMaintenanceAuthority,
  generateMaintenanceKeyFile,
  maintenanceAuthorityForRecord,
  readMaintenanceKeyFile,
  readMaintenanceKeyForNetwork
} from '../src/maintenance-key.mjs';
import { REPOSITORY_ROOT, getNetworkConfig } from '../src/config.mjs';
import { createDeploymentRecord } from '../src/deployment-record.mjs';

const freshFolder = () => mkdtempSync(path.join(tmpdir(), 'maintenance-key-test-'));

function withEnv(value, run) {
  const previous = process.env[MAINTENANCE_KEY_FILE_ENV];
  if (value === undefined) delete process.env[MAINTENANCE_KEY_FILE_ENV]; else process.env[MAINTENANCE_KEY_FILE_ENV] = value;
  try { return run(); } finally {
    if (previous === undefined) delete process.env[MAINTENANCE_KEY_FILE_ENV]; else process.env[MAINTENANCE_KEY_FILE_ENV] = previous;
  }
}

describe('generateMaintenanceKeyFile and readMaintenanceKeyFile', () => {
  test('round-trip: writes a 600 file whose last line is a schnorr secret', () => {
    const folder = freshFolder();
    const filePath = generateMaintenanceKeyFile(path.join(folder, 'maintenance.key'));
    assert.equal(statSync(filePath).mode & 0o777, 0o600);
    const key = readMaintenanceKeyFile(filePath);
    assert.equal(key.tag, 'schnorr');
    assert.match(key.value, /^[0-9a-f]{64}$/);
    // The verifying key is derivable: the value the record stores.
    assert.match(signatureVerifyingKey(key).value, /^[0-9a-f]{64}$/);
    rmSync(folder, { recursive: true });
  });

  test('refuses to overwrite an existing file, and refuses a path inside the repository', () => {
    const folder = freshFolder();
    const filePath = generateMaintenanceKeyFile(path.join(folder, 'maintenance.key'));
    const before = readFileSync(filePath, 'utf8');
    assert.throws(() => generateMaintenanceKeyFile(filePath), /already exists|overwritten/);
    assert.equal(readFileSync(filePath, 'utf8'), before);
    assert.throws(() => generateMaintenanceKeyFile(path.join(REPOSITORY_ROOT, 'maintenance.key')), /OUTSIDE the repository/);
    rmSync(folder, { recursive: true });
  });

  test('reader refuses: missing file, malformed last line (without echoing it), lax mode', () => {
    const folder = freshFolder();
    assert.throws(() => readMaintenanceKeyFile(path.join(folder, 'none.key')), /missing/);
    const bad = path.join(folder, 'bad.key');
    writeFileSync(bad, 'not a key at all\n', { mode: 0o600 });
    assert.throws(() => readMaintenanceKeyFile(bad), (error) => !error.message.includes('not a key'));
    const lax = path.join(folder, 'lax.key');
    writeFileSync(lax, `${'ab'.repeat(32)}\n`, { mode: 0o644 });
    assert.throws(() => readMaintenanceKeyFile(lax), /chmod 600/);
    rmSync(folder, { recursive: true });
  });
});

describe('readMaintenanceKeyForNetwork', () => {
  test('public network without the env var is refused; local without it keeps sdk-sampled', () => {
    withEnv(undefined, () => {
      assert.throws(() => readMaintenanceKeyForNetwork(getNetworkConfig('preview')), /CRYPTOSURE_MAINTENANCE_KEY_FILE/);
      const local = readMaintenanceKeyForNetwork(getNetworkConfig('local'));
      assert.equal(local.source, 'sdk-sampled');
      assert.equal(local.signingKey, undefined);
    });
  });

  test('with the env var set, the file is read on any network', () => {
    const folder = freshFolder();
    const filePath = generateMaintenanceKeyFile(path.join(folder, 'maintenance.key'));
    withEnv(filePath, () => {
      const loaded = readMaintenanceKeyForNetwork(getNetworkConfig('preview'));
      assert.equal(loaded.source, 'external-file');
      assert.equal(loaded.signingKey.tag, 'schnorr');
    });
    rmSync(folder, { recursive: true });
  });
});

describe('assertRecordMatchesMaintenanceAuthority', () => {
  const folder = freshFolder();
  const filePath = generateMaintenanceKeyFile(path.join(folder, 'maintenance.key'));
  const signingKey = readMaintenanceKeyFile(filePath);
  const record = () => createDeploymentRecord({
    networkName: 'preview',
    deployerAddress: 'mn_test',
    versions: {},
    roleKeys: { source: 'external-files', admin: 'ab', operators: {} },
    maintenanceAuthority: maintenanceAuthorityForRecord('external-file', signingKey)
  });

  test('a matching record passes; a missing field or a different key is refused', () => {
    const maintenance = { signingKey, source: 'external-file' };
    assert.doesNotThrow(() => assertRecordMatchesMaintenanceAuthority(record(), maintenance));

    const noField = record();
    delete noField.maintenanceAuthority;
    assert.throws(() => assertRecordMatchesMaintenanceAuthority(noField, maintenance), /archive/);

    const otherKey = { tag: 'schnorr', value: 'cd'.repeat(32) };
    const wrong = record();
    wrong.maintenanceAuthority = maintenanceAuthorityForRecord('external-file', otherKey);
    assert.throws(() => assertRecordMatchesMaintenanceAuthority(wrong, maintenance), /different maintenance authority/);
  });

  test('an sdk-sampled load (no key) never refuses', () => {
    assert.doesNotThrow(() => assertRecordMatchesMaintenanceAuthority(record(), { signingKey: undefined, source: 'sdk-sampled' }));
  });
});
