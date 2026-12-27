import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const BASE = 'http://localhost:3000';
const OUT_DIR = path.resolve('scratch/glory-round2');
const PROFILE_DIR = path.resolve('scratch/cdp-profile-round2');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BROWSER_PATH = fs.existsSync(CHROME_PATH) ? CHROME_PATH : EDGE_PATH;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
    this.networkFailures = [];
  }

  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args || [])
          .map((a) => a.value ?? a.description ?? '')
          .join(' ')
          .slice(0, 300);
        this.consoleErrors.push(text);
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const text = String(
          msg.params?.exceptionDetails?.exception?.description ||
            msg.params?.exceptionDetails?.text ||
            'exception'
        ).slice(0, 300);
        this.pageErrors.push(text);
      }
      if (msg.method === 'Network.loadingFailed') {
        const url = msg.params?.blockedReason || msg.params?.errorText || '';
        this.networkFailures.push({ errorText: url, requestId: msg.params?.requestId });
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
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          'eval error'
      );
    }
    return res.result?.value;
  }

  async screenshot(fileName, clip = null) {
    const params = { format: 'png' };
    if (clip) {
      params.clip = { ...clip, scale: 1 };
    }
    const res = await this.send('Page.captureScreenshot', params);
    const outPath = path.join(OUT_DIR, fileName);
    fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
    return outPath;
  }

  async cropComposer(fileName, pad = 20, extraTop = 0) {
    const box = await this.eval(`(() => {
      const el = document.querySelector('.prompt-bar');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Math.max(0, r.left - ${pad}),
        y: Math.max(0, r.top - ${pad + extraTop}),
        width: Math.min(window.innerWidth - Math.max(0, r.left - ${pad}), r.width + ${pad * 2}),
        height: Math.min(window.innerHeight - Math.max(0, r.top - ${pad + extraTop}), r.height + ${pad * 2 + extraTop})
      };
    })()`);
    if (!box) return null;
    return this.screenshot(fileName, box);
  }

  async mouseMove(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button: 'none',
    });
  }

  async mouseClick(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
  }

  async pressEscape() {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

function recordCheck(checks, id, passed, detail) {
  checks.push({
    id,
    status: passed ? 'PASSED' : 'FAILED',
    detail,
  });
}

async function setTheme(cdp, theme) {
  await cdp.eval(`(() => {
    const t = ${JSON.stringify(theme)};
    document.documentElement.dataset.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.documentElement.classList.toggle('light', t === 'light');
    if (document.body) {
      document.body.dataset.theme = t;
      document.body.classList.toggle('dark', t === 'dark');
      document.body.classList.toggle('light', t === 'light');
    }
    try {
      const raw = localStorage.getItem('focusforge_onboarding_state');
      const obj = raw ? JSON.parse(raw) : {};
      obj.preferredTheme = t;
      localStorage.setItem('focusforge_onboarding_state', JSON.stringify(obj));
      localStorage.setItem('theme', t);
    } catch {}
  })()`);
  await wait(450);
}

async function startNewChat(cdp) {
  const clicked = await cdp.eval(`(() => {
    const btn = document.querySelector('button[aria-label="New chat"], button[aria-label="নতুন চ্যাট"]');
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  await wait(550);
  // Also ensure any link input is closed and textarea cleared
  await cdp.eval(`(() => {
    const closeLink = document.querySelector('button[aria-label="Close link input"], button[aria-label="বন্ধ করো"]');
    if (closeLink) closeLink.click();
    const removes = Array.from(document.querySelectorAll('.prompt-bar__chip-x, .prompt-bar__thumb-x'));
    removes.forEach(b => b.click());
    const ta = document.querySelector('.prompt-bar__input');
    if (ta) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, '');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (document.activeElement && document.activeElement !== document.body) {
      document.activeElement.blur();
    }
  })()`);
  await wait(450);
  return clicked;
}

async function getGlowState(cdp) {
  return cdp.eval(`(() => {
    const field = document.querySelector('.prompt-bar__field');
    if (!field) return { found: false };
    const glow = field.querySelector(':scope > canvas[aria-hidden="true"], :scope > span[data-fallback]');
    if (!glow) return { found: false };
    const cs = getComputedStyle(glow);
    return {
      found: true,
      tag: glow.tagName,
      isFallback: glow.hasAttribute('data-fallback'),
      hasDataOn: glow.hasAttribute('data-on'),
      opacity: cs.opacity,
      opacityNum: parseFloat(cs.opacity),
      width: glow.width || glow.getBoundingClientRect().width,
      height: glow.height || glow.getBoundingClientRect().height,
    };
  })()`);
}

async function setTextareaText(cdp, text, mode = 'input') {
  return cdp.eval(`(() => {
    const ta = document.querySelector('.prompt-bar__input');
    if (!ta) return false;
    ta.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, ${JSON.stringify(text)});
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    if (${JSON.stringify(mode)} === 'change') {
      ta.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  })()`);
}

async function pasteText(cdp, text) {
  return cdp.eval(`(() => {
    const ta = document.querySelector('.prompt-bar__input');
    if (!ta) return { ok: false, reason: 'no textarea' };
    ta.focus();
    const dt = new DataTransfer();
    dt.setData('text/plain', ${JSON.stringify(text)});
    const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
    const notCancelled = ta.dispatchEvent(ev);
    return { ok: true, defaultPrevented: !notCancelled, taValue: ta.value };
  })()`);
}

async function getComposerMetrics(cdp) {
  return cdp.eval(`(() => {
    const field = document.querySelector('.prompt-bar__field');
    const ta = document.querySelector('.prompt-bar__input');
    const plusBtn = document.querySelector('.prompt-bar__plus');
    const modeBtn = document.querySelector('.prompt-bar__mode-btn');
    const micBtn = document.querySelector('.prompt-bar__mic');
    const sendBtn = document.querySelector('.prompt-bar__send');
    const modeDot = document.querySelector('.prompt-bar__mode-dot');
    const disclaimer = document.querySelector('[class*="disclaimerText"]');
    if (!field) return { error: 'no .prompt-bar__field' };

    const fc = getComputedStyle(field);
    const fr = field.getBoundingClientRect();
    const tac = ta ? getComputedStyle(ta) : null;
    const pc = plusBtn ? getComputedStyle(plusBtn) : null;
    const pr = plusBtn ? plusBtn.getBoundingClientRect() : null;
    const mc = micBtn ? getComputedStyle(micBtn) : null;
    const mr = micBtn ? micBtn.getBoundingClientRect() : null;
    const modeC = modeBtn ? getComputedStyle(modeBtn) : null;
    const sc = sendBtn ? getComputedStyle(sendBtn) : null;
    const sr = sendBtn ? sendBtn.getBoundingClientRect() : null;

    const callLayer = sendBtn?.querySelectorAll('.prompt-bar__send-layer')[2];
    const callLines = callLayer ? callLayer.querySelectorAll('svg line').length : 0;
    const activeLayerIdx = sendBtn
      ? Array.from(sendBtn.querySelectorAll('.prompt-bar__send-layer')).findIndex((el) =>
          el.hasAttribute('data-active')
        )
      : -1;

    const plusSvg = plusBtn?.querySelector('svg');
    const plusSvgTransform = plusSvg ? getComputedStyle(plusSvg).transform : null;

    return {
      field: {
        width: Math.round(fr.width * 100) / 100,
        height: Math.round(fr.height * 100) / 100,
        boxShadow: fc.boxShadow,
        borderRadius: fc.borderRadius,
        borderTopWidth: fc.borderTopWidth,
        borderTopColor: fc.borderTopColor,
        backgroundColor: fc.backgroundColor,
        outlineStyle: fc.outlineStyle,
      },
      input: ta
        ? {
            value: ta.value,
            backgroundColor: tac.backgroundColor,
            borderTopWidth: tac.borderTopWidth,
            boxShadow: tac.boxShadow,
            outlineStyle: tac.outlineStyle,
          }
        : null,
      plus: plusBtn
        ? {
            width: Math.round(pr.width * 100) / 100,
            height: Math.round(pr.height * 100) / 100,
            backgroundColor: pc.backgroundColor,
            borderTopWidth: pc.borderTopWidth,
            rotatedAttr: plusBtn.hasAttribute('data-rotated'),
            svgTransform: plusSvgTransform,
          }
        : null,
      mic: micBtn
        ? {
            width: Math.round(mr.width * 100) / 100,
            height: Math.round(mr.height * 100) / 100,
            backgroundColor: mc.backgroundColor,
            borderTopWidth: mc.borderTopWidth,
            opacity: mc.opacity,
            hiddenAttr: micBtn.hasAttribute('data-hidden'),
          }
        : null,
      mode: modeBtn
        ? {
            text: modeBtn.textContent?.trim(),
            backgroundColor: modeC.backgroundColor,
            borderTopWidth: modeC.borderTopWidth,
            opacity: modeC.opacity,
            hiddenAttr: modeBtn.hasAttribute('data-hidden'),
          }
        : null,
      modeDotCount: document.querySelectorAll('.prompt-bar__mode-dot').length,
      send: sendBtn
        ? {
            width: Math.round(sr.width * 100) / 100,
            height: Math.round(sr.height * 100) / 100,
            borderRadius: sc.borderRadius,
            disabled: sendBtn.disabled,
            ariaLabel: sendBtn.getAttribute('aria-label'),
            callLines,
            activeLayerIdx,
          }
        : null,
      disclaimerText: disclaimer ? disclaimer.textContent?.trim() : null,
      disclaimerVisible: disclaimer
        ? getComputedStyle(disclaimer).display !== 'none' &&
          getComputedStyle(disclaimer).opacity !== '0' &&
          disclaimer.getBoundingClientRect().height > 0
        : false,
      innerBoxCount: field.querySelectorAll('.prompt-bar__bar, .prompt-bar__input-slot').length,
    };
  })()`);
}

async function openModeSlider(cdp) {
  const before = await cdp.eval(`(() => {
    const btn = document.querySelector('.prompt-bar__mode-btn');
    if (!btn) return null;
    const textBefore = btn.textContent?.trim();
    btn.click();
    return { textBefore, rect: btn.getBoundingClientRect().toJSON() };
  })()`);
  await wait(320);
  const pop = await cdp.eval(`(() => {
    const btn = document.querySelector('.prompt-bar__mode-btn');
    const popover = document.querySelector('[data-kind="effort"]');
    const slider = popover?.querySelector('.prompt-bar__slider');
    const title = popover?.querySelector('.prompt-bar__effort-title');
    if (!popover || !btn) return { open: false, textAfter: btn?.textContent?.trim() };
    return {
      open: true,
      textAfter: btn.textContent?.trim(),
      btnRect: btn.getBoundingClientRect().toJSON(),
      popoverRect: popover.getBoundingClientRect().toJSON(),
      sliderRect: slider?.getBoundingClientRect().toJSON(),
      titleText: title?.textContent?.trim(),
      titleIsMax: title?.hasAttribute('data-max'),
      titleBgImage: title ? getComputedStyle(title).backgroundImage : null,
      placement: popover.getAttribute('data-placement'),
    };
  })()`);
  return { before, pop };
}

async function dragSliderToMaxAndCapture(cdp, fullShotName, cropShotName) {
  const sliderInfo = await cdp.eval(`(() => {
    const slider = document.querySelector('[data-kind="effort"] .prompt-bar__slider');
    if (!slider) return null;
    const r = slider.getBoundingClientRect();
    return { xStart: r.left + 12, xEnd: r.right - 12, y: r.top + r.height / 2 };
  })()`);
  if (!sliderInfo) return null;

  // Hold mouse down and drag to right stop so popover stays open showing Max gradient
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: sliderInfo.xStart,
    y: sliderInfo.y,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: sliderInfo.xStart,
    y: sliderInfo.y,
    button: 'left',
    clickCount: 1,
  });
  await wait(80);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: sliderInfo.xEnd,
    y: sliderInfo.y,
    button: 'left',
  });
  await wait(180);

  const previewState = await cdp.eval(`(() => {
    const popover = document.querySelector('[data-kind="effort"]');
    const title = popover?.querySelector('.prompt-bar__effort-title');
    const fill = popover?.querySelector('.prompt-bar__rail-fill');
    const btn = document.querySelector('.prompt-bar__mode-btn');
    return {
      popoverStillOpen: Boolean(popover),
      btnTextWhileDragging: btn?.textContent?.trim(),
      titleText: title?.textContent?.trim(),
      titleDataMax: title?.hasAttribute('data-max'),
      titleBgImage: title ? getComputedStyle(title).backgroundImage : null,
      fillBgImage: fill ? getComputedStyle(fill).backgroundImage : null,
    };
  })()`);

  await cdp.screenshot(fullShotName);
  if (cropShotName) {
    await cdp.cropComposer(cropShotName, 20, 140);
  }

  // Release to commit Max
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: sliderInfo.xEnd,
    y: sliderInfo.y,
    button: 'left',
    clickCount: 1,
  });
  return previewState;
}

async function runThemeSuite(cdp, theme, checks, report) {
  const prefix = theme === 'light' ? 'light' : 'dark';
  const suite = {};
  await setTheme(cdp, theme);
  await startNewChat(cdp);
  await wait(450);

  // 1. Default empty
  const m1 = await getComposerMetrics(cdp);
  suite.defaultEmpty = m1;
  await cdp.screenshot(`01-${prefix}-default-empty.png`);
  await cdp.cropComposer(`01-${prefix}-composer-crop.png`, 20);

  recordCheck(
    checks,
    `${prefix}.1_field_flat_rounded_96px`,
    m1.field?.boxShadow === 'none' &&
      m1.field?.borderRadius === '22px' &&
      m1.field?.height >= 88 &&
      m1.field?.height <= 108,
    m1.field
  );
  recordCheck(
    checks,
    `${prefix}.1_input_transparent_borderless`,
    m1.input?.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      m1.input?.borderTopWidth === '0px' &&
      m1.input?.boxShadow === 'none' &&
      m1.input?.outlineStyle === 'none',
    m1.input
  );
  recordCheck(
    checks,
    `${prefix}.1_plus_and_mic_unboxed_32px`,
    m1.plus?.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      m1.plus?.borderTopWidth === '0px' &&
      m1.plus?.width === 32 &&
      m1.plus?.height === 32 &&
      m1.mic?.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      m1.mic?.borderTopWidth === '0px' &&
      m1.mic?.width === 32 &&
      m1.mic?.height === 32,
    { plus: m1.plus, mic: m1.mic }
  );
  recordCheck(
    checks,
    `${prefix}.1_zero_mode_dot`,
    m1.modeDotCount === 0,
    { modeDotCount: m1.modeDotCount }
  );
  recordCheck(
    checks,
    `${prefix}.1_send_call_circle_32px_5bars`,
    m1.send?.width === 32 &&
      m1.send?.height === 32 &&
      (m1.send?.borderRadius === '50%' || m1.send?.borderRadius === '9999px') &&
      m1.send?.disabled === false &&
      m1.send?.callLines === 5 &&
      m1.send?.activeLayerIdx === 2,
    m1.send
  );
  recordCheck(
    checks,
    `${prefix}.1_disclaimer_visible`,
    m1.disclaimerVisible === true &&
      /Glory is AI and it can make mistakes\./.test(m1.disclaimerText || ''),
    { disclaimerText: m1.disclaimerText, disclaimerVisible: m1.disclaimerVisible }
  );

  // 2. Click Default -> slider popover (does NOT switch instantly!)
  const sliderOpen = await openModeSlider(cdp);
  const gapPx =
    sliderOpen.pop?.open && sliderOpen.pop.btnRect && sliderOpen.pop.popoverRect
      ? Math.round((sliderOpen.pop.btnRect.top - sliderOpen.pop.popoverRect.bottom) * 100) / 100
      : null;
  const leftDiffPx =
    sliderOpen.pop?.open && sliderOpen.pop.btnRect && sliderOpen.pop.popoverRect
      ? Math.round((sliderOpen.pop.btnRect.left - sliderOpen.pop.popoverRect.left) * 100) / 100
      : null;

  recordCheck(
    checks,
    `${prefix}.2_slider_opens_no_instant_switch`,
    sliderOpen.before?.textBefore === 'Default' &&
      sliderOpen.pop?.open === true &&
      sliderOpen.pop?.textAfter === 'Default',
    { before: sliderOpen.before?.textBefore, after: sliderOpen.pop?.textAfter, open: sliderOpen.pop?.open }
  );
  recordCheck(
    checks,
    `${prefix}.2_slider_gap_8px_left_aligned`,
    gapPx !== null && Math.abs(gapPx - 8) <= 3 && leftDiffPx !== null && Math.abs(leftDiffPx) <= 3,
    { gapPx, leftDiffPx, placement: sliderOpen.pop?.placement }
  );

  // Drag to Max while open, capture 03-*-mode-slider.png, then release to commit Max
  const sliderDragPreview = await dragSliderToMaxAndCapture(
    cdp,
    `03-${prefix}-mode-slider.png`,
    `03-${prefix}-mode-slider-crop.png`
  );
  suite.modeSlider = { gapPx, leftDiffPx, sliderDragPreview };
  recordCheck(
    checks,
    `${prefix}.2_slider_max_gradient`,
    sliderDragPreview?.popoverStillOpen === true &&
      sliderDragPreview?.titleText === 'Max' &&
      sliderDragPreview?.titleDataMax === true &&
      /linear-gradient/i.test(sliderDragPreview?.titleBgImage || '') &&
      /linear-gradient/i.test(sliderDragPreview?.fillBgImage || ''),
    sliderDragPreview
  );

  // 3. Max empty glow persists at 600ms and STILL at +3000ms
  await wait(600);
  const glowAt600 = await getGlowState(cdp);
  await cdp.screenshot(`04a-${prefix}-max-empty.png`);
  await cdp.cropComposer(`04a-${prefix}-max-crop.png`, 20);
  await wait(3000);
  const glowAt3600 = await getGlowState(cdp);
  suite.maxEmptyGlow = { glowAt600, glowAt3600 };

  recordCheck(
    checks,
    `${prefix}.3_max_empty_glow_on_600ms`,
    glowAt600.found === true && glowAt600.hasDataOn === true && glowAt600.opacityNum > 0.9,
    glowAt600
  );
  recordCheck(
    checks,
    `${prefix}.3_max_empty_glow_persists_3000ms`,
    glowAt3600.found === true && glowAt3600.hasDataOn === true && glowAt3600.opacityNum > 0.9,
    glowAt3600
  );

  // 4. Focus & click in text while in Max empty state
  const fieldBorderBefore = (await getComposerMetrics(cdp)).field?.borderTopColor;
  const inputRect = await cdp.eval(`(() => {
    const el = document.querySelector('.prompt-bar__input');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + 40, y: r.top + r.height / 2 };
  })()`);
  if (inputRect) {
    await cdp.mouseClick(inputRect.x, inputRect.y);
  }
  await wait(300);
  const mFocus = await getComposerMetrics(cdp);
  suite.maxFocused = { fieldBorderBefore, mFocus };
  await cdp.screenshot(`02-${prefix}-max-focused.png`);
  await cdp.cropComposer(`02-${prefix}-max-focused-crop.png`, 20);

  recordCheck(
    checks,
    `${prefix}.4_max_focused_no_inner_box_no_border_change`,
    mFocus.input?.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      mFocus.input?.borderTopWidth === '0px' &&
      mFocus.input?.outlineStyle === 'none' &&
      mFocus.input?.boxShadow === 'none' &&
      mFocus.field?.boxShadow === 'none' &&
      mFocus.field?.borderTopColor === fieldBorderBefore,
    { fieldBorderBefore, fieldAfter: mFocus.field, input: mFocus.input }
  );

  // 5. Typing -> glow fades out & Send arrow morph, clearing does NOT restore glow
  await setTextareaText(cdp, "Explain Newton's second law");
  await wait(800);
  const glowTyping = await getGlowState(cdp);
  const mTyping = await getComposerMetrics(cdp);
  suite.typing = { glowTyping, mTyping };
  await cdp.screenshot(`05-${prefix}-typing.png`);
  await cdp.cropComposer(`05-${prefix}-typing-crop.png`, 20);

  recordCheck(
    checks,
    `${prefix}.5_typing_glow_fades_send_morphs`,
    glowTyping.opacityNum < 0.1 &&
      /send|পাঠাও/i.test(mTyping.send?.ariaLabel || '') &&
      mTyping.input?.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      mTyping.input?.borderTopWidth === '0px',
    { glowTyping, send: mTyping.send, input: mTyping.input }
  );

  await setTextareaText(cdp, '');
  await wait(800);
  const glowCleared = await getGlowState(cdp);
  suite.clearedWithoutReselect = glowCleared;
  recordCheck(
    checks,
    `${prefix}.5_clear_does_not_restore_glow`,
    glowCleared.opacityNum < 0.1,
    glowCleared
  );

  // 6. Max glow state machine with existing text (full check on light, quick on dark)
  if (theme === 'light') {
    await setTextareaText(cdp, 'Half written question');
    await wait(250);
    await openModeSlider(cdp);
    await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('[data-kind="effort"] .prompt-bar__effort-stop-label'));
      const maxBtn = btns.find(b => /max/i.test(b.textContent || ''));
      if (maxBtn) maxBtn.click();
    })()`);
    await wait(550);
    const glowWithText550 = await getGlowState(cdp);
    await cdp.screenshot('04b-light-max-with-text.png');
    await cdp.cropComposer('04b-light-max-with-text-crop.png', 20);
    await wait(3200);
    const glowWithText3750 = await getGlowState(cdp);

    recordCheck(
      checks,
      'light.6_max_with_existing_text_glow_appears',
      glowWithText550.opacityNum > 0.5 && glowWithText550.hasDataOn === true,
      glowWithText550
    );
    recordCheck(
      checks,
      'light.6_max_with_existing_text_glow_fades_2.5s',
      glowWithText3750.opacityNum < 0.1,
      glowWithText3750
    );

    // Re-select Max with text -> type one char -> fades out immediately
    await openModeSlider(cdp);
    await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('[data-kind="effort"] .prompt-bar__effort-stop-label'));
      const maxBtn = btns.find(b => /max/i.test(b.textContent || ''));
      if (maxBtn) maxBtn.click();
    })()`);
    await wait(500);
    const glowBeforeKey = await getGlowState(cdp);
    await setTextareaText(cdp, 'Half written question!');
    await wait(800);
    const glowAfterKey = await getGlowState(cdp);

    recordCheck(
      checks,
      'light.6_typing_cancels_existing_text_glow',
      glowBeforeKey.opacityNum > 0.5 && glowAfterKey.opacityNum < 0.1,
      { glowBeforeKey, glowAfterKey }
    );

    // Re-select Max with text -> click Send (stop reply after 300ms if streaming) -> glow stays 0
    await openModeSlider(cdp);
    await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('[data-kind="effort"] .prompt-bar__effort-stop-label'));
      const maxBtn = btns.find(b => /max/i.test(b.textContent || ''));
      if (maxBtn) maxBtn.click();
    })()`);
    await wait(450);
    const glowBeforeSend = await getGlowState(cdp);
    await cdp.eval(`(() => {
      const sendBtn = document.querySelector('.prompt-bar__send');
      if (sendBtn) sendBtn.click();
    })()`);
    await wait(300);
    // Stop generation if streaming
    await cdp.eval(`(() => {
      const btn = document.querySelector('.prompt-bar__send');
      if (btn && /stop|থামাও/i.test(btn.getAttribute('aria-label') || '')) btn.click();
    })()`);
    await wait(800);
    const glowAfterSend = await getGlowState(cdp);
    recordCheck(
      checks,
      'light.6_send_cancels_glow',
      glowBeforeSend.opacityNum > 0.5 && glowAfterSend.opacityNum < 0.1,
      { glowBeforeSend, glowAfterSend }
    );

    suite.existingTextStateMachine = {
      glowWithText550,
      glowWithText3750,
      glowBeforeKey,
      glowAfterKey,
      glowBeforeSend,
      glowAfterSend,
    };

    await startNewChat(cdp);
    await wait(400);
  }

  // 7. Plus menu (6 rows, NO Talk with Glory, hover row 2 bg, no floating glow)
  await startNewChat(cdp);
  await wait(300);
  const plusOpenRes = await cdp.eval(`(() => {
    const btn = document.querySelector('.prompt-bar__plus');
    if (!btn) return null;
    btn.click();
    return true;
  })()`);
  await wait(350);
  const menuInfo = await cdp.eval(`(() => {
    const btn = document.querySelector('.prompt-bar__plus');
    const menu = document.querySelector('.prompt-bar__portal-menu');
    if (!btn || !menu) return { open: false };
    const rows = Array.from(menu.querySelectorAll('.prompt-bar__row')).map(el => ({
      text: el.textContent?.trim(),
      rect: el.getBoundingClientRect().toJSON(),
      bg: getComputedStyle(el).backgroundColor,
    }));
    const floatingGlow = document.querySelectorAll('.prompt-bar__glow').length;
    return {
      open: true,
      btnRect: btn.getBoundingClientRect().toJSON(),
      menuRect: menu.getBoundingClientRect().toJSON(),
      placement: menu.getAttribute('data-placement'),
      rows,
      floatingGlow,
    };
  })()`);

  // Move mouse over row 2 (PDF file)
  let row2Hover = null;
  if (menuInfo.open && menuInfo.rows[1]) {
    const r2 = menuInfo.rows[1].rect;
    await cdp.mouseMove(r2.left + r2.width / 2, r2.top + r2.height / 2);
    await wait(200);
    row2Hover = await cdp.eval(`(() => {
      const rows = Array.from(document.querySelectorAll('.prompt-bar__portal-menu .prompt-bar__row'));
      const r2 = rows[1];
      if (!r2) return null;
      return {
        text: r2.textContent?.trim(),
        bg: getComputedStyle(r2).backgroundColor,
        activeAttr: r2.hasAttribute('data-active'),
      };
    })()`);
  }

  await cdp.screenshot(`06-${prefix}-plus-menu.png`);
  await cdp.cropComposer(`06-${prefix}-plus-menu-crop.png`, 20, 260);

  const plusGapPx =
    menuInfo.open && menuInfo.btnRect && menuInfo.menuRect
      ? Math.round((menuInfo.btnRect.top - menuInfo.menuRect.bottom) * 100) / 100
      : null;
  const plusLeftDiffPx =
    menuInfo.open && menuInfo.btnRect && menuInfo.menuRect
      ? Math.round((menuInfo.btnRect.left - menuInfo.menuRect.left) * 100) / 100
      : null;
  const expectedRows = [
    'Photos',
    'PDF file',
    'Audio file',
    'Google Drive link',
    'YouTube link',
    'Create PDF',
  ];
  const actualRows = menuInfo.rows?.map((r) => r.text) || [];
  suite.plusMenu = { plusGapPx, plusLeftDiffPx, actualRows, row2Hover, floatingGlow: menuInfo.floatingGlow };

  recordCheck(
    checks,
    `${prefix}.7_plus_menu_position_8px_left_aligned`,
    plusOpenRes &&
      plusGapPx !== null &&
      Math.abs(plusGapPx - 8) <= 3 &&
      plusLeftDiffPx !== null &&
      Math.abs(plusLeftDiffPx) <= 3,
    { plusGapPx, plusLeftDiffPx, placement: menuInfo.placement }
  );
  recordCheck(
    checks,
    `${prefix}.7_plus_menu_exact_6_rows_no_talk`,
    JSON.stringify(actualRows) === JSON.stringify(expectedRows) &&
      !actualRows.some((t) => /talk with glory/i.test(t || '')),
    { actualRows, expectedRows }
  );
  recordCheck(
    checks,
    `${prefix}.7_plus_menu_row2_highlight_no_floating_glow`,
    row2Hover?.activeAttr === true &&
      row2Hover?.bg !== 'rgba(0, 0, 0, 0)' &&
      menuInfo.floatingGlow === 0,
    { row2Hover, floatingGlow: menuInfo.floatingGlow }
  );

  // 8. Add Drive link, then YouTube link, then paste 2 links -> ALL 4 chips inside .prompt-bar__field
  // Menu is currently open; click Google Drive link
  await cdp.eval(`(() => {
    const row = Array.from(document.querySelectorAll('.prompt-bar__portal-menu .prompt-bar__row'))
      .find(b => /Google Drive link/i.test(b.textContent || ''));
    if (row) row.click();
  })()`);
  await wait(250);

  const inlineRowInside = await cdp.eval(`(() => {
    const field = document.querySelector('.prompt-bar__field');
    const inline = field?.querySelector('.prompt-bar__inline-link input');
    return {
      insideField: Boolean(inline),
      placeholder: inline?.getAttribute('placeholder'),
    };
  })()`);

  await cdp.eval(`(() => {
    const input = document.querySelector('.prompt-bar__inline-link input');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const addBtn = Array.from(document.querySelectorAll('.prompt-bar__inline-link button'))
      .find(b => /^Add$|^যোগ$/.test(b.textContent?.trim() || ''));
    if (addBtn) addBtn.click();
  })()`);
  await wait(350);

  // Now open + menu and click YouTube link
  await cdp.eval(`document.querySelector('.prompt-bar__plus')?.click()`);
  await wait(250);
  await cdp.eval(`(() => {
    const row = Array.from(document.querySelectorAll('.prompt-bar__portal-menu .prompt-bar__row'))
      .find(b => /YouTube link/i.test(b.textContent || ''));
    if (row) row.click();
  })()`);
  await wait(250);
  const driveStillThereBeforeYt = await cdp.eval(`document.querySelectorAll('.prompt-bar__field .prompt-bar__chip').length`);

  await cdp.eval(`(() => {
    const input = document.querySelector('.prompt-bar__inline-link input');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'https://www.youtube.com/watch?v=LXb3EKWsInQ');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const addBtn = Array.from(document.querySelectorAll('.prompt-bar__inline-link button'))
      .find(b => /^Add$|^যোগ$/.test(b.textContent?.trim() || ''));
    if (addBtn) addBtn.click();
  })()`);
  await wait(350);

  // Paste text with two links
  const pasteRes = await pasteText(
    cdp,
    'Check https://docs.google.com/document/d/1XyZ9876543210abcdef/edit and https://youtu.be/dQw4w9WgXcQ please'
  );
  await wait(1500);

  const fourLinksState = await cdp.eval(`(() => {
    const chips = Array.from(document.querySelectorAll('.prompt-bar__field .prompt-bar__chip')).map(c => ({
      name: c.querySelector('.prompt-bar__chip-name')?.textContent?.trim(),
      error: c.hasAttribute('data-error'),
    }));
    const taVal = document.querySelector('.prompt-bar__input')?.value || '';
    const fieldRect = document.querySelector('.prompt-bar__field')?.getBoundingClientRect().toJSON();
    return { count: chips.length, chips, taVal, fieldHeight: fieldRect?.height };
  })()`);
  suite.fourLinks = { inlineRowInside, driveStillThereBeforeYt, pasteRes, fourLinksState };
  await cdp.screenshot(`07-${prefix}-four-links.png`);
  await cdp.cropComposer(`07-${prefix}-four-links-crop.png`, 20);

  recordCheck(
    checks,
    `${prefix}.8_inline_link_inside_single_field`,
    inlineRowInside.insideField === true && driveStillThereBeforeYt === 1,
    { inlineRowInside, driveStillThereBeforeYt }
  );
  recordCheck(
    checks,
    `${prefix}.8_four_links_all_kept_text_cleaned`,
    fourLinksState.count === 4 &&
      fourLinksState.taVal.replace(/\s+/g, ' ').trim() === 'Check and please',
    fourLinksState
  );

  // 10. Voice typing layout + dot-wave (test with Max selected first so we confirm glow hides!)
  await startNewChat(cdp);
  await wait(300);
  // Select Max first
  await openModeSlider(cdp);
  await cdp.eval(`(() => {
    const btns = Array.from(document.querySelectorAll('[data-kind="effort"] .prompt-bar__effort-stop-label'));
    const maxBtn = btns.find(b => /max/i.test(b.textContent || ''));
    if (maxBtn) maxBtn.click();
  })()`);
  await wait(550);
  const glowBeforeVoice = await getGlowState(cdp);

  // Click Mic
  await cdp.eval(`document.querySelector('.prompt-bar__mic')?.click()`);
  await wait(700);

  const voiceState = await cdp.eval(`(() => {
    const field = document.querySelector('.prompt-bar__field');
    const listening = document.querySelector('.prompt-bar__listening-label');
    const plusBtn = document.querySelector('.prompt-bar__plus');
    const plusSvg = plusBtn?.querySelector('svg');
    const modeBtn = document.querySelector('.prompt-bar__mode-btn');
    const micBtn = document.querySelector('.prompt-bar__mic');
    const sendBtn = document.querySelector('.prompt-bar__send');
    const waveWrap = document.querySelector('.prompt-bar__dot-wave');
    const waveCanvas = waveWrap?.querySelector('canvas');
    const glow = field?.querySelector(':scope > canvas[aria-hidden="true"], :scope > span[data-fallback]');

    let waveNonEmptyPixels = 0;
    let waveCssHeight = 0;
    let waveWidth = 0;
    if (waveCanvas) {
      waveCssHeight = Math.round(waveCanvas.getBoundingClientRect().height * 100) / 100;
      waveWidth = Math.round(waveCanvas.getBoundingClientRect().width * 100) / 100;
      try {
        const ctx = waveCanvas.getContext('2d');
        const img = ctx?.getImageData(0, 0, waveCanvas.width, waveCanvas.height);
        if (img) {
          for (let i = 3; i < img.data.length; i += 4) {
            if (img.data[i] > 0) waveNonEmptyPixels++;
          }
        }
      } catch (e) {
        waveNonEmptyPixels = -1;
      }
    }

    const fr = field?.getBoundingClientRect();
    const sr = sendBtn?.getBoundingClientRect();
    return {
      fieldHeight: fr ? Math.round(fr.height * 100) / 100 : null,
      hasTextarea: Boolean(document.querySelector('.prompt-bar__input')),
      listeningText: listening?.textContent?.trim() || null,
      plusRotatedAttr: plusBtn?.hasAttribute('data-rotated') || false,
      plusSvgTransform: plusSvg ? getComputedStyle(plusSvg).transform : null,
      modeOpacity: modeBtn ? getComputedStyle(modeBtn).opacity : null,
      micOpacity: micBtn ? getComputedStyle(micBtn).opacity : null,
      glowOpacity: glow ? getComputedStyle(glow).opacity : null,
      stopWidth: sr ? Math.round(sr.width * 100) / 100 : null,
      stopRadius: sendBtn ? getComputedStyle(sendBtn).borderRadius : null,
      stopAria: sendBtn?.getAttribute('aria-label'),
      hasWaveCanvas: Boolean(waveCanvas),
      waveCssHeight,
      waveWidth,
      waveNonEmptyPixels,
      voiceErrorText: document.querySelector('.prompt-bar__voice-error-text')?.textContent?.trim() || null,
    };
  })()`);

  suite.voice = { glowBeforeVoice, voiceState };
  await cdp.screenshot(`09-${prefix}-voice.png`);
  await cdp.cropComposer(`09-${prefix}-voice-crop.png`, 20);

  // Check if matrix corresponds to ~45 deg rotation
  const isRotated45 =
    voiceState.plusRotatedAttr === true &&
    typeof voiceState.plusSvgTransform === 'string' &&
    voiceState.plusSvgTransform !== 'none';

  recordCheck(
    checks,
    `${prefix}.10_voice_single_box_listening_hidden_controls`,
    voiceState.fieldHeight >= 88 &&
      voiceState.fieldHeight <= 112 &&
      !voiceState.hasTextarea &&
      /Listening…|শুনছি…/.test(voiceState.listeningText || '') &&
      isRotated45 &&
      voiceState.modeOpacity === '0' &&
      voiceState.micOpacity === '0' &&
      parseFloat(voiceState.glowOpacity ?? '1') < 0.05 &&
      voiceState.stopWidth === 32 &&
      (voiceState.stopRadius === '50%' || voiceState.stopRadius === '9999px'),
    voiceState
  );
  recordCheck(
    checks,
    `${prefix}.10_voice_dot_wave_52px_nonempty`,
    voiceState.hasWaveCanvas === true &&
      voiceState.waveCssHeight === 52 &&
      voiceState.waveNonEmptyPixels > 0,
    {
      hasWaveCanvas: voiceState.hasWaveCanvas,
      waveCssHeight: voiceState.waveCssHeight,
      waveWidth: voiceState.waveWidth,
      waveNonEmptyPixels: voiceState.waveNonEmptyPixels,
    }
  );

  // Click × (cancel)
  await cdp.eval(`document.querySelector('.prompt-bar__plus')?.click()`);
  await wait(450);
  const afterCancelX = await cdp.eval(`({
    hasTextarea: Boolean(document.querySelector('.prompt-bar__input')),
    draftVal: document.querySelector('.prompt-bar__input')?.value || '',
    modeOpacity: document.querySelector('.prompt-bar__mode-btn') ? getComputedStyle(document.querySelector('.prompt-bar__mode-btn')).opacity : null,
    micOpacity: document.querySelector('.prompt-bar__mic') ? getComputedStyle(document.querySelector('.prompt-bar__mic')).opacity : null,
  })`);
  recordCheck(
    checks,
    `${prefix}.10_voice_cancel_x_clean`,
    afterCancelX.hasTextarea === true &&
      afterCancelX.draftVal === '' &&
      afterCancelX.modeOpacity === '1' &&
      afterCancelX.micOpacity === '1',
    afterCancelX
  );

  // Click Mic again -> Escape cancel
  if (theme === 'light') {
    await cdp.eval(`document.querySelector('.prompt-bar__mic')?.click()`);
    await wait(550);
    const activeBeforeEsc = await cdp.eval(`Boolean(document.querySelector('.prompt-bar__listening-label'))`);
    await cdp.pressEscape();
    await wait(450);
    const afterEsc = await cdp.eval(`({
      hasTextarea: Boolean(document.querySelector('.prompt-bar__input')),
      draftVal: document.querySelector('.prompt-bar__input')?.value || '',
      hasListening: Boolean(document.querySelector('.prompt-bar__listening-label')),
    })`);
    suite.voice.escapeCancel = { activeBeforeEsc, afterEsc };
    recordCheck(
      checks,
      'light.10_voice_cancel_escape_clean',
      activeBeforeEsc === true && afterEsc.hasListening === false && afterEsc.hasTextarea === true,
      { activeBeforeEsc, afterEsc }
    );
  }

  report[theme] = suite;
}

async function runPhoneSuite(cdp, checks, report) {
  await setTheme(cdp, 'light');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 640,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await wait(500);
  await startNewChat(cdp);
  await wait(600);

  const emptyBounds = await cdp.eval(`(() => {
    const orb = document.querySelector('[class*="orbHeroWrapper"]');
    const pinned = document.querySelector('[class*="orbPinnedHeader"]');
    const quick = document.querySelector('[class*="quickChipsStack"]');
    const field = document.querySelector('.prompt-bar__field');
    const disclaimer = document.querySelector('[class*="disclaimerText"]');
    const orbRect = orb?.getBoundingClientRect().toJSON() || null;
    const quickRect = quick?.getBoundingClientRect().toJSON() || null;
    const fieldRect = field?.getBoundingClientRect().toJSON() || null;
    const discRect = disclaimer?.getBoundingClientRect().toJSON() || null;
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    return {
      hasHeroOrb: Boolean(orb),
      hasPinnedOrb: Boolean(pinned),
      orbRect,
      quickRect,
      fieldRect,
      discRect,
      scrollWidth,
      innerWidth,
      orbBottomLeQuickTop: orbRect && quickRect ? orbRect.bottom <= quickRect.top + 1 : false,
      quickBottomLeComposerTop: quickRect && fieldRect ? quickRect.bottom <= fieldRect.top + 1 : false,
      composerBottomLeDisclaimerTop: fieldRect && discRect ? fieldRect.bottom <= discRect.top + 1 : false,
      noHorizOverflow: scrollWidth <= innerWidth,
    };
  })()`);
  await cdp.screenshot('08-360x640-empty.png');

  recordCheck(
    checks,
    'phone.9_360x640_empty_no_overlap_no_overflow',
    emptyBounds.hasHeroOrb &&
      !emptyBounds.hasPinnedOrb &&
      emptyBounds.orbBottomLeQuickTop &&
      emptyBounds.quickBottomLeComposerTop &&
      emptyBounds.composerBottomLeDisclaimerTop &&
      emptyBounds.noHorizOverflow,
    emptyBounds
  );

  // Add content (type text) -> quick suggestions collapse & Glory orb moves to pinned header
  await setTextareaText(cdp, 'Help me plan physics revision');
  await wait(500);
  const contentBounds = await cdp.eval(`(() => {
    const orb = document.querySelector('[class*="orbHeroWrapper"]');
    const pinned = document.querySelector('[class*="orbPinnedHeader"]');
    const quick = document.querySelector('[class*="quickChipsStack"]');
    const qStyle = quick ? getComputedStyle(quick) : null;
    const qRect = quick?.getBoundingClientRect().toJSON() || null;
    return {
      hasHeroOrb: Boolean(orb),
      hasPinnedOrb: Boolean(pinned),
      pinnedRect: pinned?.getBoundingClientRect().toJSON() || null,
      quickHeight: qRect ? Math.round(qRect.height * 100) / 100 : null,
      quickOpacity: qStyle?.opacity || null,
      quickCollapsed: !quick || qRect.height <= 1 || parseFloat(qStyle.opacity) === 0,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  })()`);
  await cdp.screenshot('08-360x640-has-content.png');

  recordCheck(
    checks,
    'phone.9_360x640_has_content_orb_pinned_suggestions_collapsed',
    !contentBounds.hasHeroOrb &&
      contentBounds.hasPinnedOrb &&
      contentBounds.quickCollapsed === true &&
      contentBounds.scrollWidth <= 360,
    contentBounds
  );

  // Remove content -> orb returns to middle & suggestions return with ZERO overlap
  await setTextareaText(cdp, '');
  await wait(650);
  const returnedBounds = await cdp.eval(`(() => {
    const orb = document.querySelector('[class*="orbHeroWrapper"]');
    const pinned = document.querySelector('[class*="orbPinnedHeader"]');
    const quick = document.querySelector('[class*="quickChipsStack"]');
    const field = document.querySelector('.prompt-bar__field');
    const disclaimer = document.querySelector('[class*="disclaimerText"]');
    const orbRect = orb?.getBoundingClientRect().toJSON() || null;
    const quickRect = quick?.getBoundingClientRect().toJSON() || null;
    const fieldRect = field?.getBoundingClientRect().toJSON() || null;
    const discRect = disclaimer?.getBoundingClientRect().toJSON() || null;
    return {
      hasHeroOrb: Boolean(orb),
      hasPinnedOrb: Boolean(pinned),
      orbRect,
      quickRect,
      fieldRect,
      discRect,
      quickOpacity: quick ? getComputedStyle(quick).opacity : null,
      orbBottomLeQuickTop: orbRect && quickRect ? orbRect.bottom <= quickRect.top + 1 : false,
      quickBottomLeComposerTop: quickRect && fieldRect ? quickRect.bottom <= fieldRect.top + 1 : false,
      composerBottomLeDisclaimerTop: fieldRect && discRect ? fieldRect.bottom <= discRect.top + 1 : false,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  })()`);
  await cdp.screenshot('08-360x640-empty-returned.png');

  recordCheck(
    checks,
    'phone.9_360x640_empty_returned_no_overlap',
    returnedBounds.hasHeroOrb &&
      !returnedBounds.hasPinnedOrb &&
      parseFloat(returnedBounds.quickOpacity || '0') > 0.9 &&
      returnedBounds.orbBottomLeQuickTop &&
      returnedBounds.quickBottomLeComposerTop &&
      returnedBounds.composerBottomLeDisclaimerTop &&
      returnedBounds.scrollWidth <= 360,
    returnedBounds
  );

  report.phone = { emptyBounds, contentBounds, returnedBounds };

  // Restore desktop 1280x800
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await wait(400);
}

async function runRegression501Paste(cdp, checks, report) {
  await startNewChat(cdp);
  await wait(350);
  const words = [
    'সৃজনশীল',
    'বিজ্ঞান',
    'শিক্ষার্থী',
    'যুক্তবর্ণ',
    'প্রযুক্তি',
    'স্বাস্থ্য',
    'দৃষ্টিভঙ্গি',
    'উচ্চাকাঙ্ক্ষা',
  ];
  const text501 = Array.from(
    { length: 501 },
    (_, i) => words[i % words.length] + (i === 500 ? '!' : '')
  ).join(' ');

  const pasteRes = await pasteText(cdp, text501);
  await wait(550);
  const chipState = await cdp.eval(`(() => {
    const chip = document.querySelector('.prompt-bar__chip');
    const main = chip?.querySelector('.prompt-bar__chip-main');
    const label = chip?.querySelector('.prompt-bar__chip-name')?.textContent?.trim() || '';
    const taVal = document.querySelector('.prompt-bar__input')?.value || '';
    if (main) main.click();
    return {
      hasChip: Boolean(chip),
      label,
      isTxt: /\\.txt$/i.test(label),
      taLen: taVal.length,
      clicked: Boolean(main),
    };
  })()`);
  await wait(450);

  const popupState = await cdp.eval(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const txt = dialog?.innerText || '';
    return {
      hasDialog: Boolean(dialog),
      hasBangla: txt.includes('সৃজনশীল') && txt.includes('উচ্চাকাঙ্ক্ষা'),
      hasEditableTextarea: Boolean(dialog?.querySelector('textarea')),
    };
  })()`);
  await cdp.pressEscape();
  await wait(400);
  const popupClosed = await cdp.eval(`!document.querySelector('[role="dialog"]')`);

  report.regression501 = { pasteRes, chipState, popupState, popupClosed };
  recordCheck(
    checks,
    'regression.11_501word_paste_txt_chip_popup_escape',
    chipState.isTxt === true &&
      chipState.taLen === 0 &&
      popupState.hasDialog === true &&
      popupState.hasBangla === true &&
      popupState.hasEditableTextarea === false &&
      popupClosed === true,
    { chipState, popupState, popupClosed }
  );
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  const port = 9400 + Math.floor(Math.random() * 200);
  const proc = spawn(
    BROWSER_PATH,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${PROFILE_DIR}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu-sandbox',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--window-size=1280,800',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  const checks = [];
  const report = { browserPath: BROWSER_PATH, outDir: OUT_DIR };

  try {
    let wsUrl = '';
    for (let i = 0; i < 40; i++) {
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

    // Pre-mark onboarding complete & English language, light theme first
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
          localStorage.setItem('theme', 'light');
        } catch {}
      `,
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: `${BASE}/app` });

    // Wait for Glory screen
    let mounted = false;
    for (let i = 0; i < 70; i++) {
      const state = await cdp
        .eval(`(() => {
          if (document.querySelector('[aria-label="Glory AI"] .prompt-bar')) return 'ready';
          const btns = Array.from(document.querySelectorAll('aside button, nav button, button, a'));
          const gloryBtn = btns.find(b => /glory/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')));
          if (gloryBtn) { gloryBtn.click(); return 'clicked_glory'; }
          return document.body?.innerText?.trim().length > 20 ? 'hydrated_no_btn' : 'loading';
        })()`)
        .catch(() => 'err');
      if (state === 'ready') {
        mounted = true;
        break;
      }
      await wait(500);
    }
    if (!mounted) throw new Error('Glory AI composer did not mount within timeout');
    await wait(900);

    await runThemeSuite(cdp, 'light', checks, report);
    await runThemeSuite(cdp, 'dark', checks, report);
    await runPhoneSuite(cdp, checks, report);
    await runRegression501Paste(cdp, checks, report);

    const screenshots = fs
      .readdirSync(OUT_DIR)
      .filter((f) => f.endsWith('.png'))
      .sort()
      .map((f) => path.join(OUT_DIR, f));

    report.consoleErrors = cdp.consoleErrors;
    report.pageErrors = cdp.pageErrors;
    report.screenshots = screenshots;
    report.checks = checks;
    report.summary = {
      total: checks.length,
      passed: checks.filter((c) => c.status === 'PASSED').length,
      failed: checks.filter((c) => c.status === 'FAILED').length,
    };

    console.log(JSON.stringify(report, null, 2));
    if (report.summary.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (cdp) cdp.close();
    try {
      proc.kill();
    } catch {}
  }
}

run().catch((err) => {
  console.error('ROUND2_QA_FAILED:', err);
  process.exit(1);
});
