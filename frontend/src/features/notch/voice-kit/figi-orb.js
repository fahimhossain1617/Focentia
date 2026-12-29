// From Voice_Orb.html. Motion unchanged. Ring 90%, live video inside, microphone supplied by the app.
function createFigiOrb(canvas, opts) {
      const LIGHT = !!(opts && opts.light);
            const ctx = canvas.getContext("2d");

      

      // Permanently locked settings
      const CONFIG = {
        count: 4500,
        reach: 1.00,
        speed: 0.8,
        swirl: 1.00,
        orbScale: 90
      };

      const THEME = {
        coreInner: "#020714",
        coreMid: "#051a42",
        coreRimFill: "#0d4396",
        vignetteEdge: "rgba(3, 14, 42, 0.56)",
        vignetteTint: "rgba(56, 158, 255, 0.34)",
        corona: ["rgba(29, 114, 242, 0.24)", "rgba(12, 48, 138, 0.09)", "rgba(0, 0, 0, 0)"],
        rimOuter: "rgba(37, 132, 255, 0.52)",
        rimMid: "#3b9eff",
        rimBright: "#9ee5ff",
        rimCore: "#e6f8ff",
        sprites: [
          ["#e6f8ff", "#6cc8ff", "rgba(37, 99, 235, 0)"],
          ["#9cd9ff", "#2f8cff", "rgba(29, 78, 216, 0)"],
          ["#57a0ff", "#1c5cd4", "rgba(15, 36, 112, 0)"],
          ["#386ee0", "#143494", "rgba(8, 18, 60, 0)"]
        ]
      };

      if (LIGHT) Object.assign(THEME, {
        corona: ["rgba(74,108,155,0.22)", "rgba(210,224,242,0.20)", "rgba(210,224,242,0)"],
        rimOuter: "rgba(74,108,155,0.35)", rimMid: "#4a6c9b", rimBright: "#3a67b0", rimCore: "#223a5e",
        sprites: [["#223a5e","#3a67b0","rgba(58,103,176,0)"], ["#2c4a78","#4a6c9b","rgba(74,108,155,0)"],
                  ["#3a67b0","#6f93c4","rgba(111,147,196,0)"], ["#6f93c4","#a9c0e2","rgba(169,192,226,0)"]]
      });

      const state = {
        micActive: false,
        micAttempted: false,
        speaking: false,
        externalLevel: null,
        voiceLevel: 0,
        prevVoiceLevel: 0,
        beatEnergy: 0,
        pulseEnergy: 0,
        time: 0,
        width: 0,
        height: 0,
        dpr: 1,
        cx: 0,
        cy: 0,
        baseOrbRadius: 120
      };

      const pointer = {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        active: false
      };

      // Deterministic 2D gradient noise for smooth ambient flow
      const PERM = new Uint8Array(512);
      const GRAD = [
        [1, 1], [-1, 1], [1, -1], [-1, -1],
        [1, 0], [-1, 0], [0, 1], [0, -1]
      ];
      (function initNoise() {
        const p = new Uint8Array(256);
        for (let i = 0; i < 256; i++) p[i] = i;
        let seed = 4219;
        for (let i = 255; i > 0; i--) {
          seed = (seed * 16807) % 2147483647;
          const j = seed % (i + 1);
          const tmp = p[i];
          p[i] = p[j];
          p[j] = tmp;
        }
        for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
      })();

      function fade(t) {
        return t * t * t * (t * (t * 6 - 15) + 10);
      }

      function noise2D(x, y) {
        const xi = Math.floor(x) & 255;
        const yi = Math.floor(y) & 255;
        const xf = x - Math.floor(x);
        const yf = y - Math.floor(y);

        const u = fade(xf);
        const v = fade(yf);

        const aa = PERM[PERM[xi] + yi] & 7;
        const ab = PERM[PERM[xi] + yi + 1] & 7;
        const ba = PERM[PERM[xi + 1] + yi] & 7;
        const bb = PERM[PERM[xi + 1] + yi + 1] & 7;

        const x1 =
          (GRAD[aa][0] * xf + GRAD[aa][1] * yf) * (1 - u) +
          (GRAD[ba][0] * (xf - 1) + GRAD[ba][1] * yf) * u;
        const x2 =
          (GRAD[ab][0] * xf + GRAD[ab][1] * (yf - 1)) * (1 - u) +
          (GRAD[bb][0] * (xf - 1) + GRAD[bb][1] * (yf - 1)) * u;

        return x1 * (1 - v) + x2 * v;
      }

      // Crisp micro-stardust glow sprites
      const sprites = THEME.sprites.map(([c0, c1, c2]) => {
        const size = 14;
        const off = document.createElement("canvas");
        off.width = size;
        off.height = size;
        const octx = off.getContext("2d");
        const half = size / 2;
        const grad = octx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0, c0);
        grad.addColorStop(0.36, c1);
        grad.addColorStop(1, c2);
        octx.fillStyle = grad;
        octx.fillRect(0, 0, size, size);
        return off;
      });

      // The app owns the microphone. Feed loudness with setLevel().
      function getMicLevel() { return null; }

      function computeVoiceEnvelope(t) {
        if (state.externalLevel !== null) {
          return Math.max(0, Math.min(1, state.externalLevel));
        }
        const micLvl = getMicLevel();
        if (micLvl !== null) {
          return Math.max(0.02, micLvl);
        }
        if (state.speaking) {
          const phraseGate = Math.max(0, Math.sin(t * 1.35) * 0.55 + 0.58);
          const syllable =
            0.45 * Math.sin(t * 6.8) +
            0.32 * Math.sin(t * 11.3 + 1.2) +
            0.23 * Math.sin(t * 4.1 - 0.7);
          return Math.min(1, Math.max(0.14, phraseGate * (0.52 + 0.48 * syllable)));
        }
        return 0.04 + 0.03 * Math.sin(t * 1.6);
      }

      function updateBeatEnvelope(rawLevel, dt) {
        state.prevVoiceLevel = state.voiceLevel;
        state.voiceLevel += (rawLevel - state.voiceLevel) * Math.min(1, 0.22 * dt);

        const rise = Math.max(0, state.voiceLevel - state.prevVoiceLevel);
        const reactiveActive = state.micActive || state.speaking || state.externalLevel !== null;
        const isAudible = state.voiceLevel > 0.085;
        const beatTarget = reactiveActive && isAudible
          ? Math.min(1, (state.voiceLevel - 0.06) * 0.85 + rise * 4.8)
          : 0;

        if (beatTarget > state.beatEnergy) {
          state.beatEnergy += (beatTarget - state.beatEnergy) * Math.min(1, 0.34 * dt);
        } else {
          state.beatEnergy *= Math.pow(0.90, dt);
        }
        if (state.beatEnergy < 0.004) state.beatEnergy = 0;
      }

      const particles = [];

      function getOrbRadius() {
        return state.baseOrbRadius * (CONFIG.orbScale / 100);
      }

      function getAuraReach(orbR) {
        return orbR * (CONFIG.reach + state.beatEnergy * 0.26 + state.pulseEnergy * 0.32);
      }

      function spawnParticle(p, scatterAge) {
        const orbR = getOrbRadius();
        const angle = Math.random() * Math.PI * 2;
        const isRimMist = Math.random() < 0.34;
        const radialOffset = isRimMist
          ? (Math.random() - 0.1) * 6
          : (Math.random() - 0.15) * 4;
        const r = orbR + radialOffset;

        p.x = state.cx + Math.cos(angle) * r;
        p.y = state.cy + Math.sin(angle) * r;
        p.isRimMist = isRimMist;
        p.speedFactor = isRimMist
          ? 0.18 + Math.random() * 0.34
          : 0.45 + Math.random() * 0.85;
        p.size = isRimMist
          ? 1.25 + Math.random() * 1.45
          : 1.45 + Math.random() * 2.15;
        p.maxLife = isRimMist
          ? 48 + Math.random() * 62
          : 95 + Math.random() * 135;
        p.life = scatterAge ? Math.random() * p.maxLife : 0;
        p.twinklePhase = Math.random() * Math.PI * 2;
        p.twinkleSpeed = 0.05 + Math.random() * 0.09;
        p.spriteIdx = Math.random() < 0.22 ? 0 : Math.random() < 0.55 ? 1 : Math.random() < 0.82 ? 2 : 3;
        p.driftSign = Math.random() < 0.5 ? 1 : -1;
        return p;
      }

      function initParticles() {
        particles.length = 0;
        for (let i = 0; i < CONFIG.count; i++) {
          particles.push(spawnParticle({}, true));
        }
      }

      function updateParticles(dt) {
        const orbR = getOrbRadius();
        // G5: Voice raises both particle speed and outward reach in flat 2D
        const auraReach = getAuraReach(orbR) * (1 + state.beatEnergy * 0.32 + state.pulseEnergy * 0.20);
        const speedMul = CONFIG.speed * dt;
        const swirlAmt = CONFIG.swirl;
        const t = state.time;
        const noiseScale = 0.0068;

        const targetVoice = computeVoiceEnvelope(t);
        updateBeatEnvelope(targetVoice, dt);
        const voiceBoost = 1 + state.beatEnergy * 0.85 + state.pulseEnergy * 1.55;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.life += dt;

          const dx = p.x - state.cx;
          const dy = p.y - state.cy;
          const dist = Math.hypot(dx, dy) || 1;
          const nx = dx / dist;
          const ny = dy / dist;
          const angle = Math.atan2(dy, dx);

          const distFromRim = Math.max(0, dist - orbR);
          const distRatio = Math.min(1.2, distFromRim / Math.max(40, auraReach));

          const sx = p.x * noiseScale;
          const sy = p.y * noiseScale;
          const eps = 0.09;
          const n1 = noise2D(sx + t * 0.16, sy + eps + t * 0.11);
          const n2 = noise2D(sx + t * 0.16, sy - eps + t * 0.11);
          const n3 = noise2D(sx + eps + t * 0.16, sy + t * 0.11);
          const n4 = noise2D(sx - eps + t * 0.16, sy + t * 0.11);

          const curlX = (n1 - n2) / (2 * eps);
          const curlY = -(n3 - n4) / (2 * eps);

          const voiceLobe =
            0.55 +
            0.28 * Math.sin(angle * 3 + t * 1.35) +
            0.22 * Math.cos(angle * 5 - t * 1.85) +
            0.18 * Math.sin(angle * 7 + t * 2.4);

          const slowDown = Math.max(0.18, 1 - distRatio * 0.72);
          const beatWave = state.beatEnergy > 0.01
            ? Math.sin(distRatio * Math.PI * 2.2 - t * 6.5) * 0.5 + 0.5
            : 0;
          const beatPush = state.beatEnergy * (0.28 + beatWave * 0.42);
          const radialOut = (0.58 + 0.56 * voiceLobe + beatPush) * p.speedFactor * voiceBoost * slowDown;

          const swirlRamp = Math.min(1, distFromRim / (orbR * 0.35));
          let vx = nx * radialOut + curlX * swirlAmt * 0.85 * swirlRamp * slowDown;
          let vy = ny * radialOut + curlY * swirlAmt * 0.85 * swirlRamp * slowDown;

          const tangent = 0.18 * swirlAmt * (1 - distRatio * 0.6);
          vx += -ny * tangent * p.driftSign;
          vy += nx * tangent * p.driftSign;

          if (pointer.active) {
            const pdx = p.x - pointer.x;
            const pdy = p.y - pointer.y;
            const pDistSq = pdx * pdx + pdy * pdy;
            const influenceR = 115;
            if (pDistSq < influenceR * influenceR && pDistSq > 1) {
              const pDist = Math.sqrt(pDistSq);
              const force = (1 - pDist / influenceR) * 1.4;
              vx += (pdx / pDist) * force * 0.75 + pointer.vx * force * 0.06;
              vy += (pdy / pDist) * force * 0.75 + pointer.vy * force * 0.06;
            }
          }

          p.x += vx * speedMul;
          p.y += vy * speedMul;

          if (p.life >= p.maxLife || distRatio >= 1.06 || dist < orbR * 0.9) {
            spawnParticle(p, false);
          }
        }

        if (state.pulseEnergy > 0.001) {
          state.pulseEnergy *= Math.pow(0.91, dt);
        } else {
          state.pulseEnergy = 0;
        }
      }

      function prewarmSimulation() {
        initParticles();
        for (let step = 0; step < 140; step++) {
          state.time += 0.016;
          updateParticles(1.1);
        }
      }

      function drawScene() {
        const orbR = getOrbRadius();
        const auraReach = getAuraReach(orbR);
        // Orb and glowing side ring stay completely fixed and perfectly circular
        const r = orbR;

        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(0, 0, state.width, state.height);

        // Soft ambient blue corona around the orb
        const coronaRadius = r + auraReach * 0.95;
        const coronaGrad = ctx.createRadialGradient(state.cx, state.cy, r * 0.88, state.cx, state.cy, coronaRadius);
        coronaGrad.addColorStop(0, THEME.corona[0]);
        coronaGrad.addColorStop(0.5, THEME.corona[1]);
        coronaGrad.addColorStop(1, THEME.corona[2]);
        ctx.fillStyle = coronaGrad;
        ctx.beginPath();
        ctx.arc(state.cx, state.cy, coronaRadius, 0, Math.PI * 2);
        ctx.fill();

        // Fine luminous stardust aura with subtle voice beat
        ctx.globalCompositeOperation = LIGHT ? "source-over" : "lighter";
        const beatLift = 1 + state.beatEnergy * 0.28 + state.pulseEnergy * 0.25;
        const beatSize = 1 + state.beatEnergy * 0.16;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const dx = p.x - state.cx;
          const dy = p.y - state.cy;
          const distFromRim = Math.hypot(dx, dy) - r;
          if (distFromRim < -2) continue;

          const distRatio = Math.min(1, Math.max(0, distFromRim / Math.max(40, auraReach)));
          const lifeProgress = p.life / p.maxLife;
          const fadeIn = Math.min(1, lifeProgress * 7.0);
          const lifeFade = Math.pow(1 - lifeProgress, 1.15);
          const distFade = Math.pow(1 - distRatio, 1.55);
          const twinkle = 0.72 + 0.28 * Math.sin(p.twinklePhase + state.time * 60 * p.twinkleSpeed);
          const alpha = Math.min(1, fadeIn * lifeFade * distFade * twinkle * (p.isRimMist ? 0.92 : 0.88) * beatLift);

          if (alpha <= 0.014) continue;

          let spriteIdx = p.spriteIdx;
          if (distRatio < 0.16) {
            spriteIdx = Math.min(spriteIdx, 1);
          } else if (distRatio > 0.52) {
            spriteIdx = Math.max(spriteIdx, 2);
          }

          // G5: Flat 2D particles — zero z depth, zero perspective shrinking; fade cleanly via alpha
          const drawSize = p.size * beatSize * state.sizeBoost;
          ctx.globalAlpha = alpha;
          ctx.drawImage(
            sprites[spriteIdx],
            p.x - drawSize * 0.5,
            p.y - drawSize * 0.5,
            drawSize,
            drawSize
          );
        }
        ctx.globalAlpha = 1;

        // Hole for the live Figi video, which sits UNDER this canvas
        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath(); ctx.arc(state.cx, state.cy, r - 0.5, 0, Math.PI * 2);
        ctx.fillStyle = "#000000"; ctx.fill();
        ctx.restore();

        // Fixed, perfectly circular glowing eclipse rim
        ctx.save();
        ctx.globalCompositeOperation = LIGHT ? "source-over" : "lighter";

        ctx.beginPath();
        ctx.arc(state.cx, state.cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = THEME.rimOuter;
        ctx.lineWidth = 6.5;
        ctx.shadowColor = THEME.rimMid;
        ctx.shadowBlur = 22;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(state.cx, state.cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = THEME.rimMid;
        ctx.lineWidth = 2.8;
        ctx.shadowColor = THEME.rimBright;
        ctx.shadowBlur = 11;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(state.cx, state.cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = THEME.rimCore;
        ctx.lineWidth = 1.25;
        ctx.shadowColor = THEME.rimBright;
        ctx.shadowBlur = 5;
        ctx.stroke();

        ctx.restore();
      }

      function resize() {
        state.dpr = Math.min(window.devicePixelRatio || 1, 2);
        state.width = 600; state.height = 600;
        canvas.width = 600 * state.dpr; canvas.height = 600 * state.dpr;
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        state.cx = 300; state.cy = 300;
        state.baseOrbRadius = 129;
        const shown = canvas.clientWidth || 600;
        state.sizeBoost = shown < 360 ? 1.6 : 1;
      }

      function triggerPulse() {
        state.pulseEnergy = 0.85;
        const burstCount = Math.min(240, Math.floor(particles.length * 0.06));
        for (let i = 0; i < burstCount; i++) {
          const idx = Math.floor(Math.random() * particles.length);
          const p = spawnParticle(particles[idx], false);
          p.spriteIdx = Math.random() < 0.6 ? 0 : 1;
          p.speedFactor *= 1.3;
        }
      }

      let rafId = null;
      let lastTs = 0;
      function loop(ts) {
        if (!lastTs) lastTs = ts;
        const rawDt = Math.min(0.05, (ts - lastTs) / 1000);
        lastTs = ts;

        state.time += rawDt;
        updateParticles(rawDt * 60);
        drawScene();
        rafId = window.requestAnimationFrame(loop);
      }

      // Pointer / finger wake, same forces as the original. Canvas has pointer-events:none.
      function toStage(e) { const b = canvas.getBoundingClientRect(); const k = 600 / b.width;
        return [(e.clientX - b.left) * k, (e.clientY - b.top) * k]; }
      function move(e) { const [x, y] = toStage(e); pointer.vx = pointer.active ? x - pointer.x : 0;
        pointer.vy = pointer.active ? y - pointer.y : 0; pointer.x = x; pointer.y = y;
        pointer.active = x >= 0 && x <= 600 && y >= 0 && y <= 600; }
      function down(e) { move(e); if (pointer.active) triggerPulse(); }
      function up(e) { if (e.pointerType === "touch") pointer.active = false; }
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerdown", down);
      window.addEventListener("pointerup", up);

      resize(); prewarmSimulation(); drawScene();
      rafId = window.requestAnimationFrame(loop);
      return {
        setLevel(l) { state.externalLevel = l === null ? null : Math.max(0, Math.min(1, l)); },
        destroy() { cancelAnimationFrame(rafId); window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerdown", down); window.removeEventListener("pointerup", up); }
      };
    }

export { createFigiOrb };

