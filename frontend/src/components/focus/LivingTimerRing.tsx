'use client';

import React, { useEffect, useRef } from 'react';

// ============================================================================
// WebGL GLSL Shaders for True 3D Glassy Translucent Silk Ribbons
// ============================================================================
const VERTEX_SHADER_SRC = `
  precision highp float;

  // aUv.x = angle parameter u in [0, 2*PI], aUv.y = ribbon width v in [-1, 1]
  attribute vec2 aUv;

  uniform float uTime;
  uniform float uBreath;
  uniform float uBaseRadius;
  uniform float uHalfWidth;
  uniform float uFreqA;
  uniform float uAmpA;
  uniform float uFreqB;
  uniform float uAmpB;
  uniform float uTwistFreq;
  uniform float uTwistPhase;
  uniform float uSpeed;
  uniform float uDir;
  uniform float uPhaseOffset;
  uniform vec2 uTilt;
  uniform float uSpin;

  varying vec3 vNormal;
  varying vec2 vUv;
  varying float vDepth;
  varying float vCrest;

  vec3 evalRibbon(float u, float v) {
    float rot = uTime * uSpeed * uDir + uPhaseOffset;

    // Smooth organic asymmetrical 3D waves around the torus
    float waveA = sin(u * uFreqA + rot * 1.25) * uAmpA;
    float waveB = cos(u * uFreqB - rot * 0.85 + uPhaseOffset) * uAmpB;
    float waveC = sin(u * 1.0 + rot * 0.65 + uPhaseOffset * 1.7) * 0.010;

    float r = (uBaseRadius + waveA + waveB + waveC) * uBreath;
    float ang = u + rot * 0.32;

    float c = cos(ang);
    float s = sin(ang);

    // Centerline in 3D
    vec3 center = vec3(
      c * r * uTilt.x,
      s * r * uTilt.y,
      sin(u * 2.0 + rot * 0.9 + uPhaseOffset) * 0.14
    );

    // 3D twisting silk ribbon cross-section
    float twist = u * uTwistFreq + rot * 1.05 + uTwistPhase;
    vec3 radial = normalize(vec3(c * uTilt.x, s * uTilt.y, 0.0));
    vec3 zAxis = vec3(0.0, 0.0, 1.0);

    vec3 widthDir = cos(twist) * radial + sin(twist) * zAxis;
    vec3 bendNormal = -sin(twist) * radial + cos(twist) * zAxis;

    // Gentle 3D curved/cupped glass cross-section so Fresnel catches smooth liquid folds
    float cup = (1.0 - v * v) * 0.042;
    float dynamicWidth = uHalfWidth * (0.78 + 0.28 * sin(u * 2.0 - rot * 0.7 + uPhaseOffset));

    return center + widthDir * (v * dynamicWidth) + bendNormal * cup;
  }

  void main() {
    float u = aUv.x;
    float v = aUv.y;

    vec3 pos = evalRibbon(u, v);

    // Finite-difference tangent & bitangent for exact smooth 3D glass surface normal
    float epsU = 0.008;
    float epsV = 0.015;
    vec3 dU = evalRibbon(u + epsU, v) - evalRibbon(u - epsU, v);
    vec3 dV = evalRibbon(u, v + epsV) - evalRibbon(u, v - epsV);
    vec3 n = normalize(cross(dU, dV));

    // Gentle perspective projection scaled cleanly to fill the ring frame
    float persp = 1.0 / (2.35 - pos.z * 0.65);
    vec2 proj = pos.xy * persp * 2.54;
    float cs = cos(uSpin);
    float sn = sin(uSpin);
    proj = mat2(cs, -sn, sn, cs) * proj;

    vNormal = n;
    vUv = vec2(u / 6.2831853, v);
    vDepth = pos.z;
    vCrest = abs(sin(u * uTwistFreq + uTime * uSpeed * uDir * 1.05 + uTwistPhase));

    gl_Position = vec4(proj, pos.z * 0.25, 1.0);
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision highp float;

  uniform float uPresence;
  uniform float uIntensity;
  uniform float uIsDark;
  uniform float uAlphaMul;
  uniform float uDimmed;

  varying vec3 vNormal;
  varying vec2 vUv;
  varying float vDepth;
  varying float vCrest;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = vec3(0.0, 0.0, 1.0);

    // Two-sided Fresnel: crystal-clear when facing camera, luminous glass fold at grazing angles
    float ndotv = abs(dot(N, V));
    float fresnel = pow(1.0 - ndotv, 2.05);

    // Smooth anti-aliased ribbon borders + delicate luminous silk rim filament
    float edgeDist = abs(vUv.y);
    float edgeSoftMask = smoothstep(1.0, 0.88, edgeDist);
    float rimFilament = pow(smoothstep(0.64, 0.94, edgeDist), 2.4) * edgeSoftMask;

    // Two soft studio lights for silky 3D glass specular sheen
    vec3 L1 = normalize(vec3(-0.45, 0.68, 0.75));
    vec3 L2 = normalize(vec3(0.55, -0.52, 0.65));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float spec1 = pow(abs(dot(N, H1)), 18.0);
    float spec2 = pow(abs(dot(N, H2)), 14.0);
    float spec = spec1 * 0.72 + spec2 * 0.45;

    // Subtle internal silk caustics along the curved fold
    float silkSheen = smoothstep(0.15, 0.85, fresnel) * 0.65 + spec * 0.55;

    // Color deepens subtly with elapsed time (0 -> 60 min)
    float depthBoost = 0.80 + 0.26 * uIntensity;
    float dimMul = mix(1.0, 0.74, uDimmed);
    float master = uPresence * uAlphaMul * depthBoost * dimMul * edgeSoftMask;

    // Smooth fullness across ribbon width so bands feel lush & volumetric, never thin wireframes
    float bodyFill = smoothstep(1.0, 0.15, edgeDist);

    if (uIsDark > 0.5) {
      // DARK MODE exact hex palette:
      // Start (0 min): #294780 | 60 min (deep): #1A2F59 | Highlight & thin rim: #8AADE0
      vec3 darkStart = vec3(0.161, 0.278, 0.502);
      vec3 dark60    = vec3(0.102, 0.184, 0.349);
      vec3 darkRim   = vec3(0.541, 0.678, 0.878);

      vec3 ringBase = mix(darkStart, dark60, uIntensity);
      vec3 foldTone = mix(ringBase, darkStart * 1.25, clamp(fresnel * 0.95 + bodyFill * 0.22, 0.0, 1.0));
      vec3 col = mix(foldTone, darkRim, clamp(rimFilament * 0.78 + spec * 0.46, 0.0, 1.0));

      // Balanced for 3 clean full-thickness ribbons
      float alpha = (0.32 * bodyFill + 0.42 * fresnel + 0.36 * rimFilament + 0.18 * spec) * master;
      alpha = clamp(alpha, 0.0, 0.92);
      gl_FragColor = vec4(col * alpha, alpha);
    } else {
      // LIGHT MODE exact hex palette:
      // Start (0 min): #9EBAE8 | 60 min (deep): #213B5E | Highlight & thin rim: #8CB0E6
      vec3 lightStart = vec3(0.620, 0.729, 0.910);
      vec3 light60    = vec3(0.129, 0.231, 0.369);
      vec3 lightRim   = vec3(0.549, 0.690, 0.902);

      vec3 ringBase = mix(lightStart, light60, uIntensity);
      vec3 edgeTone = mix(lightRim, light60, 0.35 + 0.50 * uIntensity);

      float foldShade = clamp(fresnel * 1.10 + rimFilament * 0.82, 0.0, 1.0);
      vec3 col = mix(ringBase, edgeTone, foldShade * 0.85);
      col = mix(col, lightRim, clamp(rimFilament * 0.45 + spec * 0.35, 0.0, 0.55));

      // Balanced for 3 clean full-thickness ribbons
      float alpha = (0.24 * bodyFill + 0.46 * fresnel + 0.48 * rimFilament + 0.16 * spec) * master;
      alpha = clamp(alpha, 0.0, 0.94);
      gl_FragColor = vec4(col * alpha, alpha);
    }
  }
`;

// 3 clean, full-thickness 3D ribbons staying smoothly round while swirling
const RIBBON_SPECS = [
  {
    dir: 1.0,
    speed: 0.32,
    baseRadius: 0.63,
    halfWidth: 0.205,
    freqA: 2.0,
    ampA: 0.028,
    freqB: 3.0,
    ampB: 0.015,
    twistFreq: 2.0,
    twistPhase: 0.35,
    phaseOffset: 0.2,
    tilt: [1.012, 0.988] as [number, number],
    alphaMul: 1.0,
  },
  {
    dir: -1.0,
    speed: 0.26,
    baseRadius: 0.64,
    halfWidth: 0.195,
    freqA: 3.0,
    ampA: 0.024,
    freqB: 2.0,
    ampB: 0.017,
    twistFreq: 3.0,
    twistPhase: 2.25,
    phaseOffset: 2.1,
    tilt: [0.988, 1.012] as [number, number],
    alphaMul: 0.95,
  },
  {
    dir: 1.0,
    speed: 0.37,
    baseRadius: 0.62,
    halfWidth: 0.188,
    freqA: 2.0,
    ampA: 0.030,
    freqB: 3.0,
    ampB: 0.014,
    twistFreq: 2.0,
    twistPhase: 4.3,
    phaseOffset: 4.2,
    tilt: [1.008, 0.992] as [number, number],
    alphaMul: 0.92,
  },
];

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function buildRibbonMesh(uSegs = 168, vSegs = 22) {
  const verts: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= uSegs; i++) {
    const u = (i / uSegs) * Math.PI * 2;
    for (let j = 0; j <= vSegs; j++) {
      const v = (j / vSegs) * 2 - 1;
      verts.push(u, v);
    }
  }

  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  return {
    vertices: new Float32Array(verts),
    indices: new Uint16Array(indices),
  };
}

interface LivingTimerRingProps {
  status?: 'idle' | 'running' | 'paused';
  elapsedMs?: number;
  theme?: 'dark' | 'light';
  size?: number;
  dimmed?: boolean;
}

/**
 * LivingTimerRing
 * True 3D WebGL GLSL Glass/Silk Ribbon Timer Ring (60fps, zero external dependencies).
 * Drop directly into Focentia's React / Next.js timer screen.
 */
export function LivingTimerRing({
  status = 'idle',
  elapsedMs = 0,
  theme = 'dark',
  size = 340,
  dimmed = false,
}: LivingTimerRingProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animStateRef = useRef({
    phase: 2.4, // pleasing sculptural starting pose
    speedFactor: status === 'running' ? 1 : 0,
    presence: status === 'idle' ? 0 : 1,
    lastTime: 0,
    reducedMotion: false,
  });

  const propsRef = useRef({ status, elapsedMs, theme, size, dimmed });
  propsRef.current = { status, elapsedMs, theme, size, dimmed };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    animStateRef.current.reducedMotion = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      animStateRef.current.reducedMotion = e.matches;
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;

    const { vertices, indices } = buildRibbonMesh(168, 22);

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const aUvLoc = gl.getAttribLocation(program, 'aUv');
    const u = {
      time: gl.getUniformLocation(program, 'uTime'),
      breath: gl.getUniformLocation(program, 'uBreath'),
      baseRadius: gl.getUniformLocation(program, 'uBaseRadius'),
      halfWidth: gl.getUniformLocation(program, 'uHalfWidth'),
      freqA: gl.getUniformLocation(program, 'uFreqA'),
      ampA: gl.getUniformLocation(program, 'uAmpA'),
      freqB: gl.getUniformLocation(program, 'uFreqB'),
      ampB: gl.getUniformLocation(program, 'uAmpB'),
      twistFreq: gl.getUniformLocation(program, 'uTwistFreq'),
      twistPhase: gl.getUniformLocation(program, 'uTwistPhase'),
      speed: gl.getUniformLocation(program, 'uSpeed'),
      dir: gl.getUniformLocation(program, 'uDir'),
      phaseOffset: gl.getUniformLocation(program, 'uPhaseOffset'),
      tilt: gl.getUniformLocation(program, 'uTilt'),
      spin: gl.getUniformLocation(program, 'uSpin'),
      presence: gl.getUniformLocation(program, 'uPresence'),
      intensity: gl.getUniformLocation(program, 'uIntensity'),
      isDark: gl.getUniformLocation(program, 'uIsDark'),
      alphaMul: gl.getUniformLocation(program, 'uAlphaMul'),
      dimmed: gl.getUniformLocation(program, 'uDimmed'),
    };

    let rafId = 0;

    const renderFrame = (now: number) => {
      if (document.hidden) {
        animStateRef.current.lastTime = now;
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const { status: st, elapsedMs: el, theme: th, size: s, dimmed: isDimmed } = propsRef.current;
      const isDark = th === 'dark';
      const state = animStateRef.current;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.round(s * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      gl.viewport(0, 0, px, px);

      const dt = state.lastTime ? Math.min((now - state.lastTime) / 1000, 0.05) : 0.016;
      state.lastTime = now;

      // Smooth velocity ease-out when paused, smooth start when running
      const targetSpeed = st === 'running' && !state.reducedMotion ? 1 : 0;
      state.speedFactor += (targetSpeed - state.speedFactor) * Math.min(1, dt * 3.5);

      if (st === 'idle') {
        state.presence = Math.max(0, state.presence - dt / 0.7);   // fades out in 0.7 s on Reset or Save
      } else {
        state.presence = Math.min(1, state.presence + dt / 2.5);   // grows in over 2.5 s on Start
      }

      state.phase += dt * state.speedFactor;

      const intensity = Math.min(1, Math.max(0, el / (60 * 60 * 1000)));
      const breath =
        st === 'running' && !state.reducedMotion
          ? 1.0 + Math.sin(state.phase * 1.1) * 0.008
          : 1.0;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (state.presence > 0.005) {
        gl.useProgram(program);
        gl.enable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        if (isDark) {
          // Premultiplied luminous additive glass blend in Dark mode
          gl.blendFunc(gl.ONE, gl.ONE);
        } else {
          // Premultiplied frosted glass blend in Light mode (zero dark edge fringe)
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }

        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.enableVertexAttribArray(aUvLoc);
        gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);

        gl.uniform1f(u.time, state.phase);
        gl.uniform1f(u.spin, state.phase * 0.262);   // one full turn in about 24 seconds
        gl.uniform1f(u.breath, breath);
        const p = state.presence;
        gl.uniform1f(u.presence, p * p * (3 - 2 * p));
        gl.uniform1f(u.intensity, intensity);
        gl.uniform1f(u.isDark, isDark ? 1.0 : 0.0);
        gl.uniform1f(u.dimmed, isDimmed ? 1.0 : 0.0);

        for (let i = 0; i < RIBBON_SPECS.length; i++) {
          const r = RIBBON_SPECS[i];
          gl.uniform1f(u.baseRadius, r.baseRadius);
          gl.uniform1f(u.halfWidth, r.halfWidth);
          gl.uniform1f(u.freqA, r.freqA);
          gl.uniform1f(u.ampA, r.ampA);
          gl.uniform1f(u.freqB, r.freqB);
          gl.uniform1f(u.ampB, r.ampB);
          gl.uniform1f(u.twistFreq, r.twistFreq);
          gl.uniform1f(u.twistPhase, r.twistPhase);
          gl.uniform1f(u.speed, r.speed);
          gl.uniform1f(u.dir, r.dir);
          gl.uniform1f(u.phaseOffset, r.phaseOffset);
          gl.uniform2f(u.tilt, r.tilt[0], r.tilt[1]);
          gl.uniform1f(u.alphaMul, r.alphaMul);

          gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <div
      className="relative flex items-center justify-center select-none pointer-events-none"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {/* Pure 3D WebGL Glassy Silk Ribbon Canvas (no outer fog/smoke halo) */}
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="relative z-10 block"
      />
    </div>
  );
}
