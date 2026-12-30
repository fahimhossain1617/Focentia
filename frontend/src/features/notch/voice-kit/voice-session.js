// One microphone for everything: loudness (wave, orb, dots), silence timing and speech-to-text.
// stt: the app's existing speech-to-text  { start(stream, onText(fullTextOfSegment, isFinal)), stop(), restart(), flush?(), waitForPending?() }
// ask: the app's existing AI call         ask(chatId, text, abortSignal) -> Promise<reply>
function createVoiceSession({ stt, ask, newChat, onState, onUserText, onReply, onLevel, onError, audioCtx, resumeAudio }) {
  // 850ms end-of-speech trigger cleanly tolerates brief mid-word breaths (<250ms) without cutting off
  const SILENCE_MS = 850, IDLE_MS = 15000, MAX_MS = 120000, NO_AUDIO_MS = 3000, VOICE_RMS = 0.009;
  let chatId, stream, audio, ownsAudio = false, source = null, analyser, buf, timer = null, lastVoice, startedAt = 0, runningSince = 0, lastResumeAt = 0, loggedSuspended = false, heardAnyFrame = false, hasSpoken = false, kept = "", segment = "", request = null, state = "off";
  const set = s => { state = s; onState(s); };
  async function requestMicStream() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      const err = new Error("Microphone is not supported on this device");
      err.name = "NotSupportedError";
      throw err;
    }
    const attempts = [
      { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } },
      { audio: true },
    ];
    let lastErr = null;
    for (let i = 0; i < attempts.length; i += 1) {
      try {
        return await navigator.mediaDevices.getUserMedia(attempts[i]);
      } catch (err) {
        lastErr = err;
        const n = err && err.name ? String(err.name) : "";
        if (n === "NotAllowedError" || n === "PermissionDeniedError" || n === "NotFoundError" || n === "NotReadableError") {
          throw err;
        }
      }
    }
    throw lastErr;
  }

  async function start() {
    if (state !== "off") return;
    set("starting");
    try {
      stream = await requestMicStream();
      const supplied = typeof audioCtx === "function" ? audioCtx() : audioCtx;
      if (supplied && supplied.state !== "closed") {
        audio = supplied;
        ownsAudio = false;
      } else {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        audio = new AudioCtor();
        ownsAudio = true;
      }
      if (typeof resumeAudio === "function") {
        try { await resumeAudio(audio); } catch (_) {}
      }
      if (audio && audio.state === "suspended") {
        try { await audio.resume(); } catch (_) {}
      }
      analyser = audio.createAnalyser(); analyser.fftSize = 256; buf = new Uint8Array(analyser.fftSize);
      source = audio.createMediaStreamSource(stream);
      source.connect(analyser);
      chatId = await newChat();               // ALWAYS a new, empty chat
      kept = segment = "";
      await stt.start(stream, t => { segment = t; onUserText(join()); });
      startedAt = lastVoice = performance.now();
      runningSince = audio.state === "running" ? startedAt : 0;
      lastResumeAt = 0; loggedSuspended = false; heardAnyFrame = false; hasSpoken = false;
      timer = setInterval(tick, 33); set("listening");
    } catch (e) {
      stop();
      const name = e && e.name ? String(e.name) : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
        onError("Microphone permission is off");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        onError("No microphone found on this device.");
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        onError("Microphone is busy in another app.");
      } else if (name === "NotSupportedError" || name === "OverconstrainedError") {
        onError("Microphone is not supported on this device.");
      } else {
        onError(String((e && e.message) || e));
      }
    }
  }
  const join = () => (kept + " " + segment).trim();
  function tick() {
    if (!analyser || !buf) return;
    const now = performance.now();
    if (audio && audio.state === "suspended") {
      runningSince = 0;
      if (!loggedSuspended) {
        loggedSuspended = true;
        console.warn("[voice-session] AudioContext suspended; attempting resume");
      }
      if (now - lastResumeAt >= 500) {
        lastResumeAt = now;
        try { void audio.resume().catch(() => {}); } catch (_) {}
      }
    } else if (audio && audio.state === "running") {
      if (!runningSince) runningSince = now;
      loggedSuspended = false;
    }

    analyser.getByteTimeDomainData(buf);
    let sum = 0; let nonCenter = false;
    for (const v of buf) { if (Math.abs(v - 128) > 0) nonCenter = true; sum += ((v - 128) / 128) ** 2; }
    if (nonCenter) heardAnyFrame = true;
    const rms = Math.sqrt(sum / buf.length); onLevel(rms);
    const tracks = stream ? stream.getAudioTracks() : [];
    const trackMutedOrSilent = tracks.length === 0 || tracks.every(t => t.muted || !t.enabled || t.readyState !== "live");
    if (
      state === "listening" &&
      !heardAnyFrame &&
      audio &&
      audio.state === "running" &&
      runningSince > 0 &&
      now - runningSince >= NO_AUDIO_MS &&
      trackMutedOrSilent
    ) {
      stop(); onError("Can't hear you. Check microphone permission."); return;
    }
    if (state === "listening" && now - startedAt >= MAX_MS) {
      if (join() || hasSpoken) send(); else stop(); return;
    }
    if (rms > VOICE_RMS) {
      hasSpoken = true;
      lastVoice = now;
      if (state === "thinking" || state === "replying") {   // user resumed: merge
        kept = join();
        segment = "";
        if (request) request.abort();
        request = null;
        stt.restart();
        startedAt = now;
        set("listening");
      } else if (state === "answered") {
        kept = segment = "";
        stt.restart();
        startedAt = now;
        set("listening");
      }
      return;
    }
    if (state === "listening" && (hasSpoken || join()) && now - lastVoice >= SILENCE_MS) send();
    else if ((state === "answered" || (state === "listening" && !hasSpoken && !join())) && now - lastVoice >= IDLE_MS) stop();
  }
  async function send() {
    set("thinking");
    const mine = request = new AbortController();
    try {
      if (typeof stt.flush === "function") {
        await stt.flush();
      }
      if (mine !== request || mine.signal.aborted) return;
      if (typeof stt.waitForPending === "function") {
        await stt.waitForPending();
      }
      if (mine !== request || mine.signal.aborted) return;
      kept = join(); segment = "";
      if (!kept) {
        request = null; hasSpoken = false;
        lastVoice = startedAt = performance.now();
        set("listening");
        return;
      }
      stt.restart();
      const reply = await ask(chatId, kept, mine.signal);
      if (mine !== request) return;           // cancelled: do not show, save or run actions
      set("replying"); await onReply(chatId, reply, mine.signal);
      if (mine !== request) return;
      request = null; hasSpoken = false; lastVoice = performance.now(); set("answered");
    } catch (e) { if (e.name !== "AbortError") { onError(String(e.message || e)); request = null; hasSpoken = false; lastVoice = performance.now(); set("answered"); } }
  }
  function stop() {
    clearInterval(timer); timer = null;
    if (request) request.abort(); request = null;
    try { stt.stop(); } catch (_) {}
    if (source) { try { source.disconnect(); } catch (_) {} source = null; }
    if (analyser) { try { analyser.disconnect(); } catch (_) {} analyser = null; }
    if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    if (audio && ownsAudio) { try { audio.close(); } catch (_) {} }
    audio = null; ownsAudio = false; set("off");
  }
  return { start, stop, get chatId() { return chatId; }, get state() { return state; } };
}

export { createVoiceSession };

