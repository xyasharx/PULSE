export const HORIZON_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform HorizonParams {
  vec4 u_resAndCam;     // (resX, resY, camYaw, camPitch)
  vec4 u_zoomAndAudio;  // (camZoom, audioPhase, bass, onsetPulse)
  vec4 u_metrics;       // (mel, speed, centroidNorm, tonality)
  ivec4 u_ringMeta;     // (headCol, recordedCols, totalCols, 0)
};

uniform sampler2D u_spectroTex; // 360 x 64 RGBA8 (LINEAR, REPEAT on S)

vec3 acesToneMap(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// True rolling audio terrain heightfield from 360x64 spectrogram history
vec2 sampleTerrain(vec2 xz) {
  int headCol = u_ringMeta.x;
  int recCols = u_ringMeta.y;
  int totalCols = max(1, u_ringMeta.z);

  float zDist = clamp(xz.y, 0.0, 32.0);
  float colBack = (zDist / 32.0) * float(totalCols - 1);

  if (recCols <= 0 || colBack > float(recCols)) {
    return vec2(0.0);
  }

  float ringU = fract((float(headCol) + 0.5 - colBack) / float(totalCols));
  float ax = abs(xz.x);

  // Canyon river floor in center (ax < 0.75); terraces & mountains outward
  float valleyMask = smoothstep(0.55, 2.6, ax);
  float bandV = clamp((ax - 0.55) / 8.5, 0.0, 1.0);

  vec4 spec = textureLod(u_spectroTex, vec2(ringU, bandV), 0.0);
  float energy = spec.r;
  float flux = spec.b;

  float ridgeShape = 0.7 + 1.35 * smoothstep(0.0, 0.85, bandV);
  float h = energy * valleyMask * 2.55 * ridgeShape;
  return vec2(h, max(energy, flux));
}

vec3 calcTerrainNormal(vec2 xz) {
  float e = 0.06;
  float hL = sampleTerrain(xz - vec2(e, 0.0)).x;
  float hR = sampleTerrain(xz + vec2(e, 0.0)).x;
  float hD = sampleTerrain(xz - vec2(0.0, e)).x;
  float hU = sampleTerrain(xz + vec2(0.0, e)).x;
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

vec3 renderAstralSky(vec3 rd) {
  float bass = u_zoomAndAudio.z;
  float onset = u_zoomAndAudio.w;
  float cent = u_metrics.z;

  float up = clamp(rd.y, 0.0, 1.0);
  vec3 sky = mix(vec3(0.07, 0.03, 0.14), vec3(0.015, 0.025, 0.065), pow(up, 0.65));

  // Dreamy horizon glow
  float glowH = exp(-abs(rd.y) * 9.0);
  sky += mix(vec3(0.00, 0.72, 0.88), vec3(1.00, 0.22, 0.60), cent) * glowH * (0.45 + 0.45 * bass);

  // Sliced Retro-Astral Sun / Moon above horizon at -Z
  vec3 sunDir = normalize(vec3(0.0, 0.16 + 0.03 * bass, -1.0));
  float sunCos = dot(rd, sunDir);
  float sunAng = acos(clamp(sunCos, -1.0, 1.0));
  float sunRadius = 0.18 + 0.025 * onset;

  if (sunAng < sunRadius * 2.4) {
    float halo = exp(-sunAng * 12.0) * (0.55 + 0.55 * onset);
    sky += vec3(0.95, 0.25, 0.68) * halo * 0.65;

    if (sunAng < sunRadius) {
      float vSun = clamp((rd.y - (sunDir.y - sunRadius)) / (2.0 * sunRadius), 0.0, 1.0);
      float scan = step(0.18 + 0.25 * (1.0 - vSun), fract(vSun * 9.0));
      float discMask = smoothstep(sunRadius, sunRadius - 0.004, sunAng);
      vec3 sunCol = mix(vec3(1.00, 0.22, 0.56), vec3(0.20, 0.95, 1.00), vSun);
      sky = mix(sky, sunCol * 1.4, discMask * mix(1.0, scan, step(vSun, 0.65)));
    }
  }

  // Distant starlight
  vec3 cell = floor(rd * 160.0);
  float rnd = fract(sin(dot(cell, vec3(19.19, 73.73, 37.37))) * 43758.5453);
  if (rnd > 0.994 && rd.y > 0.04) {
    sky += vec3(0.75, 0.92, 1.0) * smoothstep(0.04, 0.25, rd.y) * (0.35 + 0.65 * onset);
  }
  return sky;
}

void main() {
  vec2 res = u_resAndCam.xy;
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / max(res.y, 1.0);

  float yaw = clamp(u_resAndCam.z, -0.85, 0.85);
  float pitch = clamp(u_resAndCam.w, 0.06, 0.85);
  float zoom = clamp(u_zoomAndAudio.x, 0.50, 2.2);

  vec3 ro = vec3(sin(yaw) * 2.4, (1.95 + 1.8 * pitch) / zoom, -1.5);
  vec3 target = vec3(-sin(yaw) * 1.8, 0.35, 14.0);
  vec3 ww = normalize(target - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.55 * ww);

  vec3 skyCol = renderAstralSky(rd);
  vec3 col = skyCol;

  // March terrain only for rays looking toward ground slab (y <= 3.6)
  if (rd.y < 0.22) {
    float t = max(0.2, (3.6 - ro.y) / min(rd.y, -0.0001));
    if (ro.y <= 3.6) t = 0.2;

    float prevT = t;
    bool hit = false;
    float hitT = 0.0;

    for (int i = 0; i < 72; i++) {
      vec3 p = ro + rd * t;
      if (p.z > 31.5 || p.y < -0.2) break;
      float h = sampleTerrain(p.xz).x;
      if (p.y <= h) {
        hit = true;
        // 4-step bisection refinement eliminates contour stair-stepping on steep peaks
        float tLo = prevT;
        float tHi = t;
        for (int b = 0; b < 4; b++) {
          float tMid = 0.5 * (tLo + tHi);
          vec3 pm = ro + rd * tMid;
          if (pm.y <= sampleTerrain(pm.xz).x) tHi = tMid;
          else tLo = tMid;
        }
        hitT = 0.5 * (tLo + tHi);
        break;
      }
      prevT = t;
      t += 0.09 + 0.020 * t;
    }

    if (hit) {
      vec3 hp = ro + rd * hitT;
      vec2 tInfo = sampleTerrain(hp.xz);
      vec3 n = calcTerrainNormal(hp.xz);

      // Screen-space derivative anti-aliased glowing wireframe grid
      vec2 gridCoord = hp.xz * vec2(2.0, 1.4);
      vec2 fw = clamp(fwidth(gridCoord), vec2(1e-4), vec2(0.18));
      vec2 gridFrac = abs(fract(gridCoord - 0.5) - 0.5) / fw;
      float lineDist = min(gridFrac.x, gridFrac.y);
      float gridMask = 1.0 - min(lineDist, 1.0);

      // Glowing central river channel lines
      float riverGlow = exp(-abs(hp.x) * 1.9) * (0.35 + 0.65 * u_zoomAndAudio.z);
      vec3 peakCol = mix(vec3(0.00, 0.88, 0.82), vec3(1.00, 0.22, 0.62), smoothstep(0.35, 1.8, tInfo.x));
      vec3 surfaceCol = mix(vec3(0.015, 0.025, 0.060), peakCol * 0.28, tInfo.y);

      float light = max(dot(n, normalize(vec3(0.0, 0.55, 0.85))), 0.15);
      surfaceCol *= light;
      surfaceCol += peakCol * gridMask * (0.45 + 0.85 * tInfo.y);
      surfaceCol += vec3(0.18, 0.94, 1.0) * riverGlow * gridMask;

      float fog = exp(-hitT * 0.062);
      col = mix(skyCol, surfaceCol, fog);
    }
  }

  col = pow(acesToneMap(col), vec3(1.0 / 2.2));
  outColor = vec4(col, 1.0);
}`;
