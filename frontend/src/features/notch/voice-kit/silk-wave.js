// Focentia silk wave. Shader and motion are from Purple_Silk_Wave.html; only colours and transparency changed.
// The host element MUST be 16:9. A thin strip turns the wave into a flat blob.
function createSilkWave(canvas, opts) {
  const light = !!(opts && opts.light);
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return null;
  const VS = "attribute vec2 a_pos; varying vec2 v_uv; void main(){ v_uv=a_pos*0.5+0.5; gl_Position=vec4(a_pos,0.0,1.0); }";
  const FS = `
        precision highp float;

        varying vec2 v_uv;
        uniform vec2 u_res;
        uniform float u_time;
        uniform float u_amp;
        uniform float u_light;

        const float PI = 3.14159265359;

        uniform vec3 COL_DEEP;
        uniform vec3 COL_BODY;
        uniform vec3 COL_EDGE;
        uniform vec3 COL_CREST;
        uniform vec3 COL_WHITE;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.53);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.50;
          mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p = m * p * 2.06 + vec2(1.7, 9.2);
            a *= 0.50;
          }
          return v;
        }

        float warpedSmoke(vec2 p, float t) {
          vec2 q = vec2(
            fbm(p + vec2(0.0, t * 0.14)),
            fbm(p + vec2(5.2, -t * 0.12))
          );
          return fbm(p + 1.15 * q - vec2(t * 0.28, 0.0));
        }

        float microDust(vec2 uvPx, float t) {
          vec2 p1 = uvPx * 0.42 + vec2(-t * 14.0, sin(uvPx.x * 0.015 + t) * 3.0);
          vec2 p2 = uvPx * 0.68 + vec2(-t * 9.0, -t * 4.5);
          float g1 = pow(vnoise(p1), 6.2);
          float g2 = pow(vnoise(p2 + 19.3), 7.0);
          return clamp((g1 * 1.4 + g2 * 1.1), 0.0, 1.0);
        }

        vec3 ribbon(
          float y,
          float h,
          float ew,
          float bodyA,
          float rimA,
          float smoke,
          vec3 bcol,
          vec3 rcol
        ) {
          float yLo = min(0.0, h);
          float yHi = max(0.0, h);

          float inLo = smoothstep(yLo - ew * 0.55, yLo + ew * 0.72, y);
          float inHi = smoothstep(yHi + ew * 0.55, yHi - ew * 0.72, y);
          float inside = inLo * inHi;

          float denom = (abs(h) > 0.0002) ? h : (h >= 0.0 ? 0.0002 : -0.0002);
          float p = clamp(y / denom, 0.0, 1.0);

          float centerSoft = smoothstep(0.0, 0.22, p);
          float silk = (0.30 + 0.70 * pow(p, 1.55)) * (0.44 + 0.56 * centerSoft);
          float wisp = 0.76 + 0.48 * smoke;
          float fill = inside * silk * wisp * bodyA;

          float dEdge = abs(y - h);
          float rim = exp(-pow(dEdge / (ew * 0.78), 1.46)) * rimA;
          float hotCore = exp(-pow(dEdge / (ew * 0.27), 1.65)) * rimA * 0.36;
          float halo = exp(-dEdge / (ew * 4.0)) * 0.13 * rimA;

          return bcol * fill + COL_DEEP * halo + rcol * (rim * 0.62) + COL_WHITE * (hotCore * 0.38);
        }

        float crestVaporSheath(float y, float h, float smoke, float dust, float travelMask) {
          float sgn = (h >= 0.0) ? 1.0 : -1.0;
          float outDist = (y - h) * sgn;
          float band = smoothstep(-0.006, 0.002, outDist) * exp(-pow(max(0.0, outDist) / 0.020, 1.35));
          float crestHeight = smoothstep(0.028, 0.088, abs(h));
          float wispPatch = smoothstep(0.34, 0.78, smoke) * travelMask;
          return band * crestHeight * wispPatch * (0.32 + 0.95 * dust);
        }

        void main() {
          vec2 uv = v_uv;
          float aspect = u_res.x / max(u_res.y, 1.0);
          float yScale = clamp(1.78 / aspect, 0.78, 1.35);
          float u = uv.x;
          float y = (uv.y - 0.5) * yScale;

          float xNorm = clamp((u - 0.035) / 0.93, 0.0, 1.0);
          float s = sin(PI * xNorm);
          float envMain = pow(max(0.0, s), 1.68);
          float envWide = pow(max(0.0, s), 1.38);
          float fadeEnds = clamp(pow(max(0.0, s), 0.72) * 1.15, 0.0, 1.0);

          float t = u_time;
          float breath = 0.95 + 0.05 * sin(t * 0.85) + 0.03 * sin(t * 1.42 + 1.1);
          float A = u_amp * breath;

          float smoke = warpedSmoke(vec2(u * 6.2, y * 15.0), t);
          float dust = microDust(gl_FragCoord.xy, t);

          float px = 1.0 / max(u_res.y, 1.0);
          float baseEw = max(px * 2.0, 0.0036);

          float h0 = 0.118 * A * envMain * sin(2.0 * PI * (2.05 * (u - 0.5) - 0.24 * t) + 0.72);
          float h1 = 0.114 * A * envMain * sin(2.0 * PI * (2.05 * (u - 0.5) - 0.24 * t) + 3.86);
          float h2 = 0.088 * A * envWide * sin(2.0 * PI * (2.75 * (u - 0.5) + 0.20 * t) + 2.25);
          float h3 = 0.072 * A * envWide * sin(2.0 * PI * (3.15 * (u - 0.5) - 0.30 * t) + 5.10);
          float h4 = 0.056 * A * envWide * sin(2.0 * PI * (2.40 * (u - 0.5) + 0.26 * t) + 0.25);

          vec3 col = vec3(0.0);
          col += ribbon(y, h0, baseEw * 1.12, 0.64, 0.82, smoke, COL_BODY, COL_CREST);
          col += ribbon(y, h1, baseEw * 1.12, 0.58, 0.78, smoke, COL_BODY, COL_CREST);
          col += ribbon(y, h2, baseEw * 0.94, 0.52, 0.84, smoke, COL_EDGE, COL_WHITE);
          col += ribbon(y, h3, baseEw * 0.88, 0.45, 0.74, smoke, COL_EDGE, COL_CREST);
          col += ribbon(y, h4, baseEw * 0.82, 0.40, 0.66, smoke, COL_CREST, COL_WHITE);

          float maxU = max(max(max(h0, h1), max(h2, h3)), h4);
          float minL = min(min(min(h0, h1), min(h2, h3)), h4);
          float pocket = smoothstep(maxU + 0.008, maxU - 0.012, y)
                       * smoothstep(minL - 0.008, minL + 0.012, y)
                       * pow(max(0.0, s), 1.35);

          float overlapBoost = 0.55 + 0.45 * exp(-abs(h2 - h3) / 0.028) + 0.35 * exp(-abs(h0 - h4) / 0.032);

          float glowW = 0.044 * envWide * A + 0.005;
          float baseGlow = exp(-pow(y / glowW, 2.0)) * pow(max(0.0, s), 1.75) * 0.24;
          float plume = pow(smoothstep(0.36, 0.86, smoke), 1.65) * pocket * overlapBoost;
          col += COL_BODY * baseGlow + COL_CREST * plume * 0.44 + COL_WHITE * pow(plume, 2.2) * 0.22;

          float patchMask = smoothstep(0.35, 0.82, sin(u * 9.5 - t * 1.15) * 0.5 + 0.5)
                          + 0.65 * smoothstep(0.45, 0.90, sin(u * 13.0 + t * 0.85 + 2.1) * 0.5 + 0.5);
          patchMask = clamp(patchMask, 0.0, 1.0);

          float innerDust = dust * smoothstep(0.32, 0.80, smoke) * pocket * overlapBoost * (0.45 + 0.55 * patchMask);
          float sheath = crestVaporSheath(y, h0, smoke, dust, patchMask)
                       + crestVaporSheath(y, h1, smoke, dust, patchMask)
                       + 0.75 * crestVaporSheath(y, h2, smoke, dust, patchMask);

          col += COL_CREST * innerDust * 0.48
               + COL_WHITE * innerDust * 0.18
               + COL_EDGE  * sheath * 0.44
               + COL_CREST * sheath * dust * 0.34;

          col *= fadeEnds;

          col = col / (1.0 + col * 0.30);
          col = pow(max(col, vec3(0.0)), vec3(1.04));
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(lum), col, 1.12);

          col = clamp(col, 0.0, 1.0);
          float a = max(col.r, max(col.g, col.b));
          if (u_light > 0.5) {
            a = clamp(a * 1.45, 0.0, 1.0);
            vec3 ink = mix(vec3(0.290, 0.424, 0.608), vec3(0.133, 0.227, 0.369), a);
            gl_FragColor = vec4(ink * a, a);
          } else {
            gl_FragColor = vec4(col, a);
          }
        }
      `;
  function sh(t, s) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; }
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, "a_pos"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const U = n => gl.getUniformLocation(pr, n);
  const colours = { COL_DEEP:[0.03,0.09,0.25], COL_BODY:[0.15,0.32,0.62], COL_EDGE:[0.30,0.55,0.86], COL_CREST:[0.54,0.75,0.98], COL_WHITE:[0.92,0.96,1.0] };
  for (const k in colours) gl.uniform3fv(U(k), colours[k]);
  gl.uniform1f(U("u_light"), light ? 1 : 0);
  const uRes = U("u_res"), uTime = U("u_time"), uAmp = U("u_amp");
  const BASE_AMP = 0.54, MIC_GAIN = 0.46, NOISE_GATE = 0.025;
  let time = 0, last = 0, raf = 0, target = 0, smooth = 0;
  function frame(ts) {
    const dt = last ? Math.min((ts - last) / 1000, 0.05) : 0; last = ts; time += dt;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    smooth += (target - smooth) * Math.min(1, dt * (target > smooth ? 14 : 7));
    gl.uniform2f(uRes, w, h); gl.uniform1f(uTime, time); gl.uniform1f(uAmp, BASE_AMP + smooth * MIC_GAIN);
    gl.drawArrays(gl.TRIANGLES, 0, 6); raf = requestAnimationFrame(frame);
  }
  return {
    setRms(rms) { target = Math.min(1, Math.max(0, rms - NOISE_GATE) * 5.2); },
    start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; }
  };
}

export { createSilkWave };

