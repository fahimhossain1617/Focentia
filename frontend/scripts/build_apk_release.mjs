import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  androidDir,
  findSdkBuildTool,
  frontendDir,
  gradlewCmd,
  gradlewPath,
  isWin,
  resolveAndroidBuildEnv,
} from './android_env.mjs';

if (!fs.existsSync(gradlewPath)) {
  console.error(`[APK Release] Gradle wrapper not found at: ${gradlewPath}`);
  process.exit(1);
}

const keystorePropsPath = path.join(androidDir, 'keystore.properties');
if (!fs.existsSync(keystorePropsPath)) {
  console.error(
    `[APK Release] Missing ${keystorePropsPath}. Cannot sign release APK without release keystore.`
  );
  process.exit(1);
}

const rootDir = path.resolve(frontendDir, '..');
const versionCfgPath = path.join(rootDir, 'version.config.json');
const versionCfg = fs.existsSync(versionCfgPath)
  ? JSON.parse(fs.readFileSync(versionCfgPath, 'utf8'))
  : null;
const pkgJson = JSON.parse(fs.readFileSync(path.join(frontendDir, 'package.json'), 'utf8'));
const versionName = String(versionCfg?.versionName || pkgJson.version || '1.0.0').trim();
const verParts = versionName.split('.').map((p) => Number.parseInt(p.replace(/[^0-9]/g, ''), 10) || 0);
const formulaCode = (verParts[0] || 1) * 10000 + (verParts[1] || 0) * 100 + (verParts[2] || 0);
const versionCode = Number(versionCfg?.versionCode || formulaCode);

const { childEnv, sdkRoot } = resolveAndroidBuildEnv('[APK Release]');

console.log(`[APK Release] Running ${gradlewCmd} assembleRelease (v${versionName}, code ${versionCode})...`);
const buildResult = spawnSync(gradlewCmd, ['assembleRelease'], {
  cwd: androidDir,
  env: childEnv,
  stdio: 'inherit',
  shell: isWin,
});

if (buildResult.status !== 0) {
  process.exit(buildResult.status || 1);
}

const rawReleaseApk = path.join(
  androidDir,
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk'
);

if (!fs.existsSync(rawReleaseApk)) {
  console.error(`[APK Release] Expected signed APK not found at: ${rawReleaseApk}`);
  process.exit(1);
}

// 1. Verify signature with apksigner
const apksignerBin = findSdkBuildTool(sdkRoot, isWin ? 'apksigner.bat' : 'apksigner');
if (!apksignerBin) {
  console.error('[APK Release] Could not locate apksigner in Android SDK build-tools.');
  process.exit(1);
}

const verifyRes = spawnSync(
  apksignerBin,
  ['verify', '--verbose', '--print-certs', 'app-release.apk'],
  {
    cwd: path.dirname(rawReleaseApk),
    env: childEnv,
    encoding: 'utf8',
    shell: isWin,
  }
);

if (verifyRes.status !== 0) {
  console.error('[APK Release] apksigner verification failed:\n', verifyRes.stdout, verifyRes.stderr);
  process.exit(verifyRes.status || 1);
}

const verifyOut = `${verifyRes.stdout || ''}\n${verifyRes.stderr || ''}`;
if (/CN=Android Debug/i.test(verifyOut)) {
  console.error('[APK Release] Refusing release APK signed with Android Debug certificate!');
  process.exit(1);
}

const certMatch = verifyOut.match(/Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F:]+)/i);
const signerCertSha256 = certMatch ? certMatch[1].toLowerCase() : '';
if (!signerCertSha256) {
  console.error('[APK Release] Could not parse Signer #1 SHA-256 digest from apksigner output.');
  console.error(verifyOut);
  process.exit(1);
}
console.log(`[APK Release] apksigner verified. Signer SHA-256: ${signerCertSha256}`);

// 2. Read permissions directly from the compiled APK via aapt
const aaptBin = findSdkBuildTool(sdkRoot, isWin ? 'aapt.exe' : 'aapt');
if (!aaptBin) {
  console.error('[APK Release] Could not locate aapt in Android SDK build-tools.');
  process.exit(1);
}

const aaptRes = spawnSync(aaptBin, ['dump', 'permissions', rawReleaseApk], {
  env: childEnv,
  encoding: 'utf8',
});
if (aaptRes.status !== 0) {
  console.error('[APK Release] aapt dump permissions failed:', aaptRes.stderr);
  process.exit(aaptRes.status || 1);
}

const rawPerms = [];
for (const line of (aaptRes.stdout || '').split(/\r?\n/)) {
  const m = line.match(/^uses-permission:\s*name='([^']+)'/);
  if (m && m[1]) {
    rawPerms.push(m[1]);
  }
}

const forbiddenReleasePerms = new Set([
  'android.permission.BIND_ACCESSIBILITY_SERVICE',
  'android.permission.ACCESS_NOTIFICATION_POLICY',
  'android.permission.READ_SMS',
  'android.permission.RECEIVE_SMS',
  'android.permission.SEND_SMS',
  'android.permission.READ_CALL_LOG',
  'android.permission.WRITE_CALL_LOG',
  'android.permission.PROCESS_OUTGOING_CALLS',
  'android.permission.QUERY_ALL_PACKAGES',
  'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
  'android.permission.BIND_DEVICE_ADMIN',
]);

for (const perm of rawPerms) {
  if (forbiddenReleasePerms.has(perm)) {
    console.error(`[APK Release] Forbidden Play-Protect-risky permission found in release APK: ${perm}`);
    process.exit(1);
  }
}

const mergedManifestPath = path.join(
  androidDir,
  'app',
  'build',
  'intermediates',
  'merged_manifest',
  'release',
  'processReleaseMainManifest',
  'AndroidManifest.xml'
);
if (fs.existsSync(mergedManifestPath)) {
  const mergedXml = fs.readFileSync(mergedManifestPath, 'utf8');
  const forbiddenManifestPatterns = [
    { token: 'BIND_ACCESSIBILITY_SERVICE', label: 'AccessibilityService' },
    { token: 'BIND_DEVICE_ADMIN', label: 'DeviceAdminReceiver' },
    { token: 'RECEIVE_SMS', label: 'RECEIVE_SMS' },
    { token: 'READ_SMS', label: 'READ_SMS' },
  ];
  for (const check of forbiddenManifestPatterns) {
    if (mergedXml.includes(check.token)) {
      console.error(`[APK Release] Forbidden release manifest declaration found: ${check.label} (${check.token})`);
      process.exit(1);
    }
  }
  // Allow BIND_NOTIFICATION_LISTENER_SERVICE ONLY on .notch.MediaSessionListenerService <service>, never as <uses-permission>
  const listenerMatches = [...mergedXml.matchAll(/BIND_NOTIFICATION_LISTENER_SERVICE/g)];
  if (listenerMatches.length > 0) {
    const serviceTags = [...mergedXml.matchAll(/<service\b[\s\S]*?>/g)].map((m) => m[0]);
    const validListenerTags = serviceTags.filter(
      (tag) =>
        /android:name="[^"]*\.notch\.MediaSessionListenerService"/.test(tag) &&
        /android:permission="android\.permission\.BIND_NOTIFICATION_LISTENER_SERVICE"/.test(tag)
    );
    if (validListenerTags.length === 0 || validListenerTags.length !== listenerMatches.length) {
      console.error('[APK Release] Unapproved BIND_NOTIFICATION_LISTENER_SERVICE declaration found in merged manifest!');
      process.exit(1);
    }
  }
}

// Keep user-relevant Android permissions (exclude AndroidX internal signature permission)
const publicPermissions = rawPerms.filter((p) => !p.endsWith('.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'));
console.log('[APK Release] Final APK permissions:', publicPermissions.join(', '));

// 3. Copy signed APK to versioned hosting location & clean old Focentia-*.apk files
const downloadsDir = path.join(frontendDir, 'public', 'downloads');
fs.mkdirSync(downloadsDir, { recursive: true });
for (const entry of fs.readdirSync(downloadsDir)) {
  if (/^Focentia-.*\.apk$/i.test(entry)) {
    fs.unlinkSync(path.join(downloadsDir, entry));
  }
}

const versionedFileName = `Focentia-${versionName}.apk`;
const hostedApkPath = path.join(downloadsDir, versionedFileName);
fs.copyFileSync(rawReleaseApk, hostedApkPath);

// Also keep a versioned copy in Android release outputs for convenience
const androidVersionedPath = path.join(path.dirname(rawReleaseApk), versionedFileName);
fs.copyFileSync(rawReleaseApk, androidVersionedPath);

// 4. Compute SHA-256 and exact byte size of final file
const fileBuffer = fs.readFileSync(hostedApkPath);
const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
const sizeBytes = fileBuffer.length;
const releaseDate = new Date().toISOString().slice(0, 10);

const releaseManifest = {
  appName: 'Focentia',
  packageName: 'com.focentia.app',
  versionName,
  versionCode,
  fileName: versionedFileName,
  downloadPath: `/downloads/${versionedFileName}`,
  sizeBytes,
  sha256,
  signerCertSha256,
  minAndroidVersion: 'Android 7.0 (API 24)',
  targetAndroidVersion: 'Android 16 (API 36)',
  releaseDate,
  permissions: publicPermissions,
};

const srcDataDir = path.join(frontendDir, 'src', 'data');
fs.mkdirSync(srcDataDir, { recursive: true });
const manifestJsonStr = JSON.stringify(releaseManifest, null, 2) + '\n';
fs.writeFileSync(path.join(srcDataDir, 'release-manifest.json'), manifestJsonStr, 'utf8');
fs.writeFileSync(path.join(downloadsDir, 'release-manifest.json'), manifestJsonStr, 'utf8');

console.log(`[APK Release] Hosted APK ready: ${hostedApkPath} (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB)`);
console.log(`[APK Release] SHA-256: ${sha256}`);
console.log(`[APK Release] Release manifest updated at src/data/release-manifest.json & public/downloads/release-manifest.json`);

const rootSyncScriptPath = path.join(rootDir, 'scripts', 'sync_version.mjs');
const syncScriptPath = path.join(frontendDir, 'scripts', 'sync_release_config.mjs');
if (fs.existsSync(rootSyncScriptPath)) {
  const syncRes = spawnSync(process.execPath, [rootSyncScriptPath], {
    cwd: rootDir,
    env: childEnv,
    stdio: 'inherit',
  });
  if (syncRes.status !== 0) {
    console.warn('[APK Release] Warning: sync_version.mjs exited with non-zero status.');
  }
} else if (fs.existsSync(syncScriptPath)) {
  const syncRes = spawnSync(process.execPath, [syncScriptPath], {
    cwd: frontendDir,
    env: childEnv,
    stdio: 'inherit',
  });
  if (syncRes.status !== 0) {
    console.warn('[APK Release] Warning: sync_release_config.mjs exited with non-zero status.');
  }
}
