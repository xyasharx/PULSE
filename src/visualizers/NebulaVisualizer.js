import { MEL_BANDS, CHROMA_BINS } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import { NEBULA_FRAG_SRC } from '../shaders/nebula.frag.js';

export class NebulaVisualizer {
  constructor(store) {
    this.store = store;
    this.program = null;
    this.ubo = null;
    this.eqTex = null;
    this.chromaTex = null;
    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;

    this.uboBuf = new ArrayBuffer(64);
    this.uboF32 = new Float32Array(this.uboBuf);
  }

  init(gl) {
    this.program = createProgram(gl, FULLSCREEN_VERT_SRC, NEBULA_FRAG_SRC);
    this.ubo = createStd140Ubo(gl, this.program, 'NebulaParams', 4, this.uboBuf.byteLength);

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_eqTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_chromaLiveTex'), 1);

    this.eqTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: MEL_BANDS,
      height: 1,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR
    });

    this.chromaTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: CHROMA_BINS,
      height: 1,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.REPEAT
    });

    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;
  }

  renderGl(gl, width, height) {
    if (!this.program) return false;
    const s = this.store;

    gl.useProgram(this.program);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 4, this.ubo);

    const needsUpload = this.lastSyncEpoch !== s.epoch || this.lastSyncFrame !== s.totalFrames;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.eqTex);
    if (needsUpload) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MEL_BANDS, 1, gl.RGBA, gl.UNSIGNED_BYTE, s.eqTexBytes);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.chromaTex);
    if (needsUpload) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CHROMA_BINS, 1, gl.RGBA, gl.UNSIGNED_BYTE, s.chromaLiveBytes);
      this.lastSyncEpoch = s.epoch;
      this.lastSyncFrame = s.totalFrames;
    }

    const f = this.uboF32;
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

    f[12] = s.latestFlux;
    f[13] = 0;
    f[14] = 0;
    f[15] = 0;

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
    ctx.fillText('NEBULA 3D · RAYMARCHED AURORA LIQUID CRYSTAL', 18, 16);

    if (s.detectedChord && s.detectedChord !== '--') {
      ctx.fillStyle = '#2ae8ff';
      ctx.fillText(`HARMONY  ${s.detectedChord}`, 18, 34);
    }
  }

  destroy(gl) {
    if (this.eqTex) gl.deleteTexture(this.eqTex);
    if (this.chromaTex) gl.deleteTexture(this.chromaTex);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
  }
}
