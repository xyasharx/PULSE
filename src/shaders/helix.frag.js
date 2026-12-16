import { SDF_GLSL_HELPERS } from './common.glsl.js';

export const HELIX_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform HelixParams {
  vec4 u_resAndCenter;  // (resX, resY, centerX, centerY)
  vec4 u_radiusAndBass; // (maxRadiusPx, dpr, bassEnergy, onsetPulse)
  vec4 u_tonalAndTime;  // (tonality, centroidNorm, speedNorm, 0)
  ivec4 u_ringMeta;     // (headCol, recordedCols, totalCols, chromaBins)
};

uniform sampler2D u_chromaLiveTex; // 12 x 1 RGBA8 (val, peak, tonality, 1)
uniform sampler2D u_chromaRingTex; // 180 x 12 RGBA8

${SDF_GLSL_HELPERS}

vec3 pitchPalette(float idxNorm) {
  // Smooth vibrant harmonic wheel: cyan -> emerald -> amber -> magenta -> violet -> cyan
  vec3 a = vec3(0.50, 0.55, 0.65);
  vec3 b = vec3(0.45, 0.42, 0.35);
  vec3 c = vec3(1.00, 1.00, 1.00);
  vec3 d = vec3(0.00, 0.33, 0.67);
  return clamp(a + b * cos(6.2831853 * (c * idxNorm + d)), 0.0, 1.0);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 center = u_resAndCenter.zw;
  float maxR = max(60.0, u_radiusAndBass.x);
  float dpr = u_radiusAndBass.y;
  float bass = u_radiusAndBass.z;
  float onset = u_radiusAndBass.w;
  float tonality = u_tonalAndTime.x;
  float centroidNorm = u_tonalAndTime.y;

  int headCol = u_ringMeta.x;
  int recCols = u_ringMeta.y;
  int totalCols = max(1, u_ringMeta.z);
  int bins = max(1, u_ringMeta.w);

  vec2 delta = px - center;
  float r = length(delta);
  float rNorm = r / maxR;

  // Deep radial terminal canvas
  vec3 col = mix(vec3(0.014, 0.022, 0.046), vec3(0.028, 0.046, 0.088), exp(-rNorm * rNorm * 1.4));

  // Subtle concentric harmonic time rings + 12 Circle-of-Fifths spokes
  float angle = atan(delta.x, delta.y); // 0 at 12 o'clock, clockwise
  if (angle < 0.0) angle += 6.2831853;
  float sectorF = (angle / 6.2831853) * float(bins);
  int secIdx = int(floor(sectorF + 0.5)) % bins;
  float secAngle = (float(secIdx) / float(bins)) * 6.2831853;
  vec2 spokeDir = vec2(sin(secAngle), cos(secAngle));

  if (rNorm >= 0.16 && rNorm <= 0.90) {
    float spokeDist = abs(dot(delta, vec2(-spokeDir.y, spokeDir.x)));
    float spokeMask = 1.0 - smoothstep(0.0, 0.9 * dpr, spokeDist);
    col = mix(col, vec3(0.09, 0.14, 0.24), spokeMask * 0.48);
  }

  // Rolling Polar Harmonic History Spiral (inner=recent, outer=past)
  float innerR = 0.20;
  float outerR = 0.82;
  if (rNorm >= innerR && rNorm <= outerR && recCols > 0) {
    float tAge = (rNorm - innerR) / (outerR - innerR); // 0 = live, 1 = oldest
    float colBack = tAge * float(totalCols - 1);
    if (colBack <= float(recCols)) {
      float ringU = fract((float(headCol) + 0.5 - colBack) / float(totalCols));
      float secDist = abs(fract(sectorF + 0.5) - 0.5);
      float secCore = 1.0 - smoothstep(0.24, 0.48, secDist);

      // Sample exact note sector (y = (secIdx + 0.5) / 12)
      vec4 histVal = texture(u_chromaRingTex, vec2(ringU, (float(secIdx) + 0.5) / float(bins)));
      float energy = histVal.r;
      vec3 pCol = pitchPalette(float(secIdx) / float(bins));
      float fade = (1.0 - tAge * 0.72) * (0.25 + 0.75 * energy);
      col += pCol * pow(energy, 1.35) * secCore * fade * 0.95;

      // Subtle concentric beat-ring pulse ripples
      float ringStep = abs(fract(tAge * 8.0) - 0.5);
      float ringLine = 1.0 - smoothstep(0.0, 0.04, ringStep);
      col = mix(col, vec3(0.10, 0.17, 0.30), ringLine * 0.22);
    }
  }

  // Outer Circle-of-Fifths Live Constellation Nodes & Chord Triad Web
  float nodeRingR = maxR * 0.88;
  float ringEdge = abs(r - nodeRingR);
  col = mix(col, vec3(0.13, 0.21, 0.35), (1.0 - smoothstep(0.0, 1.1 * dpr, ringEdge)) * 0.7);

  vec2 nodePos[12];
  float nodeVal[12];
  for (int i = 0; i < 12; i++) {
    float a = (float(i) / 12.0) * 6.2831853;
    nodePos[i] = center + vec2(sin(a), cos(a)) * nodeRingR;
    nodeVal[i] = texelFetch(u_chromaLiveTex, ivec2(i, 0), 0).r;
  }

  // Draw glowing harmonic chord interval lines between active pitch classes
  for (int i = 0; i < 12; i++) {
    if (nodeVal[i] < 0.28) continue;
    for (int j = i + 1; j < 12; j++) {
      if (nodeVal[j] < 0.28) continue;
      float pairStrength = nodeVal[i] * nodeVal[j];
      float dSeg = sdSegment(px, nodePos[i], nodePos[j]);
      float lineMask = 1.0 - smoothstep(0.0, 1.6 * dpr, dSeg);
      float glowMask = exp(-dSeg / (7.5 * dpr)) * 0.32;
      vec3 webCol = mix(pitchPalette(float(i) / 12.0), pitchPalette(float(j) / 12.0), 0.5);
      col += webCol * (lineMask * 0.72 + glowMask) * pairStrength;
    }
  }

  // Draw live glowing pitch nodes
  for (int i = 0; i < 12; i++) {
    float v = nodeVal[i];
    float dNode = length(px - nodePos[i]);
    float rad = (5.0 + 11.0 * v) * dpr;
    vec3 nCol = pitchPalette(float(i) / 12.0);
    float halo = exp(-dNode / ((10.0 + 16.0 * v) * dpr)) * (0.14 + 0.85 * v);
    float core = 1.0 - smoothstep(rad - 0.9 * dpr, rad + 0.9 * dpr, dNode);
    col += nCol * halo;
    col = mix(col, mix(nCol, vec3(1.0), v * 0.55), core * (0.45 + 0.55 * v));
  }

  // Sub-Bass Core Nucleus & Beat Shockwave
  float coreR = maxR * (0.10 + 0.065 * bass + 0.03 * onset);
  float dCore = r - coreR;
  vec3 coreCol = mix(vec3(0.00, 0.92, 0.78), vec3(1.00, 0.24, 0.60), centroidNorm);
  float coreGlow = exp(-max(0.0, dCore) / ((14.0 + 20.0 * onset) * dpr)) * (0.38 + 0.62 * bass);
  float coreFill = 1.0 - smoothstep(-1.0 * dpr, 1.0 * dpr, dCore);
  col += coreCol * coreGlow;
  col = mix(col, mix(coreCol, vec3(0.04, 0.08, 0.16), 0.45), coreFill);

  float coreRim = 1.0 - smoothstep(0.0, 1.4 * dpr, abs(dCore));
  col = mix(col, mix(coreCol, vec3(1.0), 0.45 * tonality), coreRim);

  outColor = vec4(col, 1.0);
}`;
