import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRootDir = path.resolve(currentDir, '..', '..', '..');

export interface BoundaryViolation {
  file: string;
  importedPath: string;
  reason: string;
}

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Verifies AC-18 / ADR-013 module boundary rule:
 * Files inside server/src/modules/<X>/ may only import from another module <Y> via
 * its public.ts contract (or events/* payload types).
 */
export function verifyModuleBoundaries(rootDir = defaultRootDir): BoundaryViolation[] {
  const modulesDir = path.resolve(rootDir, 'server', 'src', 'modules');
  const violations: BoundaryViolation[] = [];
  if (!fs.existsSync(modulesDir)) return violations;

  const moduleNames = fs
    .readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const modName of moduleNames) {
    const modDir = path.join(modulesDir, modName);
    const files = walkFiles(modDir);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      IMPORT_RE.lastIndex = 0;

      while ((match = IMPORT_RE.exec(content)) !== null) {
        const spec = match[1];
        if (!spec.startsWith('.')) continue;

        const resolved = path.resolve(path.dirname(file), spec);
        const relToModules = path.relative(modulesDir, resolved);
        if (relToModules.startsWith('..')) continue; // Outside modules/ (e.g. core/ or shared/)

        const parts = relToModules.split(path.sep);
        const targetModule = parts[0];
        if (targetModule === modName) continue; // Same module internal import allowed

        const targetSubpath = parts.slice(1).join('/');
        const isPublicContract =
          targetSubpath === 'public.ts' ||
          targetSubpath === 'public.js' ||
          targetSubpath === 'public';
        const isEventsType = targetSubpath.startsWith('events/');

        if (!isPublicContract && !isEventsType) {
          violations.push({
            file: path.relative(rootDir, file),
            importedPath: spec,
            reason: `Module "${modName}" imported private path "${targetSubpath}" from module "${targetModule}". Use "${targetModule}/public.ts" instead.`,
          });
        }
      }
    }
  }

  const commonDir = path.resolve(rootDir, 'server', 'src', 'common');
  for (const file of walkFiles(commonDir)) {
    const content = fs.readFileSync(file, 'utf8');
    let match: RegExpExecArray | null;
    IMPORT_RE.lastIndex = 0;

    while ((match = IMPORT_RE.exec(content)) !== null) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      const relToModules = path.relative(modulesDir, resolved);
      if (!relToModules.startsWith('..')) {
        violations.push({
          file: path.relative(rootDir, file),
          importedPath: spec,
          reason: 'common/ must never import from modules/. Use a Symbol contract token defined in common/.',
        });
      }
    }
  }

  return violations;
}
