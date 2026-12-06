import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const frontendDir = path.resolve(__dirname, '..');
export const androidDir = path.join(frontendDir, 'android');
export const isWin = process.platform === 'win32';
export const gradlewCmd = isWin ? 'gradlew.bat' : './gradlew';
export const gradlewPath = path.join(androidDir, isWin ? 'gradlew.bat' : 'gradlew');

/**
 * Resolves JDK 21 and Android SDK environment variables strictly for child build processes
 * without modifying machine-wide settings.
 */
export function resolveAndroidBuildEnv(logPrefix = '[Android Build]') {
  const childEnv = { ...process.env };
  let resolvedSdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';

  if (isWin) {
    const localAppData = process.env.LOCALAPPDATA || '';
    const jdkCandidates = [
      process.env.JAVA_HOME,
      path.join(localAppData, 'Android', 'jdk-21'),
      'C:\\Program Files\\Android\\Android Studio\\jbr',
      path.join(localAppData, 'Programs', 'Android Studio', 'jbr'),
    ].filter(Boolean);

    for (const candidate of jdkCandidates) {
      if (fs.existsSync(path.join(candidate, 'bin', 'java.exe'))) {
        childEnv.JAVA_HOME = candidate;
        childEnv.PATH = `${path.join(candidate, 'bin')};${childEnv.PATH || ''}`;
        console.log(`${logPrefix} Using JAVA_HOME=${candidate}`);
        break;
      }
    }

    const sdkCandidates = [
      process.env.ANDROID_HOME,
      process.env.ANDROID_SDK_ROOT,
      path.join(localAppData, 'Android', 'Sdk'),
      'C:\\Android\\Sdk',
    ].filter(Boolean);

    for (const candidate of sdkCandidates) {
      if (fs.existsSync(path.join(candidate, 'platforms'))) {
        resolvedSdk = candidate;
        childEnv.ANDROID_HOME = candidate;
        childEnv.ANDROID_SDK_ROOT = candidate;
        console.log(`${logPrefix} Using ANDROID_HOME=${candidate}`);
        break;
      }
    }
  }

  return { childEnv, sdkRoot: resolvedSdk };
}

/**
 * Locates a tool binary inside the newest installed Android SDK build-tools folder.
 */
export function findSdkBuildTool(sdkRoot, toolName) {
  if (!sdkRoot) return null;
  const btRoot = path.join(sdkRoot, 'build-tools');
  if (!fs.existsSync(btRoot)) return null;

  const versions = fs
    .readdirSync(btRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  for (const ver of versions) {
    const candidate = path.join(btRoot, ver, toolName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}
