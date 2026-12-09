// ============================================================================
// config.mjs — which network, which addresses, which folders
// ============================================================================
// WHAT THIS IS
//   The one place that knows the web addresses of each Midnight network and
//   where things live on this computer. Every other script asks this file
//   instead of typing a URL itself, so changing network is a one-line change.
//
// WHERE THE FACTS CAME FROM (checked 2026-11-25/26)
//   - Preview endpoints and network id: Midnight's official docs repository
//     (github.com/midnightntwrk/midnight-docs) and the task brief.
//   - Versions: the official compatibility matrix,
//     docs/relnotes/support-matrix.json in that same repository.
//   - In Midnight.js 5 there is NO global setNetworkId(). The network id is
//     handed to each provider/wallet as configuration instead
//     (@midnight-ntwrk/midnight-js-types, interface MidnightConfig).
//
// NOTHING SECRET LIVES HERE
//   The Blockfrost project id (needed only for preprod) is read from an
//   environment variable at run time and is never written to disk by us.
//
// IDEAS, NOT BUILT
//   IDEA: a 'mainnet' entry, once the program has been audited.
//   IDEA: an 'undeployed' entry for a local docker node + indexer.
// ============================================================================

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ---- Folders ---------------------------------------------------------------
// deploy/src/config.mjs -> deploy/ -> the repository root.
export const DEPLOY_FOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPOSITORY_ROOT = path.resolve(DEPLOY_FOLDER, '..');
// The Compact compiler's output: build/<ContractName>/{contract,keys,zkir,compiler}
export const BUILD_FOLDER = path.join(REPOSITORY_ROOT, 'build');
// One JSON file per network, recording what we deployed there. Safe to commit:
// it holds only public addresses and transaction ids.
export const DEPLOYMENTS_FOLDER = path.join(DEPLOY_FOLDER, 'deployments');
// Machine-local data that must NOT be committed (see deploy/.gitignore):
// the encrypted private-state database and copies of the compiled contracts.
export const LOCAL_STATE_FOLDER = path.join(DEPLOY_FOLDER, '.local-state');
export const COMPILED_CONTRACT_COPIES_FOLDER = path.join(DEPLOY_FOLDER, '.compiled-contracts');

// ---- Where the deployer's seed is read from ---------------------------------
// Only the PATH is configured, never the seed itself, and there is NO
// default: a committed default would be one machine's private path made
// public (and a seed file must live outside the repository anyway). The
// local rehearsal chain is the exception — it does not need this setting,
// because it has its own public genesis seed (seed-file.mjs).
export function deployerSeedFilePath() {
  const configured = process.env.CRYPTOSURE_DEPLOYER_SEED_FILE;
  if (!configured) {
    throw new Error(
      'CRYPTOSURE_DEPLOYER_SEED_FILE is not set, and there is no default: the path to your seed file must be named explicitly.\n' +
      'Next step: set CRYPTOSURE_DEPLOYER_SEED_FILE to the path of a file OUTSIDE this repository whose last line is the 64-hex-character seed. deploy/.env (git-ignored) is the usual place; see deploy/.env.example.'
    );
  }
  return configured;
}
// ---- Per-network secret paths ------------------------------------------------
// Preview and preprod each have their OWN role keys, maintenance key and holder
// kits (never shared between networks). To make a mix-up impossible when both
// are configured at once, a setting may be given per network:
//   CRYPTOSURE_PREPROD_ROLE_KEYS_FOLDER beats CRYPTOSURE_ROLE_KEYS_FOLDER on
//   preprod, and so on for every network name (uppercased).
// And a cheap guard: on a public network, a path whose name mentions ANOTHER
// public network (e.g. ".../preview-role-keys" while deploying to preprod) is
// refused outright, because that is exactly the mistake this is meant to stop.
const PUBLIC_NETWORK_NAMES_FOR_PATH_GUARD = ['preview', 'preprod', 'mainnet'];

/**
 * @param {string} baseEnvName  e.g. 'CRYPTOSURE_ROLE_KEYS_FOLDER'
 * @param {object} network      from getNetworkConfig()
 * @returns {{value: string|undefined, envName: string}} the path and which variable supplied it
 */
export function resolveSecretPathSetting(baseEnvName, network) {
  const networkSpecificEnvName = baseEnvName.replace(/^CRYPTOSURE_/, `CRYPTOSURE_${network.name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_`);
  const specific = process.env[networkSpecificEnvName];
  const envName = specific ? networkSpecificEnvName : baseEnvName;
  const value = specific || process.env[baseEnvName];
  if (value && network.wellKnownGenesisSeedHex === undefined) {
    const lowered = value.toLowerCase();
    const foreign = PUBLIC_NETWORK_NAMES_FOR_PATH_GUARD.find((name) => name !== network.name && lowered.includes(name));
    if (foreign) {
      throw new Error(
        `${envName} points at a path that mentions "${foreign}" but the network is "${network.name}": ${value}\n` +
        `Secrets are never shared between networks. Next step: set ${networkSpecificEnvName} (or ${baseEnvName}) to the ${network.name} material.`
      );
    }
  }
  return { value, envName };
}

/** True when the person running the script named a seed file themselves. */
export function deployerSeedFileWasChosenExplicitly() {
  return Boolean(process.env.CRYPTOSURE_DEPLOYER_SEED_FILE);
}

// ---- The proof server --------------------------------------------------------
// A program running on THIS computer (docker image midnightntwrk/proof-server)
// that turns private inputs into zero-knowledge proofs. Private inputs are sent
// to it, so it should only ever be a local address.
// Pinned by immutable image digest (not only the mutable ":9.0.2" tag) so a
// fresh pull on another machine is guaranteed to run the exact same binary.
export const PROOF_SERVER_IMAGE = 'midnightntwrk/proof-server:9.0.2@sha256:787ef99db4b4706eb14d94ad389ca45f1c09bcdf740afecb01899bfbda63dc64';

export function proofServerUrl() {
  return process.env.CRYPTOSURE_PROOF_SERVER_URL || 'http://127.0.0.1:6300';
}

// How long a transaction we build stays valid, in seconds. Proving eight
// circuits on a laptop can take a while, so this is generous.
export const TRANSACTION_TIME_TO_LIVE_SECONDS = 30 * 60;

// ---- The network table --------------------------------------------------------
// Each entry is a FUNCTION so that an entry needing an environment variable
// (preprod) only complains when someone actually asks for that network.
const NETWORK_BUILDERS = {
  // Preview: Midnight's public test network that needs no account.
  // TESTED: yes (see deploy/README.md for exactly what was run).
  preview: () => ({
    name: 'preview',
    networkId: 'preview',
    tested: true,
    nodeRpcHttpUrl: 'https://rpc.preview.midnight.network',
    nodeRpcWebSocketUrl: 'wss://rpc.preview.midnight.network',
    indexerHttpUrl: 'https://indexer.preview.midnight.network/api/v4/graphql',
    indexerWebSocketUrl: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
    faucetWebPage: 'https://midnight-tmnight-preview.nethermind.dev/'
  }),

  // Local: a private one-node chain in Docker on this computer, for
  // REHEARSALS (see deploy/local-network/compose.yml). Its network id is
  // 'undeployed', the id Midnight uses for chains that are not public. A
  // wallet funded at genesis exists there, so no faucet is needed.
  // TESTED: yes, this is where the scripts were exercised end to end.
  local: () => ({
    name: 'local',
    networkId: 'undeployed',
    tested: true,
    nodeRpcHttpUrl: 'http://127.0.0.1:9944',
    nodeRpcWebSocketUrl: 'ws://127.0.0.1:9944',
    indexerHttpUrl: 'http://127.0.0.1:8088/api/v4/graphql',
    indexerWebSocketUrl: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
    faucetWebPage: null,
    // NOT A SECRET: the publicly documented seed of the wallet that every
    // Midnight "dev" chain funds at genesis (it appears in Midnight's own
    // example code). It controls nothing on any public network. Used only
    // when the network is 'local' and no seed file was named explicitly.
    wellKnownGenesisSeedHex: '0000000000000000000000000000000000000000000000000000000000000001'
  }),

  // Preprod: reachable through several possible "pipe" providers, because
  // Blockfrost (the original one) announced its shutdown in December 2026.
  // Which pipe is used is chosen with CRYPTOSURE_PREPROD_PROVIDER:
  //
  //   blockfrost   (default) indexer + node RPC both from Blockfrost, needs
  //                BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID. Works while
  //                Blockfrost's Midnight endpoints are still up.
  //   nexus+ankr   indexer from Nexus (nexus.gerowallet.io), node RPC from
  //                Ankr (ankr.com/rpc). Needs the full endpoint URLs copied
  //                from those dashboards; see deploy/.env.example.
  //   custom       every URL given individually, for self-hosting or any
  //                future provider.
  //
  // Whichever preset is used, EVERY single URL can be overridden afterwards
  // with CRYPTOSURE_PREPROD_INDEXER_HTTP_URL, ..._INDEXER_WEBSOCKET_URL,
  // ..._NODE_RPC_HTTP_URL and ..._NODE_RPC_WEBSOCKET_URL (see the override
  // layer in getNetworkConfig), so a half-migration (e.g. Blockfrost indexer
  // plus Ankr node RPC) is possible without any code change.
  //
  // TESTED: blockfrost confirmed end to end on 9 Dec 2026 (DUST registration,
  // all 8 contracts, 19 wiring steps, clearance + bind + prove, rotation,
  // maintenance key exercise, binder succession, and gen-2 bind through the
  // retired binder's require_unbound gate). nexus+ankr and custom remain
  // untested on-chain until run against those pipes.
  preprod: () => {
    const provider = (process.env.CRYPTOSURE_PREPROD_PROVIDER || 'blockfrost').toLowerCase();
    const faucetWebPage = 'https://midnight-tmnight-preprod.nethermind.dev/';
    const base = { name: 'preprod', networkId: 'preprod', tested: provider === 'blockfrost', faucetWebPage };

    if (provider === 'blockfrost') {
      const projectId = process.env.BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID;
      if (!projectId) {
        throw new Error(
          'The preprod network is served by Blockfrost and needs a project id.\n' +
          'Next step: create a Midnight preprod project at blockfrost.io, then run with\n' +
          '  BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID=<your id> npm run <script> -- --network preprod\n' +
          '(Put it in your shell or a git-ignored .env file, never in code.\n' +
          'NOTE: Blockfrost is shutting down. If it refuses new Midnight projects, set\n' +
          'CRYPTOSURE_PREPROD_PROVIDER=nexus+ankr and see deploy/.env.example.)'
        );
      }
      if (!/^[A-Za-z0-9_-]+$/.test(projectId)) {
        throw new Error('BLOCKFROST_MIDNIGHT_PREPROD_PROJECT_ID contains unexpected characters; expected letters, digits, "-" or "_".');
      }
      const query = `?project_id=${projectId}`;
      return {
        ...base,
        provider: 'blockfrost',
        nodeRpcHttpUrl: `https://rpc.midnight-preprod.blockfrost.io${query}`,
        nodeRpcWebSocketUrl: `wss://rpc.midnight-preprod.blockfrost.io${query}`,
        indexerHttpUrl: `https://midnight-preprod.blockfrost.io/api/v0${query}`,
        indexerWebSocketUrl: `wss://midnight-preprod.blockfrost.io/api/v0/ws${query}`
      };
    }

    if (provider === 'nexus+ankr') {
      // Nexus and Ankr both hand you FULL endpoint URLs in their dashboards
      // (Nexus: indexer HTTP + WebSocket with the key inside; Ankr: one node
      // RPC URL with the key in the path). We take them verbatim rather than
      // guessing at their shapes, so a change on their side is a .env edit,
      // not a code edit.
      const indexerHttpUrl = process.env.CRYPTOSURE_NEXUS_PREPROD_INDEXER_HTTP_URL;
      const indexerWebSocketUrl = process.env.CRYPTOSURE_NEXUS_PREPROD_INDEXER_WEBSOCKET_URL;
      const nodeRpcHttpUrl = process.env.CRYPTOSURE_ANKR_MIDNIGHT_RPC_HTTP_URL;
      const missing = [];
      if (!indexerHttpUrl) missing.push('CRYPTOSURE_NEXUS_PREPROD_INDEXER_HTTP_URL (copy it from your Nexus project at nexus.gerowallet.io)');
      if (!indexerWebSocketUrl) missing.push('CRYPTOSURE_NEXUS_PREPROD_INDEXER_WEBSOCKET_URL (same Nexus project, the WebSocket address)');
      if (!nodeRpcHttpUrl) missing.push('CRYPTOSURE_ANKR_MIDNIGHT_RPC_HTTP_URL (copy it from ankr.com/rpc -> your project -> Midnight; it looks like https://rpc.ankr.com/midnight_testnet/<key>)');
      if (missing.length > 0) {
        throw new Error(
          'CRYPTOSURE_PREPROD_PROVIDER=nexus+ankr but these settings are missing:\n  - ' + missing.join('\n  - ') +
          '\nNext step: paste the full endpoint URLs into your git-ignored .env file. They contain API keys: never commit them.'
        );
      }
      // Ankr serves WebSocket at the same address with the wss scheme unless
      // the dashboard gave a separate one.
      const nodeRpcWebSocketUrl = process.env.CRYPTOSURE_ANKR_MIDNIGHT_RPC_WEBSOCKET_URL
        || nodeRpcHttpUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
      return {
        ...base,
        provider: 'nexus+ankr',
        nodeRpcHttpUrl,
        nodeRpcWebSocketUrl,
        indexerHttpUrl,
        indexerWebSocketUrl
      };
    }

    if (provider === 'custom') {
      // Every URL comes straight from the universal override variables
      // (read below in getNetworkConfig). Here we only check they exist,
      // so a half-written .env fails loudly before any network traffic.
      const required = [
        'CRYPTOSURE_PREPROD_INDEXER_HTTP_URL',
        'CRYPTOSURE_PREPROD_INDEXER_WEBSOCKET_URL',
        'CRYPTOSURE_PREPROD_NODE_RPC_HTTP_URL',
        'CRYPTOSURE_PREPROD_NODE_RPC_WEBSOCKET_URL'
      ];
      const missing = required.filter((name) => !process.env[name]);
      if (missing.length > 0) {
        throw new Error(
          'CRYPTOSURE_PREPROD_PROVIDER=custom but these settings are missing:\n  - ' + missing.join('\n  - ') +
          '\nNext step: fill them in your git-ignored .env file with the endpoint URLs of your provider or your own node and indexer.'
        );
      }
      // Placeholders; the override layer in getNetworkConfig fills them in.
      return { ...base, provider: 'custom', nodeRpcHttpUrl: '', nodeRpcWebSocketUrl: '', indexerHttpUrl: '', indexerWebSocketUrl: '' };
    }

    throw new Error(
      `Unknown CRYPTOSURE_PREPROD_PROVIDER "${provider}". Known providers: blockfrost, nexus+ankr, custom.\n` +
      'Next step: fix the value in your .env file (or delete the line to use the default, blockfrost).'
    );
  }
};

export const KNOWN_NETWORK_NAMES = Object.keys(NETWORK_BUILDERS);

/**
 * The settings for one network.
 * @param {string} networkName  'preview', 'local' or 'preprod'
 */
// The universal override layer: for ANY network, each of the four endpoint
// URLs can be replaced individually with an environment variable named
//   CRYPTOSURE_<NETWORK>_INDEXER_HTTP_URL
//   CRYPTOSURE_<NETWORK>_INDEXER_WEBSOCKET_URL
//   CRYPTOSURE_<NETWORK>_NODE_RPC_HTTP_URL
//   CRYPTOSURE_<NETWORK>_NODE_RPC_WEBSOCKET_URL
// (<NETWORK> uppercased, e.g. CRYPTOSURE_PREPROD_INDEXER_HTTP_URL). This is
// what makes the pipe genuinely pluggable: provider presets only pick the
// defaults, and a migration of one piece at a time (say, move the indexer to
// Nexus while Blockfrost still serves the node RPC) is a .env edit.
const OVERRIDEABLE_URL_FIELDS = [
  ['indexerHttpUrl', 'INDEXER_HTTP_URL'],
  ['indexerWebSocketUrl', 'INDEXER_WEBSOCKET_URL'],
  ['nodeRpcHttpUrl', 'NODE_RPC_HTTP_URL'],
  ['nodeRpcWebSocketUrl', 'NODE_RPC_WEBSOCKET_URL']
];

export function getNetworkConfig(networkName) {
  const build = NETWORK_BUILDERS[networkName];
  if (build === undefined) {
    throw new Error(`Unknown network "${networkName}". Known networks: ${KNOWN_NETWORK_NAMES.join(', ')}.`);
  }
  const network = build();
  const prefix = `CRYPTOSURE_${networkName.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_`;
  const overriddenFields = [];
  for (const [field, suffix] of OVERRIDEABLE_URL_FIELDS) {
    const override = process.env[prefix + suffix];
    if (override) {
      if (!/^(https?|wss?):\/\//.test(override)) {
        throw new Error(`${prefix + suffix} does not look like a URL (expected it to start with http://, https://, ws:// or wss://).`);
      }
      network[field] = override;
      overriddenFields.push(field);
    }
  }
  if (!network.tested) {
    console.warn(`WARNING: the "${networkName}" network configuration is UNTESTED. Expect to fix URLs before it works.`);
  }
  if (overriddenFields.length > 0) {
    console.warn(`NOTE: ${networkName} endpoint override(s) active for: ${overriddenFields.join(', ')}.`);
  }
  return network;
}

/**
 * Which network a script should use: `--network <name>` on the command line,
 * else the CRYPTOSURE_NETWORK environment variable, else preview.
 */
export function networkNameFromCommandLine(commandLineArguments = process.argv.slice(2)) {
  const flagPosition = commandLineArguments.indexOf('--network');
  if (flagPosition !== -1) {
    const value = commandLineArguments[flagPosition + 1];
    if (value === undefined) throw new Error('--network needs a value, for example: --network preview');
    return value;
  }
  return process.env.CRYPTOSURE_NETWORK || 'preview';
}

/**
 * The exact SDK versions installed, read from deploy/package.json so the
 * deployment record can say what it was made with. (They are pinned exactly;
 * see README "Versions".)
 */
export function installedSdkVersions() {
  const packageJson = JSON.parse(readFileSync(path.join(DEPLOY_FOLDER, 'package.json'), 'utf8'));
  return { ...packageJson.dependencies };
}

/**
 * The compiler that produced build/, as the compiler itself recorded it in
 * build/<Contract>/compiler/contract-info.json.
 */
export function compilerVersionsOfBuild(contractName = 'ClearanceRegistry') {
  const info = JSON.parse(readFileSync(path.join(BUILD_FOLDER, contractName, 'compiler', 'contract-info.json'), 'utf8'));
  return {
    compactCompiler: info['compiler-version'],
    compactLanguage: info['language-version'],
    compactRuntime: info['runtime-version']
  };
}
