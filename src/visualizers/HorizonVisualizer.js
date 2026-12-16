import { MEL_BANDS, SPECTRO_COLS } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import { HORIZON_FRAG_SRC } from '../shaders/horizon.frag.js';

export class HorizonVisualizer {
  constructor(store) {
    this.store = store;
    this.program = null;
    this.ubo = null;
    this.spectroTex = null;
    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;

    this.uboBuf = new ArrayBuffer(64);
    this.uboF32 = new Float32Array(this.uboBuf);
    this.uboI32 = new Int32Array(this.uboBuf);
  }

  init(gl) {
    this.program = createProgram(gl, FULLSCREEN_VERT_SRC, HORIZON_FRAG_SRC);
    this.ubo = createStd140Ubo(gl, this.program, 'HorizonParams', 5, this.uboBuf.byteLength);

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_spectroTex'), 0);

    this.spectroTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: SPECTRO_COLS,
      height: MEL_BANDS,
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
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 5, this.ubo);

    const epochMatch = this.lastSyncEpoch === s.epoch;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.spectroTex);

    if (epochMatch && this.lastSyncFrame === s.totalFrames - 1 && s.totalFrames > 0) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, s.spectroHeadCol, 0, 1, MEL_BANDS, gl.RGBA, gl.UNSIGNED_BYTE, s.spectroColBytes);
      this.lastSyncFrame = s.totalFrames;
    } else if (!epochMatch || this.lastSyncFrame !== s.totalFrames) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SPECTRO_COLS, MEL_BANDS, gl.RGBA, gl.UNSIGNED_BYTE, s.spectroGridBytes);
      this.lastSyncEpoch = s.epoch;
      this.lastSyncFrame = s.totalFrames;
    }

    const f = this.uboF32;
    const i = this.uboI32;

    f[0] = width;
    f[1] = height;
    f[2] = s.camYaw;
    f[3] = s.camPitch;

    f[4] = s.camZoom;
    f[5] = s.audioPhase;
    f[6] = s.latestBass;
    f[7] = s.onsetPulse;

    f[8] = s.latestMel;
    f[9] = s.latestSpeed;
    f[10] = s.latestCentroidNorm;
    f[11] = s.latestTonality;

    i[12] = s.spectroHeadCol;
    i[13] = s.spectroRecordedCols;
    i[14] = SPECTRO_COLS;
    i[15] = 0;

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

    ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#5e7499';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('HORIZON 3D · SCROLLING 64-BAND SPECTRAL CANYON', 18, 16);
  }

  destroy(gl) {
    if (this.spectroTex) gl.deleteTexture(this.spectroTex);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
  }
}
