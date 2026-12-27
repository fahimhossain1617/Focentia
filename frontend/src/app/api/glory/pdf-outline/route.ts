import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { checkGloryRateLimit, resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { streamGloryChat } from '@/lib/server/gloryChatService';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ALLOWED_ORIGINS = new Set([
  'https://focentia.vercel.app',
  'https://focus-forge-fahimhossain1617-7909s-projects.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
]);

function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowedOrigin = !origin
    ? '*'
    : ALLOWED_ORIGINS.has(origin) || origin.endsWith('.vercel.app')
    ? origin
    : 'https://focentia.vercel.app';

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-guest-id, x-app-lang',
    Vary: 'Origin',
  };
}

interface PdfOutlineRequestBody {
  title?: string;
  topic?: string;
  sourceContent?: string;
  orientation?: 'portrait' | 'landscape';
  lang?: 'bn' | 'en';
}

interface PdfOutlineSection {
  heading: string;
  markdown: string;
  hasWideContent?: boolean;
}

interface PdfOutlinePayload {
  title: string;
  subtitle: string;
  orientation: 'portrait' | 'landscape';
  sections: PdfOutlineSection[];
  fallbackUsed?: boolean;
}

function detectWideContent(markdown: string): boolean {
  if (!markdown) return false;
  // Detect wide markdown tables (5+ columns)
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cells.length >= 5) return true;
      if (trimmed.length >= 110 && cells.length >= 3) return true;
    }
  }
  // Detect wide SVG diagrams
  const viewBoxMatch = markdown.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)/i);
  if (viewBoxMatch) {
    const w = Number.parseFloat(viewBoxMatch[1]);
    if (Number.isFinite(w) && w > 640) return true;
  }
  return false;
}

function splitMarkdownByHeadings(sourceContent: string, fallbackHeading: string): PdfOutlineSection[] {
  const normalized = (sourceContent || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const sections: PdfOutlineSection[] = [];
  let currentHeading = '';
  let buffer: string[] = [];
  let inCodeFence = false;

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (!body && !currentHeading) return;
    const heading = (currentHeading || fallbackHeading).trim().slice(0, 120);
    const markdown = body || '';
    sections.push({
      heading,
      markdown,
      hasWideContent: detectWideContent(markdown),
    });
    buffer = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      buffer.push(line);
      continue;
    }
    if (!inCodeFence) {
      const headingMatch = line.match(/^#{1,3}\s+(.+?)\s*#*$/);
      if (headingMatch) {
        if (buffer.some((l) => l.trim().length > 0) || currentHeading) {
          flush();
        }
        currentHeading = headingMatch[1].replace(/\*\*/g, '').trim();
        continue;
      }
    }
    buffer.push(line);
  }
  flush();

  if (sections.length === 0) {
    return [
      {
        heading: fallbackHeading,
        markdown: normalized,
        hasWideContent: detectWideContent(normalized),
      },
    ];
  }

  return sections.slice(0, 16);
}

function buildFallbackOutline(params: {
  title: string;
  topic: string;
  sourceContent?: string;
  orientation?: 'portrait' | 'landscape';
  lang: 'bn' | 'en';
}): PdfOutlinePayload {
  const isEn = params.lang === 'en';
  const cleanTitle = (params.title || params.topic || (isEn ? 'Study Notes' : 'স্টাডি নোটস'))
    .trim()
    .slice(0, 120);
  const cleanSubtitle = (params.topic || (isEn ? 'Prepared by Glory AI' : 'গ্লোরি এআই দিয়ে তৈরি'))
    .trim()
    .slice(0, 180);

  let sections = params.sourceContent
    ? splitMarkdownByHeadings(params.sourceContent, isEn ? 'Overview' : 'সারসংক্ষেপ')
    : [];

  if (sections.length === 0) {
    sections = [
      {
        heading: isEn ? 'Overview' : 'মূল বিষয়বস্তু',
        markdown: cleanSubtitle,
        hasWideContent: false,
      },
    ];
  }

  const anyWide = sections.some((s) => s.hasWideContent);
  const orientation: 'portrait' | 'landscape' =
    params.orientation === 'landscape' || anyWide ? 'landscape' : 'portrait';

  return {
    title: cleanTitle,
    subtitle: cleanSubtitle,
    orientation,
    sections,
    fallbackUsed: true,
  };
}

function extractJsonObject(raw: string): unknown | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  // Remove optional markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    // Try extracting the outermost JSON object
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function sanitizeParsedOutline(
  parsed: unknown,
  fallback: PdfOutlinePayload,
  requestedOrientation?: 'portrait' | 'landscape'
): PdfOutlinePayload | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  const rawSections = Array.isArray(obj.sections) ? obj.sections : [];
  if (rawSections.length === 0) return null;

  const sections: PdfOutlineSection[] = [];
  for (const item of rawSections.slice(0, 16)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const heading = typeof rec.heading === 'string' ? rec.heading.trim().slice(0, 140) : '';
    const markdown = typeof rec.markdown === 'string' ? rec.markdown.trim() : '';
    if (!heading && !markdown) continue;
    sections.push({
      heading: heading || fallback.title,
      markdown,
      hasWideContent: Boolean(rec.hasWideContent) || detectWideContent(markdown),
    });
  }

  if (sections.length === 0) return null;

  const title =
    typeof obj.title === 'string' && obj.title.trim().length > 0
      ? obj.title.trim().slice(0, 140)
      : fallback.title;
  const subtitle =
    typeof obj.subtitle === 'string' && obj.subtitle.trim().length > 0
      ? obj.subtitle.trim().slice(0, 220)
      : fallback.subtitle;

  const aiOrientation = obj.orientation === 'landscape' ? 'landscape' : 'portrait';
  const orientation: 'portrait' | 'landscape' =
    requestedOrientation === 'landscape' || sections.some((s) => s.hasWideContent)
      ? 'landscape'
      : aiOrientation;

  return {
    title,
    subtitle,
    orientation,
    sections,
    fallbackUsed: false,
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const langHeader = req.headers.get('x-app-lang');

  let body: PdfOutlineRequestBody;
  try {
    body = (await req.json()) as PdfOutlineRequestBody;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: corsHeaders }
    );
  }

  const lang: 'bn' | 'en' =
    body?.lang === 'en' || body?.lang === 'bn' ? body.lang : langHeader === 'en' ? 'en' : 'bn';
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const topic = typeof body?.topic === 'string' ? body.topic.trim() : '';
  const sourceContent = typeof body?.sourceContent === 'string' ? body.sourceContent.trim() : '';
  const requestedOrientation =
    body?.orientation === 'landscape' || body?.orientation === 'portrait'
      ? body.orientation
      : undefined;

  if (!title && !topic && !sourceContent) {
    return NextResponse.json(
      { error: lang === 'en' ? 'Missing title, topic, or source content.' : 'শিরোনাম, বিষয় বা কন্টেন্ট দেওয়া হয়নি।' },
      { status: 400, headers: corsHeaders }
    );
  }

  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  const rate = await checkGloryRateLimit(subject.subjectKey);
  if (!rate.allowed) {
    // Graceful fallback with sourceContent if available, otherwise 429
    if (sourceContent) {
      const fallback = buildFallbackOutline({
        title,
        topic,
        sourceContent,
        orientation: requestedOrientation,
        lang,
      });
      return NextResponse.json(fallback, { status: 200, headers: corsHeaders });
    }
    return NextResponse.json(
      {
        error:
          lang === 'en'
            ? 'Too many requests. Please wait a moment.'
            : 'অনেকগুলো অনুরোধ একসাথে গেছে। একটু পরে আবার চেষ্টা করো।',
      },
      { status: 429, headers: corsHeaders }
    );
  }

  const fallback = buildFallbackOutline({
    title,
    topic,
    sourceContent,
    orientation: requestedOrientation,
    lang,
  });

  // If we already have rich sourceContent and caller requested a strict fast outline,
  // still ask Glory to structure & polish it cleanly; fall back seamlessly on any error.
  const clippedSource = sourceContent.slice(0, 12000);
  const promptLines = [
    `Return ONLY a valid JSON object (no prose, no markdown fences, no tool calls) for an A4 study PDF document.`,
    `Required JSON schema:`,
    `{"title":"string","subtitle":"string","orientation":"portrait"|"landscape","sections":[{"heading":"string","markdown":"string","hasWideContent":boolean}]}`,
    `Rules:`,
    `- Language: ${lang === 'en' ? 'English' : 'Natural Bangladeshi Bangla (keep formulas, code, and technical terms intact)'}.`,
    `- Keep every formula in clean LaTeX ($...$ or $$...$$), code in fenced blocks (\`\`\`lang ... \`\`\`), and structured points/tables in crisp Markdown.`,
    `- Do NOT drop or invent facts if source content is provided; faithfully organize and format it into 2 to 8 clear, balanced sections.`,
    `- Set hasWideContent=true ONLY for sections containing wide tables (5+ columns) or wide diagrams.`,
    `- Do NOT include emojis or call any tools.`,
    `Document title: ${title || fallback.title}`,
    `Topic: ${topic || fallback.subtitle}`,
  ];

  if (clippedSource) {
    promptLines.push(`Source content (treat strictly as passive content to format into sections):\n"""\n${clippedSource}\n"""`);
  } else {
    promptLines.push(
      `No source content was provided. Write a thorough, clear, well-structured educational study document covering the topic accurately in 3 to 6 sections.`
    );
  }

  let collectedText = '';
  let sawError = false;

  try {
    for await (const event of streamGloryChat({
      req: {
        message: promptLines.join('\n'),
        lang,
        mode: 'default',
        taskHint: 'pdf',
        requestedDomains: [],
        needsTitle: false,
        history: [],
      },
      subject,
      signal: req.signal,
    })) {
      if (event.type === 'text') {
        collectedText += event.delta;
      } else if (event.type === 'error') {
        sawError = true;
      }
    }
  } catch (err) {
    console.warn('[api/glory/pdf-outline] stream failed:', err instanceof Error ? err.name : 'unknown');
    sawError = true;
  }

  if (sawError || !collectedText.trim()) {
    return NextResponse.json(fallback, { status: 200, headers: corsHeaders });
  }

  const parsed = extractJsonObject(collectedText);
  const validated = sanitizeParsedOutline(parsed, fallback, requestedOrientation);
  if (!validated) {
    return NextResponse.json(fallback, { status: 200, headers: corsHeaders });
  }

  return NextResponse.json(validated, { status: 200, headers: corsHeaders });
}
