// ============================================================================
// generate-maintenance-key.mjs — create the contract maintenance key file
// ============================================================================
// Thin wrapper over generateMaintenanceKeyFile() in maintenance-key.mjs so
// the logic can be unit-tested. One file, one key, used as all eight
// contracts' maintenance authority on a public-network deploy.
//
// RUN
//   npm run generate-maintenance-key -- --file <path outside the repo>
//
// Prints only the file path written, never a key.
// ============================================================================

import { generateMaintenanceKeyFile, MAINTENANCE_KEY_FILE_ENV } from './maintenance-key.mjs';

// The value after `--file`, or an error. There is no default: choosing
// where secrets live is a person's decision, not a script's guess.
function fileArgument() {
  const position = process.argv.indexOf('--file');
  const value = position === -1 ? undefined : process.argv[position + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(
      'Usage: npm run generate-maintenance-key -- --file <path outside the repo>\n' +
      'Next step: pick a file on this computer that is not inside this repository.'
    );
  }
  return value;
}

function main() {
  const file = fileArgument();
  const written = generateMaintenanceKeyFile(file);
  console.log(`Wrote the maintenance authority key file ${written} (mode 600). The key is the last line.`);
  console.log(`Next step: set ${MAINTENANCE_KEY_FILE_ENV}=${written} in deploy/.env, then deploy as usual.`);
}

try {
  main();
} catch (error) {
  console.error(`\nFAILED: ${error.message}`);
  process.exit(1);
}
