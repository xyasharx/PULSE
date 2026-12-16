import { SCOPE_SAMPLES } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import { SCOPE_FRAG_SRC } from '../shaders/scope.frag.js';

export class ScopeVisualizer {
  constructor(store) {
    this.store = store;
    this.program = null;
    this.ubo = null;
    this.scopeTex = null;

    this.uboBuf = new ArrayBuffer(80);
    this.uboF32 = new Float32Array(this.uboBuf);
    this.uboI32 = new Int32Array(this.uboBuf);
  }

  init(gl) {
    this.program = createProgram(gl, FULLSCREEN_VERT_SRC, SCOPE_FRAG_SRC);
    this.ubo = createStd140Ubo(gl, this.program, 'ScopeParams', 3, this.uboBuf.byteLength);

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_scopeTex'), 0);

    this.scopeTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA32F,
      width: SCOPE_SAMPLES,
      height: 1,
      format: gl.RGBA,
      type: gl.FLOAT,
      initialData: this.store.scopeTexData
    });
  }

  getLayout() {
    const s = this.store;
    const pad = 18;
    const top = 34;
    const bottom = Math.max(top + 80, s.cssH - 44);
    const totalW = Math.max(120, s.cssW - pad * 2);
    const gonioW = Math.min(s.cssH - 80, totalW * 0.42);
    const gLeft = pad;
    const gRight = gLeft + Math.max(120, gonioW);
    const oLeft = gRight + 14;
    const oRight = Math.max(oLeft + 80, s.cssW - pad);
    return { gLeft, gRight, oLeft, oRight, top, bottom };
  }

  renderGl(gl, width, height) {
    if (!this.program) return false;
    const s = this.store;
    const layout = this.getLayout();

    gl.useProgram(this.program);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 3, this.ubo);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scopeTex);
    if (s.scopeDirty) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCOPE_SAMPLES, 1, gl.RGBA, gl.FLOAT, s.scopeTexData);
      s.scopeDirty = false;
    }

    const dpr = s.dpr;
    const f = this.uboF32;
    const i = this.uboI32;

    f[0] = layout.gLeft * dpr;
    f[1] = height - layout.bottom * dpr;
    f[2] = layout.gRight * dpr;
    f[3] = height - layout.top * dpr;

    f[4] = layout.oLeft * dpr;
    f[5] = height - layout.bottom * dpr;
    f[6] = layout.oRight * dpr;
    f[7] = height - layout.top * dpr;

    f[8] = width;
    f[9] = height;
    f[10] = dpr;
    f[11] = s.onsetPulse;

    f[12] = s.stereoCorr;
    f[13] = s.stereoWidth;
    f[14] = Math.max(0, (s.peakDbL + 60) / 60);
    f[15] = Math.max(0, (s.peakDbR + 60) / 60);

    i[16] = SCOPE_SAMPLES;
    i[17] = 0;
    i[18] = 0;
    i[19] = 0;

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboBuf);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  renderHud(ctx, glRendered) {
    const s = this.store;
    const layout = this.getLayout();

    if (!glRendered) {
      ctx.fillStyle = '#060a13';
      ctx.fillRect(0, 0, s.cssW, s.cssH);
    }

    ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#5e7499';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('STEREO GONIOMETER (45° M/S)', layout.gLeft, 14);
    ctx.fillText('TRIGGERED L/R OSCILLOSCOPE', layout.oLeft, 14);

    // Goniometer reticle labels (M, L, R)
    const gx = 0.5 * (layout.gLeft + layout.gRight);
    const gy = 0.5 * (layout.top + layout.bottom);
    const gr = 0.43 * Math.min(layout.gRight - layout.gLeft, layout.bottom - layout.top);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#6c84ab';
    ctx.fillText('+M', gx, gy - gr - 10);
    ctx.fillText('L', gx - gr * 0.78, gy - gr * 0.78);
    ctx.fillText('R', gx + gr * 0.78, gy - gr * 0.78);

    // Bottom phase correlation & L/R peak telemetry bar
    const barY = layout.bottom + 14;
    const corrPct = ((s.stereoCorr + 1) * 0.5);
    const barW = Math.min(220, layout.gRight - layout.gLeft - 40);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(layout.gLeft + 32, barY, barW, 6);
    ctx.fillStyle = s.stereoCorr >= 0 ? '#00f5b8' : '#ff2e7e';
    ctx.fillRect(layout.gLeft + 32 + corrPct * barW - 3, barY - 2, 6, 10);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#7e93b5';
    ctx.fillText('-1', layout.gLeft + 10, barY + 3);
    ctx.fillText('+1', layout.gLeft + 38 + barW, barY + 3);

    const widthPct = Math.round(s.stereoWidth * 100);
    const dbL = s.peakDbL > -90 ? `${s.peakDbL.toFixed(1)}dB` : '-∞';
    const dbR = s.peakDbR > -90 ? `${s.peakDbR.toFixed(1)}dB` : '-∞';
    ctx.fillStyle = '#a8bee0';
    ctx.fillText(
      `CORR ${s.stereoCorr.toFixed(2)}   WIDTH ${widthPct}%   L ${dbL}   R ${dbR}`,
      layout.oLeft,
      barY + 3
    );
  }

  destroy(gl) {
    if (this.scopeTex) gl.deleteTexture(this.scopeTex);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
  }
}
