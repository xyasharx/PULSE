import { CHROMA_BINS, CHROMA_RING_COLS, COF_NOTE_NAMES } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import { HELIX_FRAG_SRC } from '../shaders/helix.frag.js';

export class HelixVisualizer {
  constructor(store) {
    this.store = store;
    this.program = null;
    this.ubo = null;
    this.chromaLiveTex = null;
    this.chromaRingTex = null;
    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;

    this.uboBuf = new ArrayBuffer(64);
    this.uboF32 = new Float32Array(this.uboBuf);
    this.uboI32 = new Int32Array(this.uboBuf);
  }

  init(gl) {
    this.program = createProgram(gl, FULLSCREEN_VERT_SRC, HELIX_FRAG_SRC);
    this.ubo = createStd140Ubo(gl, this.program, 'HelixParams', 2, this.uboBuf.byteLength);

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_chromaLiveTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_chromaRingTex'), 1);

    this.chromaLiveTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: CHROMA_BINS,
      height: 1
    });

    this.chromaRingTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: CHROMA_RING_COLS,
      height: CHROMA_BINS,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.REPEAT,
      wrapT: gl.CLAMP_TO_EDGE
    });

    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;
  }

  renderGl(gl, width, height) {
    if (!this.program) return false;
    const s = this.store;

    gl.useProgram(this.program);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 2, this.ubo);

    const epochMatch = this.lastSyncEpoch === s.epoch;
    const needsSync = !epochMatch || this.lastSyncFrame !== s.totalFrames;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.chromaLiveTex);
    if (needsSync) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CHROMA_BINS, 1, gl.RGBA, gl.UNSIGNED_BYTE, s.chromaLiveBytes);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.chromaRingTex);
    if (epochMatch && this.lastSyncFrame === s.totalFrames - 1 && s.totalFrames > 0) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, s.chromaHeadCol, 0, 1, CHROMA_BINS, gl.RGBA, gl.UNSIGNED_BYTE, s.chromaColBytes);
      this.lastSyncEpoch = s.epoch;
      this.lastSyncFrame = s.totalFrames;
    } else if (needsSync) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CHROMA_RING_COLS, CHROMA_BINS, gl.RGBA, gl.UNSIGNED_BYTE, s.chromaGridBytes);
      this.lastSyncEpoch = s.epoch;
      this.lastSyncFrame = s.totalFrames;
    }

    const dpr = s.dpr;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxR = Math.min(width, height) * 0.43;

    const f = this.uboF32;
    const i = this.uboI32;

    f[0] = width;
    f[1] = height;
    f[2] = cx;
    f[3] = cy;

    f[4] = maxR;
    f[5] = dpr;
    f[6] = s.latestBass;
    f[7] = s.onsetPulse;

    f[8] = s.latestTonality;
    f[9] = s.latestCentroidNorm;
    f[10] = s.latestSpeed;
    f[11] = 0;

    i[12] = s.chromaHeadCol;
    i[13] = s.chromaRecordedCols;
    i[14] = CHROMA_RING_COLS;
    i[15] = CHROMA_BINS;

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboBuf);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  renderHud(ctx, glRendered) {
    const s = this.store;
    if (!glRendered) {
      ctx.fillStyle = '#060a13';
      ctx.fillRect(0, 0, s.cssW, s.cssH);
    }

    const cx = s.cssW * 0.5;
    const cy = s.cssH * 0.5;
    const maxR = Math.min(s.cssW, s.cssH) * 0.43;
    const labelR = maxR * 0.965;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < CHROMA_BINS; i++) {
      const a = (i / CHROMA_BINS) * Math.PI * 2;
      const lx = cx + Math.sin(a) * labelR;
      const ly = cy - Math.cos(a) * labelR;
      const active = s.chromaCoF[i];

      ctx.font = active > 0.42
        ? '700 12px "JetBrains Mono", ui-monospace, monospace'
        : '600 11px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = active > 0.42
        ? '#e8f0fe'
        : `rgba(126, 147, 181, ${(0.45 + 0.55 * active).toFixed(2)})`;
      ctx.fillText(COF_NOTE_NAMES[i], lx, ly);
    }

    if (s.detectedChord && s.detectedChord !== '--') {
      ctx.font = '700 12px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(s.detectedChord, cx, cy);
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#5e7499';
    ctx.fillText('CIRCLE OF FIFTHS HARMONIC HELIX · 180F RING', 18, 16);
  }

  destroy(gl) {
    if (this.chromaLiveTex) gl.deleteTexture(this.chromaLiveTex);
    if (this.chromaRingTex) gl.deleteTexture(this.chromaRingTex);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
  }
}
