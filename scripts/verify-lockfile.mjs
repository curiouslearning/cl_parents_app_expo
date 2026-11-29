import { readFileSync } from 'node:fs';

const lockfilePath = new URL('../package-lock.json', import.meta.url);
const publicRegistryPrefix = 'https://registry.npmjs.org/';
const forbiddenHostPattern = /(?:https?:)?\/\/[^/"\s]*replit\.local\b/i;

let lockfile;
try {
  lockfile = JSON.parse(readFileSync(lockfilePath, 'utf8'));
} catch (error) {
  console.error(`Unable to parse package-lock.json: ${error.message}`);
  process.exit(1);
}

const invalidResolvedUrls = Object.entries(lockfile.packages ?? {})
  .filter(([, packageInfo]) => packageInfo.resolved)
  .map(([packagePath, packageInfo]) => [packagePath, packageInfo.resolved])
  .filter(([, resolved]) => {
    return (
      forbiddenHostPattern.test(resolved) ||
      !resolved.startsWith(publicRegistryPrefix)
    );
  });

if (invalidResolvedUrls.length > 0) {
  console.error(
    'package-lock.json must only use public npm registry URLs. Found:',
  );
  for (const [packagePath, resolved] of invalidResolvedUrls) {
    console.error(`- ${packagePath}: ${resolved}`);
  }
  console.error(
    'Regenerate or sanitize the lockfile, then rerun `npm run verify:lockfile`.',
  );
  process.exit(1);
}

console.log('Lockfile verification passed: resolved packages use the public npm registry.');