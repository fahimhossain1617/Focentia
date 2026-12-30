import assert from 'node:assert/strict';
import path from 'node:path';
import Module from 'node:module';
import {
  formatMessageForCopy,
  prepareStreamingMarkdown,
  sanitizeOverlayAndLeakedJson,
  stripToolSyntaxFromText,
} from '../src/lib/ai/formatCopyText';

// Allow running `npx jiti frontend/scripts/test_overlay_sanitizer.ts` directly even though
// `frontend/src/lib/server/gloryRouter.ts` uses the `@/` Next.js tsconfig path alias.
const originalResolveFilename = (Module as any)._resolveFilename;
const frontendSrcDir = path.resolve(__dirname, '../src');
(Module as any)._resolveFilename = function (
  request: string,
  parent: unknown,
  isMain: boolean,
  options: unknown
) {
  if (typeof request === 'string' && request.startsWith('@/')) {
    const mapped = path.join(frontendSrcDir, request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const gloryRouter = require('../src/lib/server/gloryRouter') as typeof import('../src/lib/server/gloryRouter');
const {
  NotchStreamTextSanitizer,
  generate,
  resetGloryRouterState,
  setGloryRouterTestOverrides,
} = gloryRouter;

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

const BIOLOGY_Q1_JSON = JSON.stringify({
  layout: 'converging',
  title: 'শারীরবৃত্তীয় সমস্যার আন্তঃসম্পর্ক',
  nodes: [
    { id: 'n1', label: 'উচ্চ রক্তচাপ', group: 'কারণ', order: 1 },
    { id: 'n2', label: 'ডায়াবেটিস', group: 'কারণ', order: 2 },
    { id: 'n3', label: 'কিডনি ও চোখের জটিলতা', group: 'ফলাফল', order: 3, accent: true },
  ],
  edges: [
    { from: 'n1', to: 'n3', label: 'ধমনীর চাপ' },
    { from: 'n2', to: 'n3', label: 'গ্লুকোজ বৃদ্ধি' },
  ],
  memoryTrick: 'রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।',
  followUp: 'তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?',
});

function assertNoDiagramJsonSyntax(output: string) {
  assert.ok(!output.includes('{'), `Unexpected '{' in output: ${output}`);
  assert.ok(!output.includes('"layout"'), `Unexpected '"layout"' in output: ${output}`);
  assert.ok(!output.includes('"nodes"'), `Unexpected '"nodes"' in output: ${output}`);
  assert.ok(!output.includes('"edges"'), `Unexpected '"edges"' in output: ${output}`);
}

function assertIncludesNfc(haystack: string, needle: string, message?: string) {
  const h = haystack.normalize('NFC');
  const n = needle.normalize('NFC');
  assert.ok(h.includes(n), message ?? `Expected:\n${h}\n\nto include:\n${n}`);
}

async function main() {
  console.log('\n=== Focentia Overlay & Anti-Leak Sanitizer Tests ===\n');

  await test('sanitizeOverlayAndLeakedJson strips raw Biology Q1 JSON and preserves memoryTrick & followUp', () => {
    const raw = `সৃজনশীল (ক): শর্করা জাতীয় খাদ্য নিয়ন্ত্রিত রাখা উচিত।\n\n${BIOLOGY_Q1_JSON}`;
    const cleaned = sanitizeOverlayAndLeakedJson(raw, { stripValidDiagramCards: true });

    assertNoDiagramJsonSyntax(cleaned);
    assertIncludesNfc(cleaned, 'সৃজনশীল (ক): শর্করা জাতীয় খাদ্য নিয়ন্ত্রিত রাখা উচিত।');
    assertIncludesNfc(cleaned, 'রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।');
    assertIncludesNfc(cleaned, 'তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?');
  });

  await test('sanitizeOverlayAndLeakedJson strips fenced ```json Biology Q1 payload', () => {
    const raw = `প্রথম প্রশ্নের উত্তর:\n\n\`\`\`json\n${BIOLOGY_Q1_JSON}\n\`\`\``;
    const cleaned = sanitizeOverlayAndLeakedJson(raw, { stripValidDiagramCards: false });

    assertNoDiagramJsonSyntax(cleaned);
    assertIncludesNfc(cleaned, 'রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।');
    assertIncludesNfc(cleaned, 'তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?');
  });

  await test('stripValidDiagramCards: true strips ```diagram in overlay, false preserves ```diagram in main chat', () => {
    const raw = `ব্যাখ্যা:\n\n\`\`\`diagram\n${BIOLOGY_Q1_JSON}\n\`\`\``;

    const overlayCleaned = sanitizeOverlayAndLeakedJson(raw, { stripValidDiagramCards: true });
    assertNoDiagramJsonSyntax(overlayCleaned);
    assertIncludesNfc(overlayCleaned, 'রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।');
    assertIncludesNfc(overlayCleaned, 'তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?');

    const mainChatCleaned = stripToolSyntaxFromText(raw, false);
    assertIncludesNfc(mainChatCleaned, '```diagram', 'Main chat must preserve valid ```diagram blocks');
    assertIncludesNfc(mainChatCleaned, '"layout":"converging"');
  });

  await test('streaming truncated mid-JSON never leaks partial braces/keys and extracts finished fields', () => {
    const truncated =
      'রক্তে গ্লুকোজ বেড়ে গেলে কিডনির ওপর চাপ পড়ে।\n\n' +
      '{"layout": "converging", "title": "শারীরবৃত্তীয় সমস্যার আন্তঃসম্পর্ক", ' +
      '"memoryTrick": "নিয়মিত ব্যায়াম ও পরিমিত খাদ্য রক্তের গ্লুকোজ \\"স্বাভাবিক\\" রাখে।", ' +
      '"nodes": [{"id": "n1"';

    const cleaned = prepareStreamingMarkdown(truncated, { stripValidDiagramCards: true });
    assertNoDiagramJsonSyntax(cleaned);
    assertIncludesNfc(cleaned, 'রক্তে গ্লুকোজ বেড়ে গেলে কিডনির ওপর চাপ পড়ে।');
    assertIncludesNfc(cleaned, 'নিয়মিত ব্যায়াম ও পরিমিত খাদ্য রক্তের গ্লুকোজ "স্বাভাবিক" রাখে।');

    const earlyPrefix = 'সংক্ষেপে উত্তর:\n\n{"layout';
    const earlyCleaned = prepareStreamingMarkdown(earlyPrefix, { stripValidDiagramCards: true });
    assertNoDiagramJsonSyntax(earlyCleaned);
    assertIncludesNfc(earlyCleaned, 'সংক্ষেপে উত্তর:');
  });

  await test('normal programming JSON in code block is NOT falsely stripped', () => {
    const programmingReply = [
      'এখানে একটি `package.json` উদাহরণ দেওয়া হলো:',
      '',
      '```json',
      '{',
      '  "name": "focentia-app",',
      '  "version": "1.0.0",',
      '  "dependencies": {',
      '    "react": "^19.2.8"',
      '  }',
      '}',
      '```',
    ].join('\n');

    const overlayCleaned = sanitizeOverlayAndLeakedJson(programmingReply, {
      isProgrammingRequest: true,
      stripValidDiagramCards: true,
    });
    assertIncludesNfc(overlayCleaned, '"name": "focentia-app"');
    assertIncludesNfc(overlayCleaned, '"react": "^19.2.8"');
    assertIncludesNfc(overlayCleaned, '```json');

    const defaultCleaned = stripToolSyntaxFromText(programmingReply, false);
    assertIncludesNfc(defaultCleaned, '"name": "focentia-app"');
    assertIncludesNfc(formatMessageForCopy(programmingReply), '"name": "focentia-app"');
  });

  await test('NotchStreamTextSanitizer streams normal prose immediately and strips leaked diagram JSON mid-stream', () => {
    const sanitizer = new NotchStreamTextSanitizer('bn');
    const c1 = sanitizer.push('প্রথম ধাপে ');
    assert.equal(c1, 'প্রথম ধাপে ', 'Normal prose must stream immediately without buffering');
    const c2 = sanitizer.push('ইনসুলিন হরমোন গ্লুকোজ নিয়ন্ত্রণ করে।\n\n');
    assert.equal(c2, 'ইনসুলিন হরমোন গ্লুকোজ নিয়ন্ত্রণ করে।\n\n');

    // Now stream the Biology Q1 JSON in small chunks
    const fenced = `\`\`\`diagram\n${BIOLOGY_Q1_JSON}\n\`\`\``;
    let accumulated = c1 + c2;
    for (let i = 0; i < fenced.length; i += 17) {
      accumulated += sanitizer.push(fenced.slice(i, i + 17));
    }
    accumulated += sanitizer.flush();

    assertNoDiagramJsonSyntax(accumulated);
    assertIncludesNfc(accumulated, 'প্রথম ধাপে ইনসুলিন হরমোন গ্লুকোজ নিয়ন্ত্রণ করে।');
    assertIncludesNfc(accumulated, 'রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।');
    assertIncludesNfc(accumulated, 'তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?');
  });

  await test('NotchStreamTextSanitizer handles LaTeX braces without false positives', () => {
    const sanitizer = new NotchStreamTextSanitizer('en');
    const math = 'The formula is $\\frac{a}{b} = x^{2}$.';
    const out = sanitizer.push(math) + sanitizer.flush();
    assert.equal(out, math);
  });

  await test('gloryRouter.generate() disables diagram schema & routes to lite in notchMode while preserving diagram schema in main chat', async () => {
    resetGloryRouterState();
    let capturedSystemInstruction = '';
    let capturedModel = '';
    let capturedToolsCount = 0;
    let capturedHistoryLen = 0;

    setGloryRouterTestOverrides({
      bypassApiKeyCheck: true,
      bypassQuota: true,
      availableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3-flash-preview'],
      streamCall: async function* ({ model, contents, config }) {
        capturedModel = model;
        capturedSystemInstruction = String(config.systemInstruction || '');
        capturedToolsCount = Array.isArray(config.tools) ? config.tools.length : 0;
        capturedHistoryLen = contents.length;
        yield { text: 'উত্তর: ', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } };
        yield { text: `\`\`\`diagram\n${BIOLOGY_Q1_JSON}\n\`\`\`` };
      },
    });

    const history6 = Array.from({ length: 6 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Turn ${i + 1}`,
    }));

    // 1. Notch Mode with Screen Share image
    let notchOutput = '';
    for await (const ev of generate({
      req: {
        message: 'সৃজনশীল ক বিভাগের প্রথম প্রশ্নটা বুঝিয়ে দাও',
        lang: 'bn',
        notchMode: true,
        history: history6,
        attachments: [
          {
            kind: 'image',
            mimeType: 'image/jpeg',
            inlineBase64: 'AAAA',
          },
        ],
      },
      subject: { subjectKey: 'test:notch', subjectType: 'user', isGuest: false, limit: 0 },
    })) {
      if (ev.type === 'text') notchOutput += ev.delta;
    }

    assert.equal(capturedModel, 'gemini-3.5-flash-lite', 'Notch mode must route directly to lite');
    assert.equal(capturedToolsCount, 0, 'Notch visual Q&A without app-mutation words must skip tool schemas');
    assert.equal(capturedHistoryLen, 5, 'Notch mode must cap history to 4 turns + 1 current turn = 5');
    assert.ok(!capturedSystemInstruction.includes('"layout":"tree"|"converging"|"roadmap"'), 'Notch prompt must NOT inject diagram JSON schema');
    assert.ok(capturedSystemInstruction.includes('SCREEN SHARE VISUAL GROUNDING'), 'Notch with image must inject visual grounding instructions');
    assertNoDiagramJsonSyntax(notchOutput);
    assertIncludesNfc(notchOutput, 'রক্তচাপ আর গ্লুকোজ নিয়ন্ত্রণে থাকলে কিডনি ও চোখ সুস্থ থাকে।');
    assertIncludesNfc(notchOutput, 'তুমি কি এই সৃজনশীল প্রশ্নের খ ও গ অংশও বুঝতে চাও?');

    // 2. Main in-app chat (!notchMode) preserves diagram schema & diagram output
    let mainOutput = '';
    for await (const ev of generate({
      req: {
        message: 'সৃজনশীল ক বিভাগের প্রথম প্রশ্নটা বুঝিয়ে দাও',
        lang: 'bn',
        notchMode: false,
      },
      subject: { subjectKey: 'test:main', subjectType: 'user', isGuest: false, limit: 0 },
    })) {
      if (ev.type === 'text') mainOutput += ev.delta;
    }

    assert.ok(capturedSystemInstruction.includes('"layout":"tree"|"converging"|"roadmap"'), 'Main chat prompt MUST keep diagram JSON schema');
    assert.ok(mainOutput.includes('```diagram'), 'Main chat output MUST preserve ```diagram block');

    setGloryRouterTestOverrides(null);
  });

  console.log(`\nAll ${passed} tests passed!\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
