#!/usr/bin/env node
/**
 * check-vault-writes.mjs — Static CI guard for upstream Thoth security issue #304.
 *
 * WHY THIS EXISTS:
 * In @txpipe/thoth-contracts@0.2.0, `attestation.compact` exports `claimsVault`
 * (and historically `nullifiers`) so the embedding contract can re-export them.
 * That means any circuit in an embedding contract could accidentally or
 * maliciously call `A_claimsVault.insert(...)` and bypass `A_verifyAttestation()`.
 *
 * WHAT IT DOES:
 * Scans every `.compact` file under `contracts/` (stripping comments) and fails
 * loudly if any file writes to `*claimsVault` or `*nullifiers` directly.
 * Only `A_verifyAttestation()` inside the upstream module may ever mutate them.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FORBIDDEN_PATTERNS = [
  {
    name: 'direct claimsVault mutation (Thoth issue #304)',
    regex: /\b[A-Za-z0-9_]*claimsVault\s*\.\s*(insert|insertDefault|remove|resetToDefault)\s*\(/g,
  },
  {
    name: 'direct nullifiers mutation (Thoth issue #304)',
    regex: /\b[A-Za-z0-9_]*nullifiers\s*\.\s*(insert|remove|resetToDefault)\s*\(/g,
  },
];

/** Remove `//` line comments and `/* ... *\/` block comments before scanning. */
export function stripCompactComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

/**
 * Scan a Compact source string for forbidden vault/nullifier writes.
 * Returns an array of violation objects (empty when clean).
 */
export function scanCompactSource(source, fileLabel = '<memory>') {
  const cleaned = stripCompactComments(source);
  const violations = [];
  for (const rule of FORBIDDEN_PATTERNS) {
    rule.regex.lastIndex = 0;
    let match;
    while ((match = rule.regex.exec(cleaned)) !== null) {
      const lineNumber = cleaned.slice(0, match.index).split('\n').length;
      violations.push({
        file: fileLabel,
        line: lineNumber,
        rule: rule.name,
        snippet: match[0].trim(),
      });
    }
  }
  return violations;
}

/** Recursively collect all `.compact` files inside a directory. */
function listCompactFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const fullPath = join(directory, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...listCompactFiles(fullPath));
    } else if (entry.endsWith('.compact')) {
      files.push(fullPath);
    }
  }
  return files;
}

// Run as CLI when executed directly (not when imported by unit tests).
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const targetDir = resolve(process.argv[2] ?? join(fileURLToPath(new URL('..', import.meta.url)), 'contracts'));
  const compactFiles = listCompactFiles(targetDir);
  if (compactFiles.length === 0) {
    console.error(`[check:vault-writes] No .compact files found in ${targetDir}`);
    process.exit(1);
  }

  const allViolations = [];
  for (const filePath of compactFiles) {
    const source = readFileSync(filePath, 'utf8');
    allViolations.push(...scanCompactSource(source, filePath));
  }

  if (allViolations.length > 0) {
    console.error('[check:vault-writes] FAILED — forbidden Thoth vault write(s) detected:');
    for (const v of allViolations) {
      console.error(`  - ${v.file}:${v.line} [${v.rule}]: ${v.snippet}`);
    }
    process.exit(1);
  }

  console.log(`[check:vault-writes] PASS — scanned ${compactFiles.length} Compact file(s), 0 forbidden vault writes.`);
}
