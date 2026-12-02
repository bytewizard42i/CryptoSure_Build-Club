// holder-kit.mjs: create/load round trip, file modes, refusals, network rule.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, statSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  HOLDER_KITS_FOLDER_ENV,
  holderKitPath,
  holderKitsFolderForNetwork,
  kitSecrets,
  loadOrCreateHolderKit,
  saveBindingToHolderKit,
  supersedeHolderKit
} from '../src/holder-kit.mjs';
import { REPOSITORY_ROOT, getNetworkConfig } from '../src/config.mjs';

const freshFolder = () => mkdtempSync(path.join(tmpdir(), 'holder-kit-test-'));

const EXAMPLE_BINDING = {
  holderPk: 'aa'.repeat(32),
  recoveryPk: 'bb'.repeat(32),
  walletHash: 'cc'.repeat(32),
  bindingSalt: 'dd'.repeat(32),
  policyRef: 'ee'.repeat(32),
  coverClass: 'cover-standard',
  bindingCommitment: '11'.repeat(32),
  bindingNullifier: '22'.repeat(32)
};

function withEnv(value, run) {
  const previous = process.env[HOLDER_KITS_FOLDER_ENV];
  if (value === undefined) delete process.env[HOLDER_KITS_FOLDER_ENV]; else process.env[HOLDER_KITS_FOLDER_ENV] = value;
  try { return run(); } finally {
    if (previous === undefined) delete process.env[HOLDER_KITS_FOLDER_ENV]; else process.env[HOLDER_KITS_FOLDER_ENV] = previous;
  }
}

describe('loadOrCreateHolderKit', () => {
  test('creates a 600 kit file with two fresh secrets and loads it back', () => {
    const folder = freshFolder();
    const first = loadOrCreateHolderKit(folder, 'bonnie-lachance');
    assert.equal(first.created, true);
    assert.equal(statSync(first.filePath).mode & 0o777, 0o600);
    const secrets = kitSecrets(first.kit);
    assert.equal(secrets.secretKey.length, 32);
    assert.equal(secrets.recoverySecret.length, 32);
    assert.notDeepEqual(secrets.secretKey, secrets.recoverySecret);
    assert.equal(first.kit.binding, null);

    const second = loadOrCreateHolderKit(folder, 'bonnie-lachance');
    assert.equal(second.created, false);
    assert.equal(second.kit.secretKey, first.kit.secretKey, 'the same subject loads the same secrets, not fresh ones');
    rmSync(folder, { recursive: true });
  });

  test('refuses a folder inside the repository', () => {
    assert.throws(() => loadOrCreateHolderKit(REPOSITORY_ROOT, 'x'), /OUTSIDE the repository/);
  });

  test('refuses to read a lax-mode kit file', () => {
    const folder = freshFolder();
    const { filePath } = loadOrCreateHolderKit(folder, 'theo-brandt');
    chmodSync(filePath, 0o644);
    assert.throws(() => loadOrCreateHolderKit(folder, 'theo-brandt'), /chmod 600/);
    rmSync(folder, { recursive: true });
  });

  test('refuses a kit whose secrets are malformed, without echoing them', () => {
    const folder = freshFolder();
    const filePath = path.join(folder, 'theo-brandt.holder-kit.json');
    writeFileSync(filePath, JSON.stringify({ version: 1, subjectId: 'theo-brandt', secretKey: 'oops-not-hex', recoverySecret: 'oops-not-hex', binding: null }), { mode: 0o600 });
    assert.throws(() => loadOrCreateHolderKit(folder, 'theo-brandt'), (error) => !error.message.includes('oops-not-hex'));
    rmSync(folder, { recursive: true });
  });
});

describe('saveBindingToHolderKit and supersedeHolderKit', () => {
  test('records the binding and supersedes with a dated backup', () => {
    const folder = freshFolder();
    loadOrCreateHolderKit(folder, 'bonnie-lachance');
    const saved = saveBindingToHolderKit(folder, 'bonnie-lachance', EXAMPLE_BINDING);
    assert.equal(saved.binding.bindingCommitment, EXAMPLE_BINDING.bindingCommitment);

    // A missing hex field is a TypeError, not a silently half-written kit.
    assert.throws(() => saveBindingToHolderKit(folder, 'bonnie-lachance', { ...EXAMPLE_BINDING, holderPk: 'nope' }), TypeError);

    const rotatedKit = { version: 1, subjectId: 'bonnie-lachance', createdAt: 'x', secretKey: 'ef'.repeat(32), recoverySecret: 'ab'.repeat(32), binding: EXAMPLE_BINDING };
    const supersededPath = supersedeHolderKit(folder, 'bonnie-lachance', rotatedKit);
    assert.match(supersededPath, /\.superseded\.json$/);
    assert.equal(existsSync(supersededPath), true);
    assert.equal(loadOrCreateHolderKit(folder, 'bonnie-lachance').kit.secretKey, rotatedKit.secretKey);
    rmSync(folder, { recursive: true });
  });
});

describe('holderKitsFolderForNetwork', () => {
  test('public network without the env var is refused; local returns null', () => {
    withEnv(undefined, () => {
      assert.throws(() => holderKitsFolderForNetwork(getNetworkConfig('preview')), /CRYPTOSURE_HOLDER_KITS_FOLDER/);
      assert.equal(holderKitsFolderForNetwork(getNetworkConfig('local')), null);
    });
  });

  test('with the env var set, the folder is returned (and checked outside the repo)', () => {
    const folder = freshFolder();
    withEnv(folder, () => assert.equal(holderKitsFolderForNetwork(getNetworkConfig('preview')), folder));
    withEnv(REPOSITORY_ROOT, () => assert.throws(() => holderKitsFolderForNetwork(getNetworkConfig('preview')), /OUTSIDE/));
    rmSync(folder, { recursive: true });
  });
});
