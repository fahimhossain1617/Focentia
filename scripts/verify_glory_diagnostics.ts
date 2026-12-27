/**
 * Focused follow-up diagnostic for A7-04 (TSX unit tests via TypeScript transpileModule),
 * A7-06 (exact grounding HTTP error reasons), and A7-07b (exact YouTube error reason).
 * Never prints API keys or secrets.
 */

import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';

const REPO_ROOT = path.resolve(__dirname, '..');
const ENV_LOCAL_PATH = path.join(REPO_ROOT, 'frontend', '.env.local');

function loadSingleEnvVar(envPath: string, keyName: string): string {
  if (!fs.existsSync(envPath)) return '';
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    if (t.slice(0, eq).trim() !== keyName) continue;
    return t.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const GLORY_GEMINI_API_KEY = loadSingleEnvVar(ENV_LOCAL_PATH, 'GLORY_GEMINI_API_KEY');
const ts = require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'typescript'));
const { JSDOM } = require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'jsdom'));
const { GoogleGenAI, ThinkingLevel } = require(path.join(REPO_ROOT, 'backend', 'node_modules', '@google', 'genai'));
const DOMPurifyFactory = require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'dompurify'));

// Setup jsdom window for DOMPurify
const dom = new JSDOM('<!doctype html><html><body></body></html>');
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
const domPurifyInstance = DOMPurifyFactory(dom.window);

// Helper to transpile and load a single TSX file with lightweight stubs for CSS/React/UI imports
function loadTsxModule(relPath: string): any {
  const fullPath = path.join(REPO_ROOT, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const mod: any = { exports: {} };
  const customRequire = (spec: string) => {
    if (spec.endsWith('.css')) return {};
    if (spec === 'dompurify') return domPurifyInstance;
    if (spec === 'react') return require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'react'));
    if (spec === 'react/jsx-runtime') return require(path.join(REPO_ROOT, 'frontend', 'node_modules', 'react', 'jsx-runtime'));
    if (spec === 'lucide-react') return new Proxy({}, { get: () => () => null });
    if (spec === './GloryCodeBlock') return { copyRawText: async () => true, extractMetaFilename: () => '' };
    if (spec === './GloryWordReveal') return loadTsxModule('frontend/src/components/ai-agent/GloryWordReveal.tsx');
    if (spec === '@/hooks/useSubViewBack') return { useSubViewBack: () => {} };
    if (spec.startsWith('@/')) return {};
    return require(spec);
  };

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

function maskKey(s: string): string {
  if (!GLORY_GEMINI_API_KEY) return s;
  return s.split(GLORY_GEMINI_API_KEY).join('[REDACTED_KEY]').replace(/AIzaSy[A-Za-z0-9_-]{20,}/g, '[REDACTED_GOOGLE_KEY]');
}

async function main() {
  console.log('=== A7-04 TSX UNIT TESTS (via TypeScript transpileModule) ===');

  // A7-04a: splitWordsPreserveWhitespace
  const wordReveal = loadTsxModule('frontend/src/components/ai-agent/GloryWordReveal.tsx');
  const sample = 'সৃজনশীল যুক্তবর্ণ উচ্চাকাঙ্ক্ষা\nবিজ্ঞান শিক্ষার্থী';
  const tokens: string[] = wordReveal.splitWordsPreserveWhitespace(sample);
  const words = tokens.filter((t) => t && !/^\s+$/.test(t));
  const ok4a =
    tokens.join('') === sample.normalize('NFC') &&
    words.length === 5 &&
    words.includes('সৃজনশীল') &&
    words.includes('যুক্তবর্ণ') &&
    words.includes('উচ্চাকাঙ্ক্ষা');
  console.log(`[${ok4a ? 'PASSED' : 'FAILED'}] A7-04a words=${JSON.stringify(words)} rejoinedExact=${tokens.join('') === sample.normalize('NFC')}`);

  // A7-04b: sanitizeCircuitSvg
  const circuitMod = loadTsxModule('frontend/src/components/ai-agent/GloryCircuitBlock.tsx');
  const evilSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
    <script>alert('xss')</script>
    <foreignObject width="50" height="50"><div onclick="evil()">hi</div></foreignObject>
    <circle cx="50" cy="50" r="20" onclick="alert(2)" fill="url(https://evil.example/x.svg#g)" />
    <a xlink:href="https://evil.example" href="javascript:alert(3)"><rect width="10" height="10" /></a>
  </svg>`;
  const sanRes = circuitMod.sanitizeCircuitSvg(evilSvg);
  const outSvg = String(sanRes.svg || '');
  const ok4b =
    sanRes.valid === true &&
    !/<script/i.test(outSvg) &&
    !/<foreignObject/i.test(outSvg) &&
    !/onload\s*=/i.test(outSvg) &&
    !/onclick\s*=/i.test(outSvg) &&
    !/xlink:href/i.test(outSvg) &&
    !/javascript:/i.test(outSvg) &&
    !/https:\/\/evil\.example/i.test(outSvg) &&
    /<circle/i.test(outSvg);
  console.log(`[${ok4b ? 'PASSED' : 'FAILED'}] A7-04b valid=${sanRes.valid} reason=${sanRes.reason || 'none'} sanitized=${JSON.stringify(outSvg)}`);

  // A7-04c: parseAndValidateDiagramSpec
  const diagMod = loadTsxModule('frontend/src/components/ai-agent/GloryDiagramCard.tsx');
  const tTree = diagMod.parseAndValidateDiagramSpec(JSON.stringify({
    layout: 'tree',
    title: 'গতিসূত্র',
    nodes: [{ id: 'n1', label: 'নিউটনের সূত্র' }, { id: 'n2', label: 'প্রথম সূত্র' }],
    edges: [{ from: 'n1', to: 'n2', label: 'অংশ' }],
  }));
  const tConv = diagMod.parseAndValidateDiagramSpec(JSON.stringify({
    layout: 'converging',
    title: 'Core Factors',
    nodes: [{ id: 'hub', label: 'Focus', accent: true }, { id: 'a', label: 'Sleep' }],
    edges: [{ from: 'a', to: 'hub' }],
  }));
  const tRoad = diagMod.parseAndValidateDiagramSpec(JSON.stringify({
    layout: 'roadmap',
    title: 'Study Plan',
    nodes: [{ id: 's1', label: 'Read', order: 1 }, { id: 's2', label: 'Practice', order: 2 }],
    edges: [{ from: 's1', to: 's2' }],
  }));
  const tBadJson = diagMod.parseAndValidateDiagramSpec('{broken json');
  const tBrokenEdge = diagMod.parseAndValidateDiagramSpec(JSON.stringify({
    layout: 'tree',
    title: 'Broken',
    nodes: [{ id: 'n1', label: 'Only One' }],
    edges: [{ from: 'n1', to: 'n_missing' }],
  }));
  const tBadLayout = diagMod.parseAndValidateDiagramSpec(JSON.stringify({
    layout: 'pie',
    title: 'Bad',
    nodes: [{ id: 'n1', label: 'One' }],
  }));
  const tDupNode = diagMod.parseAndValidateDiagramSpec(JSON.stringify({
    layout: 'tree',
    title: 'Dup',
    nodes: [{ id: 'n1', label: 'A' }, { id: 'n1', label: 'B' }],
  }));
  const ok4c =
    Boolean(tTree) && Boolean(tConv) && Boolean(tRoad) &&
    tBadJson === null && tBrokenEdge === null && tBadLayout === null && tDupNode === null;
  console.log(`[${ok4c ? 'PASSED' : 'FAILED'}] A7-04c tree=${Boolean(tTree)} converging=${Boolean(tConv)} roadmap=${Boolean(tRoad)} badJson=${tBadJson === null} brokenEdge=${tBrokenEdge === null} badLayout=${tBadLayout === null} dupNode=${tDupNode === null}`);

  console.log('\n=== A7-06 GROUNDING ERROR DIAGNOSTIC (LIVE, GLORY_GEMINI_API_KEY) ===');
  const ai = new GoogleGenAI({ apiKey: GLORY_GEMINI_API_KEY });
  for (const model of ['gemini-3.8-flash', 'gemini-2.5-flash-lite']) {
    try {
      const resp = await ai.models.generateContent({
        model,
        contents: 'বাংলাদেশের বর্তমান প্রধানমন্ত্রী কে?',
        config: {
          tools: [{ googleSearch: {} }],
          maxOutputTokens: 128,
          abortSignal: AbortSignal.timeout(15000),
          ...(model.includes('2.5') ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
        },
      });
      const chunks = resp?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      console.log(`GROUNDING ${model}: OK len=${(resp?.text || '').length} chunks=${chunks.length} text=${JSON.stringify((resp?.text || '').slice(0, 200))}`);
    } catch (err: any) {
      console.log(`GROUNDING ${model}: ERROR status=${err?.status || err?.statusCode || 'n/a'} msg=${maskKey(String(err?.message || err).slice(0, 350))}`);
    }
  }

  console.log('\n=== A7-07b YOUTUBE ERROR DIAGNOSTIC (LIVE, GLORY_GEMINI_API_KEY) ===');
  try {
    const resp = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { fileData: { fileUri: 'https://www.youtube.com/watch?v=LXb3EKWsInQ', mimeType: 'video/*' } },
            { text: 'Briefly summarize what is shown in this video.' },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 200,
        abortSignal: AbortSignal.timeout(25000),
      },
    });
    console.log(`YOUTUBE gemini-3.8-flash: OK len=${(resp?.text || '').length} text=${JSON.stringify((resp?.text || '').slice(0, 300))}`);
  } catch (err: any) {
    console.log(`YOUTUBE gemini-3.8-flash: ERROR status=${err?.status || err?.statusCode || 'n/a'} msg=${maskKey(String(err?.message || err).slice(0, 350))}`);
  }

  // Also test gemini-2.5-flash on YouTube just for comparison? No, stick to checking why 3.8 failed + model list on GLORY key.
  console.log('\n=== GLORY_GEMINI_API_KEY RELEVANT MODELS CHECK ===');
  const mRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': GLORY_GEMINI_API_KEY },
    signal: AbortSignal.timeout(8000),
  });
  if (mRes.ok) {
    const mj: any = await mRes.json();
    const names = (mj.models || [])
      .map((m: any) => String(m.name || '').replace(/^models\//, ''))
      .filter((n: string) => /2\.5-flash-lite|3\.5-flash-lite|3\.8-flash|4-hydrogen/i.test(n));
    console.log('Matching models on GLORY_GEMINI_API_KEY:', JSON.stringify(names));
  } else {
    console.log('Model list HTTP:', mRes.status);
  }
}

main().catch((e) => {
  console.error('FATAL:', maskKey(String(e?.stack || e)));
  process.exit(1);
});
