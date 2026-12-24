import { GoogleGenAI, Modality } from '@google/genai';
import { resolveApiUrl } from '@/lib/backendUrl';
import { supabase } from '@/lib/supabaseClient';

export type GloryVoiceCallState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'muted'
  | 'ended'
  | 'error';

export type GloryVoiceEndReason =
  | 'user_ended'
  | 'silence_timeout'
  | 'backgrounded'
  | 'max_duration'
  | 'error';

export interface GloryVoiceCallCallbacks {
  onStateChange: (state: GloryVoiceCallState, detail?: string) => void;
  onTranscript?: (role: 'user' | 'assistant', text: string) => void;
  onToolCalls?: (
    calls: Array<{ id: string; name: string; args: Record<string, any> }>
  ) => Promise<Array<{ id: string; name: string; response: Record<string, any> }>>;
  onEnded: (reason: GloryVoiceEndReason) => void;
}

const SILENCE_TIMEOUT_MS = 60_000;
const VOICE_RMS_THRESHOLD = 0.018;

function floatTo16BitPcmBase64(float32: Float32Array): { base64: string; rms: number } {
  let sumSq = 0;
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    sumSq += s * s;
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, float32.length));
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return { base64: btoa(binary), rms };
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export class GloryVoiceCallSession {
  private callbacks: GloryVoiceCallCallbacks;
  private lang: 'bn' | 'en';
  private muted = false;
  private ended = false;
  private stream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private playbackCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private liveSession: any = null;
  private nextPlayTime = 0;
  private lastActivityAt = Date.now();
  private silenceTimer: ReturnType<typeof setInterval> | null = null;
  private maxDurationTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private sessionStartedAt: number | null = null;

  constructor(lang: 'bn' | 'en', callbacks: GloryVoiceCallCallbacks) {
    this.lang = lang;
    this.callbacks = callbacks;
  }

  async start(): Promise<void> {
    if (this.ended) return;
    this.callbacks.onStateChange('connecting');

    try {
      // 1. Request microphone permission only on user tap
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          this.lang === 'en'
            ? 'Microphone is not supported on this device.'
            : 'এই ডিভাইসে মাইক্রোফোন সাপোর্ট করে না।'
        );
      }

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      // 2. Mint short-lived ephemeral token from server (uses GEMINI_API_KEY server-side)
      let authToken = '';
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        authToken = session?.access_token || '';
      } catch {}

      const guestId =
        typeof window !== 'undefined' ? localStorage.getItem('focusforge_guest_id') || '' : '';

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-app-lang': this.lang,
      };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
      if (guestId) headers['x-guest-id'] = guestId;

      const tokenRes = await fetch(resolveApiUrl('/api/glory/voice-token'), {
        method: 'POST',
        headers,
      });
      const tokenPayload = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenPayload?.token) {
        throw new Error(
          tokenPayload?.error ||
            (this.lang === 'en' ? 'Could not start voice call.' : 'ভয়েস কল শুরু করা যায়নি।')
        );
      }

      // 3. Connect to Gemini Live with the short-lived ephemeral token
      const ai = new GoogleGenAI({
        apiKey: tokenPayload.token,
        httpOptions: { apiVersion: 'v1alpha' },
      });

      const systemInstruction =
        this.lang === 'bn'
          ? 'তুমি গ্লোরি, ফোসেন্টয়া অ্যাপের ভয়েস অ্যাসিস্ট্যান্ট। সবসময় ভদ্রভাবে "তুমি" বলে সংক্ষিপ্ত ও স্পষ্ট উত্তর দাও। কখনো ডায়েরি পড়বে না বা ডায়েরিতে লিখবে না।'
          : 'You are Glory, Focentia voice assistant. Keep replies concise, warm, and natural. Never read or write the user diary.';

      this.playbackCtx = new AudioContext({ sampleRate: 24000 });
      this.nextPlayTime = this.playbackCtx.currentTime;

      this.liveSession = await ai.live.connect({
        model: tokenPayload.model || 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            if (this.ended) return;
            this.sessionStartedAt = Date.now();
            this.lastActivityAt = Date.now();
            this.callbacks.onStateChange('listening');
          },
          onmessage: async (message: any) => {
            if (this.ended) return;
            this.lastActivityAt = Date.now();

            // Audio output from Gemini Live
            const parts = message?.serverContent?.modelTurn?.parts;
            if (Array.isArray(parts)) {
              for (const part of parts) {
                if (part?.inlineData?.data && this.playbackCtx) {
                  this.callbacks.onStateChange('speaking');
                  const pcm = base64PcmToFloat32(part.inlineData.data);
                  const buf = this.playbackCtx.createBuffer(1, pcm.length, 24000);
                  buf.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
                  const src = this.playbackCtx.createBufferSource();
                  src.buffer = buf;
                  src.connect(this.playbackCtx.destination);
                  const startAt = Math.max(this.playbackCtx.currentTime, this.nextPlayTime);
                  src.start(startAt);
                  this.nextPlayTime = startAt + buf.duration;
                  src.onended = () => {
                    if (!this.ended && this.playbackCtx && this.playbackCtx.currentTime >= this.nextPlayTime - 0.05) {
                      this.callbacks.onStateChange(this.muted ? 'muted' : 'listening');
                    }
                  };
                }
                if (typeof part?.text === 'string' && part.text.trim()) {
                  this.callbacks.onTranscript?.('assistant', part.text.trim());
                }
              }
            }

            // Tool calls (same confirmation gates as chat)
            const toolCalls = message?.toolCall?.functionCalls;
            if (Array.isArray(toolCalls) && toolCalls.length > 0 && this.callbacks.onToolCalls) {
              const responses = await this.callbacks.onToolCalls(
                toolCalls.map((fc: any) => ({
                  id: String(fc.id || crypto.randomUUID()),
                  name: String(fc.name || ''),
                  args: (fc.args || {}) as Record<string, any>,
                }))
              );
              try {
                this.liveSession?.sendToolResponse?.({
                  functionResponses: responses.map((r) => ({
                    id: r.id,
                    name: r.name,
                    response: r.response,
                  })),
                });
              } catch {}
            }
          },
          onerror: () => {
            if (!this.ended) {
              void this.end('error');
            }
          },
          onclose: () => {
            if (!this.ended) {
              void this.end('user_ended');
            }
          },
        },
      });

      // 4. Stream mic PCM16 (16kHz) to Live session
      this.captureCtx = new AudioContext({ sampleRate: 16000 });
      const source = this.captureCtx.createMediaStreamSource(this.stream);
      this.processor = this.captureCtx.createScriptProcessor(2048, 1, 1);
      this.processor.onaudioprocess = (event) => {
        if (this.ended || this.muted || !this.liveSession) return;
        const inputData = event.inputBuffer.getChannelData(0);
        const { base64, rms } = floatTo16BitPcmBase64(inputData);
        if (rms > VOICE_RMS_THRESHOLD) {
          this.lastActivityAt = Date.now();
        }
        try {
          this.liveSession.sendRealtimeInput({
            media: {
              data: base64,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {}
      };
      source.connect(this.processor);
      this.processor.connect(this.captureCtx.destination);

      // 5. 60s silence auto-end + max session ceiling + background auto-end
      this.silenceTimer = setInterval(() => {
        if (!this.ended && Date.now() - this.lastActivityAt >= SILENCE_TIMEOUT_MS) {
          void this.end('silence_timeout');
        }
      }, 1000);

      const maxMs = Math.max(1_000, Number(tokenPayload.maxSessionSeconds || 600) * 1000);
      this.maxDurationTimer = setTimeout(() => {
        if (!this.ended) {
          void this.end('max_duration');
        }
      }, maxMs);

      this.visibilityHandler = () => {
        if (typeof document !== 'undefined' && document.hidden && !this.ended) {
          void this.end('backgrounded');
        }
      };
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.visibilityHandler);
      }
    } catch (err: any) {
      const msg =
        err?.name === 'NotAllowedError'
          ? this.lang === 'en'
            ? 'Microphone permission was denied.'
            : 'মাইক্রোফোনের অনুমতি দেওয়া হয়নি।'
          : err?.message ||
            (this.lang === 'en' ? 'Voice call connection failed.' : 'ভয়েস কল সংযোগ ব্যর্থ হয়েছে।');
      this.callbacks.onStateChange('error', msg);
      await this.end('error');
    }
  }

  setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }
    if (!this.ended) {
      this.callbacks.onStateChange(nextMuted ? 'muted' : 'listening');
    }
  }

  async end(reason: GloryVoiceEndReason = 'user_ended'): Promise<void> {
    if (this.ended) return;
    this.ended = true;

    if (this.silenceTimer) clearInterval(this.silenceTimer);
    if (this.maxDurationTimer) clearTimeout(this.maxDurationTimer);

    if (this.sessionStartedAt) {
      const elapsedSeconds = Math.max(1, Math.round((Date.now() - this.sessionStartedAt) / 1000));
      this.sessionStartedAt = null;
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
        const gid = typeof window !== 'undefined' ? localStorage.getItem('focusforge_guest_id') || '' : '';
        if (gid) headers['x-guest-id'] = gid;
        await fetch(resolveApiUrl('/api/glory/voice-usage'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ elapsedSeconds }),
        });
      } catch {}
    }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }

    try {
      this.processor?.disconnect();
    } catch {}
    try {
      this.captureCtx?.close();
    } catch {}
    try {
      this.playbackCtx?.close();
    } catch {}
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
    }
    try {
      this.liveSession?.close?.();
    } catch {}

    this.callbacks.onStateChange('ended');
    this.callbacks.onEnded(reason);
  }
}
