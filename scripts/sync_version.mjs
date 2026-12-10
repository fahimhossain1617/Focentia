import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const frontendDir = path.join(rootDir, 'frontend');

const PATHS = {
  versionConfig: path.join(rootDir, 'version.config.json'),
  rootPkg: path.join(rootDir, 'package.json'),
  frontendPkg: path.join(frontendDir, 'package.json'),
  configTs: path.join(frontendDir, 'src', 'config.ts'),
  otaConfig: path.join(rootDir, 'ota.config.json'),
  srcManifest: path.join(frontendDir, 'src', 'data', 'release-manifest.json'),
  pubManifest: path.join(frontendDir, 'public', 'downloads', 'release-manifest.json'),
  releaseConfig: path.join(frontendDir, 'src', 'config', 'release.config.json'),
  publicVersionJson: path.join(frontendDir, 'public', 'version.json'),
  syncReleaseScript: path.join(frontendDir, 'scripts', 'sync_release_config.mjs'),
  gradleBuild: path.join(frontendDir, 'android', 'app', 'build.gradle'),
  downloadsDir: path.join(frontendDir, 'public', 'downloads'),
};

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function parseSemver(version) {
  const clean = String(version || '1.0.0').trim().replace(/^v/i, '');
  const parts = clean.split('.').map((p) => Number.parseInt(p.replace(/[^0-9]/g, ''), 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function computeVersionCode(versionName, minCode = 0) {
  const [maj, min, pat] = parseSemver(versionName);
  const formulaCode = (maj || 1) * 10000 + min * 100 + pat;
  return Math.max(formulaCode, minCode);
}

function bumpSemver(current, targetArg) {
  const [maj, min, pat] = parseSemver(current);
  if (!targetArg || targetArg === 'patch') return `${maj}.${min}.${pat + 1}`;
  if (targetArg === 'minor') return `${maj}.${min + 1}.0`;
  if (targetArg === 'major') return `${maj + 1}.0.0`;
  const cleaned = targetArg.replace(/^v/i, '').trim();
  if (/^\d+\.\d+\.\d+$/.test(cleaned)) return cleaned;
  throw new Error(`Invalid bump target "${targetArg}". Use patch, minor, major, or X.Y.Z`);
}

function parseCliArgs(argv) {
  const args = { check: false, webOnly: false, bump: '', notes: '' };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--check') args.check = true;
    else if (token === '--web-only') args.webOnly = true;
    else if (token === '--bump' && argv[i + 1]) args.bump = argv[++i];
    else if (token === '--notes' && argv[i + 1]) args.notes = argv[++i];
  }
  return args;
}

function inspectApkStats(versionName) {
  const apkFileName = `Focentia-${versionName}.apk`;
  const apkPath = path.join(PATHS.downloadsDir, apkFileName);
  if (!fs.existsSync(apkPath)) {
    return { exists: false, apkFileName, apkPath, sizeBytes: 0, sizeMB: 0, sha256: '' };
  }
  const buf = fs.readFileSync(apkPath);
  const sizeBytes = buf.length;
  const sizeMB = Number((sizeBytes / (1024 * 1024)).toFixed(2));
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { exists: true, apkFileName, apkPath, sizeBytes, sizeMB, sha256 };
}

function runCheck() {
  if (!fs.existsSync(PATHS.versionConfig)) {
    console.error('[version:check] Missing root version.config.json');
    process.exit(1);
  }
  const vCfg = readJson(PATHS.versionConfig);
  const versionName = String(vCfg.versionName || '').trim();
  const versionCode = Number(vCfg.versionCode || 0);
  const minNativeVersion = String(vCfg.minNativeVersion || versionName).trim();
  const siteUrl = String(vCfg.siteUrl || 'https://focentia.vercel.app').replace(/\/$/, '');
  const apkStats = inspectApkStats(versionName);

  const errors = [];

  const rootPkg = readJson(PATHS.rootPkg);
  if (rootPkg.version !== versionName) {
    errors.push(`package.json version="${rootPkg.version}" != "${versionName}"`);
  }

  const fePkg = readJson(PATHS.frontendPkg);
  if (fePkg.version !== versionName) {
    errors.push(`frontend/package.json version="${fePkg.version}" != "${versionName}"`);
  }

  const configTs = fs.readFileSync(PATHS.configTs, 'utf8');
  if (!configTs.includes(`"${versionName}"`)) {
    errors.push(`frontend/src/config.ts APP_VERSION fallback does not match "${versionName}"`);
  }

  const otaCfg = readJson(PATHS.otaConfig);
  if (otaCfg.minNativeVersion !== minNativeVersion) {
    errors.push(`ota.config.json minNativeVersion="${otaCfg.minNativeVersion}" != "${minNativeVersion}"`);
  }

  const gradleSrc = fs.readFileSync(PATHS.gradleBuild, 'utf8');
  if (!gradleSrc.includes('version.config.json')) {
    errors.push('frontend/android/app/build.gradle does not reference version.config.json');
  }

  for (const [label, filePath] of [
    ['src/data/release-manifest.json', PATHS.srcManifest],
    ['public/downloads/release-manifest.json', PATHS.pubManifest],
  ]) {
    const m = readJson(filePath);
    if (m.versionName !== versionName || Number(m.versionCode) !== versionCode) {
      errors.push(`${label} version=${m.versionName}/${m.versionCode} != ${versionName}/${versionCode}`);
    }
    if (apkStats.exists && (m.sha256 !== apkStats.sha256 || Number(m.sizeBytes) !== apkStats.sizeBytes)) {
      errors.push(`${label} sha256/sizeBytes do not match ${apkStats.apkFileName}`);
    }
  }

  const relCfg = readJson(PATHS.releaseConfig);
  if (relCfg.version !== versionName || Number(relCfg.buildNumber) !== versionCode) {
    errors.push(`release.config.json version=${relCfg.version}/${relCfg.buildNumber} != ${versionName}/${versionCode}`);
  }
  if (apkStats.exists && (relCfg.sha256 !== apkStats.sha256 || Number(relCfg.sizeBytes) !== apkStats.sizeBytes)) {
    errors.push(`release.config.json sha256/sizeBytes do not match ${apkStats.apkFileName}`);
  }

  if (!fs.existsSync(PATHS.publicVersionJson)) {
    errors.push('Missing frontend/public/version.json');
  } else {
    const pubVer = readJson(PATHS.publicVersionJson);
    const expectedApkUrl = `${siteUrl}/downloads/Focentia-${versionName}.apk`;
    if (
      pubVer.latestVersionName !== versionName ||
      Number(pubVer.latestVersionCode) !== versionCode ||
      pubVer.latestVersion !== versionName ||
      pubVer.version !== versionName ||
      Number(pubVer.versionCode) !== versionCode ||
      Number(pubVer.buildNumber) !== versionCode ||
      pubVer.apkUrl !== expectedApkUrl
    ) {
      errors.push(
        `frontend/public/version.json mismatch: got ${pubVer.latestVersion}/${pubVer.versionCode} (${pubVer.apkUrl})`
      );
    }
    if (apkStats.exists && (pubVer.sha256 !== apkStats.sha256 || Number(pubVer.sizeBytes) !== apkStats.sizeBytes)) {
      errors.push(`frontend/public/version.json sha256/sizeBytes do not match ${apkStats.apkFileName}`);
    }
  }

  if (errors.length > 0) {
    console.error('[version:check] FAILED:');
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(
    `[version:check] OK — All files match v${versionName} (versionCode=${versionCode}${
      apkStats.exists ? `, APK=${apkStats.sizeMB} MB, sha256=${apkStats.sha256.slice(0, 12)}...` : ''
    })`
  );
}

function runSync(args) {
  const vCfg = readJson(PATHS.versionConfig);

  if (args.bump) {
    const nextName = bumpSemver(vCfg.versionName, args.bump);
    const nextCode = computeVersionCode(nextName, Number(vCfg.versionCode || 0) + 1);
    vCfg.versionName = nextName;
    vCfg.versionCode = nextCode;
    if (!args.webOnly) {
      vCfg.minNativeVersion = nextName;
    }
    if (args.notes) {
      vCfg.releaseNotes = args.notes
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3);
    }
    writeJson(PATHS.versionConfig, vCfg);
    console.log(`[version:sync] Bumped version.config.json -> v${nextName} (code ${nextCode})`);
  }

  const versionName = String(vCfg.versionName || '1.0.0').trim();
  const versionCode = Number(vCfg.versionCode || computeVersionCode(versionName));
  const minNativeVersion = String(vCfg.minNativeVersion || versionName).trim();
  const mandatory = Boolean(vCfg.mandatory);
  const siteUrl = String(vCfg.siteUrl || 'https://focentia.vercel.app').replace(/\/$/, '');
  const releaseNotes = Array.isArray(vCfg.releaseNotes) ? vCfg.releaseNotes.slice(0, 3) : [];
  const apkFileName = `Focentia-${versionName}.apk`;
  const downloadPath = `/downloads/${apkFileName}`;
  const apkUrl = `${siteUrl}${downloadPath}`;

  // 1. Root package.json
  const rootPkg = readJson(PATHS.rootPkg);
  rootPkg.version = versionName;
  rootPkg.scripts = rootPkg.scripts || {};
  rootPkg.scripts['version:sync'] = 'node scripts/sync_version.mjs';
  rootPkg.scripts['version:check'] = 'node scripts/sync_version.mjs --check';
  writeJson(PATHS.rootPkg, rootPkg);

  // 2. Frontend package.json
  const fePkg = readJson(PATHS.frontendPkg);
  fePkg.version = versionName;
  fePkg.scripts = fePkg.scripts || {};
  fePkg.scripts['version:sync'] = 'node ../scripts/sync_version.mjs';
  writeJson(PATHS.frontendPkg, fePkg);

  // 3. frontend/src/config.ts
  const cfgSrc = fs.readFileSync(PATHS.configTs, 'utf8');
  const nextCfgSrc = cfgSrc.replace(
    /export const APP_VERSION = .*;/,
    `export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "${versionName}";`
  );
  fs.writeFileSync(PATHS.configTs, nextCfgSrc, 'utf8');

  // 4. ota.config.json
  const otaCfg = readJson(PATHS.otaConfig);
  otaCfg.minNativeVersion = minNativeVersion;
  otaCfg.mandatory = mandatory;
  otaCfg.apkDownloadUrl = `${siteUrl}/download`;
  writeJson(PATHS.otaConfig, otaCfg);

  // 5. Inspect APK binary on disk & update release manifests
  const apkStats = inspectApkStats(versionName);
  const existingManifest = fs.existsSync(PATHS.srcManifest) ? readJson(PATHS.srcManifest) : {};
  const sizeBytes = apkStats.exists ? apkStats.sizeBytes : Number(existingManifest.sizeBytes || 0);
  const sha256 = apkStats.exists ? apkStats.sha256 : String(existingManifest.sha256 || '');

  const updatedManifest = {
    ...existingManifest,
    appName: String(vCfg.appName || existingManifest.appName || 'Focentia'),
    packageName: String(vCfg.packageName || existingManifest.packageName || 'com.focentia.app'),
    versionName,
    versionCode,
    fileName: apkFileName,
    downloadPath,
    sizeBytes,
    sha256,
  };
  writeJson(PATHS.srcManifest, updatedManifest);
  if (fs.existsSync(PATHS.downloadsDir)) {
    writeJson(PATHS.pubManifest, updatedManifest);
  }

  // 6. Sync frontend/src/config/release.config.json
  if (fs.existsSync(PATHS.syncReleaseScript)) {
    const syncRes = spawnSync(process.execPath, [PATHS.syncReleaseScript], {
      cwd: frontendDir,
      stdio: 'inherit',
    });
    if (syncRes.status !== 0) {
      process.exit(syncRes.status || 1);
    }
  }

  // 7. Write frontend/public/version.json
  const relCfg = readJson(PATHS.releaseConfig);
  const minSupportedVersionCode = computeVersionCode(minNativeVersion);
  const publicVersionPayload = {
    appName: relCfg.appName || 'Focentia',
    packageName: relCfg.packageName || 'com.focentia.app',
    latestVersionName: versionName,
    latestVersionCode: versionCode,
    latestVersion: versionName,
    version: versionName,
    versionName,
    versionCode,
    buildNumber: versionCode,
    minSupportedVersionCode,
    minNativeVersion,
    apkFileName,
    apkUrl,
    directApkAliasUrl: `${siteUrl}/downloads/focentia-v${versionName}.apk`,
    downloadPageUrl: `${siteUrl}/download`,
    bundleUrl: apkUrl,
    sha256: relCfg.sha256 || sha256,
    sizeBytes: Number(relCfg.sizeBytes || sizeBytes),
    sizeMB: Number(relCfg.sizeMB || apkStats.sizeMB || 0),
    signerCertSha256: relCfg.certFingerprint || updatedManifest.signerCertSha256 || '',
    mandatory,
    releaseDate: relCfg.releaseDate || updatedManifest.releaseDate || new Date().toISOString().slice(0, 10),
    changelog: releaseNotes,
    releaseNotes,
  };
  writeJson(PATHS.publicVersionJson, publicVersionPayload);

  console.log(
    `[version:sync] Synced v${versionName} (code=${versionCode}) -> package.json, config.ts, ota.config.json, release-manifest.json, release.config.json, public/version.json`
  );
}

const args = parseCliArgs(process.argv.slice(2));
if (args.check) {
  runCheck();
} else {
  runSync(args);
}
