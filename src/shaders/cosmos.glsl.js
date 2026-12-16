export const COSMOS_BG_FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

layout(std140) uniform CosmosParams {
  vec4 u_resAndCam;     // (resX, resY, camYaw, camPitch)
  vec4 u_zoomAndAudio;  // (camZoom, audioPhase, bass, onsetPulse)
  vec4 u_metrics;       // (mel, speed, centroidNorm, tonality)
  ivec4 u_ringMeta;     // (headCol, recordedCols, totalCols, instanceCount)
};

void main() {
  vec2 res = u_resAndCam.xy;
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / max(res.y, 1.0);
  float r = length(uv);

  float bass = u_zoomAndAudio.z;
  float onset = u_zoomAndAudio.w;
  float cent = u_metrics.z;

  vec3 col = mix(vec3(0.010, 0.014, 0.034), vec3(0.022, 0.036, 0.082), exp(-r * r * 1.4));
  vec3 coreTint = mix(vec3(0.00, 0.52, 0.72), vec3(0.68, 0.18, 0.62), cent);
  col += coreTint * exp(-r * 3.8) * (0.20 + 0.40 * bass + 0.35 * onset);

  outColor = vec4(col, 1.0);
}`;

export const COSMOS_STAR_VERT_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in vec2 a_corner;

layout(std140) uniform CosmosParams {
  vec4 u_resAndCam;     // (resX, resY, camYaw, camPitch)
  vec4 u_zoomAndAudio;  // (camZoom, audioPhase, bass, onsetPulse)
  vec4 u_metrics;       // (mel, speed, centroidNorm, tonality)
  ivec4 u_ringMeta;     // (headCol, recordedCols, totalCols, instanceCount)
};

uniform sampler2D u_spectroTex; // 360 x 64 RGBA8

out vec2 v_local;
out vec3 v_color;
out float v_alpha;
out float v_flare;

vec3 galaxyPalette(float t, float cent) {
  vec3 c0 = vec3(0.12, 0.92, 1.00);
  vec3 c1 = vec3(0.00, 0.96, 0.72);
  vec3 c2 = vec3(0.58, 0.42, 1.00);
  vec3 c3 = vec3(1.00, 0.24, 0.62);
  vec3 a = mix(c0, c1, smoothstep(0.0, 0.45, t));
  vec3 b = mix(c2, c3, smoothstep(0.45, 1.0, t));
  return mix(a, b, clamp(t * 0.7 + cent * 0.3, 0.0, 1.0));
}

void main() {
  int inst = gl_InstanceID;
  const int ARMS = 40;
  int ringIdx = inst / ARMS; // 0 .. 59 depth echoes
  int armIdx = inst % ARMS;  // 0 .. 39 frequency spiral arms

  int headCol = u_ringMeta.x;
  int recCols = u_ringMeta.y;
  int totalCols = max(1, u_ringMeta.z);

  float colBack = float(ringIdx) * 3.0;
  float ringU = fract((float(headCol) + 0.5 - colBack) / float(totalCols));
  float bandV = float(armIdx) / float(ARMS - 1);

  vec4 spec = textureLod(u_spectroTex, vec2(ringU, bandV), 0.0);
  float energy = (recCols > 0 && colBack <= float(recCols)) ? spec.r : 0.02;
  float flux = (recCols > 0 && colBack <= float(recCols)) ? spec.b : 0.0;

  float phase = u_zoomAndAudio.y;
  float bass = u_zoomAndAudio.z;
  float onset = u_zoomAndAudio.w;

  // Golden-angle spiral phyllotaxis twisted smoothly by audio phase
  float radius = 0.45 + float(ringIdx) * 0.13 + energy * 1.45;
  float theta = float(armIdx) * 2.3999632 + float(ringIdx) * 0.17 - phase * (0.42 + 0.25 * bandV);
  float height = (energy - 0.22) * 2.35 * sin(theta * 2.0 + float(ringIdx) * 0.15) + flux * 0.85;

  vec3 wp = vec3(radius * cos(theta), height, radius * sin(theta));

  // Shared 3D orbit camera transform
  float yaw = u_resAndCam.z;
  float pitch = clamp(u_resAndCam.w, -1.25, 1.25);
  float dist = 9.5 / clamp(u_zoomAndAudio.x, 0.40, 2.4);

  float cp = cos(pitch);
  vec3 ro = dist * vec3(sin(yaw) * cp, sin(pitch), cos(yaw) * cp);
  vec3 ww = normalize(-ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);

  vec3 rel = wp - ro;
  float cz = dot(rel, ww);
  if (cz < 0.35) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_alpha = 0.0;
    v_local = a_corner;
    v_color = vec3(0.0);
    v_flare = 0.0;
    return;
  }

  float aspect = u_resAndCam.x / max(u_resAndCam.y, 1.0);
  float fovScale = 1.65;
  vec2 ndcCenter = vec2((dot(rel, uu) * fovScale / aspect) / cz, (dot(rel, vv) * fovScale) / cz);

  // Depth-of-field bokeh size + energy bloom
  float baseSize = (0.09 + 0.24 * energy + 0.14 * flux + 0.05 * bass) / cz;
  float dofSoft = clamp(abs(cz - dist * 0.85) * 0.12, 0.0, 1.0);
  float sizeNdc = baseSize * (1.0 + 0.45 * dofSoft);

  vec2 offset = vec2(a_corner.x / aspect, a_corner.y) * sizeNdc;
  gl_Position = vec4(ndcCenter + offset, 0.0, 1.0);

  float depthFade = 1.0 - smoothstep(0.0, 60.0, float(ringIdx));
  v_local = a_corner;
  v_color = galaxyPalette(bandV, u_metrics.z);
  v_alpha = (0.18 + 0.82 * energy) * depthFade * (0.75 + 0.35 * onset) / (1.0 + dofSoft * 0.8);
  v_flare = clamp(flux * 1.4 + energy * 0.45, 0.0, 1.0);
}`;

export const COSMOS_STAR_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_local;
in vec3 v_color;
in float v_alpha;
in float v_flare;

out vec4 outColor;

void main() {
  float d = length(v_local);
  if (d > 1.0 || v_alpha <= 0.002) discard;

  // Soft Gaussian bokeh disc + 4-point crystalline star flare on intense transients
  float bokeh = exp(-d * d * 4.2);
  float core = smoothstep(0.32, 0.0, d);
  float crossRay = exp(-abs(v_local.x) * 14.0) * exp(-abs(v_local.y) * 3.0)
                 + exp(-abs(v_local.y) * 14.0) * exp(-abs(v_local.x) * 3.0);

  vec3 col = v_color * (bokeh + crossRay * v_flare * 0.55) + vec3(0.95, 0.98, 1.0) * core * 0.65;
  float alpha = clamp((bokeh * 0.8 + crossRay * v_flare * 0.35) * v_alpha, 0.0, 1.0);
  outColor = vec4(col, alpha);
}`;
