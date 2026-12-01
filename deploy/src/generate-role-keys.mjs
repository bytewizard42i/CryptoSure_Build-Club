// ============================================================================
// generate-role-keys.mjs — mint a fresh set of role keys, outside the repo
// ============================================================================
// WHAT IT DOES
//   Creates a folder and writes the seven role key files (admin, one
//   operator per check, wallet-hash) with fresh random 32-byte keys. The
//   folder gets mode 700, each file mode 600, and an existing file is never
//   overwritten. All the real work lives in src/role-keys.mjs so tests can
//   call it directly; this file is only the command-line wrapper.
//
// RUN
//   npm run generate-role-keys -- --folder <path outside the repo>
//
// Prints only the file names written, never a key.
// ============================================================================

import { generateRoleKeyFiles, ROLE_KEYS_FOLDER_ENV } from './role-keys.mjs';

// The value after `--folder`, or an error. There is no default: choosing
// where secrets live is a person's decision, not a script's guess.
function folderArgument() {
  const position = process.argv.indexOf('--folder');
  const value = position === -1 ? undefined : process.argv[position + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(
      'Usage: npm run generate-role-keys -- --folder <path outside the repo>\n' +
      'Next step: pick a folder on this computer that is not inside this repository.'
    );
  }
  return value;
}

function main() {
  const folder = folderArgument();
  const written = generateRoleKeyFiles(folder);
  console.log(`Wrote ${written.length} role key files to ${folder}:`);
  for (const file of written) console.log(`  ${file}`);
  console.log('\nEach file is mode 600 and the folder mode 700. The key is the last line of each file.');
  console.log(`Next step: set ${ROLE_KEYS_FOLDER_ENV}=${folder} in deploy/.env, then deploy as usual.`);
}

try {
  main();
} catch (error) {
  console.error(`\nFAILED: ${error.message}`);
  process.exit(1);
}
