import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  verifyModuleBoundaries,
  verifyModuleStructure,
} from '../../src/core/boundaryCheck.ts';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(currentDir, '..', '..');
const commonDir = path.resolve(serverDir, 'src', 'common');
const modulesDir = path.resolve(serverDir, 'src', 'modules');

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walk(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) results.push(full);
  }
  return results;
}

export function verifyCommonIsolation(): string[] {
  const violations: string[] = [];
  for (const file of walk(commonDir)) {
    const src = fs.readFileSync(file, 'utf8');
    let match: RegExpExecArray | null;
    IMPORT_RE.lastIndex = 0;
    while ((match = IMPORT_RE.exec(src)) !== null) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      if (!path.relative(modulesDir, resolved).startsWith('..')) {
        violations.push(`${path.relative(serverDir, file)} -> ${spec}`);
      }
    }
  }
  return violations;
}

const boundaryViolations = verifyModuleBoundaries();
const commonViolations = verifyCommonIsolation();
const structureViolations = verifyModuleStructure();

if (
  boundaryViolations.length > 0 ||
  commonViolations.length > 0 ||
  structureViolations.length > 0
) {
  console.error('ARCHITECTURE_VIOLATIONS:', {
    boundaryViolations,
    commonViolations,
    structureViolations,
  });
  process.exit(1);
}

console.log(
  'ARCHITECTURE_OK: boundaries hold and all modules include module, repository, schema, and README files.'
);
