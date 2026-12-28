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
 * its index.ts contract (or events/* payload types).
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
        const isModuleContract =
          targetSubpath === 'index.ts' ||
          targetSubpath === 'index.js' ||
          targetSubpath === 'index';
        const isEventsType = targetSubpath.startsWith('events/');

        if (!isModuleContract && !isEventsType) {
          violations.push({
            file: path.relative(rootDir, file),
            importedPath: spec,
            reason: `Module "${modName}" imported private path "${targetSubpath}" from module "${targetModule}". Use "${targetModule}/index.ts" instead.`,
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

export function verifyModuleStructure(rootDir = defaultRootDir): string[] {
  const modulesDir = path.resolve(rootDir, 'server', 'src', 'modules');
  if (!fs.existsSync(modulesDir)) return [];

  const violations: string[] = [];
  const sharedSchemaPath = path.resolve(rootDir, 'server', 'src', 'shared', 'schemas.ts');
  if (fs.existsSync(sharedSchemaPath)) {
    violations.push('server/src/shared/schemas.ts: move schema definitions into their owning modules');
  }
  const sharedTypesPath = path.resolve(rootDir, 'server', 'src', 'shared', 'types.ts');
  if (fs.existsSync(sharedTypesPath)) {
    violations.push('server/src/shared/types.ts: move domain types into their owning modules');
  }
  const sourceDir = path.resolve(rootDir, 'server', 'src');
  for (const file of walkFiles(sourceDir)) {
    const content = fs.readFileSync(file, 'utf8');
    IMPORT_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = IMPORT_RE.exec(content)) !== null) {
      if (match[1] === '@shared/types.ts') {
        violations.push(
          `${path.relative(rootDir, file)}: import module contracts from their index.ts files instead of @shared/types.ts`
        );
        break;
      }
    }
  }
  const moduleDirs = fs
    .readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());

  for (const moduleDir of moduleDirs) {
    const requiredFiles = [
      `${moduleDir.name}.module.ts`,
      `${moduleDir.name}.repository.ts`,
      `${moduleDir.name}.schema.ts`,
      'README.md',
    ];
    for (const requiredFile of requiredFiles) {
      if (!fs.existsSync(path.join(modulesDir, moduleDir.name, requiredFile))) {
        violations.push(`${moduleDir.name}: missing required ${requiredFile}`);
      }
    }
    const schemaPath = path.join(modulesDir, moduleDir.name, `${moduleDir.name}.schema.ts`);
    if (fs.existsSync(schemaPath) && fs.readFileSync(schemaPath, 'utf8').includes('@shared/schemas.ts')) {
      violations.push(`${moduleDir.name}: schema definitions must be owned by the module, not imported from @shared/schemas.ts`);
    }
  }

  return violations;
}
