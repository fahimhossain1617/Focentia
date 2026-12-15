import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  androidDir,
  gradlewCmd,
  gradlewPath,
  isWin,
  resolveAndroidBuildEnv,
} from './android_env.mjs';

if (!fs.existsSync(gradlewPath)) {
  console.error(`[APK Debug] Gradle wrapper not found at: ${gradlewPath}`);
  console.error('Run "npx cap add android" inside frontend/ first.');
  process.exit(1);
}

const { childEnv } = resolveAndroidBuildEnv('[APK Debug]');

const flavorArg = process.argv.find((arg) => arg.startsWith('--flavor='));
const flavor = flavorArg ? flavorArg.split('=')[1].trim() : 'standard';
if (flavor !== 'standard' && flavor !== 'reels') {
  console.error(`[APK Debug] Unsupported flavor "${flavor}". Use --flavor=standard or --flavor=reels.`);
  process.exit(1);
}
const gradleTask = flavor === 'reels' ? 'assembleReelsDebug' : 'assembleStandardDebug';

console.log(`[APK Debug] Running ${gradlewCmd} ${gradleTask} in ${androidDir}...`);
const result = spawnSync(gradlewCmd, [gradleTask], {
  cwd: androidDir,
  env: childEnv,
  stdio: 'inherit',
  shell: isWin,
});

if (result.status !== 0) {
  process.exit(result.status || 1);
}

const apkPath = path.join(
  androidDir,
  'app',
  'build',
  'outputs',
  'apk',
  flavor,
  'debug',
  `app-${flavor}-debug.apk`
);

if (fs.existsSync(apkPath)) {
  const sizeMb = (fs.statSync(apkPath).size / (1024 * 1024)).toFixed(2);
  console.log(`[APK Debug] Built successfully: ${apkPath} (${sizeMb} MB)`);
} else {
  console.warn(`[APK Debug] Build exited 0, but APK not found at: ${apkPath}`);
}
