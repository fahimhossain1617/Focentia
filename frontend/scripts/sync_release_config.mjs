import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(frontendDir, '..');

const versionConfigPath = path.join(rootDir, 'version.config.json');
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

const KNOWN_PERMISSIONS = {
  'android.permission.INTERNET': {
    id: 'internet',
    title_en: 'Internet',
    title_bn: 'ইন্টারনেট',
    reason_en: 'Encrypted sync, sign-in, update checks, and Glory AI — offline features work without it',
    reason_bn: 'এনক্রিপ্টেড সিঙ্ক, সাইন-ইন, আপডেট চেক ও Glory AI — অফলাইন ফিচার ইন্টারনেট ছাড়াই চলে',
  },
  'android.permission.RECORD_AUDIO': {
    id: 'microphone',
    title_en: 'Microphone',
    title_bn: 'মাইক্রোফোন',
    reason_en: 'Voice typing, only when you tap the mic',
    reason_bn: 'ভয়েস টাইপিং, শুধু আপনি মাইক বাটনে চাপলেই ব্যবহার হয়',
  },
  'android.permission.MODIFY_AUDIO_SETTINGS': {
    id: 'audio-settings',
    title_en: 'Audio settings',
    title_bn: 'অডিও সেটিংস',
    reason_en: 'Configures microphone audio capture inside the app for clear voice dictation',
    reason_bn: 'স্পষ্ট ভয়েস টাইপিংয়ের জন্য অ্যাপের ভেতরে মাইক্রোফোন অডিও ক্যাপচার সচল রাখতে',
  },
  'android.permission.POST_NOTIFICATIONS': {
    id: 'notifications',
    title_en: 'Notifications',
    title_bn: 'নোটিফিকেশন',
    reason_en: 'Study sessions, task alerts, and daily reminders',
    reason_bn: 'স্টাডি সেশন, টাস্ক অ্যালার্ট ও দৈনিক রিমাইন্ডার পাঠাতে',
  },
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS': {
    id: 'battery-optimization',
    title_en: 'Unrestricted battery',
    title_bn: 'ব্যাটারি সীমা বন্ধ',
    reason_en: 'Prevents Android from killing the Distraction Blocker in the background during Focus sessions or schedules',
    reason_bn: 'ফোকাস বা শিডিউল চলাকালে ব্যাকগ্রাউন্ডে ডিস্ট্র্যাকশন ব্লকার যেন বন্ধ না হয়',
  },
  'android.permission.REQUEST_INSTALL_PACKAGES': {
    id: 'install-packages',
    title_en: 'Install app updates',
    title_bn: 'অ্যাপ আপডেট ইনস্টল',
    reason_en: 'Installs SHA-256 verified Focentia APK updates directly from inside the app',
    reason_bn: 'অ্যাপের ভেতর থেকেই যাচাইকৃত নতুন Focentia আপডেট ইনস্টল করতে',
  },
  'android.permission.PACKAGE_USAGE_STATS': {
    id: 'usage-access',
    title_en: 'Usage Access (optional, for Distraction Blocker)',
    title_bn: 'Usage Access (ঐচ্ছিক, ডিস্ট্র্যাকশন ব্লকারের জন্য)',
    reason_en: 'Detects only which app is currently in the foreground during Focus or scheduled blocks',
    reason_bn: 'শুধু ফোকাস বা শিডিউল চলাকালে কোন অ্যাপ খোলা আছে তা দেখে ব্লক করার জন্য',
  },
  'android.permission.SYSTEM_ALERT_WINDOW': {
    id: 'display-over-apps',
    title_en: 'Display over other apps (optional, for Distraction Blocker)',
    title_bn: 'অন্য অ্যাপের উপরে দেখানো (ঐচ্ছিক, ডিস্ট্র্যাকশন ব্লকারের জন্য)',
    reason_en: 'Shows the block screen overlay when you open a blocked app',
    reason_bn: 'ব্লক করা অ্যাপ খুললে তার উপরে ব্লক স্ক্রিন দেখানোর জন্য',
  },
  'android.permission.FOREGROUND_SERVICE': {
    id: 'foreground-service',
    title_en: 'Foreground service',
    title_bn: 'ব্যাকগ্রাউন্ড সার্ভিস',
    reason_en: 'Keeps the Distraction Blocker running reliably during active Focus or schedules',
    reason_bn: 'ফোকাস বা শিডিউল চলাকালে ডিস্ট্র্যাকশন ব্লকার সচল রাখতে',
  },
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE': {
    id: 'foreground-service-special-use',
    title_en: 'Blocker foreground service',
    title_bn: 'ব্লকার ফোরগ্রাউন্ড সার্ভিস',
    reason_en: 'Required by Android 14+ to run the Distraction Blocker foreground service',
    reason_bn: 'Android 14+ এ ডিস্ট্র্যাকশন ব্লকার সার্ভিস চালানোর জন্য প্রয়োজনীয়',
  },
  'android.permission.VIBRATE': {
    id: 'vibrate',
    title_en: 'Vibration',
    title_bn: 'ভাইব্রেশন',
    reason_en: 'Gentle haptic pulse when focus timers finish',
    reason_bn: 'ফোকাস টাইমার শেষ হলে হালকা হ্যাপটিক ভাইব্রেশনের জন্য',
  },
  'android.permission.RECEIVE_BOOT_COMPLETED': {
    id: 'boot-completed',
    title_en: 'Restart reminders',
    title_bn: 'রিস্টার্ট রিমাইন্ডার',
    reason_en: 'Restores scheduled reminders after your phone restarts',
    reason_bn: 'ফোন রিস্টার্টের পর আগে সেট করা রিমাইন্ডারগুলো চালু রাখতে',
  },
  'android.permission.WAKE_LOCK': {
    id: 'wake-lock',
    title_en: 'Keep alive for alarms',
    title_bn: 'অ্যালার্ম ডেলিভারি',
    reason_en: 'Briefly wakes the device so scheduled alerts arrive on time',
    reason_bn: 'নির্ধারিত অ্যালার্ট ঠিক সময়ে পৌঁছাতে ডিভাইসকে মুহূর্তের জন্য সজাগ রাখে',
  },
  'android.permission.SCHEDULE_EXACT_ALARM': {
    id: 'exact-alarm',
    title_en: 'Exact alarms',
    title_bn: 'সঠিক সময়ে অ্যালার্ম',
    reason_en: 'Fires study and task reminders at the exact minute you set',
    reason_bn: 'আপনার সেট করা ঠিক সময়ে স্টাডি ও টাস্ক রিমাইন্ডার বাজাতে',
  },
  'android.permission.BIND_ACCESSIBILITY_SERVICE': {
    id: 'accessibility-reels',
    title_en: 'Accessibility (optional, for Reels Counter)',
    title_bn: 'Accessibility (ঐচ্ছিক, Reels Counter-এর জন্য)',
    reason_en: 'Observes only scroll events and app name for Facebook, Instagram, YouTube, and TikTok; never reads screen text or performs clicks',
    reason_bn: 'শুধুমাত্র Facebook, Instagram, YouTube ও TikTok-এর স্ক্রল ইভেন্ট ও অ্যাপের নাম দেখে Reels গোনে; কখনো স্ক্রিনের লেখা পড়ে না বা ক্লিক করে না',
  },
};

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
  if (/android:permission="android\.permission\.BIND_ACCESSIBILITY_SERVICE"/.test(xmlText)) {
    if (!perms.includes('android.permission.BIND_ACCESSIBILITY_SERVICE')) {
      perms.push('android.permission.BIND_ACCESSIBILITY_SERVICE');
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
  const versionCfg = readJsonIfExists(versionConfigPath) || {};
  const existingConfig = readJsonIfExists(configPath) || {};
  const releaseManifest = readJsonIfExists(manifestPath) || {};

  const existingPerms = Array.isArray(existingConfig.permissions) ? existingConfig.permissions : [];
  const existingPermMap = new Map(existingPerms.map((p) => [p.androidPermission, p]));

  const manifestXml = fs.existsSync(androidManifestPath)
    ? fs.readFileSync(androidManifestPath, 'utf8')
    : '';
  const xmlPerms = extractManifestPermissions(manifestXml);
  const builtPerms = Array.isArray(releaseManifest.permissions) ? releaseManifest.permissions : [];

  const mergedPermissionNames = [];
  for (const p of [...builtPerms, ...xmlPerms]) {
    if (
      p &&
      !p.endsWith('.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION') &&
      !mergedPermissionNames.includes(p)
    ) {
      mergedPermissionNames.push(p);
    }
  }

  const finalPermNames =
    mergedPermissionNames.length > 0
      ? mergedPermissionNames
      : existingPerms.map((p) => p.androidPermission);

  const syncedPermissions = finalPermNames.map((androidPermission) => {
    const prev = existingPermMap.get(androidPermission);
    const known = KNOWN_PERMISSIONS[androidPermission];
    if (prev && known) {
      return {
        ...known,
        ...prev,
      };
    }
    if (prev) return prev;
    if (known) return { ...known, androidPermission };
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

  const version = String(
    versionCfg.versionName || releaseManifest.versionName || existingConfig.version || '1.0.0'
  ).trim();
  const buildNumber = Number(
    versionCfg.versionCode || releaseManifest.versionCode || existingConfig.buildNumber || 10000
  );
  const apkFileName = `Focentia-${version}.apk`;
  const apkUrl = `/downloads/${apkFileName}`;

  let sizeBytes = Number(releaseManifest.sizeBytes || existingConfig.sizeBytes || 0);
  let sha256 = String(releaseManifest.sha256 || existingConfig.sha256 || '');

  const hostedApkPath = path.join(downloadsDir, apkFileName);
  if (fs.existsSync(hostedApkPath)) {
    const fileBuf = fs.readFileSync(hostedApkPath);
    sizeBytes = fileBuf.length;
    sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
  }

  const sizeMB =
    sizeBytes > 0 ? Number((sizeBytes / (1024 * 1024)).toFixed(2)) : existingConfig.sizeMB || 0;

  const updatedConfig = {
    appName: String(versionCfg.appName || releaseManifest.appName || existingConfig.appName || 'Focentia'),
    packageName: String(
      versionCfg.packageName || releaseManifest.packageName || existingConfig.packageName || 'com.focentia.app'
    ),
    version,
    buildNumber,
    apkFileName,
    apkUrl,
    sizeMB,
    sizeBytes,
    releaseDate: String(
      releaseManifest.releaseDate || existingConfig.releaseDate || new Date().toISOString().slice(0, 10)
    ),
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
