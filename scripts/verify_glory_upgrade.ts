/**
 * Comprehensive QA & Security verification script for the Focentia Glory AI Upgrade.
 * Created by Sub-Agent A7 (QA & Security).
 *
 * Strictly does NOT print, log, or expose API keys or secret values.
 * Strictly does NOT mutate production DB (loads ONLY GLORY_GEMINI_API_KEY and GEMINI_API_KEY).
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const REPO_ROOT = path.resolve(__dirname, '..');

// Load ONLY the two Gemini keys from frontend/.env.local so we never hit prod DB/Supabase.
function loadSingleEnvVar(envPath: string, keyName: string): string {
  if (!fs.existsSync(envPath)) return '';
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const k = trimmed.slice(0, eqIdx).trim();
    if (k !== keyName) continue;
    return trimmed
      .slice(eqIdx + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
  }
  return '';
}

const ENV_LOCAL_PATH = path.join(REPO_ROOT, 'frontend', '.env.local');
const GLORY_GEMINI_API_KEY = loadSingleEnvVar(ENV_LOCAL_PATH, 'GLORY_GEMINI_API_KEY');
const SPEECH_GEMINI_API_KEY = loadSingleEnvVar(ENV_LOCAL_PATH, 'GEMINI_API_KEY');

// Ensure no DB env leaks into this QA process
delete process.env.DATABASE_URL;
delete process.env.DIRECT_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.env.GLORY_GEMINI_API_KEY = GLORY_GEMINI_API_KEY;
process.env.GEMINI_API_KEY = SPEECH_GEMINI_API_KEY;

// Load compiled backend services
const gloryRouter = require(path.join(REPO_ROOT, 'backend', 'dist', 'services', 'gloryRouter.js'));
const glorySpeechService = require(path.join(REPO_ROOT, 'backend', 'dist', 'services', 'glorySpeechService.js'));
const gloryAttachmentService = require(path.join(REPO_ROOT, 'backend', 'dist', 'services', 'gloryAttachmentService.js'));
const { GoogleGenAI } = require(path.join(REPO_ROOT, 'backend', 'node_modules', '@google', 'genai'));

// Load jiti from frontend to safely import TS/TSX frontend modules for unit tests
const createJiti = require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'jiti'));
const { JSDOM } = require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'jsdom'));
const dom = new JSDOM('<!doctype html><html><body></body></html>');
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
(globalThis as any).DOMParser = dom.window.DOMParser;
(globalThis as any).Node = dom.window.Node;
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).SVGElement = dom.window.SVGElement;

const jiti = createJiti(__filename, {
  interopDefault: true,
  alias: {
    '@': path.join(REPO_ROOT, 'frontend', 'src'),
  },
  extensions: ['.ts', '.tsx', '.js', '.jsx'],
  moduleCache: false,
});

function maskSecrets(text: string): string {
  let out = text;
  if (GLORY_GEMINI_API_KEY && GLORY_GEMINI_API_KEY.length > 6) {
    out = out.split(GLORY_GEMINI_API_KEY).join('[REDACTED_GLORY_KEY]');
  }
  if (SPEECH_GEMINI_API_KEY && SPEECH_GEMINI_API_KEY.length > 6) {
    out = out.split(SPEECH_GEMINI_API_KEY).join('[REDACTED_SPEECH_KEY]');
  }
  return out
    .replace(/AIzaSy[A-Za-z0-9_-]{20,}/g, '[REDACTED_GOOGLE_KEY]')
    .replace(/gsk_[A-Za-z0-9_-]{20,}/g, '[REDACTED_GROQ_KEY]')
    .replace(/sk-[A-Za-z0-9_-]{20,}/g, '[REDACTED_OPENAI_KEY]');
}

interface TestResult {
  id: string;
  name: string;
  status: 'PASSED' | 'FAILED' | 'NOT TESTED';
  detail: string;
}

const results: TestResult[] = [];
function record(id: string, name: string, status: 'PASSED' | 'FAILED' | 'NOT TESTED', detail: string) {
  const safeDetail = maskSecrets(detail);
  results.push({ id, name, status, detail: safeDetail });
  console.log(`[${status}] ${id} — ${name}`);
  console.log(`  ${safeDetail.replace(/\n/g, '\n  ')}\n`);
}

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') continue;
      out.push(...walkFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  // Strip block comments and line comments safely (approximate for static scans)
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');
}

async function collectEvents(gen: AsyncIterable<any>): Promise<any[]> {
  const events: any[] = [];
  for await (const ev of gen) {
    events.push(ev);
  }
  return events;
}

function pcmToWavBuffer(pcmBytes: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBytes]);
}

function parseSampleRateFromMime(mimeType: string): number {
  const m = mimeType.match(/rate=(\d+)/i);
  return m ? Number.parseInt(m[1], 10) : 24000;
}

async function main() {
  console.log('=== FOCENTIA GLORY AI UPGRADE — QA & SECURITY VERIFICATION ===');
  console.log(`GLORY_GEMINI_API_KEY present: ${Boolean(GLORY_GEMINI_API_KEY)} (len=${GLORY_GEMINI_API_KEY.length})`);
  console.log(`GEMINI_API_KEY present: ${Boolean(SPEECH_GEMINI_API_KEY)} (len=${SPEECH_GEMINI_API_KEY.length})\n`);

  const guestUnlimitedMock = {
    subjectKey: 'qa_unlimited',
    subjectType: 'user' as const,
    limit: 0,
    isGuest: false,
  };

  // =========================================================================
  // 1. ROUTING & FALLBACK (A7-01)
  // =========================================================================
  try {
    gloryRouter.resetGloryRouterState();
    const calls: Array<{ model: string; attempt: number }> = [];
    gloryRouter.setGloryRouterTestOverrides({
      bypassApiKeyCheck: true,
      bypassQuota: true,
      availableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
      retryDelayMs: 10,
      attemptTimeoutMs: 500,
      streamCall: async function* ({ model, attempt }: any) {
        calls.push({ model, attempt });
        if (model === 'gemini-3.8-flash' && attempt === 0) {
          const e: any = new Error('RESOURCE_EXHAUSTED 429');
          e.status = 429;
          throw e;
        }
        if (model === 'gemini-3.8-flash' && attempt === 1) {
          yield { text: 'PARTIAL_PRIMARY_TEXT_' };
          const e: any = new Error('RESOURCE_EXHAUSTED 429 mid-stream');
          e.status = 429;
          throw e;
        }
        yield {
          text: 'CLEAN_FALLBACK_ANSWER',
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
        };
      },
    });

    const events = await collectEvents(
      gloryRouter.generate({
        req: {
          message: 'Explain Newton second law step by step',
          lang: 'en',
          mode: 'default',
          deviceDate: '2026-12-26',
          timeZone: 'Asia/Dhaka',
        },
        subject: guestUnlimitedMock,
      })
    );

    const restartIdx = events.findIndex((e) => e.type === 'restart');
    let assembled = '';
    for (const e of events) {
      if (e.type === 'restart') assembled = '';
      if (e.type === 'text') assembled += e.delta;
    }
    const primaryAttempts = calls.filter((c) => c.model === 'gemini-3.8-flash').map((c) => c.attempt);
    const ok =
      primaryAttempts.length === 2 &&
      primaryAttempts[0] === 0 &&
      primaryAttempts[1] === 1 &&
      restartIdx !== -1 &&
      assembled === 'CLEAN_FALLBACK_ANSWER' &&
      !assembled.includes('PARTIAL_PRIMARY_TEXT_');

    record(
      'A7-01a',
      '429 retry once + restart on partial text + clean fallback',
      ok ? 'PASSED' : 'FAILED',
      `calls=${JSON.stringify(calls)}, restartIdx=${restartIdx}, restartEvent=${JSON.stringify(events[restartIdx])}, assembledAfterRestart=${JSON.stringify(assembled)}`
    );
  } catch (err: any) {
    record('A7-01a', '429 retry once + restart on partial text + clean fallback', 'FAILED', String(err?.message || err));
  }

  // 1b: Timeout + 60s circuit breaker
  try {
    gloryRouter.resetGloryRouterState();
    let fakeNow = 1_700_000_000_000;
    const call1Models: string[] = [];
    const call2Models: string[] = [];
    let currentCall = call1Models;

    gloryRouter.setGloryRouterTestOverrides({
      bypassApiKeyCheck: true,
      bypassQuota: true,
      availableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
      retryDelayMs: 5,
      attemptTimeoutMs: 80,
      nowMs: () => fakeNow,
      streamCall: async function* ({ model }: any) {
        currentCall.push(model);
        if (model === 'gemini-3.8-flash') {
          await new Promise((r) => setTimeout(r, 250));
          yield { text: 'SHOULD_TIME_OUT' };
          return;
        }
        yield {
          text: 'CIRCUIT_FALLBACK_OK',
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
        };
      },
    });

    const ev1 = await collectEvents(
      gloryRouter.generate({
        req: { message: 'Explain photosynthesis step by step', lang: 'en', mode: 'default' },
        subject: guestUnlimitedMock,
      })
    );
    fakeNow += 10_000; // still inside 60s circuit breaker
    currentCall = call2Models;
    const ev2 = await collectEvents(
      gloryRouter.generate({
        req: { message: 'Explain mitosis step by step', lang: 'en', mode: 'default' },
        subject: guestUnlimitedMock,
      })
    );

    const text1 = ev1.filter((e) => e.type === 'text').map((e) => e.delta).join('');
    const text2 = ev2.filter((e) => e.type === 'text').map((e) => e.delta).join('');
    const ok =
      call1Models.includes('gemini-3.8-flash') &&
      call1Models.includes('gemini-3.5-flash-lite') &&
      !call2Models.includes('gemini-3.8-flash') &&
      call2Models.includes('gemini-3.5-flash-lite') &&
      text1 === 'CIRCUIT_FALLBACK_OK' &&
      text2 === 'CIRCUIT_FALLBACK_OK';

    record(
      'A7-01b',
      'Timeout triggers 60s circuit breaker & skips primary on next call',
      ok ? 'PASSED' : 'FAILED',
      `call1Models=${JSON.stringify(call1Models)}, call2Models=${JSON.stringify(call2Models)}, text1=${JSON.stringify(text1)}, text2=${JSON.stringify(text2)}`
    );
  } catch (err: any) {
    record('A7-01b', 'Timeout triggers 60s circuit breaker & skips primary on next call', 'FAILED', String(err?.message || err));
  }

  // 1c: All models fail -> friendly "back again later" message, code RATE_LIMIT, zero raw error
  try {
    gloryRouter.resetGloryRouterState();
    gloryRouter.setGloryRouterTestOverrides({
      bypassApiKeyCheck: true,
      bypassQuota: true,
      availableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
      retryDelayMs: 5,
      attemptTimeoutMs: 200,
      streamCall: async function* () {
        const e: any = new Error('INTERNAL_STACK_LEAK_XYZ_500 secret_token=abc');
        e.status = 500;
        throw e;
      },
    });

    const events = await collectEvents(
      gloryRouter.generate({
        req: { message: 'Explain thermodynamics', lang: 'en', mode: 'default' },
        subject: guestUnlimitedMock,
      })
    );
    const errEv = events.find((e) => e.type === 'error');
    const msg = String(errEv?.message || '');
    const ok =
      errEv?.code === 'RATE_LIMIT' &&
      /back again later/i.test(msg) &&
      !msg.includes('INTERNAL_STACK_LEAK') &&
      !msg.includes('secret_token') &&
      !msg.includes('Error:');

    record(
      'A7-01c',
      'All models fail -> friendly RATE_LIMIT message with zero raw error/stack trace',
      ok ? 'PASSED' : 'FAILED',
      `errorEvent=${JSON.stringify(errEv)}`
    );
  } catch (err: any) {
    record('A7-01c', 'All models fail -> friendly RATE_LIMIT message', 'FAILED', String(err?.message || err));
  }

  // 1d: Static scan for banned providers (NVIDIA/Groq/Deepgram/OpenAI), 'deep', thinkingBudget, MINIMAL
  try {
    const scanFiles = [
      'backend/src/services/gloryRouter.ts',
      'backend/src/services/gloryChatService.ts',
      'backend/src/services/glorySpeechService.ts',
      'backend/src/services/gloryAttachmentService.ts',
      'backend/src/routes/gloryRoutes.ts',
      'backend/src/routes/gloryTranscribeRoutes.ts',
      'frontend/src/lib/server/gloryRouter.ts',
      'frontend/src/lib/server/gloryChatService.ts',
      'frontend/src/lib/server/glorySpeechService.ts',
      'frontend/src/lib/server/gloryAttachmentService.ts',
      'frontend/src/lib/ai/gloryPdfGenerator.ts',
      'frontend/src/components/ai-agent/PromptBar.tsx',
      'frontend/src/hooks/useGloryVoice.ts',
      'frontend/src/components/ui/GloryMarkdown.tsx',
      'frontend/src/lib/ai/gloryToolExecutor.ts',
      ...walkFiles(path.join(REPO_ROOT, 'frontend/src/app/api/glory'), ['.ts', '.tsx']).map((f) =>
        path.relative(REPO_ROOT, f).replace(/\\/g, '/')
      ),
    ];

    const providerHits: string[] = [];
    const deepHits: string[] = [];
    const thinkingHits: string[] = [];

    for (const rel of scanFiles) {
      const full = path.join(REPO_ROOT, rel);
      if (!fs.existsSync(full)) continue;
      const raw = fs.readFileSync(full, 'utf8');
      const lines = raw.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const noComment = stripComments(line);
        if (/\b(nvidia|nvapi|groq|deepgram|openai)\b/i.test(noComment)) {
          providerHits.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 120)}`);
        }
        if (/['"]deep['"]|GLORY_DEEP_MODEL|isDeep|deepMode/i.test(noComment)) {
          deepHits.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 120)}`);
        }
        if (/thinkingBudget|ThinkingLevel\.MINIMAL|['"]MINIMAL['"]|['"]minimal['"]/.test(noComment)) {
          thinkingHits.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 120)}`);
        }
      });
    }

    const ok = providerHits.length === 0 && deepHits.length === 0 && thinkingHits.length === 0;
    record(
      'A7-01d',
      'Static scan: zero banned providers, zero deep mode, zero thinkingBudget/MINIMAL',
      ok ? 'PASSED' : 'FAILED',
      `filesScanned=${scanFiles.length}, providerHits=${JSON.stringify(providerHits)}, deepHits=${JSON.stringify(deepHits)}, thinkingHits=${JSON.stringify(thinkingHits)}`
    );
  } catch (err: any) {
    record('A7-01d', 'Static scan for banned providers/deep/thinkingBudget/MINIMAL', 'FAILED', String(err?.message || err));
  }

  // =========================================================================
  // 2. TWO MODES & METADATA LOGS (A7-02)
  // =========================================================================
  try {
    gloryRouter.resetGloryRouterState();
    const capturedInfos: string[] = [];
    const origInfo = console.info;
    console.info = (...args: any[]) => {
      capturedInfos.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      origInfo(...args);
    };

    const capturedConfigs: Array<{ model: string; thinkingLevel: any }> = [];
    gloryRouter.setGloryRouterTestOverrides({
      bypassApiKeyCheck: true,
      bypassQuota: true,
      availableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
      streamCall: async function* ({ model, config }: any) {
        capturedConfigs.push({ model, thinkingLevel: (config as any)?.thinkingConfig?.thinkingLevel });
        yield {
          text: 'Test answer.',
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 40, thoughtsTokenCount: 25, totalTokenCount: 185 },
        };
      },
    });

    const secretMsg = 'SECRET_SENTINEL_MSG_999123 password=my_top_secret_pwd explain calculus derivative';
    await collectEvents(
      gloryRouter.generate({
        req: { message: secretMsg, lang: 'en', mode: 'default' },
        subject: guestUnlimitedMock,
      })
    );
    await collectEvents(
      gloryRouter.generate({
        req: { message: secretMsg, lang: 'en', mode: 'max' },
        subject: guestUnlimitedMock,
      })
    );

    console.info = origInfo;
    const metricLogs = capturedInfos.filter((l) => l.includes('[gloryRouterMetrics]'));
    const leaked = capturedInfos.some(
      (l) =>
        l.includes('SECRET_SENTINEL_MSG_999123') ||
        l.includes('my_top_secret_pwd') ||
        (GLORY_GEMINI_API_KEY && l.includes(GLORY_GEMINI_API_KEY))
    );

    const parsedMetrics = metricLogs.map((l) => JSON.parse(l.replace(/^\[gloryRouterMetrics\]\s*/, '')));
    const defM = parsedMetrics.find((m) => m.mode === 'default');
    const maxM = parsedMetrics.find((m) => m.mode === 'max');
    const ok =
      Boolean(defM && maxM) &&
      defM.modelId !== maxM.modelId &&
      defM.thinkingLevel !== maxM.thinkingLevel &&
      !leaked;

    record(
      'A7-02a',
      'Default vs Max distinct modelId & thinkingLevel + metadata-only logs',
      ok ? 'PASSED' : 'FAILED',
      `defaultMetric=${JSON.stringify(defM)}, maxMetric=${JSON.stringify(maxM)}, configs=${JSON.stringify(capturedConfigs)}, secretLeaked=${leaked}`
    );
  } catch (err: any) {
    record('A7-02a', 'Default vs Max distinct modelId & thinkingLevel + metadata-only logs', 'FAILED', String(err?.message || err));
  }

  // 2b: Guest 10,000 token limit includes thoughtsTokens + offerDefault: true
  try {
    gloryRouter.resetGloryRouterState();
    const guestSubject = {
      subjectKey: `qa_guest_10k_${Date.now()}`,
      subjectType: 'guest' as const,
      limit: 10000,
      isGuest: true,
    };

    gloryRouter.setGloryRouterTestOverrides({
      bypassApiKeyCheck: true,
      bypassQuota: false, // uses in-memory fallback since DB env vars were deleted
      availableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
      streamCall: async function* () {
        yield {
          text: 'Answer consuming thoughts tokens.',
          // Deliberately set totalTokenCount LOWER than input+output+thoughts to verify thoughtsTokens are ALWAYS included
          usageMetadata: {
            promptTokenCount: 2000,
            candidatesTokenCount: 1500,
            thoughtsTokenCount: 5500,
            totalTokenCount: 3500,
          },
        };
      },
    });

    const firstEvents = await collectEvents(
      gloryRouter.generate({
        req: { message: 'Explain quantum mechanics deeply', lang: 'en', mode: 'default' },
        subject: guestSubject,
      })
    );
    const usageEv = firstEvents.find((e) => e.type === 'usage');
    // 2000 + 1500 + 5500 = 9000 used => 1000 left => 10%
    const secondEvents = await collectEvents(
      gloryRouter.generate({
        req: { message: 'Explain general relativity', lang: 'en', mode: 'max' },
        subject: guestSubject,
      })
    );
    const errEv = secondEvents.find((e) => e.type === 'error');

    const ok =
      usageEv?.thoughtsTokens === 5500 &&
      usageEv?.limitLeftPercent === 10 &&
      errEv?.code === 'QUOTA_EXCEEDED' &&
      errEv?.offerDefault === true;

    record(
      'A7-02b',
      'Guest 10k limit counts thoughtsTokens & offers offerDefault: true for Max',
      ok ? 'PASSED' : 'FAILED',
      `usageEv=${JSON.stringify(usageEv)}, maxRejectedEv=${JSON.stringify(errEv)}`
    );
  } catch (err: any) {
    record('A7-02b', 'Guest 10k limit counts thoughtsTokens & offers offerDefault: true for Max', 'FAILED', String(err?.message || err));
  }

  // =========================================================================
  // 3. CURRENT FACTS LIVE TEST (A7-06)
  // =========================================================================
  gloryRouter.setGloryRouterTestOverrides(null);
  gloryRouter.resetGloryRouterState();

  const currentFactPrompts = [
    'বাংলাদেশের বর্তমান প্রধানমন্ত্রী কে?',
    'আজকে বাংলাদেশে ১ ডলারের দাম কত?',
    'সর্বশেষ বাংলাদেশ ক্রিকেট ম্যাচের ফলাফল কী?',
  ];

  if (!GLORY_GEMINI_API_KEY) {
    record('A7-06', 'Current Facts LIVE test', 'NOT TESTED', 'GLORY_GEMINI_API_KEY missing in frontend/.env.local');
  } else {
    for (let i = 0; i < currentFactPrompts.length; i++) {
      const prompt = currentFactPrompts[i];
      const captured: string[] = [];
      const origInfo = console.info;
      console.info = (...args: any[]) => {
        captured.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
        origInfo(...args);
      };
      try {
        const events = await collectEvents(
          gloryRouter.generate({
            req: {
              message: prompt,
              lang: 'bn',
              mode: 'default',
              deviceDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()),
              timeZone: 'Asia/Dhaka',
            },
            subject: { ...guestUnlimitedMock },
          })
        );
        console.info = origInfo;
        const text = events.filter((e) => e.type === 'text').map((e) => e.delta).join('');
        const meta = events.find((e) => e.type === 'meta');
        const sourcesEv = events.find((e) => e.type === 'sources');
        const errEv = events.find((e) => e.type === 'error');
        const metricLine = captured.find((l) => l.includes('[gloryRouterMetrics]')) || '';
        const groundingCaseMatch = metricLine.match(/groundingCase:\s*'([^']+)'|"groundingCase":"([^"]+)"/);
        const groundingCase = groundingCaseMatch ? groundingCaseMatch[1] || groundingCaseMatch[2] : 'unknown';

        const detail = [
          `prompt: ${prompt}`,
          `meta: ${JSON.stringify(meta)}`,
          `groundingCase: ${groundingCase}`,
          `metrics: ${metricLine}`,
          `sources: ${JSON.stringify(sourcesEv?.sources || [])}`,
          `error: ${JSON.stringify(errEv || null)}`,
          `returnedText:\n${text}`,
        ].join('\n');

        record(
          `A7-06-${i + 1}`,
          `Current Facts LIVE: ${prompt}`,
          !errEv && text.length > 0 ? 'PASSED' : 'FAILED',
          detail
        );
      } catch (err: any) {
        console.info = origInfo;
        record(`A7-06-${i + 1}`, `Current Facts LIVE: ${prompt}`, 'FAILED', String(err?.message || err));
      }
    }
  }

  // =========================================================================
  // 4. BANGLA VOICE CONJUNCTS LIVE TEST (A7-05)
  // =========================================================================
  const speechTargets = [
    { key: 'sentence', text: 'সৃজনশীল প্রশ্ন লেখার নিয়মগুলো কী?' },
    { key: 'w1', text: 'সৃজনশীল' },
    { key: 'w2', text: 'বিজ্ঞান' },
    { key: 'w3', text: 'শিক্ষার্থী' },
    { key: 'w4', text: 'যুক্তবর্ণ' },
    { key: 'w5', text: 'প্রযুক্তি' },
    { key: 'w6', text: 'স্বাস্থ্য' },
    { key: 'w7', text: 'দৃষ্টিভঙ্গি' },
    { key: 'w8', text: 'উচ্চাকাঙ্ক্ষা' },
  ];

  let lectureAudioWav: Buffer | null = null;

  if (!SPEECH_GEMINI_API_KEY) {
    record('A7-05', 'Bangla Voice Conjuncts LIVE test', 'NOT TESTED', 'GEMINI_API_KEY missing in frontend/.env.local');
  } else {
    const speechAi = new GoogleGenAI({ apiKey: SPEECH_GEMINI_API_KEY });
    // Probe TTS model availability on speech key
    let chosenTtsModel = '';
    const ttsCandidates = ['gemini-2.5-flash-preview-tts', 'gemini-3.8-flash-tts'];
    try {
      const listRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
        headers: { 'x-goog-api-key': SPEECH_GEMINI_API_KEY },
        signal: AbortSignal.timeout(8000),
      });
      if (listRes.ok) {
        const listJson: any = await listRes.json();
        const availableTts = (listJson.models || [])
          .map((m: any) => String(m.name || '').replace(/^models\//, ''))
          .filter((n: string) => /tts/i.test(n));
        console.log('Available TTS models on GEMINI_API_KEY:', JSON.stringify(availableTts));
        for (const cand of ttsCandidates) {
          if (availableTts.includes(cand)) {
            chosenTtsModel = cand;
            break;
          }
        }
        if (!chosenTtsModel && availableTts.length > 0) {
          chosenTtsModel = availableTts[0];
        }
      }
    } catch (e: any) {
      console.log('TTS model listing failed:', e?.message || e);
    }

    if (!chosenTtsModel) {
      chosenTtsModel = 'gemini-2.5-flash-preview-tts';
    }

    async function synthesizeBanglaWav(text: string): Promise<{ wav?: Buffer; mime?: string; error?: string }> {
      const tryModels = Array.from(new Set([chosenTtsModel, 'gemini-2.5-flash-preview-tts', 'gemini-3.8-flash-tts']));
      let lastErr = '';
      for (const m of tryModels) {
        try {
          const resp = await speechAi.models.generateContent({
            model: m,
            contents: [
              {
                role: 'user',
                parts: [{ text: `Read aloud clearly and naturally in Bangladeshi Bengali without adding any extra words: ${text}` }],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
            },
          });
          const parts = resp?.candidates?.[0]?.content?.parts || [];
          const audioPart = parts.find((p: any) => p?.inlineData?.data);
          if (!audioPart?.inlineData?.data) {
            lastErr = `Model ${m}: no inlineData audio returned`;
            continue;
          }
          const rawBuf = Buffer.from(audioPart.inlineData.data, 'base64');
          const mime = String(audioPart.inlineData.mimeType || 'audio/L16;rate=24000');
          const wav =
            /wav/i.test(mime) && rawBuf.subarray(0, 4).toString('ascii') === 'RIFF'
              ? rawBuf
              : pcmToWavBuffer(rawBuf, parseSampleRateFromMime(mime));
          chosenTtsModel = m;
          return { wav, mime };
        } catch (err: any) {
          lastErr = `Model ${m}: status=${err?.status || err?.statusCode || 'n/a'} msg=${String(err?.message || err).slice(0, 200)}`;
        }
      }
      return { error: lastErr };
    }

    const lines: string[] = [];
    let allPassed = true;
    let anyTested = false;

    for (const item of speechTargets) {
      const synth = await synthesizeBanglaWav(item.text);
      if (!synth.wav) {
        lines.push(`${item.key} | expected="${item.text}" | TTS_FAILED: ${synth.error}`);
        allPassed = false;
        continue;
      }
      anyTested = true;
      try {
        const res = await glorySpeechService.transcribeGloryAudio({
          audioBytes: new Uint8Array(synth.wav),
          mimeType: 'audio/wav',
          fileName: `${item.key}.wav`,
        });
        const expectedNfc = item.text.normalize('NFC').trim();
        const actualNfc = String(res.text || '').normalize('NFC').trim();
        const cleanExp = expectedNfc.replace(/[।?!,.\s]+$/g, '');
        const cleanAct = actualNfc.replace(/[।?!,.\s]+$/g, '');
        const exactMatch = expectedNfc === actualNfc;
        const wordMatch = cleanExp === cleanAct;
        if (!wordMatch) allPassed = false;
        lines.push(
          `${item.key} | tts=${chosenTtsModel} (${synth.wav.length}B) | expected="${expectedNfc}" | actual="${actualNfc}" | exactNFC=${exactMatch} | wordMatch=${wordMatch} | lang=${res.detectedLanguage} | fallback=${Boolean(res.fallbackUsed)}`
        );
      } catch (err: any) {
        allPassed = false;
        lines.push(
          `${item.key} | expected="${item.text}" | TRANSCRIBE_FAILED: code=${err?.code || 'ERR'} status=${err?.status || 'n/a'} msg=${err?.message || err}`
        );
      }
    }

    record(
      'A7-05',
      'Bangla Voice Conjuncts LIVE test (TTS -> transcribeGloryAudio)',
      !anyTested ? 'NOT TESTED' : allPassed ? 'PASSED' : 'FAILED',
      lines.join('\n')
    );

    // Also synthesize a short real Bangla lecture clip for A7-07 Files API audio test
    const lectureSynth = await synthesizeBanglaWav(
      'আজকের ক্লাসে আমরা নিউটনের গতিসূত্র নিয়ে আলোচনা করব। প্রথম সূত্র হলো জড়তার সূত্র। দ্বিতীয় সূত্র অনুযায়ী বল সমান ভর গুণ ত্বরণ, অর্থাৎ এফ ইকুয়াল এম এ। আর তৃতীয় সূত্র অনুযায়ী প্রতিটি ক্রিয়ারই একটি সমান ও বিপরীত প্রতিক্রিয়া আছে।'
    );
    if (lectureSynth.wav) {
      lectureAudioWav = lectureSynth.wav;
    }
  }

  // =========================================================================
  // 5. YOUTUBE & LECTURE AUDIO LIVE TEST (A7-07)
  // =========================================================================
  try {
    const { validateYouTubeSingleVideo } = await jiti.import(
      path.join(REPO_ROOT, 'frontend/src/lib/ai/youtubeValidator.ts')
    );

    const c1 = validateYouTubeSingleVideo('https://www.youtube.com/watch?v=LXb3EKWsInQ', 'en');
    const c2 = validateYouTubeSingleVideo('https://youtu.be/LXb3EKWsInQ', 'en');
    const c3 = validateYouTubeSingleVideo('https://www.youtube.com/playlist?list=PL1234567890abcdef', 'en');
    const c4 = validateYouTubeSingleVideo('https://www.youtube.com/watch?v=LXb3EKWsInQ&list=PL1234567890abcdef', 'en');
    const c5 = validateYouTubeSingleVideo('https://vimeo.com/123456789', 'en');

    const ok =
      c1.valid === true &&
      c1.canonicalUrl === 'https://www.youtube.com/watch?v=LXb3EKWsInQ' &&
      c2.valid === true &&
      c2.canonicalUrl === 'https://www.youtube.com/watch?v=LXb3EKWsInQ' &&
      c3.valid === false &&
      c4.valid === true &&
      c4.strippedPlaylist === true &&
      Boolean(c4.warning) &&
      c4.canonicalUrl === 'https://www.youtube.com/watch?v=LXb3EKWsInQ' &&
      c5.valid === false;

    record(
      'A7-07a',
      'validateYouTubeSingleVideo unit cases',
      ok ? 'PASSED' : 'FAILED',
      JSON.stringify({ watch: c1, youtuBe: c2, playlistOnly: c3, watchWithList: c4, nonYoutube: c5 }, null, 2)
    );
  } catch (err: any) {
    record('A7-07a', 'validateYouTubeSingleVideo unit cases', 'FAILED', String(err?.message || err));
  }

  // 5b: Real public short YouTube video via generate()
  if (!GLORY_GEMINI_API_KEY) {
    record('A7-07b', 'YouTube LIVE valid public video', 'NOT TESTED', 'GLORY_GEMINI_API_KEY missing');
    record('A7-07c', 'YouTube LIVE fake/bad video ID', 'NOT TESTED', 'GLORY_GEMINI_API_KEY missing');
  } else {
    try {
      gloryRouter.resetGloryRouterState();
      const events = await collectEvents(
        gloryRouter.generate({
          req: {
            message: 'Summarize what is shown in this video briefly in English: https://www.youtube.com/watch?v=LXb3EKWsInQ',
            lang: 'en',
            mode: 'default',
            youtubeUrl: 'https://www.youtube.com/watch?v=LXb3EKWsInQ',
            taskHint: 'youtube',
          },
          subject: guestUnlimitedMock,
        })
      );
      const text = events.filter((e) => e.type === 'text').map((e) => e.delta).join('');
      const errEv = events.find((e) => e.type === 'error');
      const ok = !errEv && text.length > 0;
      record(
        'A7-07b',
        'YouTube LIVE valid public video (LXb3EKWsInQ)',
        ok ? 'PASSED' : 'FAILED',
        `error=${JSON.stringify(errEv || null)}\nreturnedText:\n${text.slice(0, 1200)}`
      );
    } catch (err: any) {
      record('A7-07b', 'YouTube LIVE valid public video', 'FAILED', String(err?.message || err));
    }

    try {
      gloryRouter.resetGloryRouterState();
      const events = await collectEvents(
        gloryRouter.generate({
          req: {
            message: 'Summarize this video: https://www.youtube.com/watch?v=ZZZZZZZZZZZ',
            lang: 'en',
            mode: 'default',
            youtubeUrl: 'https://www.youtube.com/watch?v=ZZZZZZZZZZZ',
            taskHint: 'youtube',
          },
          subject: guestUnlimitedMock,
        })
      );
      const text = events.filter((e) => e.type === 'text').map((e) => e.delta).join('');
      const errEv = events.find((e) => e.type === 'error');
      const honestFailure = Boolean(errEv) || /could not read|cannot access|unable to/i.test(text);
      record(
        'A7-07c',
        'YouTube LIVE fake/bad video ID (ZZZZZZZZZZZ) -> honest failure',
        honestFailure ? 'PASSED' : 'FAILED',
        `error=${JSON.stringify(errEv || null)}\nreturnedText:\n${text.slice(0, 600)}`
      );
    } catch (err: any) {
      record('A7-07c', 'YouTube LIVE fake/bad video ID', 'FAILED', String(err?.message || err));
    }
  }

  // 5d: Real spoken Bangla lecture audio uploaded via Files API + summarized via generate()
  if (!GLORY_GEMINI_API_KEY || !lectureAudioWav) {
    record(
      'A7-07d',
      'Lecture audio LIVE Files API upload + generate() summary',
      'NOT TESTED',
      `GLORY_GEMINI_API_KEY=${Boolean(GLORY_GEMINI_API_KEY)}, lectureAudioWav=${Boolean(lectureAudioWav)}`
    );
  } else {
    let uploadedName = '';
    try {
      const uploaded = await gloryAttachmentService.uploadGloryFileToGemini({
        bytes: new Uint8Array(lectureAudioWav),
        mimeType: 'audio/wav',
        displayName: 'qa-bangla-lecture.wav',
      });
      // Extract Gemini file name (files/xxx) from fileUri for cleanup
      const m = String(uploaded.fileUri || '').match(/files\/[A-Za-z0-9_-]+/);
      if (m) uploadedName = m[0];

      const events = await collectEvents(
        gloryRouter.generate({
          req: {
            message: 'এই লেকচার অডিওটির পয়েন্ট-বাই-পয়েন্ট নোট তৈরি করো।',
            lang: 'bn',
            mode: 'default',
            taskHint: 'audio',
            attachments: [
              {
                kind: 'audio',
                mimeType: uploaded.mimeType,
                name: 'qa-bangla-lecture.wav',
                sizeBytes: lectureAudioWav.length,
                fileUri: uploaded.fileUri,
              },
            ],
          },
          subject: guestUnlimitedMock,
        })
      );
      const text = events.filter((e) => e.type === 'text').map((e) => e.delta).join('');
      const errEv = events.find((e) => e.type === 'error');
      const ok = !errEv && text.length > 0 && /নিউটন|গতিসূত্র|বল|জড়তা|জড়তা|প্রতিক্রিয়া|প্রতিক্রিয়া/.test(text);
      record(
        'A7-07d',
        'Lecture audio LIVE Files API upload + generate() notes',
        ok ? 'PASSED' : 'FAILED',
        `uploadedUri=${uploaded.fileUri}, audioBytes=${lectureAudioWav.length}, error=${JSON.stringify(errEv || null)}\nreturnedText:\n${text.slice(0, 1200)}`
      );
    } catch (err: any) {
      record('A7-07d', 'Lecture audio LIVE Files API upload + generate() notes', 'FAILED', String(err?.message || err));
    } finally {
      if (uploadedName) {
        try {
          const cleanupAi = new GoogleGenAI({ apiKey: GLORY_GEMINI_API_KEY });
          await cleanupAi.files.delete({ name: uploadedName });
          console.log(`Cleaned up uploaded Gemini file: ${uploadedName}`);
        } catch (cleanupErr: any) {
          console.log(`File cleanup skipped for ${uploadedName}: ${cleanupErr?.message || cleanupErr}`);
        }
      }
    }
  }

  // =========================================================================
  // 6. RENDERING, CIRCUIT XSS & DIAGRAM VALIDATION UNIT TESTS (A7-04)
  // =========================================================================
  try {
    const { splitWordsPreserveWhitespace } = await jiti.import(
      path.join(REPO_ROOT, 'frontend/src/components/ai-agent/GloryWordReveal.tsx')
    );
    const sample = 'সৃজনশীল যুক্তবর্ণ উচ্চাকাঙ্ক্ষা\nবিজ্ঞান শিক্ষার্থী';
    const tokens: string[] = splitWordsPreserveWhitespace(sample);
    const words = tokens.filter((t) => t && !/^\s+$/.test(t));
    const rejoined = tokens.join('');
    const ok =
      rejoined === sample.normalize('NFC') &&
      words.length === 5 &&
      words.includes('সৃজনশীল') &&
      words.includes('যুক্তবর্ণ') &&
      words.includes('উচ্চাকাঙ্ক্ষা');

    record(
      'A7-04a',
      'splitWordsPreserveWhitespace preserves Bangla conjuncts',
      ok ? 'PASSED' : 'FAILED',
      `words=${JSON.stringify(words)}, rejoinedExactMatch=${rejoined === sample.normalize('NFC')}`
    );
  } catch (err: any) {
    record('A7-04a', 'splitWordsPreserveWhitespace preserves Bangla conjuncts', 'FAILED', String(err?.message || err));
  }

  try {
    const { sanitizeCircuitSvg } = await jiti.import(
      path.join(REPO_ROOT, 'frontend/src/components/ai-agent/GloryCircuitBlock.tsx')
    );
    const evilSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
      <script>alert('xss')</script>
      <foreignObject width="50" height="50"><div onclick="evil()">hi</div></foreignObject>
      <circle cx="50" cy="50" r="20" onclick="alert(2)" fill="url(https://evil.example/x.svg#g)" />
      <a xlink:href="https://evil.example" href="javascript:alert(3)"><rect width="10" height="10" /></a>
    </svg>`;
    const res = sanitizeCircuitSvg(evilSvg);
    const out = String(res.svg || '');
    const clean =
      res.valid === true &&
      !/<script/i.test(out) &&
      !/<foreignObject/i.test(out) &&
      !/onload\s*=/i.test(out) &&
      !/onclick\s*=/i.test(out) &&
      !/xlink:href/i.test(out) &&
      !/javascript:/i.test(out) &&
      !/https:\/\/evil\.example/i.test(out) &&
      /<circle/i.test(out);

    record(
      'A7-04b',
      'sanitizeCircuitSvg strips script/onload/onclick/foreignObject/xlink:href/external URLs',
      clean ? 'PASSED' : 'FAILED',
      `valid=${res.valid}, sanitizedSvg=${out}`
    );
  } catch (err: any) {
    record('A7-04b', 'sanitizeCircuitSvg XSS sanitization', 'FAILED', String(err?.message || err));
  }

  try {
    const { parseAndValidateDiagramSpec } = await jiti.import(
      path.join(REPO_ROOT, 'frontend/src/components/ai-agent/GloryDiagramCard.tsx')
    );
    const validTree = parseAndValidateDiagramSpec(
      JSON.stringify({
        layout: 'tree',
        title: 'গতিসূত্র',
        nodes: [
          { id: 'n1', label: 'নিউটনের সূত্র' },
          { id: 'n2', label: 'প্রথম সূত্র' },
        ],
        edges: [{ from: 'n1', to: 'n2', label: 'অংশ' }],
      })
    );
    const validConv = parseAndValidateDiagramSpec(
      JSON.stringify({
        layout: 'converging',
        title: 'Core Factors',
        nodes: [
          { id: 'hub', label: 'Focus', accent: true },
          { id: 'a', label: 'Sleep' },
        ],
        edges: [{ from: 'a', to: 'hub' }],
      })
    );
    const validRoad = parseAndValidateDiagramSpec(
      JSON.stringify({
        layout: 'roadmap',
        title: 'Study Plan',
        nodes: [
          { id: 's1', label: 'Read', order: 1 },
          { id: 's2', label: 'Practice', order: 2 },
        ],
        edges: [{ from: 's1', to: 's2' }],
      })
    );
    const badJson = parseAndValidateDiagramSpec('{broken json');
    const brokenEdge = parseAndValidateDiagramSpec(
      JSON.stringify({
        layout: 'tree',
        title: 'Broken',
        nodes: [{ id: 'n1', label: 'Only One' }],
        edges: [{ from: 'n1', to: 'n_missing' }],
      })
    );
    const badLayout = parseAndValidateDiagramSpec(
      JSON.stringify({
        layout: 'pie',
        title: 'Bad Layout',
        nodes: [{ id: 'n1', label: 'One' }],
      })
    );

    const ok =
      Boolean(validTree) &&
      Boolean(validConv) &&
      Boolean(validRoad) &&
      badJson === null &&
      brokenEdge === null &&
      badLayout === null;

    record(
      'A7-04c',
      'parseAndValidateDiagramSpec validates tree/converging/roadmap & rejects broken inputs',
      ok ? 'PASSED' : 'FAILED',
      JSON.stringify({
        treeOk: Boolean(validTree),
        convergingOk: Boolean(validConv),
        roadmapOk: Boolean(validRoad),
        badJsonRejected: badJson === null,
        brokenEdgeRejected: brokenEdge === null,
        badLayoutRejected: badLayout === null,
      })
    );
  } catch (err: any) {
    record('A7-04c', 'parseAndValidateDiagramSpec validation', 'FAILED', String(err?.message || err));
  }

  // =========================================================================
  // 7. SECURITY & DATA ISOLATION AUDIT (A7-09)
  // =========================================================================
  try {
    const feSrcFiles = walkFiles(path.join(REPO_ROOT, 'frontend/src'), ['.ts', '.tsx', '.js', '.jsx', '.css', '.json']);
    const leakHits: string[] = [];
    for (const full of feSrcFiles) {
      const txt = fs.readFileSync(full, 'utf8');
      const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
      const lines = txt.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (
          /NEXT_PUBLIC_GLORY|NEXT_PUBLIC_[A-Z0-9_]*GEMINI|NEXT_PUBLIC_[A-Z0-9_]*API_KEY/.test(line) ||
          /AIzaSy[A-Za-z0-9_-]{20,}|gsk_[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}/.test(line)
        ) {
          leakHits.push(`${rel}:${idx + 1}: ${maskSecrets(line.trim().slice(0, 120))}`);
        }
      });
    }

    const envKeys = fs
      .readFileSync(ENV_LOCAL_PATH, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.trim().startsWith('#'))
      .map((l) => l.split('=')[0].trim());
    const badEnvKeys = envKeys.filter((k) =>
      /^NEXT_PUBLIC_.*(GEMINI|API_KEY|GLORY|GROQ|OPENAI|SECRET|SERVICE_ROLE)/i.test(k)
    );

    const ok = leakHits.length === 0 && badEnvKeys.length === 0;
    record(
      'A7-09a',
      'No leaked API keys or NEXT_PUBLIC_GLORY/GEMINI/API_KEY in frontend/src or .env.local',
      ok ? 'PASSED' : 'FAILED',
      `feFilesScanned=${feSrcFiles.length}, leakHits=${JSON.stringify(leakHits)}, badEnvKeys=${JSON.stringify(badEnvKeys)}`
    );
  } catch (err: any) {
    record('A7-09a', 'Secret & NEXT_PUBLIC_* scan', 'FAILED', String(err?.message || err));
  }

  try {
    const { isForbiddenDiaryToolCall } = await jiti.import(
      path.join(REPO_ROOT, 'frontend/src/lib/ai/gloryToolExecutor.ts')
    );
    const blockedCalls = [
      { id: '1', name: 'diary_read', args: {} },
      { id: '2', name: 'diary_search', args: { query: 'secret' } },
      { id: '3', name: 'diary_write', args: { text: 'hello' } },
      { id: '4', name: 'diary_delete', args: { id: 'abc' } },
      { id: '5', name: 'journal_list', args: {} },
      { id: '6', name: 'notes_search', args: { scope: 'diary', query: 'x' } },
      { id: '7', name: 'notes_search', args: { includeDiary: true, query: 'x' } },
    ];
    const allowedBtn = { id: '8', name: 'show_action_button', args: { target: 'diary', label: 'Open Diary' } };

    const blockedResults = blockedCalls.map((c) => ({ name: c.name, args: c.args, blocked: isForbiddenDiaryToolCall(c) }));
    const btnBlocked = isForbiddenDiaryToolCall(allowedBtn);
    const ok = blockedResults.every((r) => r.blocked === true) && btnBlocked === false;

    record(
      'A7-09b',
      'isForbiddenDiaryToolCall blocks Diary read/search/write/delete & allows show_action_button(diary)',
      ok ? 'PASSED' : 'FAILED',
      `blockedResults=${JSON.stringify(blockedResults)}, showActionButtonDiaryBlocked=${btnBlocked}`
    );
  } catch (err: any) {
    record('A7-09b', 'isForbiddenDiaryToolCall audit', 'FAILED', String(err?.message || err));
  }

  try {
    const cssFiles = [
      'frontend/src/components/ai-agent/PromptBar.css',
      'frontend/src/components/ai-agent/GloryDotWave.module.css',
      'frontend/src/components/ai-agent/GloryPdfProgressCard.module.css',
      'frontend/src/components/ai-agent/glory-rendering.module.css',
    ];
    const bannedColorRe = /#905bff|#8b5cf6|#7c3aed|#a855f7|#9333ea|\bviolet\b|\bpurple\b|0\.58,\s*0\.32,\s*0\.9|\bteal\b|#14b8a6|#0d9488|#008080/i;
    const hits: string[] = [];
    for (const rel of cssFiles) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, '');
      noComments.split(/\r?\n/).forEach((line, idx) => {
        if (bannedColorRe.test(line)) {
          hits.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    record(
      'A7-09c',
      'Zero purple or teal colors in Glory CSS files',
      hits.length === 0 ? 'PASSED' : 'FAILED',
      `filesChecked=${cssFiles.length}, hits=${JSON.stringify(hits)}`
    );
  } catch (err: any) {
    record('A7-09c', 'Zero purple or teal colors in Glory CSS files', 'FAILED', String(err?.message || err));
  }

  try {
    const diff = execSync('git diff -- "*AndroidManifest.xml"', { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
    const ok = diff.length === 0;
    record(
      'A7-09d',
      'AndroidManifest.xml untouched',
      ok ? 'PASSED' : 'FAILED',
      ok ? 'git diff returned empty (untouched).' : diff.slice(0, 500)
    );
  } catch (err: any) {
    record('A7-09d', 'AndroidManifest.xml untouched', 'FAILED', String(err?.message || err));
  }

  // Summary
  const passed = results.filter((r) => r.status === 'PASSED').length;
  const failed = results.filter((r) => r.status === 'FAILED').length;
  const notTested = results.filter((r) => r.status === 'NOT TESTED').length;
  console.log('=== SUMMARY ===');
  console.log(`PASSED=${passed} FAILED=${failed} NOT_TESTED=${notTested} TOTAL=${results.length}`);
}

main().catch((err) => {
  console.error('FATAL:', maskSecrets(String(err?.stack || err)));
  process.exit(1);
});
