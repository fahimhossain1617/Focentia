import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');

const configPath = path.join(frontendDir, 'src', 'config', 'release.config.json');
const manifestPath = path.join(frontendDir, 'src', 'data', 'release-manifest.json');
const androidManifestPath = path.join(
  frontendDir,
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml'
);
const downloadsDir = path.join(frontendDir, 'public', 'downloads');

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.warn(`[release:sync] Warning: could not parse ${filePath}:`, err.message);
    return null;
  }
}

function extractManifestPermissions(xmlText) {
  const perms = [];
  const regex = /<uses-permission[^>]+android:name="([^"]+)"/g;
  let match;
  while ((match = regex.exec(xmlText)) !== null) {
    if (match[1] && !perms.includes(match[1])) {
      perms.push(match[1]);
    }
  }
  return perms;
}

function toPermissionSlug(androidPerm) {
  return androidPerm
    .replace(/^android\.permission\./, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function toFriendlyTitle(androidPerm) {
  const raw = androidPerm.replace(/^android\.permission\./, '').toLowerCase();
  return raw
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function formatMinAndroid(minAndroidVersion) {
  if (!minAndroidVersion) return 'Android 7.0+';
  const match = String(minAndroidVersion).match(/Android\s+[\d.]+/i);
  return match ? `${match[0]}+` : String(minAndroidVersion);
}

function main() {
  const existingConfig = readJsonIfExists(configPath) || {};
  const releaseManifest = readJsonIfExists(manifestPath) || {};

  const existingPerms = Array.isArray(existingConfig.permissions) ? existingConfig.permissions : [];
  const existingPermMap = new Map(existingPerms.map((p) => [p.androidPermission, p]));

  // Merge permissions from release-manifest.json (built APK via aapt) + main AndroidManifest.xml
  const manifestXml = fs.existsSync(androidManifestPath)
    ? fs.readFileSync(androidManifestPath, 'utf8')
    : '';
  const xmlPerms = extractManifestPermissions(manifestXml);
  const builtPerms = Array.isArray(releaseManifest.permissions) ? releaseManifest.permissions : [];

  const mergedPermissionNames = [];
  for (const p of [...builtPerms, ...xmlPerms]) {
    if (p && !p.endsWith('.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION') && !mergedPermissionNames.includes(p)) {
      mergedPermissionNames.push(p);
    }
  }

  // Fallback to existing config permissions if neither manifest file had permissions
  const finalPermNames =
    mergedPermissionNames.length > 0
      ? mergedPermissionNames
      : existingPerms.map((p) => p.androidPermission);

  const syncedPermissions = finalPermNames.map((androidPermission) => {
    const prev = existingPermMap.get(androidPermission);
    if (prev) return prev;
    const friendly = toFriendlyTitle(androidPermission);
    return {
      id: toPermissionSlug(androidPermission),
      androidPermission,
      title_en: friendly,
      title_bn: friendly,
      reason_en: 'Required by the app for core functionality',
      reason_bn: 'অ্যাপের মূল ফিচার সচল রাখতে প্রয়োজনীয়',
    };
  });

  const version = String(releaseManifest.versionName || existingConfig.version || '1.0.0');
  const buildNumber = Number(releaseManifest.versionCode || existingConfig.buildNumber || 10000);
  const apkFileName = String(
    releaseManifest.fileName || existingConfig.apkFileName || `Focentia-${version}.apk`
  );
  const apkUrl = String(
    releaseManifest.downloadPath || existingConfig.apkUrl || `/downloads/${apkFileName}`
  );

  let sizeBytes = Number(releaseManifest.sizeBytes || existingConfig.sizeBytes || 0);
  let sha256 = String(releaseManifest.sha256 || existingConfig.sha256 || '');

  const hostedApkPath = path.join(downloadsDir, apkFileName);
  if (fs.existsSync(hostedApkPath)) {
    const fileBuf = fs.readFileSync(hostedApkPath);
    sizeBytes = fileBuf.length;
    sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
  }

  const sizeMB = sizeBytes > 0 ? Number((sizeBytes / (1024 * 1024)).toFixed(2)) : existingConfig.sizeMB || 0;

  const updatedConfig = {
    appName: String(releaseManifest.appName || existingConfig.appName || 'Focentia'),
    packageName: String(releaseManifest.packageName || existingConfig.packageName || 'com.focentia.app'),
    version,
    buildNumber,
    apkFileName,
    apkUrl,
    sizeMB,
    sizeBytes,
    releaseDate: String(releaseManifest.releaseDate || existingConfig.releaseDate || new Date().toISOString().slice(0, 10)),
    minAndroid: formatMinAndroid(releaseManifest.minAndroidVersion || existingConfig.minAndroid),
    sha256,
    certFingerprint: String(
      releaseManifest.signerCertSha256 || existingConfig.certFingerprint || ''
    ),
    permissions: syncedPermissions,
  };

  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(updatedConfig, null, 2) + '\n', 'utf8');

  console.log(
    `[release:sync] Synced ${path.relative(frontendDir, configPath)} -> v${updatedConfig.version} (${updatedConfig.sizeMB} MB, ${updatedConfig.permissions.length} permissions, sha256=${updatedConfig.sha256.slice(0, 12)}...)`
  );
}

main();
