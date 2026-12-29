import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');
const apiDir = path.join(frontendDir, 'src', 'app', 'api');
const apiStashDir = path.join(frontendDir, '.capacitor-api-stash');
const downloadsDir = path.join(frontendDir, 'public', 'downloads');
const downloadsStashDir = path.join(frontendDir, '.capacitor-downloads-stash');
const landingAssetsStashDir = path.join(frontendDir, '.capacitor-landing-assets-stash');
const landingAssetRelPaths = [
  path.join('public', 'media', 'images', 'landing-mascot-figi.webp'),
  path.join('public', 'media', 'images', 'landing-mascot-glory.webp'),
  path.join('public', 'logo-navy.png'),
  path.join('public', 'logo-white.png'),
];
const proxyFile = path.join(frontendDir, 'src', 'proxy.ts');
const proxyStashFile = path.join(frontendDir, '.capacitor-proxy-stash.ts');
const demoRouteNames = [
  'device-sync-demo',
  'notch-ai-demo',
  'notifications-demo',
  'onboarding-demo',
  'roadmap-demo',
  'update-demo',
];
const demoStashDir = path.join(frontendDir, '.capacitor-demos-stash');
const nextDir = path.join(frontendDir, '.next');
const outDir = path.join(frontendDir, 'out');

let movedApi = false;
let movedDownloads = false;
let movedLandingAssets = false;
let movedProxy = false;
let movedDemos = false;

function restoreStashedDirs() {
  if (fs.existsSync(apiStashDir) && !fs.existsSync(apiDir)) {
    fs.renameSync(apiStashDir, apiDir);
    movedApi = false;
    console.log('[Capacitor Build] Restored src/app/api');
  }
  if (fs.existsSync(downloadsStashDir) && !fs.existsSync(downloadsDir)) {
    fs.renameSync(downloadsStashDir, downloadsDir);
    movedDownloads = false;
    console.log('[Capacitor Build] Restored public/downloads');
  }
  if (fs.existsSync(landingAssetsStashDir)) {
    for (const relPath of landingAssetRelPaths) {
      const stashedPath = path.join(landingAssetsStashDir, path.basename(relPath));
      const originalPath = path.join(frontendDir, relPath);
      if (fs.existsSync(stashedPath) && !fs.existsSync(originalPath)) {
        fs.mkdirSync(path.dirname(originalPath), { recursive: true });
        fs.renameSync(stashedPath, originalPath);
      }
    }
    if (fs.readdirSync(landingAssetsStashDir).length === 0) {
      fs.rmdirSync(landingAssetsStashDir);
    }
    movedLandingAssets = false;
    console.log('[Capacitor Build] Restored landing-only assets');
  }
  if (fs.existsSync(proxyStashFile) && !fs.existsSync(proxyFile)) {
    fs.renameSync(proxyStashFile, proxyFile);
    movedProxy = false;
    console.log('[Capacitor Build] Restored src/proxy.ts');
  }
  if (fs.existsSync(demoStashDir)) {
    for (const entry of fs.readdirSync(demoStashDir)) {
      const stashedPath = path.join(demoStashDir, entry);
      const originalPath = path.join(frontendDir, 'src', 'app', entry);
      if (!fs.existsSync(originalPath)) {
        fs.renameSync(stashedPath, originalPath);
      }
    }
    if (fs.readdirSync(demoStashDir).length === 0) {
      fs.rmdirSync(demoStashDir);
    }
    movedDemos = false;
    console.log('[Capacitor Build] Restored demo routes');
  }
}

function handleSignal(signal) {
  console.warn(`[Capacitor Build] Caught ${signal}, restoring stashed directories...`);
  restoreStashedDirs();
  process.exit(1);
}

process.on('SIGINT', () => handleSignal('SIGINT'));
process.on('SIGTERM', () => handleSignal('SIGTERM'));

try {
  // Recover from any interrupted previous run
  restoreStashedDirs();

  // Clear stale .next/types, .next/dev, and .next/server that reference src/app/api routes (keep .next/cache)
  for (const sub of ['types', 'dev', 'server']) {
    const subPath = path.join(nextDir, sub);
    if (fs.existsSync(subPath)) {
      fs.rmSync(subPath, { recursive: true, force: true });
    }
  }

  // Temporarily move server-only Next.js API routes outside src/app for static export
  if (fs.existsSync(apiDir)) {
    fs.renameSync(apiDir, apiStashDir);
    movedApi = true;
    console.log('[Capacitor Build] Temporarily stashed src/app/api for static export');
  }

  // Temporarily stash public/downloads so hosted APK binaries are never bundled inside the APK itself
  if (fs.existsSync(downloadsDir)) {
    fs.renameSync(downloadsDir, downloadsStashDir);
    movedDownloads = true;
    console.log('[Capacitor Build] Temporarily stashed public/downloads to exclude APK from bundle');
  }

  // Temporarily stash landing-only mascots/logos so they are never bundled into the Android APK
  for (const relPath of landingAssetRelPaths) {
    const srcPath = path.join(frontendDir, relPath);
    if (fs.existsSync(srcPath)) {
      fs.mkdirSync(landingAssetsStashDir, { recursive: true });
      fs.renameSync(srcPath, path.join(landingAssetsStashDir, path.basename(relPath)));
      movedLandingAssets = true;
    }
  }
  if (movedLandingAssets) {
    console.log('[Capacitor Build] Temporarily stashed landing-only assets to keep APK lightweight');
  }

  // Temporarily stash Next.js Proxy (web-only route blocker) so static export succeeds cleanly
  if (fs.existsSync(proxyFile)) {
    fs.renameSync(proxyFile, proxyStashFile);
    movedProxy = true;
    console.log('[Capacitor Build] Temporarily stashed src/proxy.ts for static export');
  }

  // Temporarily stash dev/demo routes so zero test/demo pages are shipped inside the release APK
  for (const name of demoRouteNames) {
    const routeDir = path.join(frontendDir, 'src', 'app', name);
    if (fs.existsSync(routeDir)) {
      fs.mkdirSync(demoStashDir, { recursive: true });
      fs.renameSync(routeDir, path.join(demoStashDir, name));
      movedDemos = true;
    }
  }
  if (movedDemos) {
    console.log('[Capacitor Build] Temporarily stashed demo routes to exclude from APK bundle');
  }

  const env = {
    ...process.env,
    CAPACITOR_BUILD: 'true',
  };

  console.log('[Capacitor Build] Running Next.js static export (output: "export")...');
  const nextCli = path.join(frontendDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  const retryCacheDir = path.join(nextDir, 'cache', 'next-agentic-upgrade-retries');
  const getRetryCount = () =>
    fs.existsSync(retryCacheDir) ? fs.readdirSync(retryCacheDir).length : 0;

  const beforeRetryCount = getRetryCount();
  let result = spawnSync(process.execPath, [nextCli, 'build'], {
    cwd: frontendDir,
    env,
    stdio: 'inherit',
  });

  // Next.js 16 experimental.agentUpgrade may halt the first build every 5 min with SecurityFatalError
  // and write a retry receipt in .next/cache/next-agentic-upgrade-retries. Retry once when that happens.
  if (result.status !== 0 && getRetryCount() > beforeRetryCount) {
    console.log('[Capacitor Build] Retrying static export after Next.js upgrade reminder...');
    result = spawnSync(process.execPath, [nextCli, 'build'], {
      cwd: frontendDir,
      env,
      stdio: 'inherit',
    });
  }

  if (result.status !== 0) {
    process.exitCode = result.status || 1;
  } else {
    const indexHtml = path.join(outDir, 'index.html');
    if (!fs.existsSync(indexHtml)) {
      console.error('[Capacitor Build] Static export completed, but out/index.html was not found.');
      process.exitCode = 1;
    } else {
      console.log(`[Capacitor Build] Static export ready at: ${outDir}`);
    }
  }
} finally {
  if (
    movedApi ||
    movedDownloads ||
    movedLandingAssets ||
    movedProxy ||
    movedDemos ||
    fs.existsSync(apiStashDir) ||
    fs.existsSync(downloadsStashDir) ||
    fs.existsSync(landingAssetsStashDir) ||
    fs.existsSync(proxyStashFile) ||
    fs.existsSync(demoStashDir)
  ) {
    restoreStashedDirs();
  }
}
