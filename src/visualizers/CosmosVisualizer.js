import { MEL_BANDS, SPECTRO_COLS } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import {
  COSMOS_BG_FRAG_SRC,
  COSMOS_STAR_VERT_SRC,
  COSMOS_STAR_FRAG_SRC
} from '../shaders/cosmos.glsl.js';

const INSTANCE_COUNT = 2400;

export class CosmosVisualizer {
  constructor(store) {
    this.store = store;
    this.bgProgram = null;
    this.starProgram = null;
    this.bgVao = null;
    this.starVao = null;
    this.quadVbo = null;
    this.ubo = null;
    this.spectroTex = null;
    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;

    this.uboBuf = new ArrayBuffer(64);
    this.uboF32 = new Float32Array(this.uboBuf);
    this.uboI32 = new Int32Array(this.uboBuf);
  }

  init(gl) {
    this.bgProgram = createProgram(gl, FULLSCREEN_VERT_SRC, COSMOS_BG_FRAG_SRC);
    this.starProgram = createProgram(gl, COSMOS_STAR_VERT_SRC, COSMOS_STAR_FRAG_SRC);

    this.ubo = createStd140Ubo(gl, this.bgProgram, 'CosmosParams', 6, this.uboBuf.byteLength);
    const starBlockIdx = gl.getUniformBlockIndex(this.starProgram, 'CosmosParams');
    if (starBlockIdx === gl.INVALID_INDEX) {
      throw new Error('Uniform block "CosmosParams" missing in star shader.');
    }
    gl.uniformBlockBinding(this.starProgram, starBlockIdx, 6);

    gl.useProgram(this.starProgram);
    gl.uniform1i(gl.getUniformLocation(this.starProgram, 'u_spectroTex'), 0);

    this.bgVao = gl.createVertexArray();

    this.starVao = gl.createVertexArray();
    gl.bindVertexArray(this.starVao);
    this.quadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,  1, -1,  -1, 1,
      -1,  1,  1, -1,   1, 1
    ]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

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
    if (!this.bgProgram || !this.starProgram) return false;
    const s = this.store;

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
    i[15] = INSTANCE_COUNT;

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboBuf);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 6, this.ubo);

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.bgProgram);
    gl.bindVertexArray(this.bgVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(this.starProgram);
    gl.bindVertexArray(this.starVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, INSTANCE_COUNT);
    gl.disable(gl.BLEND);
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
    ctx.fillText(`COSMOS 3D · ${INSTANCE_COUNT} INSTANCED BOKEH GALAXY`, 18, 16);
  }

  destroy(gl) {
    if (this.spectroTex) gl.deleteTexture(this.spectroTex);
    if (this.quadVbo) gl.deleteBuffer(this.quadVbo);
    if (this.starVao) gl.deleteVertexArray(this.starVao);
    if (this.bgVao) gl.deleteVertexArray(this.bgVao);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.bgProgram) gl.deleteProgram(this.bgProgram);
    if (this.starProgram) gl.deleteProgram(this.starProgram);
    this.bgProgram = null;
    this.starProgram = null;
  }
}
