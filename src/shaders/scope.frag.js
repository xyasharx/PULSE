import { SDF_GLSL_HELPERS } from './common.glsl.js';

export const SCOPE_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform ScopeParams {
  vec4 u_gonioRect;     // (leftPx, bottomPx, rightPx, topPx)
  vec4 u_oscRect;       // (leftPx, bottomPx, rightPx, topPx)
  vec4 u_resAndStats;   // (resX, resY, dpr, onsetPulse)
  vec4 u_stereoMetrics; // (corr, width, peakLNorm, peakRNorm)
  ivec4 u_sampleMeta;   // (sampleCount, 0, 0, 0)
};

uniform sampler2D u_scopeTex; // 192 x 1 RGBA32F (mid, side, trigL, trigR)

${SDF_GLSL_HELPERS}

void main() {
  vec2 px = gl_FragCoord.xy;
  float dpr = u_resAndStats.z;
  float onset = u_resAndStats.w;
  int sampleCount = clamp(u_sampleMeta.x, 2, 192);

  vec3 col = mix(vec3(0.016, 0.025, 0.050), vec3(0.025, 0.042, 0.080), v_uv.y);

  // -------------------------------------------------------------------------
  // 1. Left Panel: 45-Degree Stereo Lissajous Vectorscope / Goniometer
  // -------------------------------------------------------------------------
  float gL = u_gonioRect.x;
  float gB = u_gonioRect.y;
  float gR = u_gonioRect.z;
  float gT = u_gonioRect.w;

  if (px.x >= gL && px.x <= gR && px.y >= gB && px.y <= gT) {
    vec2 gCenter = vec2(0.5 * (gL + gR), 0.5 * (gB + gT));
    float gRadius = 0.43 * min(gR - gL, gT - gB);
    vec2 gDelta = px - gCenter;
    float rDist = length(gDelta);

    // Polar reticles + L/R (+45/-45) and M/S axes
    float ring1 = 1.0 - smoothstep(0.0, 1.0 * dpr, abs(rDist - gRadius));
    float ring2 = 1.0 - smoothstep(0.0, 0.9 * dpr, abs(rDist - gRadius * 0.5));
    col = mix(col, vec3(0.09, 0.15, 0.25), max(ring1 * 0.8, ring2 * 0.45));

    if (rDist <= gRadius) {
      float axisM = 1.0 - smoothstep(0.0, 0.9 * dpr, abs(gDelta.x));
      float axisS = 1.0 - smoothstep(0.0, 0.9 * dpr, abs(gDelta.y));
      float diagL = 1.0 - smoothstep(0.0, 0.9 * dpr, abs(gDelta.x + gDelta.y) * 0.7071);
      float diagR = 1.0 - smoothstep(0.0, 0.9 * dpr, abs(gDelta.x - gDelta.y) * 0.7071);
      float ret = max(max(axisM, axisS) * 0.45, max(diagL, diagR) * 0.65);
      col = mix(col, vec3(0.10, 0.17, 0.29), ret);
    }

    // Vectorscope continuous segment trace (x = -Side, y = Mid -> L leans left, R leans right)
    float minSegDist = 1e6;
    float accumGlow = 0.0;
    vec2 prevPt = vec2(0.0);
    for (int i = 0; i < 192; i++) {
      if (i >= sampleCount) break;
      vec4 s = texelFetch(u_scopeTex, ivec2(i, 0), 0);
      vec2 pt = gCenter + vec2(-s.y, s.x) * (gRadius * 0.95);
      if (i > 0) {
        float d = sdSegment(px, prevPt, pt);
        if (d < minSegDist) minSegDist = d;
        accumGlow += exp(-d / (4.5 * dpr)) * 0.042;
      }
      prevPt = pt;
    }

    float corr = u_stereoMetrics.x;
    vec3 traceCol = mix(vec3(1.00, 0.20, 0.54), vec3(0.00, 0.96, 0.74), smoothstep(-0.2, 0.6, corr));
    float crispTrace = 1.0 - smoothstep(0.4 * dpr, 1.7 * dpr, minSegDist);
    col += traceCol * min(0.85, accumGlow) * (0.85 + 0.35 * onset);
    col = mix(col, mix(traceCol, vec3(1.0), 0.45), crispTrace);
  }

  // -------------------------------------------------------------------------
  // 2. Right Panel: Phase-Locked Dual-Trace Stereo Oscilloscope
  // -------------------------------------------------------------------------
  float oL = u_oscRect.x;
  float oB = u_oscRect.y;
  float oR = u_oscRect.z;
  float oT = u_oscRect.w;

  if (px.x >= oL && px.x <= oR && px.y >= oB && px.y <= oT) {
    float oscW = max(1.0, oR - oL);
    float oscH = max(1.0, oT - oB);
    float midY = oB + 0.5 * oscH;

    // Subtle oscilloscope graticule
    float u = (px.x - oL) / oscW;
    float v = (px.y - oB) / oscH;
    float gx = 1.0 - smoothstep(0.0, 0.02, abs(fract(u * 8.0) - 0.5));
    float gy = 1.0 - smoothstep(0.0, 0.02, abs(fract(v * 6.0) - 0.5));
    col = mix(col, vec3(0.065, 0.105, 0.175), max(gx, gy) * 0.45);
    col = mix(col, vec3(0.11, 0.18, 0.30), 1.0 - smoothstep(0.0, 1.0 * dpr, abs(px.y - midY)));

    float fIdx = u * float(sampleCount - 1);
    int i0 = clamp(int(floor(fIdx)), 0, sampleCount - 1);
    int i1 = clamp(i0 + 1, 0, sampleCount - 1);
    float frac = fIdx - float(i0);

    vec4 s0 = texelFetch(u_scopeTex, ivec2(i0, 0), 0);
    vec4 s1 = texelFetch(u_scopeTex, ivec2(i1, 0), 0);
    float lVal = mix(s0.z, s1.z, frac);
    float rVal = mix(s0.w, s1.w, frac);

    float lPy = midY + clamp(lVal, -1.0, 1.0) * (oscH * 0.42);
    float rPy = midY + clamp(rVal, -1.0, 1.0) * (oscH * 0.42);

    float pxStep = oscW / float(sampleCount - 1);
    float slopeL = ((s1.z - s0.z) * (oscH * 0.42)) / max(pxStep, 0.1);
    float slopeR = ((s1.w - s0.w) * (oscH * 0.42)) / max(pxStep, 0.1);

    float distL = abs(px.y - lPy) * inversesqrt(1.0 + slopeL * slopeL);
    float distR = abs(px.y - rPy) * inversesqrt(1.0 + slopeR * slopeR);

    vec3 colL = vec3(0.00, 0.96, 0.72);
    vec3 colR = vec3(0.20, 0.82, 1.00);

    col += colL * exp(-distL / (8.0 * dpr)) * 0.35;
    col += colR * exp(-distR / (8.0 * dpr)) * 0.32;

    col = mix(col, mix(colR, vec3(1.0), 0.35), 1.0 - smoothstep(0.45 * dpr, 1.75 * dpr, distR));
    col = mix(col, mix(colL, vec3(1.0), 0.42), 1.0 - smoothstep(0.45 * dpr, 1.75 * dpr, distL));
  }

  // Borders for both scope panes
  float bGx = min(abs(px.x - gL), abs(px.x - gR));
  float bGy = min(abs(px.y - gB), abs(px.y - gT));
  if (px.x >= gL - 1.0 && px.x <= gR + 1.0 && px.y >= gB - 1.0 && px.y <= gT + 1.0) {
    col = mix(col, vec3(0.13, 0.21, 0.34), (1.0 - smoothstep(0.0, 1.1 * dpr, min(bGx, bGy))) * 0.85);
  }

  float bOx = min(abs(px.x - oL), abs(px.x - oR));
  float bOy = min(abs(px.y - oB), abs(px.y - oT));
  if (px.x >= oL - 1.0 && px.x <= oR + 1.0 && px.y >= oB - 1.0 && px.y <= oT + 1.0) {
    col = mix(col, vec3(0.13, 0.21, 0.34), (1.0 - smoothstep(0.0, 1.1 * dpr, min(bOx, bOy))) * 0.85);
  }

  outColor = vec4(col, 1.0);
}`;
