'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export const MAX_GLOW_GRADIENT_LIGHT = 'linear-gradient(90deg, #7CC8FF, #94A9FF, #C3AEFF)';
export const MAX_GLOW_GRADIENT_DARK = 'linear-gradient(90deg, #38BDF8, #6C8CFF, #A78BFA)';

const EXISTING_TEXT_GLOW_DURATION_MS = 2500;
const FADE_IN_MS = 450;
const FADE_OUT_MS = 650;
const FADE_OUT_SETTLE_MS = 660;
const REDUCED_MOTION_TIME = 1.2;

type RgbVec3 = readonly [number, number, number];

interface GlowPalette {
  c1: RgbVec3;
  c2: RgbVec3;
  c3: RgbVec3;
  strength: number;
}

const LIGHT_PALETTE: GlowPalette = {
  c1: [124 / 255, 200 / 255, 255 / 255], // #7CC8FF
  c2: [148 / 255, 169 / 255, 255 / 255], // #94A9FF
  c3: [195 / 255, 174 / 255, 255 / 255], // #C3AEFF
  strength: 0.75,
};

const DARK_PALETTE: GlowPalette = {
  c1: [56 / 255, 189 / 255, 248 / 255], // #38BDF8
  c2: [108 / 255, 140 / 255, 255 / 255], // #6C8CFF
  c3: [167 / 255, 139 / 255, 250 / 255], // #A78BFA
  strength: 0.60,
};

const VERTEX_SHADER_SOURCE = `#version 300 es
out vec2 uv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;
in vec2 uv;
uniform float time;
uniform float power;
uniform vec3 c1; uniform vec3 c2; uniform vec3 c3; uniform float strength;
out vec4 fragColor;

float grain(vec2 p) {
  return fract(52.982 * fract(dot(p, vec2(0.06711,0.00584))));
}

void main(){
  float t = time * 0.75;
  float x = uv.x;
  float y = uv.y;
  float edge = pow(abs(x * 2.0 - 1.0), 3.0);
  float z = y / (0.27 + edge * 0.5 + power * 0.10);
  float flute = fract(uv.x * 64.0 + y * (2.9 * x - 1.45)) - 0.5;
  float lens = flute / sqrt(0.35 - flute * flute);
  float a = x * 7.0 + 1.25 * sin(x * 3.2 + t) + 0.15 * lens;
  float v = z * 2.3 - a - 0.95 * sin(1.7 * a - t - z) + sin(t) * 2.2;
  float f = 0.5 + 0.5 * cos(v * 2.0);
  float shine = pow(f, 7.0) * (0.4 + 0.3 * cos(a + 1.6 * t));
  float light = 0.23 + f * 0.72 + shine + 0.085 * lens;
  light *= exp(-z * 1.72) * (1.4 + power * 0.84);
  float k = clamp(x + 0.18 * sin(t * 0.6), 0.0, 1.0);
  vec3 c = mix(mix(c1, c2, smoothstep(0.0,0.5,k)), c3, smoothstep(0.5,1.0,k));
  float alpha = (1.0 - exp(-light * 1.35)) * (1.0 - smoothstep(0.18, 0.79, y));
  alpha *= 1.0 - 0.56 * smoothstep(0.055, 0.25, y);
  alpha += (grain(gl_FragCoord.xy)-0.5) * 0.12 * smoothstep(0.0,0.18,alpha);
  fragColor = vec4(c, clamp(alpha,0.0,1.0) * strength);
}`;

function detectIsDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  const html = document.documentElement;
  const body = document.body;

  const htmlAttr = html.getAttribute('data-theme');
  if (htmlAttr === 'dark') return true;
  if (htmlAttr === 'light') return false;

  const bodyAttr = body?.getAttribute('data-theme');
  if (bodyAttr === 'dark') return true;
  if (bodyAttr === 'light') return false;

  if (html.classList.contains('dark') || body?.classList.contains('dark')) return true;
  if (html.classList.contains('light') || body?.classList.contains('light')) return false;

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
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

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

export interface GloryMaxGlowState {
  glowVisible: boolean;
  onMaxChosen: (hasExistingText: boolean) => void;
  onDefaultChosen: () => void;
  onUserTyping: () => void;
  onSend: () => void;
  onVoiceListening: (listening: boolean) => void;
  onResetChat: () => void;
}

export function useGloryMaxGlowState(): GloryMaxGlowState {
  const [glowVisible, setGlowVisible] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  const onMaxChosen = useCallback(
    (hasExistingText: boolean) => {
      clearTimer();
      setGlowVisible(true);
      if (hasExistingText) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setGlowVisible(false);
        }, EXISTING_TEXT_GLOW_DURATION_MS);
      }
    },
    [clearTimer]
  );

  const onDefaultChosen = useCallback(() => {
    clearTimer();
    setGlowVisible(false);
  }, [clearTimer]);

  const onUserTyping = useCallback(() => {
    clearTimer();
    setGlowVisible((prev) => (prev ? false : prev));
  }, [clearTimer]);

  const onSend = useCallback(() => {
    clearTimer();
    setGlowVisible(false);
  }, [clearTimer]);

  const onVoiceListening = useCallback(
    (listening: boolean) => {
      if (listening) {
        clearTimer();
        setGlowVisible(false);
      }
    },
    [clearTimer]
  );

  const onResetChat = useCallback(() => {
    clearTimer();
    setGlowVisible(false);
  }, [clearTimer]);

  return {
    glowVisible,
    onMaxChosen,
    onDefaultChosen,
    onUserTyping,
    onSend,
    onVoiceListening,
    onResetChat,
  };
}

export interface GloryMaxGlowProps {
  visible: boolean;
  className?: string;
}

interface UniformLocations {
  time: WebGLUniformLocation | null;
  power: WebGLUniformLocation | null;
  c1: WebGLUniformLocation | null;
  c2: WebGLUniformLocation | null;
  c3: WebGLUniformLocation | null;
  strength: WebGLUniformLocation | null;
}

export function GloryMaxGlow({ visible, className }: GloryMaxGlowProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fallbackRef = useRef<HTMLSpanElement | null>(null);

  const [useFallback, setUseFallback] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => detectIsDarkTheme());

  const visibleRef = useRef(visible);
  const wasVisibleRef = useRef(false);
  const isDarkRef = useRef(isDark);
  const reducedMotionRef = useRef(false);
  const inViewRef = useRef(true);
  const contextLostRef = useRef(false);

  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const vaoRef = useRef<WebGLVertexArrayObject | null>(null);
  const uniformsRef = useRef<UniformLocations | null>(null);

  const rafRef = useRef<number | null>(null);
  const timeRef = useRef(0);
  const lastNowRef = useRef(0);
  const fadeOutUntilRef = useRef(0);

  const drawFrameRef = useRef<((overrideTime?: number) => void) | null>(null);
  const syncLoopRef = useRef<(() => void) | null>(null);

  // Observe theme changes on <html>, <body>, and prefers-color-scheme.
  useEffect(() => {
    const updateTheme = () => {
      const dark = detectIsDarkTheme();
      isDarkRef.current = dark;
      setIsDark((prev) => (prev === dark ? prev : dark));
      if (reducedMotionRef.current) {
        drawFrameRef.current?.(REDUCED_MOTION_TIME);
      } else if (visibleRef.current || performance.now() < fadeOutUntilRef.current) {
        drawFrameRef.current?.();
      }
    };

    updateTheme();

    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(updateTheme)
        : null;
    if (observer && typeof document !== 'undefined') {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      if (document.body) {
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-theme', 'class'],
        });
      }
    }

    const colorMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    colorMq?.addEventListener?.('change', updateTheme);

    return () => {
      observer?.disconnect();
      colorMq?.removeEventListener?.('change', updateTheme);
    };
  }, []);

  // Initialize WebGL2 pipeline and observers once (until fallback triggers).
  useEffect(() => {
    if (useFallback) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        premultipliedAlpha: false,
        alpha: true,
        antialias: false,
        depth: false,
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      setUseFallback(true);
      return;
    }

    const program = createProgram(gl);
    if (!program) {
      setUseFallback(true);
      return;
    }

    const vao = gl.createVertexArray();
    const uniforms: UniformLocations = {
      time: gl.getUniformLocation(program, 'time'),
      power: gl.getUniformLocation(program, 'power'),
      c1: gl.getUniformLocation(program, 'c1'),
      c2: gl.getUniformLocation(program, 'c2'),
      c3: gl.getUniformLocation(program, 'c3'),
      strength: gl.getUniformLocation(program, 'strength'),
    };

    glRef.current = gl;
    programRef.current = program;
    vaoRef.current = vao;
    uniformsRef.current = uniforms;

    const stopLoop = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastNowRef.current = 0;
    };

    const drawFrame = (overrideTime?: number) => {
      const ctx = glRef.current;
      const prog = programRef.current;
      const u = uniformsRef.current;
      if (!ctx || !prog || !u || contextLostRef.current) return;
      if (canvas.width <= 0 || canvas.height <= 0) return;

      const palette = isDarkRef.current ? DARK_PALETTE : LIGHT_PALETTE;
      const tVal = overrideTime !== undefined ? overrideTime : timeRef.current;

      ctx.viewport(0, 0, canvas.width, canvas.height);
      ctx.clearColor(0, 0, 0, 0);
      ctx.clear(ctx.COLOR_BUFFER_BIT);

      ctx.useProgram(prog);
      if (vaoRef.current) {
        ctx.bindVertexArray(vaoRef.current);
      }

      if (u.time) ctx.uniform1f(u.time, tVal);
      if (u.power) ctx.uniform1f(u.power, 0.0);
      if (u.c1) ctx.uniform3f(u.c1, palette.c1[0], palette.c1[1], palette.c1[2]);
      if (u.c2) ctx.uniform3f(u.c2, palette.c2[0], palette.c2[1], palette.c2[2]);
      if (u.c3) ctx.uniform3f(u.c3, palette.c3[0], palette.c3[1], palette.c3[2]);
      if (u.strength) ctx.uniform1f(u.strength, palette.strength);

      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
    };

    drawFrameRef.current = drawFrame;

    const shouldRunLoop = (now: number) => {
      if (contextLostRef.current) return false;
      if (reducedMotionRef.current) return false;
      if (typeof document !== 'undefined' && document.hidden) return false;
      if (!inViewRef.current) return false;
      return visibleRef.current || now < fadeOutUntilRef.current;
    };

    const tick = (now: number) => {
      rafRef.current = null;
      if (!shouldRunLoop(now)) {
        lastNowRef.current = 0;
        return;
      }

      if (lastNowRef.current > 0) {
        const dt = Math.min(0.1, Math.max(0, (now - lastNowRef.current) * 0.001));
        timeRef.current += dt * 0.5;
      }
      lastNowRef.current = now;

      drawFrame();
      rafRef.current = window.requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      const now = performance.now();
      if (reducedMotionRef.current) {
        stopLoop();
        drawFrame(REDUCED_MOTION_TIME);
        return;
      }
      if (shouldRunLoop(now)) {
        if (rafRef.current === null) {
          lastNowRef.current = 0;
          rafRef.current = window.requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    syncLoopRef.current = syncLoop;

    const updateSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.round(rect.width * dpr));
      const nextH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);

      if (reducedMotionRef.current) {
        drawFrame(REDUCED_MOTION_TIME);
      } else if (visibleRef.current || performance.now() < fadeOutUntilRef.current) {
        drawFrame();
      }
    };

    const motionMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    reducedMotionRef.current = Boolean(motionMq?.matches);

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      syncLoop();
    };
    motionMq?.addEventListener?.('change', onMotionChange);

    const onVisibilityChange = () => {
      syncLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLostRef.current = true;
      stopLoop();
    };
    const onContextRestored = () => {
      contextLostRef.current = false;
      syncLoop();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    resizeObserver?.observe(canvas);

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (entry) {
                inViewRef.current = entry.isIntersecting;
                syncLoop();
              }
            },
            { threshold: 0 }
          )
        : null;
    intersectionObserver?.observe(canvas);

    updateSize();
    syncLoop();

    return () => {
      stopLoop();
      drawFrameRef.current = null;
      syncLoopRef.current = null;
      motionMq?.removeEventListener?.('change', onMotionChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();

      if (vaoRef.current) {
        gl.deleteVertexArray(vaoRef.current);
        vaoRef.current = null;
      }
      if (programRef.current) {
        gl.deleteProgram(programRef.current);
        programRef.current = null;
      }
      glRef.current = null;
      uniformsRef.current = null;
    };
  }, [useFallback]);

  // React to visibility changes for fade-in / fade-out and RAF gating.
  useEffect(() => {
    const prev = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    visibleRef.current = visible;

    if (visible) {
      fadeOutUntilRef.current = 0;
    } else if (prev) {
      fadeOutUntilRef.current = performance.now() + FADE_OUT_SETTLE_MS;
    }

    if (!useFallback) {
      syncLoopRef.current?.();
    }
  }, [visible, useFallback]);

  const baseStyle: React.CSSProperties = {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100px',
    zIndex: -1,
    pointerEvents: 'none',
    borderRadius: 'inherit',
    overflow: 'hidden',
    transition: visible
      ? `opacity ${FADE_IN_MS}ms ease-out`
      : `opacity ${FADE_OUT_MS}ms ease-in-out`,
  };

  if (useFallback) {
    return (
      <span
        ref={fallbackRef}
        className={className}
        data-fallback=""
        data-on={visible ? '' : undefined}
        aria-hidden="true"
        style={{
          ...baseStyle,
          display: 'block',
          opacity: visible ? (isDark ? 0.6 : 0.75) : 0,
          background: isDark ? MAX_GLOW_GRADIENT_DARK : MAX_GLOW_GRADIENT_LIGHT,
          maskImage: 'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 92%)',
          WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0) 92%)',
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className={className}
      data-on={visible ? '' : undefined}
      aria-hidden="true"
      style={{
        ...baseStyle,
        opacity: visible ? 1 : 0,
      }}
    />
  );
}

export default GloryMaxGlow;
