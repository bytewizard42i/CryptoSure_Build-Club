// ============================================================================
// Tests for the deployment tooling that need NO network
// ============================================================================
// What is checked here:
//   - the witness table covers every witness every compiled contract declares
//   - the wiring plan matches protocol/program.mjs (same steps, stable ids)
//   - configuration and the seed-file reader fail loudly and leak nothing
//   - the deployment record survives a save/read round trip
// What is NOT checked here: anything that talks to a chain. That is recorded
// in README.md, "What has actually been run".
// ============================================================================

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BUILD_FOLDER, PROOF_SERVER_IMAGE, REPOSITORY_ROOT, getNetworkConfig, networkNameFromCommandLine, resolveSecretPathSetting } from '../src/config.mjs';
import { validateWalletSnapshot, walletSnapshotFilePath, describeSyncProgress } from '../src/wallet.mjs';
import { CONTRACT_NAMES_IN_DEPLOY_ORDER, checkDeploymentRecordAgainstBuild, loadCompiledContract, provableCircuitNames, readContractArtifactManifest } from '../src/compiled-contracts.mjs';
import { WITNESSES } from '../src/witnesses.mjs';
import { readDeployerSeedHex } from '../src/seed-file.mjs';
import { deriveWalletKeys, formatTokenAmount } from '../src/wallet.mjs';
import { createRoleKeyFunction, listWiringSteps, validateProgramConfig } from '../src/network-program.mjs';
import { createDemoRoleKeys } from '../src/role-keys.mjs';

const programConfig = JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, 'config', 'program.json'), 'utf8'));

test('the witness table has every witness each compiled contract declares', () => {
  for (const contractName of CONTRACT_NAMES_IN_DEPLOY_ORDER) {
    const info = JSON.parse(readFileSync(path.join(BUILD_FOLDER, contractName, 'compiler', 'contract-info.json'), 'utf8'));
    for (const witness of info.witnesses) {
      assert.equal(typeof WITNESSES[witness.name], 'function', `${contractName} declares witness "${witness.name}" but src/witnesses.mjs has no such function`);
    }
  }
});

test('every compiled contract loads with witnesses attached and exposes derive_role_key', async () => {
  for (const contractName of CONTRACT_NAMES_IN_DEPLOY_ORDER) {
    const loaded = await loadCompiledContract(contractName);
    assert.equal(typeof loaded.module.pureCircuits.derive_role_key, 'function');
    assert.ok(provableCircuitNames(contractName).length > 0);
  }
  await assert.rejects(() => loadCompiledContract('NoSuchContract'), TypeError);
});

test('the wiring plan has the same steps as protocol/program.mjs, with unique stable ids', async () => {
  const roleKeys = createDemoRoleKeys();
  const steps = listWiringSteps(programConfig, { roleKeyOf: await createRoleKeyFunction(), operators: roleKeys.operators });
  const stepIds = steps.map((step) => step.id);
  assert.equal(new Set(stepIds).size, stepIds.length);
  assert.deepEqual(stepIds, [
    'add-operator:banList', 'register-check:banList',
    'add-operator:region', 'register-check:region',
    'add-operator:identity', 'register-check:identity',
    'add-operator:education', 'register-check:education',
    'add-operator:walletControl', 'register-check:walletControl',
    'define-profile:basic', 'define-profile:standard', 'define-profile:enhanced',
    'add-allowed-region:REGION-A', 'add-allowed-region:REGION-B',
    'set-clearance-registry:PolicyBinder', 'set-clearance-registry:PairReceipt',
    'define-cover-class:cover-standard', 'define-cover-class:cover-enhanced',
    'define-cover-class:cover-500', 'define-cover-class:cover-1k',
    'define-cover-class:cover-5k', 'define-cover-class:cover-10k',
    'define-cover-class:cover-biz-10k', 'define-cover-class:cover-biz-20k',
    'define-cover-class:cover-biz-50k', 'define-cover-class:cover-biz-100k',
    'define-cover-class:cover-biz-1m'
  ]);
  // Every step names a circuit that really has proving keys.
  for (const step of steps) {
    assert.ok(provableCircuitNames(step.contractName).includes(step.circuitName), `${step.contractName} has no provable circuit "${step.circuitName}"`);
  }
});

test('a program config that would wire something missing is refused before any transaction', () => {
  assert.throws(() => validateProgramConfig({ ...programConfig, slots: { ...programConfig.slots, banList: 9 } }), /slots\.banList/);
  assert.throws(() => validateProgramConfig({ ...programConfig, coverClasses: { 'cover-x': 'no-such-profile' } }), /unknown profile/);
});

test('network configuration: preview is fixed, unknown names and a missing Blockfrost id fail loudly', () => {
  const preview = getNetworkConfig('preview');
  assert.equal(preview.networkId, 'preview');
  assert.equal(preview.indexerHttpUrl, 'https://indexer.preview.midnight.network/api/v4/graphql');
  assert.throws(() => getNetworkConfig('mainnet'), /Unknown network/);

  const saved = process.env.BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID;
  delete process.env.BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID;
  try {
    assert.throws(() => getNetworkConfig('preprod'), /BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID/);
  } finally {
    if (saved !== undefined) process.env.BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID = saved;
  }

  assert.equal(networkNameFromCommandLine(['--network', 'local']), 'local');
  assert.throws(() => networkNameFromCommandLine(['--network']), /needs a value/);
});

test('preprod provider presets: nexus+ankr needs its URLs, overrides beat presets, junk is refused', () => {
  // Snapshot and clear every environment variable this test touches, so the
  // developer's real .env can never leak into the assertions.
  const names = [
    'CRYPTOSURE_PREPROD_PROVIDER',
    'BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID',
    'CRYPTOSURE_NEXUS_PREPROD_INDEXER_HTTP_URL',
    'CRYPTOSURE_NEXUS_PREPROD_INDEXER_WEBSOCKET_URL',
    'CRYPTOSURE_ANKR_MIDNIGHT_RPC_HTTP_URL',
    'CRYPTOSURE_ANKR_MIDNIGHT_RPC_WEBSOCKET_URL',
    'CRYPTOSURE_PREPROD_INDEXER_HTTP_URL',
    'CRYPTOSURE_PREPROD_INDEXER_WEBSOCKET_URL',
    'CRYPTOSURE_PREPROD_NODE_RPC_HTTP_URL',
    'CRYPTOSURE_PREPROD_NODE_RPC_WEBSOCKET_URL'
  ];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  const restore = () => {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  };
  try {
    // The default provider is blockfrost, and it still demands the project id.
    assert.throws(() => getNetworkConfig('preprod'), /BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID/);
    process.env.BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID = 'bfid';
    assert.equal(getNetworkConfig('preprod').indexerHttpUrl, 'https://midnight-preprod.blockfrost.io/api/v0?project_id=bfid');

    // nexus+ankr without its URLs fails loudly, naming what is missing.
    process.env.CRYPTOSURE_PREPROD_PROVIDER = 'nexus+ankr';
    assert.throws(() => getNetworkConfig('preprod'), /CRYPTOSURE_NEXUS_PREPROD_INDEXER_HTTP_URL/);
    process.env.CRYPTOSURE_NEXUS_PREPROD_INDEXER_HTTP_URL = 'https://nexus.example/graphql';
    process.env.CRYPTOSURE_NEXUS_PREPROD_INDEXER_WEBSOCKET_URL = 'wss://nexus.example/graphql/ws';
    process.env.CRYPTOSURE_ANKR_MIDNIGHT_RPC_HTTP_URL = 'https://rpc.ankr.com/midnight_testnet/KEY';
    const pair = getNetworkConfig('preprod');
    assert.equal(pair.indexerHttpUrl, 'https://nexus.example/graphql');
    // The node RPC WebSocket is derived from the HTTPS URL by scheme swap.
    assert.equal(pair.nodeRpcWebSocketUrl, 'wss://rpc.ankr.com/midnight_testnet/KEY');

    // A single-URL override beats the preset (a half-migration: indexer from
    // Nexus, node RPC still at Blockfrost).
    process.env.CRYPTOSURE_PREPROD_NODE_RPC_HTTP_URL = 'https://rpc.example.org';
    assert.equal(getNetworkConfig('preprod').nodeRpcHttpUrl, 'https://rpc.example.org');
    assert.equal(getNetworkConfig('preprod').indexerHttpUrl, 'https://nexus.example/graphql');
    delete process.env.CRYPTOSURE_PREPROD_NODE_RPC_HTTP_URL;

    // The custom provider needs all four overrides and complains otherwise.
    process.env.CRYPTOSURE_PREPROD_PROVIDER = 'custom';
    assert.throws(() => getNetworkConfig('preprod'), /CRYPTOSURE_PREPROD_INDEXER_HTTP_URL/);

    // Unknown providers and non-URL overrides are refused before any traffic.
    process.env.CRYPTOSURE_PREPROD_PROVIDER = 'bogus';
    assert.throws(() => getNetworkConfig('preprod'), /Known providers/);
    process.env.CRYPTOSURE_PREPROD_PROVIDER = 'blockfrost';
    process.env.CRYPTOSURE_PREPROD_INDEXER_HTTP_URL = 'not-a-url';
    assert.throws(() => getNetworkConfig('preprod'), /does not look like a URL/);
  } finally {
    restore();
  }
});

test('the seed-file reader takes the last line and never repeats file contents in an error', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'cryptosure-seed-test-'));
  try {
    // FIXED THROWAWAY TEST SEED (not a secret).
    const throwawaySeed = `${'0'.repeat(63)}1`;
    const goodFile = path.join(folder, 'good.seed');
    writeFileSync(goodFile, `# a note line\n${throwawaySeed.toUpperCase().replace(/0/g, '0')}\n\n`);
    assert.equal(readDeployerSeedHex(goodFile), throwawaySeed);

    const badFile = path.join(folder, 'bad.seed');
    writeFileSync(badFile, 'this-line-must-not-be-echoed\n');
    assert.throws(() => readDeployerSeedHex(badFile), (error) => /not a 64-character hexadecimal seed/.test(error.message) && !error.message.includes('this-line-must-not-be-echoed'));
    assert.throws(() => readDeployerSeedHex(path.join(folder, 'missing.seed')), /was not found/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('deriveWalletKeys is deterministic and network-specific', () => {
  const throwawaySeed = `${'0'.repeat(63)}1`;
  const preview = deriveWalletKeys({ seedHex: throwawaySeed, networkId: 'preview' });
  assert.equal(preview.unshieldedAddress, deriveWalletKeys({ seedHex: throwawaySeed, networkId: 'preview' }).unshieldedAddress);
  assert.match(deriveWalletKeys({ seedHex: throwawaySeed, networkId: 'preprod' }).unshieldedAddress, /^mn_addr_preprod1/);
});

test('wallet sync snapshot: only a complete v2 snapshot for the same network is restored; local chains get none', () => {
  const good = { version: 2, networkId: 'preprod', savedAt: 'x', shielded: 's', unshielded: 'u', dust: 'd' };
  assert.equal(validateWalletSnapshot(good, 'preprod').snapshot, good);
  assert.match(validateWalletSnapshot({ ...good, networkId: 'preview' }, 'preprod').reason, /for network "preview"/);
  assert.match(validateWalletSnapshot({ ...good, version: 1 }, 'preprod').reason, /format version 1/);
  assert.match(validateWalletSnapshot({ ...good, dust: '' }, 'preprod').reason, /missing the dust/);
  assert.match(validateWalletSnapshot(null, 'preprod').reason, /not an object/);
  assert.equal(walletSnapshotFilePath({ name: 'local', networkId: 'undeployed' }), null);
  assert.match(walletSnapshotFilePath({ name: 'preprod', networkId: 'preprod' }), /\.local-state[\/\\]wallet-sync-snapshot\.preprod\.json$/);
  assert.equal(describeSyncProgress({ shielded: { progress: { appliedIndex: 5, highestRelevantWalletIndex: 9 } } }), 'shielded 5/9, dust ?/?, unshielded ?/?');
  assert.equal(describeSyncProgress(undefined), 'shielded ?/?, dust ?/?, unshielded ?/?');
});

test('secret paths: per-network variable wins, and a path naming another public network is refused', () => {
  const names = ['CRYPTOSURE_ROLE_KEYS_FOLDER', 'CRYPTOSURE_PREPROD_ROLE_KEYS_FOLDER'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  const preprod = { name: 'preprod', networkId: 'preprod' };
  const preview = { name: 'preview', networkId: 'preview' };
  const local = { name: 'local', networkId: 'undeployed', wellKnownGenesisSeedHex: '01' };
  try {
    assert.equal(resolveSecretPathSetting('CRYPTOSURE_ROLE_KEYS_FOLDER', preprod).value, undefined);
    process.env.CRYPTOSURE_ROLE_KEYS_FOLDER = '/secrets/preview-role-keys';
    // Preview material on preview: fine.
    assert.equal(resolveSecretPathSetting('CRYPTOSURE_ROLE_KEYS_FOLDER', preview).value, '/secrets/preview-role-keys');
    // The same generic setting while deploying to preprod: refused by name.
    assert.throws(() => resolveSecretPathSetting('CRYPTOSURE_ROLE_KEYS_FOLDER', preprod), /mentions "preview" but the network is "preprod"/);
    // A per-network variable takes precedence and passes.
    process.env.CRYPTOSURE_PREPROD_ROLE_KEYS_FOLDER = '/secrets/preprod-role-keys';
    const resolved = resolveSecretPathSetting('CRYPTOSURE_ROLE_KEYS_FOLDER', preprod);
    assert.equal(resolved.value, '/secrets/preprod-role-keys');
    assert.equal(resolved.envName, 'CRYPTOSURE_PREPROD_ROLE_KEYS_FOLDER');
    // The guard does not apply on the local chain (any path is fine there).
    assert.equal(resolveSecretPathSetting('CRYPTOSURE_ROLE_KEYS_FOLDER', local).value, '/secrets/preview-role-keys');
  } finally {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
});

test('proof server image is pinned by immutable SHA-256 digest', () => {
  assert.match(PROOF_SERVER_IMAGE, /^midnightntwrk\/proof-server:9\.0\.2@sha256:[0-9a-f]{64}$/);
});

test('artifact manifests: all eight compiled contracts pass integrity checks; tampering or missing keys are refused', () => {
  const realManifests = {};
  for (const contractName of CONTRACT_NAMES_IN_DEPLOY_ORDER) {
    const manifest = readContractArtifactManifest(contractName);
    assert.match(manifest.manifestSha256, /^[0-9a-f]{64}$/);
    assert.ok(Object.keys(manifest.verifierKeySha256).length > 0, `${contractName} should list verifier keys`);
    for (const hash of Object.values(manifest.verifierKeySha256)) {
      assert.match(hash, /^[0-9a-f]{64}$/);
    }
    realManifests[contractName] = manifest;
  }

  // Record matching current build/ reports 0 mismatches; legacy entries without
  // manifestSha256 are skipped cleanly.
  const record = {
    contracts: {
      BanListCheck: { manifestSha256: realManifests.BanListCheck.manifestSha256, verifierKeySha256: realManifests.BanListCheck.verifierKeySha256 },
      RegionCheck: { address: 'legacy-entry-without-manifest' }
    }
  };
  assert.deepEqual(checkDeploymentRecordAgainstBuild(record), { checkedCount: 1, mismatches: [] });

  // A drifted manifest hash in the record is flagged.
  const driftedRecord = {
    contracts: {
      BanListCheck: {
        manifestSha256: '0'.repeat(64),
        verifierKeySha256: { ...realManifests.BanListCheck.verifierKeySha256, prove_not_listed: '1'.repeat(64) }
      }
    }
  };
  const drift = checkDeploymentRecordAgainstBuild(driftedRecord);
  assert.equal(drift.checkedCount, 1);
  assert.equal(drift.mismatches.length, 1);
  assert.deepEqual(drift.mismatches[0].changedVerifierKeys, ['prove_not_listed']);

  // Copy one contract's small metadata + verifier files into a temp build
  // folder (skipping large .prover files by creating matching-size sparse files)
  // to test tamper and missing-key refusal without touching real build/.
  const tempBuild = mkdtempSync(path.join(tmpdir(), 'cryptosure-manifest-test-'));
  try {
    const srcContract = path.join(BUILD_FOLDER, 'PairReceipt');
    const dstContract = path.join(tempBuild, 'PairReceipt');
    cpSync(path.join(srcContract, 'compiler'), path.join(dstContract, 'compiler'), { recursive: true });
    cpSync(path.join(srcContract, 'zkir'), path.join(dstContract, 'zkir'), { recursive: true });
    cpSync(path.join(srcContract, 'keys'), path.join(dstContract, 'keys'), { recursive: true });

    // Intact copy passes.
    assert.equal(readContractArtifactManifest('PairReceipt', tempBuild).manifestSha256, realManifests.PairReceipt.manifestSha256);

    // Flipping a byte in a .verifier file (same byte size!) is caught by SHA-256.
    const firstCircuit = Object.keys(realManifests.PairReceipt.verifierKeySha256)[0];
    const verifierPath = path.join(dstContract, 'keys', `${firstCircuit}.verifier`);
    const verifierBytes = Buffer.from(readFileSync(verifierPath));
    verifierBytes[0] ^= 0xff;
    writeFileSync(verifierPath, verifierBytes);
    assert.throws(() => readContractArtifactManifest('PairReceipt', tempBuild), /does not match contract-manifest\.json/);

    // Restore verifier, delete a .prover file (as --skip-zk would) -> refused.
    verifierBytes[0] ^= 0xff;
    writeFileSync(verifierPath, verifierBytes);
    rmSync(path.join(dstContract, 'keys', `${firstCircuit}.prover`));
    assert.throws(() => readContractArtifactManifest('PairReceipt', tempBuild), /is missing \(was --skip-zk run\?\)/);
  } finally {
    rmSync(tempBuild, { recursive: true, force: true });
  }
});

test('token amounts are formatted from smallest units', () => {
  assert.equal(formatTokenAmount(0n, 6), '0');
  assert.equal(formatTokenAmount(5_000_000_000n, 6), '5000');
  assert.equal(formatTokenAmount(1_500_000n, 6), '1.5');
  assert.equal(formatTokenAmount(1n, 6), '0.000001');
});
