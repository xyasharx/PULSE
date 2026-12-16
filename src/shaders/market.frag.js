import { SDF_GLSL_HELPERS } from './common.glsl.js';

export const MARKET_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform ChartParams {
  vec4 u_plotRect;      // (leftPx, bottomPx, rightPx, topPx)
  vec4 u_resAndVol;     // (resX, resY, volSplitPx, dpr)
  vec4 u_viewAndGrid;   // (viewMinDisp, viewMaxDisp, gridStepDisp, onsetPulse)
  vec4 u_timeAndScale;  // (visibleFrames, panFrames, refLog, 0.0)
  ivec4 u_counts;       // (capLen, recordedFrames, candlePeriod, candleCount)
  ivec4 u_candleMeta;   // (liveFrames, lastBucketMod, gridStride, isLogScale)
};

uniform sampler2D u_historyTex; // 2400 x 1 RGBA32F
uniform sampler2D u_candleTex;  // 1024 x 2 RGBA32F

${SDF_GLSL_HELPERS}

float valToDisplay(float logVal) {
  if (u_candleMeta.w > 0) return logVal;
  return exp(clamp(logVal - u_timeAndScale.z, -12.0, 12.0));
}

float dispToMainPy(float dispVal, float mainBot, float mainTop) {
  float range = max(1e-5, u_viewAndGrid.y - u_viewAndGrid.x);
  float normV = clamp((dispVal - u_viewAndGrid.x) / range, -0.04, 1.04);
  float pad = (mainTop - mainBot) * 0.06;
  return mix(mainBot + pad, mainTop - pad, normV);
}

float valToMainPy(float logVal, float mainBot, float mainTop) {
  return dispToMainPy(valToDisplay(logVal), mainBot, mainTop);
}

vec4 sampleHistorySpline(float fPos, out vec4 derivDf) {
  int capLen = u_counts.x;
  int recFrames = u_counts.y;
  float maxIdx = float(capLen - 1);
  float clamped = clamp(fPos, 0.0, maxIdx);
  int i1 = int(floor(clamped));
  float t = clamped - float(i1);

  int minValid = max(0, capLen - recFrames);
  int i0 = max(minValid, i1 - 1);
  int i2 = min(capLen - 1, i1 + 1);
  int i3 = min(capLen - 1, i1 + 2);

  vec4 p0 = texelFetch(u_historyTex, ivec2(i0, 0), 0);
  vec4 p1 = texelFetch(u_historyTex, ivec2(i1, 0), 0);
  vec4 p2 = texelFetch(u_historyTex, ivec2(i2, 0), 0);
  vec4 p3 = texelFetch(u_historyTex, ivec2(i3, 0), 0);

  float t2 = t * t;
  float t3 = t2 * t;
  float tau = 0.35;

  vec4 m1 = tau * (p2 - p0);
  vec4 m2 = tau * (p3 - p1);

  float h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
  float h10 = t3 - 2.0 * t2 + t;
  float h01 = -2.0 * t3 + 3.0 * t2;
  float h11 = t3 - t2;

  vec4 val = h00 * p1 + h10 * m1 + h01 * p2 + h11 * m2;
  derivDf = (6.0 * t2 - 6.0 * t) * p1
          + (3.0 * t2 - 4.0 * t + 1.0) * m1
          + (-6.0 * t2 + 6.0 * t) * p2
          + (3.0 * t2 - 2.0 * t) * m2;

  return vec4(val.rgb, clamp(val.a, 0.0, 1.0));
}

void main() {
  vec2 px = gl_FragCoord.xy;
  float volSplitPx = u_resAndVol.z;
  float dpr = u_resAndVol.w;
  float gridStep = max(1e-6, u_viewAndGrid.z);
  float onsetPulse = u_viewAndGrid.w;
  float visFrames = max(10.0, u_timeAndScale.x);
  float panFrames = u_timeAndScale.y;

  int capLen = u_counts.x;
  int recFrames = u_counts.y;
  int candlePeriod = u_counts.z;
  int candleCount = u_counts.w;
  int liveFrames = u_candleMeta.x;
  int lastBucketMod = u_candleMeta.y;
  float gridStride = float(max(1, u_candleMeta.z));
  bool isLog = u_candleMeta.w > 0;

  vec3 col = mix(vec3(0.018, 0.028, 0.055), vec3(0.028, 0.045, 0.085), v_uv.y * 0.75);
  vec2 radialDelta = (v_uv - vec2(0.88, 0.38)) * vec2(1.1, 1.4);
  col += vec3(0.014, 0.042, 0.075) * exp(-dot(radialDelta, radialDelta) * 3.0);

  float pLeft = u_plotRect.x;
  float pBot = u_plotRect.y;
  float pRight = u_plotRect.z;
  float pTop = u_plotRect.w;
  float plotW = max(1.0, pRight - pLeft);
  float volTop = volSplitPx - 4.0 * dpr;
  float mainBot = volSplitPx + 4.0 * dpr;
  float mainTop = pTop;

  bool insidePlot = (px.x >= pLeft && px.x <= pRight && px.y >= pBot && px.y <= pTop);

  if (insidePlot) {
    float u = (px.x - pLeft) / plotW;
    float relFrame = -panFrames - (1.0 - u) * visFrames;
    float pxPerFrame = plotW / visFrames;

    float frameFromLiveStart = relFrame + float(liveFrames - 1);
    float gridMod = mod(float(lastBucketMod) + frameFromLiveStart / float(candlePeriod), gridStride);
    float vGridDistPx = min(gridMod, gridStride - gridMod) * float(candlePeriod) * pxPerFrame;
    float vGrid = 1.0 - smoothstep(0.0, 1.1 * dpr, vGridDistPx);
    col = mix(col, vec3(0.068, 0.105, 0.175), vGrid * 0.55);

    if (px.y >= mainBot) {
      float pad = (mainTop - mainBot) * 0.06;
      float usableH = max(1.0, (mainTop - mainBot) - 2.0 * pad);
      float viewSpan = max(1e-5, u_viewAndGrid.y - u_viewAndGrid.x);
      float pyVal = u_viewAndGrid.x + ((px.y - (mainBot + pad)) / usableH) * viewSpan;
      float nearestTick = floor(pyVal / gridStep + 0.5) * gridStep;
      float gy = dispToMainPy(nearestTick, mainBot, mainTop);

      if (gy >= mainBot + 2.0 * dpr && gy <= mainTop - 2.0 * dpr) {
        float dy = abs(px.y - gy);
        int stepIdx = int(floor(nearestTick / gridStep + 0.5));
        bool major = (stepIdx % 2 == 0);
        float lineA = 1.0 - smoothstep(0.0, (major ? 1.1 : 0.8) * dpr, dy);
        vec3 gridCol = major ? vec3(0.088, 0.138, 0.225) : vec3(0.055, 0.085, 0.145);
        col = mix(col, gridCol, lineA * (major ? 0.85 : 0.50));
      }
    }

    float divDist = abs(px.y - volSplitPx);
    float divLine = 1.0 - smoothstep(0.0, 1.1 * dpr, divDist);
    col = mix(col, vec3(0.11, 0.17, 0.28), divLine);

    if (recFrames > 0) {
      float fPos = float(capLen - 1) + relFrame;
      float firstValidF = float(capLen - recFrames);
      float validMask = smoothstep(firstValidF - 0.6, firstValidF + 0.6, fPos);

      vec4 derivDf = vec4(0.0);
      vec4 curSig = sampleHistorySpline(fPos, derivDf);

      float rawDisp = valToDisplay(curSig.r);
      float emaDisp = valToDisplay(curSig.g);
      float slowDisp = valToDisplay(curSig.b);

      float rawPy = dispToMainPy(rawDisp, mainBot, mainTop);
      float emaPy = dispToMainPy(emaDisp, mainBot, mainTop);
      float slowPy = dispToMainPy(slowDisp, mainBot, mainTop);

      float viewSpan = max(1e-5, u_viewAndGrid.y - u_viewAndGrid.x);
      float usableMainH = max(1.0, (mainTop - mainBot) * 0.88);
      float slopeFactor = (usableMainH / viewSpan) / max(pxPerFrame, 0.05);

      if (px.y >= mainBot && px.y <= emaPy && validMask > 0.001) {
        float hNorm = clamp((px.y - mainBot) / max(1.0, emaPy - mainBot), 0.0, 1.0);
        bool upTrend = curSig.g >= curSig.b;
        vec3 areaTint = upTrend ? vec3(0.0, 0.85, 0.78) : vec3(0.95, 0.16, 0.48);
        float areaAlpha = (0.015 + 0.16 * pow(hNorm, 2.1)) * validMask;
        col = mix(col, areaTint, areaAlpha);
      }

      if (candleCount > 0) {
        int centerOffset = int(floor((relFrame + float(liveFrames - 1) + 0.5) / float(candlePeriod)));
        int baseIdx = (candleCount - 1) + centerOffset;
        float slotPx = float(candlePeriod) * pxPerFrame;

        for (int k = -1; k <= 1; k++) {
          int cIdx = baseIdx + k;
          if (cIdx < 0 || cIdx >= candleCount) continue;

          vec4 ohlc = texelFetch(u_candleTex, ivec2(cIdx, 0), 0);
          vec4 meta = texelFetch(u_candleTex, ivec2(cIdx, 1), 0);

          float relCenterF = meta.x;
          float halfWidthF = meta.y;
          float volNorm = meta.z;
          bool isLiveCandle = meta.w > 0.5;

          float cu = 1.0 + (relCenterF + panFrames) / visFrames;
          float cPxX = mix(pLeft, pRight, cu);
          float maxSafeHw = max(0.75 * dpr, slotPx * 0.42);
          float hwPx = clamp(halfWidthF * pxPerFrame, 0.75 * dpr, maxSafeHw);

          bool isBull = ohlc.w >= ohlc.x;
          vec3 bullCol = vec3(0.0, 0.96, 0.72);
          vec3 bearCol = vec3(1.0, 0.18, 0.50);
          vec3 cCol = isBull ? bullCol : bearCol;

          if (px.y <= volTop) {
            float barH = max(2.0 * dpr, volNorm * (volTop - pBot));
            vec2 vCenter = vec2(cPxX, pBot + barH * 0.5);
            vec2 vHalf = vec2(max(0.7 * dpr, hwPx * 0.86), barH * 0.5);
            float vDist = sdBox(px - vCenter, vHalf);
            float vMask = 1.0 - smoothstep(-0.6 * dpr, 0.6 * dpr, vDist);
            float vTopGlow = smoothstep(0.0, barH, px.y - pBot);
            col = mix(col, cCol * (0.45 + 0.55 * vTopGlow), vMask * (isLiveCandle ? 0.68 : 0.44));
          }

          if (px.y >= mainBot) {
            float openPy = valToMainPy(ohlc.x, mainBot, mainTop);
            float highPy = valToMainPy(ohlc.y, mainBot, mainTop);
            float lowPy = valToMainPy(ohlc.z, mainBot, mainTop);
            float closePy = valToMainPy(ohlc.w, mainBot, mainTop);

            float bodyTop = max(openPy, closePy);
            float bodyBot = min(openPy, closePy);
            float bodyMidY = 0.5 * (bodyTop + bodyBot);
            float bodyHalfH = max(1.2 * dpr, 0.5 * (bodyTop - bodyBot));

            float wickW = min(0.8 * dpr, max(0.45 * dpr, slotPx * 0.15));
            float wickMidY = 0.5 * (highPy + lowPy);
            float wickHalfH = max(1.0 * dpr, 0.5 * (highPy - lowPy));
            float wickDist = sdBox(px - vec2(cPxX, wickMidY), vec2(wickW, wickHalfH));
            float wickAlpha = 1.0 - smoothstep(-0.5 * dpr, 0.65 * dpr, wickDist);

            vec2 bHalf = vec2(hwPx, bodyHalfH);
            float rad = min(1.5 * dpr, min(bHalf.x, bHalf.y));
            float bodyDist = sdRoundedBox(px - vec2(cPxX, bodyMidY), bHalf, rad);

            float bodyGlow = exp(-max(0.0, bodyDist) / (8.0 * dpr)) * (isLiveCandle ? 0.30 : 0.10);
            col += cCol * bodyGlow;

            if (bodyDist > 0.0) {
              col = mix(col, cCol * 0.94, wickAlpha * 0.88);
            }

            float fillMask = 1.0 - smoothstep(-0.5 * dpr, 0.55 * dpr, bodyDist);
            float borderW = min(1.1 * dpr, max(0.65 * dpr, hwPx * 0.45));
            float borderMask = 1.0 - smoothstep(0.0, borderW, abs(bodyDist));

            float fillStrength = isBull ? 0.36 : 0.44;
            if (isLiveCandle) fillStrength += 0.18;

            col = mix(col, cCol * 0.80, fillMask * fillStrength);
            col = mix(col, mix(cCol, vec3(1.0), isLiveCandle ? 0.35 : 0.14), borderMask * 0.92);
          }
        }
      }

      if (px.y >= mainBot && validMask > 0.001) {
        float rawDeriv = isLog ? derivDf.r : rawDisp * derivDf.r;
        float slowDeriv = isLog ? derivDf.b : slowDisp * derivDf.b;
        float emaDeriv = isLog ? derivDf.g : emaDisp * derivDf.g;

        float rawSlope = rawDeriv * slopeFactor;
        float rawDist = abs(px.y - rawPy) * inversesqrt(1.0 + rawSlope * rawSlope);
        float rawLine = 1.0 - smoothstep(0.0, 1.25 * dpr, rawDist);
        col = mix(col, vec3(0.86, 0.96, 1.0), rawLine * 0.40 * validMask);

        float sSlope = slowDeriv * slopeFactor;
        float sDist = abs(px.y - slowPy) * inversesqrt(1.0 + sSlope * sSlope);
        float sLine = 1.0 - smoothstep(0.0, 1.55 * dpr, sDist);
        float sGlow = exp(-sDist / (5.0 * dpr)) * 0.18;
        vec3 slowCol = vec3(0.49, 0.42, 1.0);
        col += slowCol * sGlow * validMask;
        col = mix(col, slowCol, sLine * 0.65 * validMask);

        float eSlope = emaDeriv * slopeFactor;
        float eDist = abs(px.y - emaPy) * inversesqrt(1.0 + eSlope * eSlope);

        float trendFactor = smoothstep(-0.022, 0.022, emaDeriv / viewSpan);
        vec3 emaCol = mix(vec3(1.0, 0.25, 0.56), vec3(0.16, 0.94, 1.0), trendFactor);

        float wideBloom = exp(-eDist / (13.0 * dpr)) * 0.30;
        float tightGlow = exp(-eDist / (3.4 * dpr)) * 0.58;
        float coreLine = 1.0 - smoothstep(0.45 * dpr, 1.9 * dpr, eDist);

        col += emaCol * (wideBloom + tightGlow) * validMask;
        col = mix(col, mix(emaCol, vec3(1.0), 0.46), coreLine * validMask);
      }

      if (px.y >= mainBot) {
        vec4 headSig = texelFetch(u_historyTex, ivec2(capLen - 1, 0), 0);
        float headRawPy = valToMainPy(headSig.r, mainBot, mainTop);
        float headEmaPy = valToMainPy(headSig.g, mainBot, mainTop);
        bool headBull = headSig.r >= headSig.g;
        vec3 headCol = headBull ? vec3(0.0, 0.96, 0.72) : vec3(1.0, 0.18, 0.50);

        float dashPattern = step(0.45, fract(px.x / (9.0 * dpr)));
        float hGuide = 1.0 - smoothstep(0.0, 0.95 * dpr, abs(px.y - headRawPy));
        col = mix(col, headCol * 0.85, hGuide * dashPattern * 0.55);

        float headU = 1.0 + panFrames / visFrames;
        float headPxX = mix(pLeft, pRight, headU);

        if (headPxX <= pRight + 32.0 * dpr) {
          float edgeLine = 1.0 - smoothstep(0.0, 1.3 * dpr, abs(px.x - headPxX));
          col = mix(col, vec3(0.22, 0.35, 0.56), edgeLine * 0.35);

          float distHead = length(px - vec2(headPxX, headRawPy));
          float pulseScale = 1.0 + onsetPulse * 1.05;
          float beaconHalo = exp(-distHead / (18.0 * dpr * pulseScale)) * (0.45 + 0.55 * onsetPulse);
          float beaconDot = 1.0 - smoothstep(2.2 * dpr, 3.6 * dpr, distHead);

          float ringRadius = (6.0 + (1.0 - onsetPulse) * 28.0) * dpr;
          float ringDist = abs(distHead - ringRadius);
          float ringAlpha = (1.0 - smoothstep(0.0, 1.6 * dpr, ringDist)) * onsetPulse * 0.68;

          col += headCol * (beaconHalo + ringAlpha);
          col = mix(col, vec3(1.0), beaconDot);

          float distEmaHead = length(px - vec2(headPxX, headEmaPy));
          float emaDot = 1.0 - smoothstep(1.6 * dpr, 2.8 * dpr, distEmaHead);
          col = mix(col, vec3(0.16, 0.94, 1.0), emaDot * 0.9);
        }
      }
    }
  }

  float borderX = min(abs(px.x - pLeft), abs(px.x - pRight));
  float borderY = min(abs(px.y - pBot), abs(px.y - pTop));
  if (px.x >= pLeft - 1.0 && px.x <= pRight + 1.0 && px.y >= pBot - 1.0 && px.y <= pTop + 1.0) {
    float boxEdge = 1.0 - smoothstep(0.0, 1.1 * dpr, min(borderX, borderY));
    col = mix(col, vec3(0.12, 0.19, 0.31), boxEdge * 0.85);
  }

  outColor = vec4(col, 1.0);
}`;
