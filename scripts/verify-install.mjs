import { accessSync, constants, existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// --- Node version check -----------------------------------------------------
// package.json pins engines.node exactly, and .nvmrc is the same version. npm
// scripts reach this file through scripts/ensure-node.sh, which switches to the
// pinned Node via nvm; this is the backstop for direct `node` invocations.
const wantNode = readFileSync(resolve('.nvmrc'), 'utf8').trim();
if (process.versions.node !== wantNode) {
  console.error(`Node v${process.versions.node} is active but .nvmrc pins v${wantNode}.`);
  console.error('Run `nvm use` in the repo, or prefix the command with `scripts/ensure-node.sh --`, then retry.');
  process.exit(1);
}

// --- Patch-package version check -------------------------------------------
// Every patch in patches/ that targets a direct dependency must be stamped
// with the version that package-lock.json actually resolves. Otherwise a
// dependency update leaves a stale patch that patch-package applies noisily
// (or not at all), silently breaking workarounds like the HTTPS preview
// asset patch.

function parsePatchFilename(filename) {
  // patch-package filenames: <name>+<version>.patch, where scoped packages
  // encode the slash as '+': @scope+name+1.2.3.patch
  const base = filename.replace(/\.patch$/, '');
  const parts = base.split('+');
  if (parts.length < 2) return null;
  const version = parts[parts.length - 1];
  let name;
  if (parts[0].startsWith('@')) {
    if (parts.length < 3) return null;
    name = `${parts[0]}/${parts.slice(1, -1).join('+')}`;
  } else {
    name = parts.slice(0, -1).join('+');
  }
  return { name, version };
}

function checkPatchVersions() {
  const patchesDir = resolve('patches');
  if (!existsSync(patchesDir)) return [];

  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  const directDeps = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);

  const lock = JSON.parse(readFileSync(resolve('package-lock.json'), 'utf8'));
  const errors = [];

  for (const filename of readdirSync(patchesDir)) {
    if (!filename.endsWith('.patch')) continue;
    const parsed = parsePatchFilename(filename);
    if (!parsed) {
      errors.push(`patches/${filename}: cannot parse package name/version from filename.`);
      continue;
    }
    if (!directDeps.has(parsed.name)) continue;

    const lockEntry = lock.packages?.[`node_modules/${parsed.name}`];
    if (!lockEntry?.version) {
      errors.push(
        `patches/${filename}: ${parsed.name} is not resolved in package-lock.json.`,
      );
      continue;
    }
    if (lockEntry.version !== parsed.version) {
      errors.push(
        `patches/${filename} targets ${parsed.name}@${parsed.version}, but package-lock.json resolves ${parsed.name}@${lockEntry.version}. ` +
          `Re-create the patch against the resolved version (npx patch-package ${parsed.name}) or align the dependency.`,
      );
    }
  }

  return errors;
}

const patchErrors = checkPatchVersions();
if (patchErrors.length > 0) {
  console.error('Stale patch-package patches detected:');
  for (const err of patchErrors) console.error(`  - ${err}`);
  process.exit(1);
}

const requiredExecutables = [
  ['Jest', 'node_modules/jest/bin/jest.js'],
  ['TypeScript', 'node_modules/typescript/bin/tsc'],
];

const missing = requiredExecutables
  .filter(([, relativePath]) => {
    const executablePath = resolve(relativePath);
    if (!existsSync(executablePath)) return true;

    try {
      accessSync(executablePath, constants.R_OK);
      return false;
    } catch {
      return true;
    }
  })
  .map(([name]) => name);

if (missing.length > 0) {
  console.error(
    `Incomplete dependency install: ${missing.join(
      ' and ',
    )} ${missing.length === 1 ? 'is' : 'are'} unavailable.`,
  );
  console.error('Run `npm ci` from the repository root, then retry.');
  process.exit(1);
}

console.log('Install verification passed: Jest and TypeScript are available locally.');