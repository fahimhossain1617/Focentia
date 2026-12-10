import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";

// Minimal browser/DOM stubs BEFORE importing UpdateService so module evaluation stays clean
const store = new Map<string, string>();
let mockHasFocusLock = false;
const globalAny = globalThis as Record<string, unknown>;

globalAny.window = {
  location: { origin: "http://localhost:3000", reload: () => {} },
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  open: () => null,
};
globalAny.document = {
  visibilityState: "visible",
  activeElement: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  querySelector: (selector: string) => {
    if (selector === '[data-focus-session-active="true"]') {
      return mockHasFocusLock ? ({} as Element) : null;
    }
    return null;
  },
};
Object.defineProperty(globalThis, "navigator", {
  value: { onLine: true },
  configurable: true,
});
globalAny.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, String(v));
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
};

async function runTests() {
  const mod = await import("../frontend/src/services/update/UpdateService.ts");
  const {
    parseSemver,
    compareSemver,
    isRemoteVersionNewer,
    isNativeUpdateRequired,
    normalizeManifest,
    readStreamWithRealProgress,
    sha256Hex,
    FOREGROUND_COOLDOWN_MS,
    UpdateService,
  } = mod;

  // 1. Semver & buildNumber comparison
  assert.deepEqual(parseSemver("v1.2.3"), [1, 2, 3]);
  assert.equal(compareSemver("1.2.0", "1.1.9"), 1);
  assert.equal(compareSemver("1.1.0", "1.1.0"), 0);
  assert.equal(compareSemver("1.0.5", "1.1.0"), -1);
  assert.equal(
    isRemoteVersionNewer({ version: "1.1.1", buildNumber: 10101 }, "1.1.0", 10100),
    true
  );
  assert.equal(
    isRemoteVersionNewer({ version: "1.1.0", buildNumber: 10101 }, "1.1.0", 10100),
    true
  );
  assert.equal(
    isRemoteVersionNewer({ version: "1.1.0", buildNumber: 10100 }, "1.1.0", 10100),
    false
  );

  // 2. minNativeVersion gate
  assert.equal(isNativeUpdateRequired("1.2.0", "1.1.0"), true);
  assert.equal(isNativeUpdateRequired("1.1.0", "1.1.0"), false);

  // 3. Manifest normalization & validation
  assert.equal(normalizeManifest({ version: "1.2.0", bundleUrl: "https://x", sha256: "bad" }), null);
  const validManifest = normalizeManifest({
    version: "v1.2.0",
    buildNumber: 10200,
    minNativeVersion: "1.1.0",
    bundleUrl: "https://github.com/fahimhossain1617/Focentia/releases/download/v1.2.0/bundle.zip",
    sha256: "a".repeat(64),
    sizeBytes: 123456,
    releaseNotes: ["bullet 1", "bullet 2", "bullet 3", "bullet 4"],
    mandatory: false,
  });
  assert.ok(validManifest);
  assert.equal(validManifest.version, "1.2.0");
  assert.equal(validManifest.releaseNotes.length, 3);

  // 4. Real ReadableStream progress + SHA-256 verification
  const percents: number[] = [];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1024).fill(1));
      controller.enqueue(new Uint8Array(1024).fill(2));
      controller.enqueue(new Uint8Array(2048).fill(3));
      controller.close();
    },
  });
  const merged = await readStreamWithRealProgress(stream, 4096, (_rec, _tot, pct) => {
    percents.push(pct);
  });
  assert.equal(merged.byteLength, 4096);
  assert.equal(percents[percents.length - 1], 90);
  const digest = await sha256Hex(merged.buffer as ArrayBuffer);
  assert.equal(digest.length, 64);

  // 5. UpdateService State Machine Tests
  const toasts: Array<{ msg: string; type?: string }> = [];
  const svc = new UpdateService();
  svc.setToastHandler((msg, type) => toasts.push({ msg, type }));

  // 5a. Normal simulated update -> real stream -> ready -> restart toast
  await svc.simulateScenario("normal");
  assert.equal(svc.getSnapshot().status, "available");
  assert.equal(svc.getSnapshot().isPopupOpen, true);

  await svc.startUpdate();
  assert.equal(svc.getSnapshot().status, "ready");
  assert.equal(svc.getSnapshot().progress, 100);

  await svc.applyAndRestart();
  assert.equal(svc.getSnapshot().status, "idle");
  assert.equal(svc.getSnapshot().isPopupOpen, false);
  assert.ok(
    toasts.some(
      (t) =>
        t.msg.includes("আপডেট সম্পন্ন হয়েছে, নতুন ভার্সন") ||
        t.msg.includes("Update complete — now on v")
    )
  );

  // 5b. Postpone ("পরে") -> navbar reopen -> mandatory check
  await svc.simulateScenario("normal");
  svc.postponeUpdate();
  assert.equal(svc.getSnapshot().status, "postponed");
  assert.equal(svc.getSnapshot().isPopupOpen, false);

  svc.openAndStartFromNavbar();
  assert.equal(svc.getSnapshot().isPopupOpen, true);
  // Wait for async ReadableStream + SHA-256 verification + install to reach 'ready'
  for (let i = 0; i < 40 && svc.getSnapshot().status !== "ready"; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(svc.getSnapshot().status, "ready");
  await svc.applyAndRestart();

  // 5c. Mandatory hides/blocks postpone
  await svc.simulateScenario("mandatory");
  assert.equal(svc.getSnapshot().manifest?.mandatory, true);
  svc.postponeUpdate();
  assert.equal(svc.getSnapshot().isPopupOpen, true);
  assert.equal(svc.getSnapshot().status, "available");

  // 5d. Checksum mismatch error -> retry succeeds
  await svc.simulateScenario("checksum_error");
  await svc.startUpdate();
  assert.equal(svc.getSnapshot().status, "error");
  assert.equal(svc.getSnapshot().errorCode, "CHECKSUM_MISMATCH");
  await svc.startUpdate(); // retry
  assert.equal(svc.getSnapshot().status, "ready");
  await svc.applyAndRestart();

  // 5e. Offline error
  await svc.simulateScenario("offline_error");
  await svc.startUpdate();
  assert.equal(svc.getSnapshot().status, "error");
  assert.equal(svc.getSnapshot().errorCode, "OFFLINE");

  // 5f. APK required gate
  await svc.simulateScenario("apk_required");
  assert.equal(svc.getSnapshot().requiresNewApk, true);

  // 5g. Critical-moment deferral
  mockHasFocusLock = true;
  assert.equal(svc.isUserInCriticalMoment(), true);
  mockHasFocusLock = false;
  assert.equal(svc.isUserInCriticalMoment(), false);

  svc.dispose();

  // 6. Real package_ota_release.mjs bundle.zip + version.json test
  const pkgMod = await import("./package_ota_release.mjs");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "focentia-ota-test-"));
  const fakeOut = path.join(tmpDir, "out");
  const fakeDist = path.join(tmpDir, "dist");
  fs.mkdirSync(path.join(fakeOut, "_next", "static"), { recursive: true });
  fs.mkdirSync(path.join(fakeOut, "downloads"), { recursive: true });
  fs.mkdirSync(path.join(fakeOut, "splash-frames"), { recursive: true });
  fs.writeFileSync(path.join(fakeOut, "index.html"), "<html>ok</html>");
  fs.writeFileSync(path.join(fakeOut, "_next", "static", "main.js"), "console.log(1);");
  fs.writeFileSync(path.join(fakeOut, "downloads", "Focentia.apk"), "exclude-me");
  fs.writeFileSync(path.join(fakeOut, "splash-frames", "frame_0001.png"), "exclude-me");

  const packaged = pkgMod.packageOtaRelease({
    outDir: fakeOut,
    distDir: fakeDist,
    version: "1.1.5",
    prevBuild: 10104,
    releaseNotes: ["এক", "দুই", "তিন", "চার"],
  });

  assert.equal(packaged.fileCount, 2); // Only index.html + _next/static/main.js
  assert.equal(packaged.manifest.version, "1.1.5");
  assert.equal(packaged.manifest.buildNumber, 10105);
  assert.equal(packaged.manifest.releaseNotes.length, 3);
  assert.ok(fs.existsSync(packaged.zipPath));
  assert.ok(fs.existsSync(packaged.versionPath));
  assert.equal(fs.statSync(packaged.zipPath).size, packaged.manifest.sizeBytes);
  fs.rmSync(tmpDir, { recursive: true, force: true });

  // 7. release.mjs --dry-run check
  const dryOut = execSync("node scripts/release.mjs --dry-run", { encoding: "utf8" });
  assert.ok(dryOut.includes("--dry-run enabled"));

  // 8. Pure Vercel version.json normalization, native versionCode check, and 30s foreground cooldown
  assert.equal(FOREGROUND_COOLDOWN_MS, 30_000);

  const apkOnlyManifest = normalizeManifest({
    latestVersion: "1.1.3",
    versionCode: 10103,
    apkUrl: "/downloads/Focentia-1.1.3.apk",
    sha256: "b".repeat(64),
    sizeBytes: 68_000_000,
    releaseNotes: ["নতুন আপডেট ইনস্টলার"],
  });
  assert.ok(apkOnlyManifest);
  assert.equal(apkOnlyManifest.version, "1.1.3");
  assert.equal(apkOnlyManifest.buildNumber, 10103);
  assert.equal(apkOnlyManifest.apkUrl, "https://focentia.vercel.app/downloads/Focentia-1.1.3.apk");
  assert.equal(apkOnlyManifest.bundleUrl, "https://focentia.vercel.app/downloads/Focentia-1.1.3.apk");

  // Verify real checkForUpdate() behavior against mocked https://focentia.vercel.app/version.json
  const { FocentiaNativeWeb } = await import("../frontend/src/plugins/focentia-native/web.ts");
  const capGlobal = globalAny.Capacitor as { isNativePlatform: () => boolean };
  const origIsNative = capGlobal.isNativePlatform;
  const origFetch = globalThis.fetch;
  const origFetchManifest = FocentiaNativeWeb.prototype.fetchOtaManifest;
  const origNotifyReady = FocentiaNativeWeb.prototype.notifyAppReady;
  let requestedUrls: string[] = [];
  let remotePayload = {
    latestVersion: "1.1.3",
    versionCode: 10103,
    minNativeVersion: "1.1.3",
    apkUrl: "https://focentia.vercel.app/downloads/Focentia-1.1.3.apk",
    sha256: "c".repeat(64),
    sizeBytes: 68_000_000,
    releaseNotes: ["রিলিজ ১.১.৩"],
    mandatory: false,
  };

  try {
    // 8a. Web browser should NOT open Android APK popup
    capGlobal.isNativePlatform = () => false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify(remotePayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const webSvc = new UpdateService();
    await webSvc.checkForUpdate({ manual: false });
    assert.ok(requestedUrls[0].startsWith("https://focentia.vercel.app/version.json?t="));
    assert.equal(webSvc.getSnapshot().status, "idle");
    assert.equal(webSvc.getSnapshot().isPopupOpen, false);
    webSvc.dispose();

    // 8b. Native Android where server versionCode (10103) > installed (10102) MUST open popup with requiresNewApk=true
    requestedUrls = [];
    capGlobal.isNativePlatform = () => true;
    FocentiaNativeWeb.prototype.notifyAppReady = async () => ({
      activeVersion: "1.1.2",
      activeBuildNumber: 10102,
      activePath: "",
      previousVersion: "",
      previousBuildNumber: 0,
      nativeVersion: "1.1.2",
      nativeBuildNumber: 10102,
      pendingValidation: false,
      justUpdatedVersion: "",
      rolledBackVersion: "",
    });
    FocentiaNativeWeb.prototype.fetchOtaManifest = async ({ url }: { url: string }) => {
      requestedUrls.push(url);
      return {
        status: 200,
        body: JSON.stringify(remotePayload),
        rateLimited: false,
        etag: "",
      };
    };

    const nativeSvc = new UpdateService();
    await nativeSvc.initialize();
    await nativeSvc.checkForUpdate({ manual: false });
    assert.ok(requestedUrls[0]?.startsWith("https://focentia.vercel.app/version.json?t="));
    assert.equal(nativeSvc.getSnapshot().status, "available");
    assert.equal(nativeSvc.getSnapshot().isPopupOpen, true);
    assert.equal(nativeSvc.getSnapshot().requiresNewApk, true);
    nativeSvc.dispose();

    // 8c. Native Android where server versionCode (10102) == installed (10102) stays idle
    remotePayload = { ...remotePayload, latestVersion: "1.1.2", versionCode: 10102, minNativeVersion: "1.1.2" };
    const sameSvc = new UpdateService();
    await sameSvc.initialize();
    await sameSvc.checkForUpdate({ manual: false });
    assert.equal(sameSvc.getSnapshot().status, "idle");
    assert.equal(sameSvc.getSnapshot().isPopupOpen, false);
    sameSvc.dispose();

    // 8d. Real frontend/public/version.json (v1.1.6 / code 10106) vs simulated installed v1.1.5 (code 10105)
    const realVersionJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "frontend/public/version.json"), "utf8")
    );
    FocentiaNativeWeb.prototype.notifyAppReady = async () => ({
      activeVersion: "1.1.5",
      activeBuildNumber: 10105,
      activePath: "",
      previousVersion: "",
      previousBuildNumber: 0,
      nativeVersion: "1.1.5",
      nativeBuildNumber: 10105,
      pendingValidation: false,
      justUpdatedVersion: "",
      rolledBackVersion: "",
    });
    FocentiaNativeWeb.prototype.fetchOtaManifest = async () => ({
      status: 200,
      body: JSON.stringify(realVersionJson),
      rateLimited: false,
      etag: "",
    });
    const upgradeSvc = new UpdateService();
    await upgradeSvc.initialize();
    await upgradeSvc.checkForUpdate({ manual: false });
    assert.equal(upgradeSvc.getSnapshot().status, "available");
    assert.equal(upgradeSvc.getSnapshot().isPopupOpen, true);
    assert.equal(upgradeSvc.getSnapshot().requiresNewApk, true);
    assert.equal(upgradeSvc.getSnapshot().manifest?.version, realVersionJson.latestVersionName);
    assert.equal(upgradeSvc.getSnapshot().manifest?.buildNumber, realVersionJson.latestVersionCode);
    upgradeSvc.dispose();
  } finally {
    capGlobal.isNativePlatform = origIsNative;
    FocentiaNativeWeb.prototype.fetchOtaManifest = origFetchManifest;
    FocentiaNativeWeb.prototype.notifyAppReady = origNotifyReady;
    globalThis.fetch = origFetch;
  }

  console.log("ALL OTA VERIFICATION CHECKS PASSED (8/8 groups)");
}

runTests().catch((err) => {
  console.error("OTA verification failed:", err);
  process.exit(1);
});
