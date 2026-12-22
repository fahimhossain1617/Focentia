import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  handleUnifiedTranscription,
  inferAudioFilename,
  needsPunctuationPass,
  normalizeMimeForGemini,
  normalizeVoiceMode,
  stripPunctuationAndWhitespace,
} from "../frontend/src/lib/server/voiceTranscriptionService";
import { computeCursorInsertion } from "../frontend/src/services/voice/cursorInsert";
import {
  getNextVoiceLangMode,
  getVoiceLangLabel,
  normalizeVoiceLangMode,
} from "../frontend/src/services/voice/voiceLang";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), "frontend/.env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function buildSilentWav(durationSec = 0.5, sampleRate = 16000): Uint8Array {
  const numSamples = Math.floor(sampleRate * durationSec);
  const buf = Buffer.alloc(44 + numSamples * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + numSamples * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(numSamples * 2, 40);
  return new Uint8Array(buf);
}

function synthesizeWindowsTtsWav(sentence: string, fileName: string): Uint8Array | null {
  try {
    const outPath = path.join(process.env.TEMP || "/tmp", fileName);
    const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${outPath.replace(/'/g, "''")}'); $s.Speak('${sentence.replace(/'/g, "''")}'); $s.SetOutputToDefaultAudioDevice(); $s.Dispose()`;
    execFileSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
    return new Uint8Array(fs.readFileSync(outPath));
  } catch {
    return null;
  }
}

async function run() {
  loadEnvLocal();
  let passed = 0;
  let failed = 0;

  function check(cond: boolean, name: string, detail?: string) {
    if (cond) {
      console.log(`[PASS] ${name}`);
      passed++;
    } else {
      console.error(`[FAIL] ${name}${detail ? ` — ${detail}` : ""}`);
      failed++;
    }
  }

  console.log("=== 1. Unit Tests: Language Mode, MIME, Punctuation, Cursor Insertion ===");

  check(normalizeVoiceMode(undefined) === "auto", "Default voice mode is auto");
  check(normalizeVoiceMode("bn-BD") === "bn", "bn-BD normalizes to bn");
  check(normalizeVoiceMode("en-US") === "en", "en-US normalizes to en");

  check(normalizeVoiceLangMode(undefined) === "auto", "Client voiceLang defaults to auto");
  check(getNextVoiceLangMode("auto") === "bn", "Cycle: auto -> bn");
  check(getNextVoiceLangMode("bn") === "en", "Cycle: bn -> en");
  check(getNextVoiceLangMode("en") === "auto", "Cycle: en -> auto");
  check(getVoiceLangLabel("auto") === "Auto", "Label for auto is Auto");
  check(getVoiceLangLabel("bn") === "বাংলা", "Label for bn is বাংলা");
  check(getVoiceLangLabel("en") === "EN", "Label for en is EN");

  check(inferAudioFilename("audio/webm;codecs=opus") === "audio.webm", "WebM opus extension");
  check(inferAudioFilename("audio/mp4;codecs=mp4a.40.2") === "audio.m4a", "MP4 AAC extension");
  check(inferAudioFilename("audio/ogg;codecs=opus") === "audio.ogg", "OGG opus extension");
  check(normalizeMimeForGemini("audio/webm;codecs=opus") === "audio/webm", "Gemini MIME strips codecs");
  check(normalizeMimeForGemini("audio/mp4;codecs=mp4a.40.2") === "audio/m4a", "Gemini MIME maps mp4 -> m4a");

  check(needsPunctuationPass("আমি আজকে কাজ শেষ করব") === true, "Detects missing terminal punctuation");
  check(needsPunctuationPass("আজকে কাজ শেষ হবে,") === true, "Detects trailing comma needing fix");
  check(needsPunctuationPass("আজকে কাজ শেষ হবে?") === false, "Accepts complete question mark");
  check(
    stripPunctuationAndWhitespace("আজকে কাজ শেষ হবে?") ===
      stripPunctuationAndWhitespace("আজকে কাজ শেষ হবে"),
    "Word-identity guard preserves exact Bangla words"
  );
  check(
    stripPunctuationAndWhitespace("আমি যাব।") !== stripPunctuationAndWhitespace("আমি খাব।"),
    "Word-identity guard rejects word substitutions"
  );

  // Cursor-safe insertion tests (middle, end, NFC, never overwrites typed text)
  const insEnd = computeCursorInsertion("Hello", "world.", 5, 5);
  check(insEnd.nextValue === "Hello world.", "Inserts at end with space", insEnd.nextValue);

  const insMid = computeCursorInsertion("Hello world", "beautiful", 6, 6);
  check(
    insMid.nextValue === "Hello beautiful world",
    "Inserts at cursor in middle without overwriting",
    insMid.nextValue
  );

  const nfdBangla = "বাংলা".normalize("NFD");
  const insNfc = computeCursorInsertion("আমার", nfdBangla, 4, 4);
  check(
    insNfc.nextValue === insNfc.nextValue.normalize("NFC"),
    "Normalizes inserted text to Unicode NFC"
  );

  console.log("\n=== 2. Server Guards: Empty, Size Limit (413), Daily Limit (429) ===");

  const emptyRes = await handleUnifiedTranscription({
    audioBytes: new Uint8Array(0),
    mimeType: "audio/webm",
    mode: "auto",
    clientIp: "127.0.0.1",
  });
  check(emptyRes.status === 200 && "text" in emptyRes.body && emptyRes.body.text === "", "Empty audio returns 200 empty text");

  const oversized = new Uint8Array(4 * 1024 * 1024 + 10);
  const bigRes = await handleUnifiedTranscription({
    audioBytes: oversized,
    mimeType: "audio/webm",
    mode: "auto",
    clientIp: "127.0.0.1",
  });
  check(bigRes.status === 413, "Oversized audio returns 413", `status=${bigRes.status}`);

  // Daily limit test using tiny env limit (0.001 min = 0.06s) on unique guest ID
  const prevLimit = process.env.VOICE_DAILY_LIMIT_GUEST_MINUTES;
  process.env.VOICE_DAILY_LIMIT_GUEST_MINUTES = "0.001";
  const testGuest = "test_limit_" + Date.now();
  const silentBytes = buildSilentWav(0.5);
  const firstCall = await handleUnifiedTranscription({
    audioBytes: silentBytes,
    mimeType: "audio/wav",
    mode: "auto",
    durationSec: 2,
    guestIdHeader: testGuest,
    clientIp: "127.0.0.99",
  });
  const secondCall = await handleUnifiedTranscription({
    audioBytes: silentBytes,
    mimeType: "audio/wav",
    mode: "auto",
    durationSec: 2,
    guestIdHeader: testGuest,
    clientIp: "127.0.0.99",
  });
  if (prevLimit === undefined) delete process.env.VOICE_DAILY_LIMIT_GUEST_MINUTES;
  else process.env.VOICE_DAILY_LIMIT_GUEST_MINUTES = prevLimit;
  check(firstCall.status === 200, "First call under daily quota succeeds");
  check(
    secondCall.status === 429 && "dailyLimitReached" in secondCall.body && secondCall.body.dailyLimitReached === true,
    "Daily limit blocks excess request with 429 & dailyLimitReached",
    JSON.stringify(secondCall)
  );

  console.log("\n=== 3. Live Provider Tests (Gemini Auto, Groq EN, Silence) ===");
  const hasKeys = Boolean(process.env.GEMINI_API_KEY && process.env.GROQ_API_KEY);
  if (!hasKeys) {
    console.log("[SKIP] Live API tests skipped (missing GEMINI_API_KEY or GROQ_API_KEY)");
  } else {
    // 3a. Silence WAV -> must return empty text
    const silenceRes = await handleUnifiedTranscription({
      audioBytes: buildSilentWav(0.8),
      mimeType: "audio/wav",
      mode: "auto",
      durationSec: 0.8,
      guestIdHeader: "test_silence_" + Date.now(),
      clientIp: "127.0.0.2",
    });
    check(
      silenceRes.status === 200 && "text" in silenceRes.body && silenceRes.body.text === "",
      "Silence WAV returns empty transcript",
      JSON.stringify(silenceRes.body)
    );

    // 3b. Synthesized English question WAV -> test Auto (Gemini) and EN (Groq)
    const ttsQuestion = synthesizeWindowsTtsWav(
      "Hello Focentia, how is my Pomodoro routine going today?",
      "focentia_live_q.wav"
    );
    if (ttsQuestion) {
      const autoRes = await handleUnifiedTranscription({
        audioBytes: ttsQuestion,
        mimeType: "audio/wav",
        mode: "auto",
        durationSec: 4.5,
        hasSpeech: true,
        guestIdHeader: "test_auto_" + Date.now(),
        clientIp: "127.0.0.3",
      });
      console.log("  Live Auto (Gemini) output:", JSON.stringify(autoRes.body));
      check(
        autoRes.status === 200 &&
          "provider" in autoRes.body &&
          autoRes.body.provider === "gemini" &&
          /focentia/i.test(autoRes.body.text) &&
          autoRes.body.text.endsWith("?"),
        "Auto mode routes to Gemini, captures 'Focentia', ends question with ?",
        JSON.stringify(autoRes.body)
      );

      const enRes = await handleUnifiedTranscription({
        audioBytes: ttsQuestion,
        mimeType: "audio/wav",
        mode: "en",
        durationSec: 4.5,
        hasSpeech: true,
        guestIdHeader: "test_en_" + Date.now(),
        clientIp: "127.0.0.4",
      });
      console.log("  Live EN (Groq) output:", JSON.stringify(enRes.body));
      check(
        enRes.status === 200 &&
          "provider" in enRes.body &&
          enRes.body.provider === "groq" &&
          /pomodoro/i.test(enRes.body.text) &&
          enRes.body.text.endsWith("?"),
        "English mode routes to Groq whisper-large-v3, captures 'Pomodoro', ends question with ?",
        JSON.stringify(enRes.body)
      );
    } else {
      console.log("[SKIP] Windows TTS unavailable for live speech synthesis test");
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  assert.equal(failed, 0, `${failed} voice overhaul test(s) failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
