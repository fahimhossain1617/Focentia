const fs = require('node:fs');
const path = require('node:path');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.resolve('frontend/.env.local'));
loadEnvFile(path.resolve('backend/.env'));

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('MISSING_GEMINI_API_KEY');
  process.exit(1);
}

const CLIPS = [
  { id: 'clip1_conjunct_q', text: 'সৃজনশীল প্রশ্ন লেখার নিয়মগুলো কী?' },
  {
    id: 'clip2_science',
    text: 'বিজ্ঞান ও প্রযুক্তির অগ্রগতি শিক্ষার্থীদের দৃষ্টিভঙ্গি বদলে দিয়েছে।',
  },
  {
    id: 'clip3_health',
    text: 'সুস্থ স্বাস্থ্য ও উচ্চাকাঙ্ক্ষা থাকলে যেকোনো যুক্তবর্ণ শেখা সহজ।',
  },
  {
    id: 'clip4_mixed_en',
    text: 'আজকে আমি Newton এর second law এবং calculus নিয়ে পড়াশোনা করব।',
  },
  {
    id: 'clip5_long_10s',
    text: 'আমাদের প্রতিদিনের পড়াশোনায় সৃজনশীল চিন্তাভাবনা, নিয়মিত অনুশীলন, সঠিক সময় ব্যবস্থাপনা এবং বিজ্ঞানের মৌলিক ধারণাগুলো স্পষ্টভাবে বোঝা অত্যন্ত গুরুত্বপূর্ণ।',
  },
];

function pcmToWavBuffer(pcmBuf, sampleRate = 24000, channels = 1, bitDepth = 16) {
  const byteRate = (sampleRate * channels * bitDepth) / 8;
  const blockAlign = (channels * bitDepth) / 8;
  const dataSize = pcmBuf.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuf]);
}

function parseSampleRate(mimeType) {
  const m = /rate=(\d+)/i.exec(mimeType || '');
  return m ? Number.parseInt(m[1], 10) : 24000;
}

const CACHE_DIR = path.resolve('scratch/glory-round2/tts-cache');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function parseRetryMs(errText, attempt) {
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(errText || '');
  if (m) return Math.ceil(Number.parseFloat(m[1]) * 1000) + 1500;
  return 22000 + attempt * 8000;
}

async function synthesizeTtsClip(id, text) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, `${id}.wav`);
  if (fs.existsSync(cachePath)) {
    const wav = fs.readFileSync(cachePath);
    const dataSize = Math.max(0, wav.length - 44);
    const durSec = Math.round((dataSize / (24000 * 2)) * 100) / 100;
    return { wav, durSec, cached: true };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      }),
    });
    if (res.status === 429 && attempt < 3) {
      const errText = await res.text();
      const delayMs = parseRetryMs(errText, attempt);
      if (delayMs > 60000) {
        throw new Error(`TTS_QUOTA_EXHAUSTED_429 (retryDelayMs=${delayMs}): ${errText.slice(0, 260)}`);
      }
      console.error(`TTS_429_RETRY clip=${id} attempt=${attempt + 1} waitMs=${delayMs}`);
      await wait(delayMs);
      continue;
    }
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`TTS_FAILED_${res.status}: ${errText.slice(0, 260)}`);
    }
    const data = await res.json();
    const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) {
      throw new Error('TTS_EMPTY_AUDIO');
    }
    const raw = Buffer.from(inline.data, 'base64');
    const mime = inline.mimeType || 'audio/L16;rate=24000';
    let wav;
    let durSec;
    if (/wav/i.test(mime) && raw.slice(0, 4).toString('ascii') === 'RIFF') {
      wav = raw;
      const dataSize = Math.max(0, raw.length - 44);
      durSec = Math.round((dataSize / (24000 * 2)) * 100) / 100;
    } else {
      const sampleRate = parseSampleRate(mime);
      wav = pcmToWavBuffer(raw, sampleRate, 1, 16);
      durSec = Math.round((raw.length / (sampleRate * 2)) * 100) / 100;
    }
    fs.writeFileSync(cachePath, wav);
    return { wav, durSec, cached: false };
  }
  throw new Error(`TTS_EXHAUSTED_429 for ${id}`);
}

async function run() {
  const endpoint = 'http://localhost:3000/api/glory/transcribe';

  // 0. Pre-synthesize & cache all 5 clips so TTS latency/429 never pollutes transcribe warm-up
  const prepared = [];
  for (let i = 0; i < CLIPS.length; i++) {
    const clip = CLIPS[i];
    const audio = await synthesizeTtsClip(clip.id, clip.text);
    prepared.push({ ...clip, ...audio });
    if (!audio.cached && i < CLIPS.length - 1) {
      await wait(1200);
    }
  }

  // 1. OPTIONS warm-up matching useGloryVoice.ts
  const tWarm0 = performance.now();
  let warmStatus = 0;
  try {
    const warmRes = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
      },
    });
    warmStatus = warmRes.status;
  } catch (e) {
    warmStatus = -1;
  }
  const warmMs = Math.round(performance.now() - tWarm0);

  const results = [];
  for (const clip of prepared) {
    const { wav, durSec } = clip;
    const bytes = wav.length;

    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), `${clip.id}.wav`);
    form.append('durationSec', String(durSec));

    const t0 = performance.now();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        'x-guest-id': 'bench-round2-guest',
        'x-app-lang': 'bn',
      },
      body: form,
    });
    const bodyText = await res.text();
    const totalMs = Math.round(performance.now() - t0);

    let json = {};
    try {
      json = JSON.parse(bodyText);
    } catch {
      json = { raw: bodyText.slice(0, 200) };
    }

    const headerModelMsRaw = res.headers.get('x-glory-model-ms');
    const headerModelMs =
      headerModelMsRaw !== null ? Number.parseInt(headerModelMsRaw, 10) : null;
    const modelLatencyMs =
      typeof json.modelLatencyMs === 'number' ? json.modelLatencyMs : headerModelMs;
    const uploadNetworkMs =
      typeof modelLatencyMs === 'number' ? Math.max(0, totalMs - modelLatencyMs) : null;

    const row = {
      id: clip.id,
      durSec,
      bytes,
      status: res.status,
      totalMs,
      modelId: json.modelId ?? null,
      modelLatencyMs: modelLatencyMs ?? null,
      headerModelMs: headerModelMs ?? null,
      uploadNetworkMs,
      isSilence: json.isSilence ?? null,
      text: json.text ?? json.error ?? null,
    };
    results.push(row);
    console.log(JSON.stringify(row));
  }

  console.log(
    JSON.stringify({
      summary: {
        warmup: { status: warmStatus, ms: warmMs },
        count: results.length,
        avgTotalMs: Math.round(
          results.reduce((s, r) => s + r.totalMs, 0) / Math.max(1, results.length)
        ),
        avgModelLatencyMs: Math.round(
          results.reduce((s, r) => s + (r.modelLatencyMs || 0), 0) /
            Math.max(1, results.length)
        ),
      },
    })
  );
}

run().catch((err) => {
  console.error('BENCH_FAILED:', err?.message || err);
  process.exit(1);
});
