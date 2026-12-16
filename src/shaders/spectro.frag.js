import { SDF_GLSL_HELPERS } from './common.glsl.js';

export const SPECTRO_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform SpectroParams {
  vec4 u_plotRect;      // (leftPx, bottomPx, rightPx, topPx)
  vec4 u_splitAndRes;   // (eqSplitPx, dpr, centroidNorm, onsetPulse)
  ivec4 u_ringMeta;     // (headCol, recordedCols, totalCols, bandCount)
  vec4 u_extra;         // (tonality, bassEnergy, 0, 0)
};

uniform sampler2D u_spectroTex; // 360 x 64 RGBA8 (LINEAR)
uniform sampler2D u_eqTex;      // 64 x 1 RGBA8 (NEAREST)

${SDF_GLSL_HELPERS}

vec3 spectroHeatMap(float x, float flux) {
  float e = clamp(x, 0.0, 1.0);
  vec3 c0 = vec3(0.020, 0.030, 0.065);
  vec3 c1 = vec3(0.045, 0.140, 0.360);
  vec3 c2 = vec3(0.000, 0.680, 0.820);
  vec3 c3 = vec3(0.020, 0.960, 0.720);
  vec3 c4 = vec3(1.000, 0.250, 0.620);
  vec3 c5 = vec3(1.000, 0.950, 0.850);

  vec3 col = mix(c0, c1, smoothstep(0.00, 0.22, e));
  col = mix(col, c2, smoothstep(0.22, 0.48, e));
  col = mix(col, c3, smoothstep(0.48, 0.72, e));
  col = mix(col, c4, smoothstep(0.72, 0.90, e));
  col = mix(col, c5, smoothstep(0.90, 1.00, e));

  // Highlight transient spectral attacks
  col += vec3(0.18, 0.45, 0.55) * flux * smoothstep(0.08, 0.65, e);
  return col;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  float pLeft = u_plotRect.x;
  float pBot = u_plotRect.y;
  float pRight = u_plotRect.z;
  float pTop = u_plotRect.w;
  float eqSplitPx = u_splitAndRes.x;
  float dpr = u_splitAndRes.y;
  float centroidNorm = u_splitAndRes.z;
  float onsetPulse = u_splitAndRes.w;

  int headCol = u_ringMeta.x;
  int recCols = u_ringMeta.y;
  int totalCols = max(1, u_ringMeta.z);
  int bandCount = max(1, u_ringMeta.w);

  vec3 col = mix(vec3(0.016, 0.024, 0.050), vec3(0.024, 0.038, 0.074), v_uv.y);

  float eqTop = eqSplitPx - 6.0 * dpr;
  float wfBot = eqSplitPx + 6.0 * dpr;
  float wfTop = pTop;

  if (px.x >= pLeft && px.x <= pRight && px.y >= pBot && px.y <= pTop) {
    float u = (px.x - pLeft) / max(1.0, pRight - pLeft);

    // 1. Top Panel: Rolling 64-Band Mel Waterfall Spectrogram
    if (px.y >= wfBot && px.y <= wfTop) {
      float v = (px.y - wfBot) / max(1.0, wfTop - wfBot);

      // Ring texture lookup: newest frame pinned at right edge u = 1.0
      float colBack = (1.0 - u) * float(totalCols - 1);
      float ringU = fract((float(headCol) + 0.5 - colBack) / float(totalCols));

      float validMask = 0.0;
      if (recCols > 0) {
        validMask = smoothstep(float(recCols) + 0.5, float(recCols) - 0.5, colBack);
      }

      vec4 spec = texture(u_spectroTex, vec2(ringU, v));
      vec3 heat = spectroHeatMap(spec.r, spec.b);
      col = mix(col, heat, validMask);

      // Horizontal octave / frequency reference lines
      float octGrid = abs(fract(v * 6.0) - 0.5);
      float gridAlpha = 1.0 - smoothstep(0.0, 0.035, octGrid);
      col = mix(col, vec3(0.14, 0.23, 0.38), gridAlpha * 0.25);

      // Spectral Centroid glowing guide marker at live right edge
      float centPy = mix(wfBot, wfTop, centroidNorm);
      float distCent = length(px - vec2(pRight - 2.0 * dpr, centPy));
      col += vec3(0.16, 0.94, 1.0) * exp(-distCent / (14.0 * dpr)) * (0.45 + 0.55 * onsetPulse);
    }

    // Divider hairline
    float divA = 1.0 - smoothstep(0.0, 1.1 * dpr, abs(px.y - eqSplitPx));
    col = mix(col, vec3(0.14, 0.22, 0.36), divA);

    // 2. Bottom Panel: 64-Band Harmonic Equalizer + Floating Peak-Hold Caps
    if (px.y >= pBot && px.y <= eqTop) {
      float eqH = max(1.0, eqTop - pBot);
      float barPos = u * float(bandCount);
      int bIdx = clamp(int(floor(barPos)), 0, bandCount - 1);
      float localX = fract(barPos) - 0.5;
      float bandW = (pRight - pLeft) / float(bandCount);
      float barHalfW = max(1.0 * dpr, bandW * 0.36);

      vec4 eqVal = texelFetch(u_eqTex, ivec2(bIdx, 0), 0);
      float lvl = eqVal.r;
      float pk = eqVal.g;
      float flx = eqVal.b;

      float barTopY = pBot + max(2.0 * dpr, lvl * eqH * 0.92);
      float barDistX = abs(localX * bandW) - barHalfW;
      float barMaskX = 1.0 - smoothstep(-0.5 * dpr, 0.5 * dpr, barDistX);

      // Subtle background bar slot
      col = mix(col, vec3(0.045, 0.075, 0.135), barMaskX * 0.45);

      // Active illuminated EQ column
      if (px.y <= barTopY) {
        float hFrac = clamp((px.y - pBot) / eqH, 0.0, 1.0);
        vec3 barCol = mix(vec3(0.00, 0.80, 0.92), vec3(0.00, 0.96, 0.72), smoothstep(0.0, 0.6, hFrac));
        barCol = mix(barCol, vec3(1.00, 0.22, 0.58), smoothstep(0.62, 0.95, hFrac));
        barCol += vec3(0.35) * flx;
        col = mix(col, barCol, barMaskX * 0.92);
      }

      // Soft bloom above active bar tip
      float tipDist = length(vec2(max(0.0, barDistX), max(0.0, px.y - barTopY)));
      col += vec3(0.10, 0.85, 0.82) * exp(-tipDist / (6.0 * dpr)) * (0.20 + 0.35 * flx);

      // Floating Peak-Hold Cap
      float pkY = pBot + max(3.0 * dpr, pk * eqH * 0.92);
      float pkDist = sdBox(vec2(localX * bandW, px.y - pkY), vec2(barHalfW, 1.1 * dpr));
      float pkMask = 1.0 - smoothstep(-0.5 * dpr, 0.5 * dpr, pkDist);
      col = mix(col, vec3(0.92, 0.97, 1.0), pkMask * 0.92);
    }
  }

  float bx = min(abs(px.x - pLeft), abs(px.x - pRight));
  float by = min(abs(px.y - pBot), abs(px.y - pTop));
  if (px.x >= pLeft - 1.0 && px.x <= pRight + 1.0 && px.y >= pBot - 1.0 && px.y <= pTop + 1.0) {
    float edge = 1.0 - smoothstep(0.0, 1.1 * dpr, min(bx, by));
    col = mix(col, vec3(0.12, 0.19, 0.31), edge * 0.85);
  }

  outColor = vec4(col, 1.0);
}`;
