import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BASE = 'http://localhost:3000';
const OUT_DIR = path.resolve('scratch/glory-qa');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BROWSER_PATH = fs.existsSync(CHROME_PATH) ? CHROME_PATH : EDGE_PATH;

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
  }
  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.consoleErrors.push(
          (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)
        );
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(String(msg.params?.exceptionDetails?.text || 'exception').slice(0, 200));
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
    }
    return res.result?.value;
  }
  async screenshot(fileName) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, fileName), Buffer.from(res.data, 'base64'));
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const profileDir = path.resolve('scratch/cdp-profile-glory');
  fs.mkdirSync(profileDir, { recursive: true });
  const port = 9333 + Math.floor(Math.random() * 200);
  const proc = spawn(
    BROWSER_PATH,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu-sandbox',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--window-size=1280,800',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  const results = {};
  try {
    // Wait for CDP endpoint
    let wsUrl = '';
    for (let i = 0; i < 30; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/list`);
        const pages = await r.json();
        const page = pages.find((p) => p.type === 'page') || pages[0];
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await wait(300);
    }
    if (!wsUrl) throw new Error('CDP websocket did not start');

    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // Pre-mark onboarding completed so we land directly in app shell
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        try {
          localStorage.setItem('focusforge_onboarding_state', JSON.stringify({
            onboardingCompleted: true,
            preferredLanguage: 'en',
            preferredTheme: 'light',
            accountMode: 'guest',
            productTourCompleted: true
          }));
          localStorage.setItem('focusforge_lang', 'en');
        } catch {}
      `,
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: `${BASE}/app` });
    // Wait for sidebar hydration, then click Glory AI tab
    let mounted = false;
    for (let i = 0; i < 60; i++) {
      const state = await cdp.eval(`(() => {
        const hasGloryScreen = Boolean(document.querySelector('[aria-label="Glory AI"] .prompt-bar'));
        if (hasGloryScreen) return 'ready';
        const navBtns = Array.from(document.querySelectorAll('aside button, nav button, button, a'));
        const gloryBtn = navBtns.find(b => /glory/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')));
        if (gloryBtn) { gloryBtn.click(); return 'clicked_glory'; }
        return document.body.innerText.trim().length > 20 ? 'hydrated_no_btn' : 'loading';
      })()`).catch(() => 'err');
      if (state === 'ready') {
        mounted = true;
        break;
      }
      await wait(500);
    }
    await wait(900);
    results.gloryMounted = mounted;

    // 1. Check modes & default glow state
    const modeCheck = await cdp.eval(`(() => {
      const bar = document.querySelector('.prompt-bar') || document.body;
      const text = bar.innerText || '';
      const hasDefault = /\\bDefault\\b/i.test(text);
      const hasMax = /\\bMax\\b/i.test(text);
      const hasDeep = /\\bDeep\\b/i.test(text);
      const hasModelName = /gemini|nova|claude|gpt|deepseek|nvidia/i.test(text);
      const field = document.querySelector('.prompt-bar__field');
      const light = document.querySelector('.prompt-bar__light');
      const hasGlowDefault = field ? field.hasAttribute('data-max-glow') : false;
      const glowOpacityDefault = light ? getComputedStyle(light).opacity : 'none';
      const purpleCheck = /#905bff|rgb\\(144,\\s*91,\\s*255\\)|0\\.58,\\s*0\\.32/i.test(bar.outerHTML || '');
      return { hasDefault, hasMax, hasDeep, hasModelName, hasGlowDefault, glowOpacityDefault, purpleCheck, textSample: text.slice(0, 160), overflow1280: document.documentElement.scrollWidth <= window.innerWidth, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth };
    })()`);
    results.modeAndDefaultCheck = modeCheck;
    await cdp.screenshot('glory-1280-light-default.png');

    // 2. Click Max mode, check glow turns on, type -> glow fades out, clear -> glow fades back in
    const maxClick = await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('.prompt-bar button'));
      const btn = btns.find(b => b.textContent?.trim() === 'Default');
      if (btn) { btn.click(); return 'clicked:' + btn.textContent?.trim(); }
      return 'not_found';
    })()`);
    await wait(550);
    const maxGlowEmpty = await cdp.eval(`(() => {
      const field = document.querySelector('.prompt-bar__field');
      const light = document.querySelector('.prompt-bar__light');
      return {
        barText: document.querySelector('.prompt-bar')?.innerText?.replace(/\\s+/g, ' ').trim(),
        hasGlowAttr: field ? field.hasAttribute('data-max-glow') : false,
        lightOnAttr: light ? light.hasAttribute('data-on') : false,
        glowOpacity: light ? getComputedStyle(light).opacity : null,
        isCanvas: light?.tagName === 'CANVAS',
        isFallback: light?.hasAttribute('data-fallback') || false,
      };
    })()`);
    await cdp.screenshot('glory-1280-light-max-empty.png');

    // Type text and check glow fades out
    await cdp.eval(`(() => {
      const ta = document.querySelector('.prompt-bar textarea');
      if (!ta) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, 'hello test');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await wait(550);
    const maxGlowTyping = await cdp.eval(`(() => {
      const field = document.querySelector('.prompt-bar__field');
      const light = document.querySelector('.prompt-bar__light');
      return {
        hasGlowAttr: field ? field.hasAttribute('data-max-glow') : false,
        lightOnAttr: light ? light.hasAttribute('data-on') : false,
        glowOpacity: light ? getComputedStyle(light).opacity : null,
        val: document.querySelector('.prompt-bar textarea')?.value,
      };
    })()`);
    await cdp.screenshot('glory-1280-light-max-typing.png');

    // Clear text -> glow fades back in
    await cdp.eval(`(() => {
      const ta = document.querySelector('.prompt-bar textarea');
      if (!ta) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, '');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await wait(550);
    const maxGlowCleared = await cdp.eval(`(() => {
      const field = document.querySelector('.prompt-bar__field');
      const light = document.querySelector('.prompt-bar__light');
      return {
        hasGlowAttr: field ? field.hasAttribute('data-max-glow') : false,
        lightOnAttr: light ? light.hasAttribute('data-on') : false,
        glowOpacity: light ? getComputedStyle(light).opacity : null,
      };
    })()`);
    results.maxGlowTest = { maxClick, maxGlowEmpty, maxGlowTyping, maxGlowCleared };

    // 3. Dark theme screenshot
    await cdp.eval(`(() => {
      document.documentElement.dataset.theme = 'dark';
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    })()`);
    await wait(500);
    await cdp.screenshot('glory-1280-dark-max.png');

    // 4. Test 501-word paste -> .txt chip + preview modal + Escape
    const pasteRes = await cdp.eval(`(() => {
      const ta = document.querySelector('.prompt-bar textarea');
      if (!ta) return { error: 'no textarea' };
      const words = ['সৃজনশীল', 'বিজ্ঞান', 'শিক্ষার্থী', 'যুক্তবর্ণ', 'প্রযুক্তি', 'স্বাস্থ্য', 'দৃষ্টিভঙ্গি', 'উচ্চাকাঙ্ক্ষা'];
      const text501 = Array.from({ length: 501 }, (_, i) => words[i % words.length] + (i === 500 ? '!' : '')).join(' ');
      const dt = new DataTransfer();
      dt.setData('text/plain', text501);
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      ta.dispatchEvent(ev);
      return { dispatched: true, len: text501.length };
    })()`);
    await wait(600);
    const chipAfterPaste = await cdp.eval(`(() => {
      const card = document.querySelector('.prompt-bar__file-main');
      const txt = document.querySelector('.prompt-bar__file-card')?.innerText || '';
      const taVal = document.querySelector('.prompt-bar textarea')?.value || '';
      if (card) card.click();
      return { hasTxtChip: /\\.txt/i.test(txt), taLen: taVal.length, clickedChip: Boolean(card), chipLabel: txt.replace(/\\s+/g, ' ').trim() };
    })()`);
    await wait(450);
    const popupCheck = await cdp.eval(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const txt = dialog?.innerText || '';
      const hasBangla = txt.includes('সৃজনশীল') && txt.includes('উচ্চাকাঙ্ক্ষা');
      const hasEditTextarea = Boolean(dialog?.querySelector('textarea'));
      const copyBtn = Array.from(dialog?.querySelectorAll('button') || []).find(b => /copy/i.test(b.getAttribute('aria-label') || b.textContent || ''));
      return { hasDialog: Boolean(dialog), hasBangla, hasEditTextarea, hasCopyBtn: Boolean(copyBtn) };
    })()`);
    await cdp.screenshot('glory-1280-dark-txt-popup.png');
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await wait(400);
    const popupClosed = await cdp.eval(`!document.querySelector('[role="dialog"]')`);
    results.paste501Test = { pasteRes, chipAfterPaste, popupCheck, popupClosed };

    // 5. Open + menu & test Create PDF destination prompt
    const plusMenu = await cdp.eval(`(() => {
      const btn = document.querySelector('.prompt-bar button[aria-haspopup], .prompt-bar button[aria-label*="attach" i], .prompt-bar button[aria-label*="Add" i]');
      if (btn) btn.click();
      return Boolean(btn);
    })()`);
    await wait(400);
    const menuItems = await cdp.eval(`(() => {
      return Array.from(document.querySelectorAll('.prompt-bar__row')).map(el => el.textContent?.trim()).filter(Boolean);
    })()`);
    await cdp.screenshot('glory-1280-plus-menu.png');
    const clickedCreatePdf = await cdp.eval(`(() => {
      const el = Array.from(document.querySelectorAll('.prompt-bar__row')).find(b => /create pdf/i.test(b.textContent || ''));
      if (el) { el.click(); return true; }
      return false;
    })()`);
    await wait(500);
    const pdfCardCheck = await cdp.eval(`(() => {
      const card = document.querySelector('[aria-label="PDF generator card"], [aria-label="PDF তৈরির কার্ড"]');
      const txt = card?.innerText || '';
      const btns = Array.from(card?.querySelectorAll('button') || []).map(b => b.textContent?.trim()).filter(Boolean);
      return { hasCard: Boolean(card), btns, txtSample: txt.slice(0, 180) };
    })()`);
    await cdp.screenshot('glory-1280-pdf-choice.png');
    results.plusAndPdfChoice = { plusMenu, menuItems, clickedCreatePdf, pdfCardCheck };

    // 5b. Check no duplicate chip count when pasted-text-1.txt is attached
    const chipCount = await cdp.eval(`(() => {
      const allTxtNodes = Array.from(document.querySelectorAll('button, span')).filter(el => /^pasted-text-1\\.txt/.test((el.textContent || '').trim()) && el.children.length <= 2);
      return allTxtNodes.length;
    })()`);
    results.pastedTxtChipCount = chipCount;

    // 5c. Click "PDF section" and verify real milestone progress -> saved!
    await cdp.eval(`(() => {
      const card = document.querySelector('[aria-label="PDF generator card"], [aria-label="PDF তৈরির কার্ড"]');
      const btn = Array.from(card?.querySelectorAll('button') || []).find(b => /pdf section/i.test(b.textContent || ''));
      if (btn) btn.click();
    })()`);
    let pdfSavedState = null;
    const seenPercents = [];
    for (let i = 0; i < 40; i++) {
      await wait(500);
      const st = await cdp.eval(`(() => {
        const card = document.querySelector('[aria-label="PDF generator card"], [aria-label="PDF তৈরির কার্ড"]');
        const txt = (card?.innerText || '').replace(/\\s+/g, ' ').trim();
        const hasOpenPdf = Boolean(Array.from(card?.querySelectorAll('button') || []).find(b => /open pdf/i.test(b.textContent || '')));
        const hasRetry = Boolean(Array.from(card?.querySelectorAll('button') || []).find(b => /retry/i.test(b.textContent || '')));
        const pctMatch = txt.match(/(\\d+)%/);
        return { txt: txt.slice(0, 180), pct: pctMatch ? Number(pctMatch[1]) : null, hasOpenPdf, hasRetry };
      })()`);
      if (st.pct !== null && !seenPercents.includes(st.pct)) seenPercents.push(st.pct);
      pdfSavedState = st;
      if (st.hasOpenPdf || st.hasRetry) break;
    }
    await cdp.screenshot('glory-1280-pdf-done.png');
    results.pdfSectionSaveTest = { seenPercents, final: pdfSavedState };

    // 6. Phone 360x800 Light & Dark responsive check
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360,
      height: 800,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await wait(500);
    const phoneDark = await cdp.eval(`({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      fits360: document.documentElement.scrollWidth <= window.innerWidth
    })`);
    await cdp.screenshot('glory-360-dark.png');

    await cdp.eval(`(() => {
      document.documentElement.dataset.theme = 'light';
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    })()`);
    await wait(400);
    const phoneLight = await cdp.eval(`({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      fits360: document.documentElement.scrollWidth <= window.innerWidth
    })`);
    await cdp.screenshot('glory-360-light.png');
    results.phoneResponsive = { phoneDark, phoneLight };
    results.consoleErrors = cdp.consoleErrors;

    console.log(JSON.stringify(results, null, 2));
  } finally {
    if (cdp) cdp.close();
    try { proc.kill(); } catch {}
  }
}

run().catch((err) => {
  console.error('BROWSER_QA_FAILED:', err);
  process.exit(1);
});
