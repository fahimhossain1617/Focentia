/**
 * Automated production-build verification for Focentia mobile BottomNav & MobileHeader.
 * Serves frontend/out (CAPACITOR_BUILD=true static export) and tests in headless Chrome (390x844).
 * Fails with non-zero exit code if the bottom nav is missing, off-screen, or clipped at startup.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT_DIR, "frontend", "out");
const SAVE_DIR = process.env.SAVE_SCREENSHOTS_DIR || "";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome/Edge executable not found. Set CHROME_PATH env var.");
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || "/").split("?")[0];
      let filePath = path.join(OUT_DIR, reqPath === "/" ? "index.html" : reqPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath)) {
        filePath = path.join(OUT_DIR, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function waitForDevTools(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page");
        if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Chrome DevTools did not start in time");
}

function createCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.onopen = () =>
      resolve({
        send(method, params = {}) {
          const callId = ++id;
          ws.send(JSON.stringify({ id: callId, method, params }));
          return new Promise((res, rej) => pending.set(callId, { res, rej }));
        },
        close() {
          ws.close();
        },
      });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    };
    ws.onerror = reject;
  });
}

function assert(cond, message) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function main() {
  if (!fs.existsSync(path.join(OUT_DIR, "index.html"))) {
    throw new Error(`Production static export not found at ${OUT_DIR}. Run build:android first.`);
  }

  const chromePath = findChrome();
  const { server, port: httpPort } = await startStaticServer();
  const cdpPort = 9231 + Math.floor(Math.random() * 500);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "focentia-nav-test-"));

  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--window-size=390,844",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    const wsUrl = await waitForDevTools(cdpPort);
    const cdp = await createCdp(wsUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      hasTouch: true,
    });

    const evalJs = async (expression) => {
      const res = await cdp.send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(`JS error: ${JSON.stringify(res.exceptionDetails)}`);
      }
      return res.result?.value;
    };

    const saveShot = async (name) => {
      if (!SAVE_DIR) return;
      fs.mkdirSync(SAVE_DIR, { recursive: true });
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(SAVE_DIR, `${name}.png`), Buffer.from(shot.data, "base64"));
    };

    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${httpPort}/` });
    await new Promise((r) => setTimeout(r, 1500));

    // Seed onboarded guest state and reload to simulate a real cold start
    await evalJs(`localStorage.setItem('focusforge_onboarding_state', JSON.stringify({ onboardingCompleted: true, preferredLanguage: 'en', preferredTheme: 'light', accountMode: 'guest', productTourCompleted: true }))`);
    await cdp.send("Page.reload", {});
    await new Promise((r) => setTimeout(r, 3500));

    // Simulate capacitor-native class as on Android WebView
    await evalJs(`document.documentElement.classList.add('capacitor-native')`);
    await new Promise((r) => setTimeout(r, 300));

    const inspectLayout = async (label) => {
      const info = await evalJs(`(() => {
        const navRoot = document.querySelector('.cap-bottom-nav');
        const dock = navRoot ? navRoot.querySelector('nav') : null;
        const plusBtn = navRoot ? navRoot.querySelector('button[aria-haspopup="menu"]') : null;
        const header = document.querySelector('header');
        const cs = (el) => el ? {
          display: getComputedStyle(el).display,
          opacity: getComputedStyle(el).opacity,
          visibility: getComputedStyle(el).visibility,
          rect: el.getBoundingClientRect().toJSON(),
        } : null;
        return {
          label: ${JSON.stringify(label)},
          hash: location.hash,
          navRoot: cs(navRoot),
          dock: cs(dock),
          plusBtn: cs(plusBtn),
          header: cs(header),
        };
      })()`);
      return info;
    };

    const verifyVisibleNav = (info, expectHeaderVisible) => {
      const { label, navRoot, dock, plusBtn, header } = info;
      assert(navRoot && navRoot.display !== "none", `[${label}] .cap-bottom-nav missing or display:none`);
      assert(navRoot.opacity === "1", `[${label}] .cap-bottom-nav opacity=${navRoot.opacity}, expected 1`);
      assert(navRoot.visibility === "visible", `[${label}] .cap-bottom-nav visibility=${navRoot.visibility}`);
      assert(dock && dock.rect.width > 200, `[${label}] nav pill width=${dock?.rect.width}, expected > 200`);
      assert(dock.rect.left >= 0 && dock.rect.right <= 390, `[${label}] nav pill out of horizontal bounds: [${dock.rect.left}, ${dock.rect.right}]`);
      assert(dock.rect.top >= 700 && dock.rect.bottom <= 844, `[${label}] nav pill out of vertical bounds: [${dock.rect.top}, ${dock.rect.bottom}]`);
      assert(plusBtn && plusBtn.rect.width >= 50, `[${label}] + button missing or too small: ${plusBtn?.rect.width}`);
      assert(plusBtn.rect.left >= 0 && plusBtn.rect.right <= 390, `[${label}] + button out of horizontal bounds: [${plusBtn.rect.left}, ${plusBtn.rect.right}]`);
      if (expectHeaderVisible) {
        assert(header && header.display !== "none" && header.rect.height > 30, `[${label}] MobileHeader should be visible`);
      } else {
        assert(!header || header.display === "none" || header.rect.height === 0, `[${label}] MobileHeader should be hidden on Glory AI`);
      }
    };

    // 1. Home (cold start)
    const homeInfo = await inspectLayout("home");
    verifyVisibleNav(homeInfo, true);
    await saveShot("01-home");
    console.log("PASS [home]:", JSON.stringify({ dock: homeInfo.dock.rect, plusBtn: homeInfo.plusBtn.rect }));

    // 2. Click Planner tab
    await evalJs(`document.querySelector('.cap-bottom-nav nav button[aria-label="Planner"], .cap-bottom-nav nav button[aria-label="প্ল্যানার"]')?.click()`);
    await new Promise((r) => setTimeout(r, 600));
    const plannerInfo = await inspectLayout("planner");
    verifyVisibleNav(plannerInfo, true);
    await saveShot("02-planner");
    console.log("PASS [planner]:", JSON.stringify({ dock: plannerInfo.dock.rect, plusBtn: plannerInfo.plusBtn.rect }));

    // 3. Click Focus tab
    await evalJs(`document.querySelector('.cap-bottom-nav nav button[aria-label="Focus"], .cap-bottom-nav nav button[aria-label="ফোকাস"]')?.click()`);
    await new Promise((r) => setTimeout(r, 600));
    const focusInfo = await inspectLayout("focus");
    verifyVisibleNav(focusInfo, true);
    await saveShot("03-focus");
    console.log("PASS [focus]:", JSON.stringify({ dock: focusInfo.dock.rect, plusBtn: focusInfo.plusBtn.rect }));

    // 4. Click Glory AI tab (before keyboard)
    await evalJs(`document.querySelector('.cap-bottom-nav nav button[aria-label="Glory AI"], .cap-bottom-nav nav button[aria-label="গ্লোরি"]')?.click()`);
    await new Promise((r) => setTimeout(r, 800));
    const gloryBeforeKb = await inspectLayout("glory-before-kb");
    verifyVisibleNav(gloryBeforeKb, false);
    await saveShot("04-glory-before-kb");
    console.log("PASS [glory-before-kb]:", JSON.stringify({ dock: gloryBeforeKb.dock.rect, plusBtn: gloryBeforeKb.plusBtn.rect }));

    // 5. Simulate keyboard open -> nav must hide
    await evalJs(`document.documentElement.classList.add('cap-keyboard-open')`);
    await new Promise((r) => setTimeout(r, 350));
    const gloryWithKb = await inspectLayout("glory-with-kb");
    assert(gloryWithKb.navRoot.opacity === "0", `[glory-with-kb] expected opacity=0, got ${gloryWithKb.navRoot.opacity}`);
    assert(gloryWithKb.navRoot.visibility === "hidden", `[glory-with-kb] expected visibility=hidden, got ${gloryWithKb.navRoot.visibility}`);
    await saveShot("05-glory-with-kb");
    console.log("PASS [glory-with-kb]: hidden while keyboard open");

    // 6. Simulate keyboard close -> nav must reappear inside viewport
    await evalJs(`document.documentElement.classList.remove('cap-keyboard-open')`);
    await new Promise((r) => setTimeout(r, 400));
    const gloryAfterKb = await inspectLayout("glory-after-kb");
    verifyVisibleNav(gloryAfterKb, false);
    await saveShot("06-glory-after-kb");
    console.log("PASS [glory-after-kb]:", JSON.stringify({ dock: gloryAfterKb.dock.rect, plusBtn: gloryAfterKb.plusBtn.rect }));

    cdp.close();
    console.log("ALL BOTTOM NAV CHECKS PASSED!");
  } finally {
    chrome.kill();
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
