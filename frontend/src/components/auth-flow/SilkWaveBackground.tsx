'use client';

import React, { useEffect, useRef, useState } from 'react';
import { computeSilkWaveComposition, type SilkWaveComposition } from '@/lib/auth-flow/silkWaveLayout';

export type SilkWaveThemeMode = 'light' | 'dark' | 'dark-rich';

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

/**
 * Single-frame procedural silk-ribbon shader in Focentia's light & dark blue palettes.
 * Renders 3 grand, ultra-smooth translucent satin ribbon folds cascading
 * gracefully from the upper right down toward the left — zero animation loop.
 */
const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform vec2 u_resolution;
  uniform vec2 u_anchor;
  uniform float u_scale;
  uniform float u_angle;
  uniform float u_intensity;
  uniform float u_statusSafe;
  uniform float u_topFade;
  uniform vec3 u_colDeep;
  uniform vec3 u_colMid;
  uniform vec3 u_colLight;
  uniform vec3 u_colIce;
  uniform vec3 u_colPearl;
  uniform float u_maxAlpha;
  uniform float u_rimBoost;

  struct WaveLayer {
    vec3 color;
    float alpha;
  };

  WaveLayer evalSilkFold(
    vec2 q,
    float ridgeOffset,
    float ampA,
    float freqA,
    float phaseA,
    float ampB,
    float freqB,
    float phaseB,
    float curveQuad,
    float baseWidth,
    float widthWaveAmp,
    float widthWaveFreq,
    float widthWavePhase,
    float directionSign,
    float depthMix,
    float alphaScale
  ) {
    float ridge = ridgeOffset
      + ampA * sin(q.x * freqA + phaseA)
      + ampB * cos(q.x * freqB + phaseB)
      + curveQuad * q.x * q.x;

    float foldWidth = baseWidth * (1.0 + widthWaveAmp * sin(q.x * widthWaveFreq + widthWavePhase));
    foldWidth = max(0.16, foldWidth);

    float signedDist = (q.y - ridge) * directionSign;
    float u = signedDist / foldWidth;

    if (u < -0.14 || u > 1.15) {
      return WaveLayer(vec3(0.0), 0.0);
    }

    float sweepFade = smoothstep(-1.55, -0.58, q.x) * smoothstep(1.68, 0.35, q.x);

    float frontEdge = smoothstep(-0.045, 0.022, u);
    float tailDissolve = pow(clamp(1.0 - smoothstep(0.04, 1.05, u), 0.0, 1.0), 1.55);

    float ridgeGlow = exp(-pow((u - 0.018) / 0.032, 2.0));
    float secondaryHalo = exp(-pow((u - 0.09) / 0.14, 2.0));

    float creaseShadow = exp(-pow((u - 0.19) / 0.22, 2.0)) * frontEdge;
    float veilBody = frontEdge * tailDissolve;

    vec3 bodyColor = mix(u_colMid, u_colLight, smoothstep(0.04, 0.52, u));
    bodyColor = mix(bodyColor, u_colIce, smoothstep(0.45, 1.0, u));
    vec3 shadowTint = mix(u_colMid, u_colDeep, 0.42);
    bodyColor = mix(bodyColor, shadowTint, creaseShadow * depthMix * 0.48);

    float ridgeSheenAmt = ridgeGlow * 0.65 + secondaryHalo * 0.22;
    vec3 finalColor = mix(bodyColor, mix(u_colIce, u_colPearl, 0.78), clamp(ridgeSheenAmt, 0.0, 0.85));

    float bodyAlpha = veilBody * 0.22 + creaseShadow * 0.08 * depthMix;
    float rimAlpha = (ridgeGlow * 0.34 + secondaryHalo * 0.11) * u_rimBoost;

    float totalAlpha = clamp((bodyAlpha + rimAlpha) * sweepFade * alphaScale, 0.0, u_maxAlpha);
    return WaveLayer(finalColor, totalAlpha);
  }

  vec4 blendOver(vec4 dst, vec3 srcCol, float srcAlpha) {
    float outA = srcAlpha + dst.a * (1.0 - srcAlpha);
    if (outA < 0.0001) return vec4(0.0);
    vec3 outCol = (srcCol * srcAlpha + dst.rgb * dst.a * (1.0 - srcAlpha)) / outA;
    return vec4(outCol, outA);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution;
    float yTop = 1.0 - uv.y;

    float topCleanMask = smoothstep(u_statusSafe, u_statusSafe + u_topFade, yTop);
    if (topCleanMask <= 0.001) {
      gl_FragColor = vec4(0.0);
      return;
    }

    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    float minDim = min(u_resolution.x, u_resolution.y);
    float basis = mix(minDim, u_resolution.x * 0.58, smoothstep(0.95, 1.85, aspect));

    vec2 p = (vec2(uv.x - u_anchor.x, yTop - u_anchor.y) * u_resolution) / (basis * u_scale);

    float cs = cos(u_angle);
    float sn = sin(u_angle);
    vec2 q = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);

    vec4 accum = vec4(0.0);

    WaveLayer w1 = evalSilkFold(
      q, -0.30, 0.24, 1.35, 0.35, 0.08, 2.30, 1.25, -0.14,
      0.74, 0.22, 1.45, 0.25, 1.0, 0.65, 0.86
    );
    accum = blendOver(accum, w1.color, w1.alpha);

    WaveLayer w2 = evalSilkFold(
      q, -0.02, 0.30, 1.65, -0.65, 0.07, 2.75, 0.45, -0.11,
      0.56, 0.28, 1.75, -0.70, 1.0, 0.92, 1.00
    );
    accum = blendOver(accum, w2.color, w2.alpha);

    WaveLayer w3 = evalSilkFold(
      q, 0.18, 0.22, 1.85, 1.10, 0.06, 2.95, -0.85, -0.17,
      0.44, 0.26, 1.90, 0.95, -1.0, 0.78, 0.84
    );
    accum = blendOver(accum, w3.color, w3.alpha);

    float bottomFade = smoothstep(1.02, 0.66, yTop);
    float leftReadability = mix(0.68, 1.0, smoothstep(-0.10, 0.36, uv.x + (1.0 - yTop) * 0.48));

    float finalAlpha = clamp(accum.a * topCleanMask * bottomFade * leftReadability * u_intensity, 0.0, u_maxAlpha);

    gl_FragColor = vec4(accum.rgb * finalAlpha, finalAlpha);
  }
`;

const THEME_PALETTES: Record<
  SilkWaveThemeMode,
  {
    deep: [number, number, number];
    mid: [number, number, number];
    light: [number, number, number];
    ice: [number, number, number];
    pearl: [number, number, number];
    maxAlpha: number;
    rimBoost: number;
    svgC1: string;
    svgC2: string;
    svgC3: string;
    svgRidge: string;
  }
> = {
  light: {
    deep: [0.1333, 0.2275, 0.3686],  // #223A5E
    mid: [0.2275, 0.4039, 0.6902],   // #3A67B0
    light: [0.5412, 0.6824, 0.8784], // #8AAEE0
    ice: [0.8235, 0.8784, 0.9490],   // #D2E0F2
    pearl: [0.9804, 0.9922, 1.0000], // #FAFDFF
    maxAlpha: 0.44,
    rimBoost: 1.0,
    svgC1: '#3A67B0',
    svgC2: '#223A5E',
    svgC3: '#8AAEE0',
    svgRidge: '#FFFFFF',
  },
  dark: {
    deep: [0.0627, 0.1255, 0.2392],  // #10203D
    mid: [0.1373, 0.2745, 0.4941],   // #23467E
    light: [0.2275, 0.4039, 0.6902], // #3A67B0
    ice: [0.5412, 0.6824, 0.8784],   // #8AAEE0
    pearl: [0.7216, 0.8314, 0.9647], // #B8D4F6
    maxAlpha: 0.56,
    rimBoost: 1.25,
    svgC1: '#23467E',
    svgC2: '#3A67B0',
    svgC3: '#8AAEE0',
    svgRidge: '#8AAEE0',
  },
  'dark-rich': {
    deep: [0.0471, 0.0980, 0.1961],  // #0C1932
    mid: [0.1176, 0.2392, 0.4392],   // #1E3D70
    light: [0.2275, 0.4039, 0.6902], // #3A67B0
    ice: [0.5412, 0.6824, 0.8784],   // #8AAEE0
    pearl: [0.6824, 0.8000, 0.9490], // #AECCF2
    maxAlpha: 0.50,
    rimBoost: 1.18,
    svgC1: '#1E3D70',
    svgC2: '#3A67B0',
    svgC3: '#8AAEE0',
    svgRidge: '#8AAEE0',
  },
};

function compileShader(
  gl: WebGLRenderingContext,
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

function SilkWaveSvgFallback({
  comp,
  themeMode,
}: {
  comp: SilkWaveComposition;
  themeMode: SilkWaveThemeMode;
}) {
  const palette = THEME_PALETTES[themeMode];
  const viewBox =
    comp.breakpoint === 'phone'
      ? '180 0 760 1160'
      : comp.breakpoint === 'tablet'
        ? '60 0 940 980'
        : '0 0 1180 780';

  const opacityScale = themeMode === 'light' ? 1 : themeMode === 'dark' ? 0.75 : 0.6;

  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio="xMaxYMin slice"
      aria-hidden="true"
      data-testid="silk-wave-svg-fallback"
      className="h-full w-full block"
      style={{ opacity: opacityScale }}
    >
      <defs>
        <linearGradient id="focentia-silk-top-mask-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="black" />
          <stop offset="9%" stopColor="black" />
          <stop offset="22%" stopColor="white" />
          <stop offset="76%" stopColor="white" />
          <stop offset="100%" stopColor="black" />
        </linearGradient>
        <mask id="focentia-silk-clean-mask">
          <rect x="-200" y="0" width="1600" height="1400" fill="url(#focentia-silk-top-mask-grad)" />
        </mask>
        <linearGradient id="focentia-wave-veil-1" x1="0.85" y1="0.05" x2="0.15" y2="0.92">
          <stop offset="0%" stopColor={palette.svgC1} stopOpacity="0.24" />
          <stop offset="45%" stopColor={palette.svgC3} stopOpacity="0.22" />
          <stop offset="100%" stopColor={palette.svgC3} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="focentia-wave-veil-2" x1="0.9" y1="0.1" x2="0.1" y2="0.85">
          <stop offset="0%" stopColor={palette.svgC2} stopOpacity="0.20" />
          <stop offset="38%" stopColor={palette.svgC1} stopOpacity="0.24" />
          <stop offset="74%" stopColor={palette.svgC3} stopOpacity="0.14" />
          <stop offset="100%" stopColor={palette.svgC3} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="focentia-wave-veil-3" x1="0.8" y1="0.15" x2="0.2" y2="0.9">
          <stop offset="0%" stopColor={palette.svgC3} stopOpacity="0.26" />
          <stop offset="52%" stopColor={palette.svgC1} stopOpacity="0.18" />
          <stop offset="100%" stopColor={palette.svgRidge} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="focentia-wave-ridge" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.svgRidge} stopOpacity="0.65" />
          <stop offset="50%" stopColor={palette.svgC3} stopOpacity="0.48" />
          <stop offset="100%" stopColor={palette.svgC3} stopOpacity="0" />
        </linearGradient>
      </defs>

      <g mask="url(#focentia-silk-clean-mask)">
        <path
          d="M 1160 30 C 890 120, 740 420, 410 560 C 210 645, 40 700, -140 820 L -140 1120 C 120 960, 360 870, 620 710 C 880 550, 1020 340, 1180 260 Z"
          fill="url(#focentia-wave-veil-1)"
        />
        <path
          d="M 1180 95 C 940 205, 790 485, 470 615 C 260 700, 90 740, -120 885 L -120 1030 C 110 890, 330 810, 580 675 C 850 530, 995 315, 1180 230 Z"
          fill="url(#focentia-wave-veil-2)"
        />
        <path
          d="M 1140 175 C 910 295, 710 515, 360 630 C 175 690, 20 755, -140 855 L -140 945 C 60 840, 260 770, 500 660 C 780 530, 955 360, 1160 285 Z"
          fill="url(#focentia-wave-veil-3)"
        />
        <path
          d="M 1160 30 C 890 120, 740 420, 410 560 C 210 645, 40 700, -140 820"
          fill="none"
          stroke="url(#focentia-wave-ridge)"
          strokeWidth="2.2"
        />
        <path
          d="M 1180 95 C 940 205, 790 485, 470 615 C 260 700, 90 740, -120 885"
          fill="none"
          stroke="url(#focentia-wave-ridge)"
          strokeWidth="2.6"
        />
        <path
          d="M 1140 175 C 910 295, 710 515, 360 630 C 175 690, 20 755, -140 855"
          fill="none"
          stroke="url(#focentia-wave-ridge)"
          strokeWidth="1.8"
        />
      </g>
    </svg>
  );
}

export interface SilkWaveBackgroundProps {
  themeMode?: SilkWaveThemeMode;
  forceSvgFallback?: boolean;
}

/**
 * Shared, completely still WebGL silk-wave ribbon background for Focentia onboarding & auth screens.
 * Draws ONE static frame on mount and redraws ONLY on viewport resize or theme change.
 */
export default function SilkWaveBackground({
  themeMode = 'light',
  forceSvgFallback = false,
}: SilkWaveBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [svgComp, setSvgComp] = useState<SilkWaveComposition>(() =>
    computeSilkWaveComposition(390, 844)
  );
  const drawCountRef = useRef(0);
  const drawFnRef = useRef<(() => void) | null>(null);
  const themeModeRef = useRef<SilkWaveThemeMode>(themeMode);
  themeModeRef.current = themeMode;

  const isSvgMode = forceSvgFallback || webglUnavailable;

  useEffect(() => {
    const syncSvg = () => {
      setSvgComp(computeSilkWaveComposition(window.innerWidth, window.innerHeight));
    };

    const activateFallback = () => {
      setTimeout(() => {
        syncSvg();
        setWebglUnavailable(true);
      }, 0);
    };

    if (forceSvgFallback) {
      const initTimer = setTimeout(syncSvg, 0);
      window.addEventListener('resize', syncSvg);
      return () => {
        clearTimeout(initTimer);
        window.removeEventListener('resize', syncSvg);
      };
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const contextAttrs: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    };

    const gl =
      (canvas.getContext('webgl', contextAttrs) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl', contextAttrs) as WebGLRenderingContext | null);

    if (!gl) {
      activateFallback();
      return;
    }

    const vertShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vertShader || !fragShader) {
      if (vertShader) gl.deleteShader(vertShader);
      if (fragShader) gl.deleteShader(fragShader);
      activateFallback();
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      activateFallback();
      return;
    }

    gl.attachShader(program, vertShader);
    gl.attachShader(program, fragShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vertShader);
      gl.deleteShader(fragShader);
      activateFallback();
      return;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, 'a_position');
    const uResolution = gl.getUniformLocation(program, 'u_resolution');
    const uAnchor = gl.getUniformLocation(program, 'u_anchor');
    const uScale = gl.getUniformLocation(program, 'u_scale');
    const uAngle = gl.getUniformLocation(program, 'u_angle');
    const uIntensity = gl.getUniformLocation(program, 'u_intensity');
    const uStatusSafe = gl.getUniformLocation(program, 'u_statusSafe');
    const uTopFade = gl.getUniformLocation(program, 'u_topFade');
    const uColDeep = gl.getUniformLocation(program, 'u_colDeep');
    const uColMid = gl.getUniformLocation(program, 'u_colMid');
    const uColLight = gl.getUniformLocation(program, 'u_colLight');
    const uColIce = gl.getUniformLocation(program, 'u_colIce');
    const uColPearl = gl.getUniformLocation(program, 'u_colPearl');
    const uMaxAlpha = gl.getUniformLocation(program, 'u_maxAlpha');
    const uRimBoost = gl.getUniformLocation(program, 'u_rimBoost');

    const drawSingleFrame = () => {
      if (gl.isContextLost()) return;
      const cssW = Math.max(1, window.innerWidth);
      const cssH = Math.max(1, window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.max(1, Math.round(cssW * dpr));
      const pixelH = Math.max(1, Math.round(cssH * dpr));

      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }

      const comp = computeSilkWaveComposition(cssW, cssH);
      const pal = THEME_PALETTES[themeModeRef.current];

      gl.viewport(0, 0, pixelW, pixelH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(uResolution, pixelW, pixelH);
      gl.uniform2f(uAnchor, comp.anchorX, comp.anchorY);
      gl.uniform1f(uScale, comp.scale);
      gl.uniform1f(uAngle, comp.angleRad);
      gl.uniform1f(uIntensity, comp.intensity);
      gl.uniform1f(uStatusSafe, comp.statusBarSafeNorm);
      gl.uniform1f(uTopFade, comp.topFadeRangeNorm);
      gl.uniform3f(uColDeep, pal.deep[0], pal.deep[1], pal.deep[2]);
      gl.uniform3f(uColMid, pal.mid[0], pal.mid[1], pal.mid[2]);
      gl.uniform3f(uColLight, pal.light[0], pal.light[1], pal.light[2]);
      gl.uniform3f(uColIce, pal.ice[0], pal.ice[1], pal.ice[2]);
      gl.uniform3f(uColPearl, pal.pearl[0], pal.pearl[1], pal.pearl[2]);
      gl.uniform1f(uMaxAlpha, pal.maxAlpha);
      gl.uniform1f(uRimBoost, pal.rimBoost);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      drawCountRef.current += 1;
      canvas.dataset.drawCount = String(drawCountRef.current);
      canvas.dataset.breakpoint = comp.breakpoint;
      canvas.dataset.theme = themeModeRef.current;
    };

    drawFnRef.current = drawSingleFrame;
    drawSingleFrame();

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        drawSingleFrame();
      }, 60);
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      syncSvg();
      setWebglUnavailable(true);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    canvas.addEventListener('webglcontextlost', handleContextLost);

    return () => {
      drawFnRef.current = null;
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      if (!gl.isContextLost()) {
        if (buffer) gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        gl.deleteShader(vertShader);
        gl.deleteShader(fragShader);
      }
    };
  }, [forceSvgFallback]);

  // Redraw single static frame when themeMode changes between screens
  useEffect(() => {
    if (drawFnRef.current) {
      drawFnRef.current();
    }
  }, [themeMode]);

  return (
    <div
      aria-hidden="true"
      data-testid="silk-wave-background"
      data-renderer={isSvgMode ? 'svg' : 'webgl'}
      className="focentia-bg-wash pointer-events-none fixed inset-0 z-0 overflow-hidden select-none transition-colors duration-300"
    >
      {isSvgMode ? (
        <SilkWaveSvgFallback comp={svgComp} themeMode={themeMode} />
      ) : (
        <canvas
          ref={canvasRef}
          data-testid="silk-wave-canvas"
          className="block h-full w-full"
        />
      )}
    </div>
  );
}
