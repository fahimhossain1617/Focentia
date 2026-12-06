import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function run(cmd, opts = {}) {
  return execSync(cmd, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

function bumpSemver(current, targetArg) {
  const clean = current.replace(/^v/i, '').trim();
  const [maj, min, pat] = clean.split('.').map((n) => Number.parseInt(n, 10) || 0);
  if (!targetArg || targetArg === 'patch') return `${maj}.${min}.${pat + 1}`;
  if (targetArg === 'minor') return `${maj}.${min + 1}.0`;
  if (targetArg === 'major') return `${maj + 1}.0.0`;
  if (/^\d+\.\d+\.\d+$/.test(targetArg.replace(/^v/i, ''))) {
    return targetArg.replace(/^v/i, '');
  }
  throw new Error(`Invalid version/bump argument "${targetArg}". Use patch, minor, major, or X.Y.Z`);
}

function parseCliArgs(argv) {
  let bumpArg = 'patch';
  let notesArg = '';
  let minNativeArg = '';
  let mandatoryFlag = undefined;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') {
      dryRun = true;
    } else if (a === '--mandatory') {
      mandatoryFlag = true;
    } else if (a === '--notes' && argv[i + 1]) {
      notesArg = argv[++i];
    } else if (a === '--min-native' && argv[i + 1]) {
      minNativeArg = argv[++i];
    } else if (!a.startsWith('--')) {
      bumpArg = a;
    }
  }
  return { bumpArg, notesArg, minNativeArg, mandatoryFlag, dryRun };
}

function main() {
  const { bumpArg, notesArg, minNativeArg, mandatoryFlag, dryRun } = parseCliArgs(
    process.argv.slice(2)
  );

  const rootPkgPath = path.join(rootDir, 'package.json');
  const frontendPkgPath = path.join(rootDir, 'frontend', 'package.json');
  const configTsPath = path.join(rootDir, 'frontend', 'src', 'config.ts');
  const otaCfgPath = path.join(rootDir, 'ota.config.json');
  const releaseNotesPath = path.join(rootDir, 'RELEASE_NOTES.md');

  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
  const frontendPkg = JSON.parse(fs.readFileSync(frontendPkgPath, 'utf8'));
  const currentVersion = String(frontendPkg.version || '1.1.0').trim();
  const nextVersion = bumpSemver(currentVersion, bumpArg);
  const tagName = `v${nextVersion}`;

  console.log(`[Release] Version bump: ${currentVersion} -> ${nextVersion} (${tagName})`);

  if (!dryRun) {
    const existingTag = spawnSync('git', ['rev-parse', '-q', '--verify', `refs/tags/${tagName}`], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    if (existingTag.status === 0) {
      console.error(`[Release] Tag ${tagName} already exists locally. Aborting.`);
      process.exit(1);
    }

    const dirtyStatus = run('git status --porcelain', { capture: true }).trim();
    if (dirtyStatus) {
      console.warn('[Release] Note: uncommitted workspace changes detected and will be included unless staged separately:');
      console.warn(dirtyStatus);
    }
  }

  if (dryRun) {
    console.log('[Release] --dry-run enabled: no files modified, no commit/tag/push executed.');
    return;
  }

  rootPkg.version = nextVersion;
  frontendPkg.version = nextVersion;
  fs.writeFileSync(rootPkgPath, JSON.stringify(rootPkg, null, 2) + '\n', 'utf8');
  fs.writeFileSync(frontendPkgPath, JSON.stringify(frontendPkg, null, 2) + '\n', 'utf8');

  if (fs.existsSync(configTsPath)) {
    const cfgSrc = fs.readFileSync(configTsPath, 'utf8');
    const updatedCfgSrc = cfgSrc.replace(
      /export const APP_VERSION = .*;/,
      `export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "${nextVersion}";`
    );
    fs.writeFileSync(configTsPath, updatedCfgSrc, 'utf8');
  }

  if (fs.existsSync(otaCfgPath) && (minNativeArg || mandatoryFlag !== undefined)) {
    const otaCfg = JSON.parse(fs.readFileSync(otaCfgPath, 'utf8'));
    if (minNativeArg) otaCfg.minNativeVersion = minNativeArg;
    if (mandatoryFlag !== undefined) otaCfg.mandatory = mandatoryFlag;
    fs.writeFileSync(otaCfgPath, JSON.stringify(otaCfg, null, 2) + '\n', 'utf8');
  }

  if (notesArg) {
    const bullets = notesArg
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3)
      .map((s) => `- ${s}`)
      .join('\n');
    fs.writeFileSync(
      releaseNotesPath,
      `# Release Notes (${tagName})\n\n${bullets}\n`,
      'utf8'
    );
  }

  run('git add -A');
  run(`git commit -m "chore(release): ${tagName}"`);
  run(`git tag -a ${tagName} -m "Release ${tagName}"`);
  run('git push origin HEAD');
  run(`git push origin ${tagName}`);

  console.log(`\n[Release] Done! Pushed ${tagName}. GitHub Actions (.github/workflows/release.yml) will now build and publish bundle.zip + version.json.`);
}

main();
