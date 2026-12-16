export const NEBULA_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform NebulaParams {
  vec4 u_resAndCam;     // (resX, resY, camYaw, camPitch)
  vec4 u_zoomAndAudio;  // (camZoom, audioPhase, bass, onsetPulse)
  vec4 u_metrics;       // (mel, speed, centroidNorm, tonality)
  vec4 u_extra;         // (instEnergy, 0, 0, 0)
};

uniform sampler2D u_eqTex;         // 64 x 1 RGBA8 (cur, peak, flux, 1)
uniform sampler2D u_chromaLiveTex; // 12 x 1 RGBA8 (val, peak, tonality, 1)

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

vec3 acesToneMap(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 iridescentPalette(float t, float centroidNorm) {
  vec3 a = vec3(0.45, 0.50, 0.65);
  vec3 b = vec3(0.45, 0.42, 0.35);
  vec3 c = vec3(1.00, 1.00, 1.00);
  vec3 d = vec3(0.05 + 0.25 * centroidNorm, 0.38, 0.72 - 0.20 * centroidNorm);
  return clamp(a + b * cos(6.2831853 * (c * t + d)), 0.0, 1.0);
}

float mapOrb(vec3 p) {
  float bass = u_zoomAndAudio.z;
  float onset = u_zoomAndAudio.w;
  float phase = u_zoomAndAudio.y;
  float mel = u_metrics.x;
  float speed = u_metrics.y;

  vec3 q = p - vec3(0.0, 0.22 + 0.08 * bass, 0.0);
  float r = length(q);
  vec3 dir = q / max(r, 1e-4);

  // Spherical harmonic sampling of real 64-band EQ + 12-note Chromagram
  float elevU = clamp(acos(clamp(dir.y, -1.0, 1.0)) / 3.14159265, 0.02, 0.98);
  float azim = atan(dir.z, dir.x);
  float azimU = fract(azim / 6.2831853 + phase * 0.06);

  float bandEnergy = textureLod(u_eqTex, vec2(elevU, 0.5), 0.0).r;
  float chromaEnergy = textureLod(u_chromaLiveTex, vec2(azimU, 0.5), 0.0).r;

  float harmonicLobe = sin(azim * 4.0 + phase * 0.7) * cos(dir.y * 5.0 - phase * 0.4);
  float disp = 0.26 * bandEnergy + 0.22 * chromaEnergy + 0.08 * mel * harmonicLobe;
  float coreR = 0.78 + 0.22 * bass + 0.10 * onset + disp;
  float d = r - coreR;

  // 4 orbiting harmonic droplets that bud out and merge via smin on kicks & melody hits
  float orbitR = 1.18 + 0.35 * onset + 0.18 * speed;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float a = phase * (0.45 + 0.12 * fi) + fi * 1.5707963;
    float cVal = textureLod(u_chromaLiveTex, vec2((fi * 3.0 + 0.5) / 12.0, 0.5), 0.0).r;
    vec3 satPos = vec3(cos(a) * orbitR, 0.25 + 0.32 * sin(a * 1.5 + fi), sin(a) * orbitR);
    float satR = 0.14 + 0.18 * cVal + 0.08 * bass;
    d = smin(d, length(p - satPos) - satR, 0.42);
  }
  return d;
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(0.0025, -0.0025);
  return normalize(
    e.xyy * mapOrb(p + e.xyy) +
    e.yyx * mapOrb(p + e.yyx) +
    e.yxy * mapOrb(p + e.yxy) +
    e.xxx * mapOrb(p + e.xxx)
  );
}

vec3 renderSkyAurora(vec3 rd) {
  float bass = u_zoomAndAudio.z;
  float onset = u_zoomAndAudio.w;
  float phase = u_zoomAndAudio.y;
  float mel = u_metrics.x;
  float cent = u_metrics.z;

  float horizon = pow(1.0 - max(rd.y, 0.0), 4.0);
  vec3 sky = mix(vec3(0.015, 0.024, 0.058), vec3(0.055, 0.115, 0.235), horizon);

  // Audio-driven volumetric aurora veil across upper hemisphere
  if (rd.y > 0.02) {
    float az = atan(rd.z, rd.x);
    float eqSample = textureLod(u_eqTex, vec2(fract(az / 6.2831853), 0.5), 0.0).r;
    float wave = sin(az * 3.0 + phase * 0.5) * cos(rd.y * 8.0 - phase * 0.3);
    float band = exp(-pow((rd.y - 0.28 - 0.12 * wave) * 4.5, 2.0));
    vec3 aurCol = iridescentPalette(0.35 + 0.25 * wave + 0.2 * cent, cent);
    sky += aurCol * band * (0.18 + 0.85 * eqSample + 0.45 * mel + 0.3 * onset);
  }

  // Subtle starfield glint modulated by high-band energy
  vec3 cell = floor(rd * 140.0);
  float rnd = fract(sin(dot(cell, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  if (rnd > 0.993) {
    float starFade = smoothstep(0.04, 0.35, rd.y);
    sky += vec3(0.7, 0.88, 1.0) * starFade * (0.35 + 0.65 * onset + 0.4 * bass);
  }
  return sky;
}

vec4 traceOrb(vec3 ro, vec3 rd) {
  // Analytical bounding sphere intersection around (0, 0.22, 0), radius 2.55
  vec3 oc = ro - vec3(0.0, 0.22, 0.0);
  float b = dot(oc, rd);
  float c = dot(oc, oc) - 2.55 * 2.55;
  float disc = b * b - c;
  if (disc < 0.0) return vec4(0.0);

  float sqrtD = sqrt(disc);
  float t = max(0.0, -b - sqrtD);
  float tMax = -b + sqrtD;

  float minD = 1e6;
  for (int i = 0; i < 52; i++) {
    vec3 p = ro + rd * t;
    float d = mapOrb(p);
    minD = min(minD, d);
    if (d < 0.0025) {
      vec3 n = calcNormal(p);
      vec3 viewDir = -rd;
      float ndotv = clamp(dot(n, viewDir), 0.0, 1.0);
      float fresnel = pow(1.0 - ndotv, 3.2);

      float cent = u_metrics.z;
      float onset = u_zoomAndAudio.w;
      float tonality = u_metrics.w;

      vec3 reflDir = reflect(rd, n);
      vec3 reflCol = renderSkyAurora(reflDir);
      vec3 iri = iridescentPalette(ndotv * 0.85 + 0.15 * n.y + u_zoomAndAudio.y * 0.05, cent);

      // Two soft audio-reactive key lights
      vec3 lDir1 = normalize(vec3(0.6, 0.8, 0.5));
      vec3 lDir2 = normalize(vec3(-0.7, -0.3, 0.6));
      float diff1 = max(dot(n, lDir1), 0.0);
      float spec1 = pow(max(dot(reflect(-lDir1, n), viewDir), 0.0), 28.0);
      float diff2 = max(dot(n, lDir2), 0.0);

      vec3 baseGlass = mix(vec3(0.04, 0.09, 0.18), iri, 0.55 + 0.35 * tonality);
      vec3 hitCol = baseGlass * (0.25 + 0.85 * diff1)
                  + vec3(1.0, 0.32, 0.68) * diff2 * 0.45
                  + reflCol * (0.45 + 0.55 * fresnel)
                  + iri * fresnel * (1.25 + 0.9 * onset)
                  + vec3(0.9, 0.98, 1.0) * spec1 * 0.85;
      return vec4(hitCol, 1.0);
    }
    t += d * 0.82;
    if (t > tMax) break;
  }

  // Dreamy corona bloom around the silhouette even on near-miss rays
  float corona = exp(-max(0.0, minD) * 5.2) * (0.35 + 0.65 * u_zoomAndAudio.w + 0.4 * u_zoomAndAudio.z);
  vec3 coronaCol = iridescentPalette(0.2 + u_metrics.z * 0.6, u_metrics.z);
  return vec4(coronaCol * corona, 0.0);
}

void main() {
  vec2 res = u_resAndCam.xy;
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / max(res.y, 1.0);

  float yaw = u_resAndCam.z;
  float pitch = clamp(u_resAndCam.w, -0.10, 1.20);
  float dist = 4.2 / clamp(u_zoomAndAudio.x, 0.45, 2.2);

  vec3 target = vec3(0.0, 0.10, 0.0);
  float cp = cos(pitch);
  vec3 ro = target + dist * vec3(sin(yaw) * cp, sin(pitch), cos(yaw) * cp);
  vec3 ww = normalize(target - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.65 * ww);

  vec3 col = renderSkyAurora(rd);

  // Mirror ocean plane at y = -1.25
  float waterY = -1.25;
  if (rd.y < -0.002 && ro.y > waterY) {
    float tWater = (waterY - ro.y) / rd.y;
    vec3 wp = ro + rd * tWater;
    float wDist = length(wp.xz);

    // Subtle concentric audio ripple centered under orb
    float rippleAmp = 0.015 + 0.045 * u_zoomAndAudio.z + 0.03 * u_zoomAndAudio.w;
    float eqWave = textureLod(u_eqTex, vec2(fract(wDist * 0.14), 0.5), 0.0).r;
    float ripple = sin(wDist * 6.0 - u_zoomAndAudio.y * 2.2) * exp(-wDist * 0.22) * (rippleAmp + 0.03 * eqWave);
    vec3 wNormal = normalize(vec3(wp.x * ripple, 1.0, wp.z * ripple));
    vec3 reflRd = reflect(rd, wNormal);

    vec3 wReflSky = renderSkyAurora(reflRd);
    vec4 reflOrb = traceOrb(wp + vec3(0.0, 0.02, 0.0), reflRd);
    vec3 wRefl = mix(wReflSky + reflOrb.rgb, reflOrb.rgb, reflOrb.a);

    float wFresnel = pow(1.0 - max(dot(-rd, wNormal), 0.0), 3.5);
    float fog = exp(-tWater * 0.055);
    vec3 waterCol = mix(vec3(0.012, 0.022, 0.050), wRefl, 0.35 + 0.60 * wFresnel);
    col = mix(col, waterCol, fog);
  }

  vec4 orb = traceOrb(ro, rd);
  col = mix(col + orb.rgb, orb.rgb, orb.a);

  // Subtle radial vignette + ACES Filmic Tone Mapping + Gamma
  col *= 1.0 - 0.18 * dot(uv, uv);
  col = pow(acesToneMap(col), vec3(1.0 / 2.2));
  outColor = vec4(col, 1.0);
}`;
