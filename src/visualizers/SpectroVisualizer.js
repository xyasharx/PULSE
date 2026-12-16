import { MEL_BANDS, SPECTRO_COLS, PAD_CSS } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import { SPECTRO_FRAG_SRC } from '../shaders/spectro.frag.js';

const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function hzToPitchLabel(hz) {
  if (hz < 20) return `${hz.toFixed(0)}Hz`;
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const note = PITCH_NAMES[((midi % 12) + 12) % 12];
  const oct = Math.floor(midi / 12) - 1;
  const freqTxt = hz >= 1000 ? `${(hz / 1000).toFixed(2)}k` : `${Math.round(hz)}`;
  return `${freqTxt}Hz (${note}${oct})`;
}

export class SpectroVisualizer {
  constructor(store) {
    this.store = store;
    this.program = null;
    this.ubo = null;
    this.spectroTex = null;
    this.eqTex = null;
    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;

    this.uboBuf = new ArrayBuffer(64);
    this.uboF32 = new Float32Array(this.uboBuf);
    this.uboI32 = new Int32Array(this.uboBuf);
  }

  init(gl) {
    this.program = createProgram(gl, FULLSCREEN_VERT_SRC, SPECTRO_FRAG_SRC);
    this.ubo = createStd140Ubo(gl, this.program, 'SpectroParams', 1, this.uboBuf.byteLength);

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_spectroTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_eqTex'), 1);

    this.spectroTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: SPECTRO_COLS,
      height: MEL_BANDS,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.REPEAT,
      wrapT: gl.CLAMP_TO_EDGE
    });

    this.eqTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA8,
      width: MEL_BANDS,
      height: 1
    });

    this.lastSyncEpoch = -1;
    this.lastSyncFrame = -1;
  }

  getLayout() {
    const s = this.store;
    const plotLeft = PAD_CSS.left;
    const plotRight = Math.max(plotLeft + 60, s.cssW - PAD_CSS.right);
    const plotTop = PAD_CSS.top;
    const plotBottom = Math.max(plotTop + 80, s.cssH - PAD_CSS.bottom);
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;
    const eqSplitY = plotBottom - plotH * 0.28;
    const wfTop = plotTop;
    const wfBottom = eqSplitY - 6;
    const eqTop = eqSplitY + 6;
    const eqBottom = plotBottom;
    return { plotLeft, plotRight, plotTop, plotBottom, plotW, plotH, eqSplitY, wfTop, wfBottom, eqTop, eqBottom };
  }

  renderGl(gl, width, height) {
    if (!this.program) return false;
    const s = this.store;
    const layout = this.getLayout();

    gl.useProgram(this.program);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, this.ubo);

    const epochMatch = this.lastSyncEpoch === s.epoch;
    const needsSync = !epochMatch || this.lastSyncFrame !== s.totalFrames;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.spectroTex);
    if (epochMatch && this.lastSyncFrame === s.totalFrames - 1 && s.totalFrames > 0) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, s.spectroHeadCol, 0, 1, MEL_BANDS, gl.RGBA, gl.UNSIGNED_BYTE, s.spectroColBytes);
    } else if (needsSync) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SPECTRO_COLS, MEL_BANDS, gl.RGBA, gl.UNSIGNED_BYTE, s.spectroGridBytes);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.eqTex);
    if (needsSync) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MEL_BANDS, 1, gl.RGBA, gl.UNSIGNED_BYTE, s.eqTexBytes);
      this.lastSyncEpoch = s.epoch;
      this.lastSyncFrame = s.totalFrames;
    }

    const dpr = s.dpr;
    const f = this.uboF32;
    const i = this.uboI32;

    f[0] = layout.plotLeft * dpr;
    f[1] = height - layout.plotBottom * dpr;
    f[2] = layout.plotRight * dpr;
    f[3] = height - layout.plotTop * dpr;

    f[4] = height - layout.eqSplitY * dpr;
    f[5] = dpr;
    f[6] = s.latestCentroidNorm;
    f[7] = s.onsetPulse;

    i[8] = s.spectroHeadCol;
    i[9] = s.spectroRecordedCols;
    i[10] = SPECTRO_COLS;
    i[11] = MEL_BANDS;

    f[12] = s.latestTonality;
    f[13] = s.latestBass;
    f[14] = 0;
    f[15] = 0;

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

    const freqs = [30, 80, 200, 500, 1200, 3500, 9000, 16000];
    const fMin = 30;
    const fMax = 16000;
    const logSpan = Math.log(fMax / fMin);

    ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5e7499';
    const axisX = layout.plotRight + 10;

    for (const fHz of freqs) {
      const norm = Math.log(fHz / fMin) / logSpan;
      const y = layout.wfBottom - norm * (layout.wfBottom - layout.wfTop);
      if (y < layout.wfTop + 6 || y > layout.wfBottom - 6) continue;
      ctx.fillText(fHz >= 1000 ? `${(fHz / 1000).toFixed(1)}k` : `${fHz}Hz`, axisX, y);
    }

    ctx.fillStyle = '#475c7d';
    ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('MEL', axisX, layout.wfTop + 10);
    ctx.fillText('EQ-64', axisX, layout.eqTop + 10);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#5c7296';
    const marks = [
      ['30Hz', 0.02],
      ['150Hz', 0.25],
      ['800Hz', 0.50],
      ['3.5kHz', 0.75],
      ['16kHz', 0.98]
    ];
    for (const [label, u] of marks) {
      ctx.fillText(label, layout.plotLeft + u * layout.plotW, layout.plotBottom + 8);
    }

    if (
      s.hoverActive &&
      s.hoverX >= layout.plotLeft &&
      s.hoverX <= layout.plotRight &&
      s.hoverY >= layout.plotTop &&
      s.hoverY <= layout.plotBottom
    ) {
      const mx = s.hoverX;
      const my = s.hoverY;
      ctx.save();
      ctx.strokeStyle = 'rgba(138, 173, 224, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(mx, layout.plotTop);
      ctx.lineTo(mx, layout.plotBottom);
      ctx.moveTo(layout.plotLeft, my);
      ctx.lineTo(layout.plotRight, my);
      ctx.stroke();
      ctx.restore();

      let hz = 0;
      if (my <= layout.wfBottom) {
        const norm = Math.max(0, Math.min(1, (layout.wfBottom - my) / Math.max(1, layout.wfBottom - layout.wfTop)));
        hz = fMin * Math.pow(fMax / fMin, norm);
      } else if (my >= layout.eqTop) {
        const norm = Math.max(0, Math.min(1, (mx - layout.plotLeft) / Math.max(1, layout.plotW)));
        hz = fMin * Math.pow(fMax / fMin, norm);
      }

      if (hz > 0) {
        const label = hzToPitchLabel(hz);
        const w = Math.max(96, label.length * 7 + 16);
        let cx = mx + 12;
        let cy = my - 26;
        if (cx + w > layout.plotRight - 4) cx = mx - w - 12;
        if (cy < layout.plotTop + 4) cy = my + 12;

        ctx.beginPath();
        ctx.roundRect(cx, cy, w, 22, 5);
        ctx.fillStyle = 'rgba(9, 15, 28, 0.92)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(42, 232, 255, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#2ae8ff';
        ctx.fillText(label, cx + w / 2, cy + 11);
      }
    }
  }

  destroy(gl) {
    if (this.spectroTex) gl.deleteTexture(this.spectroTex);
    if (this.eqTex) gl.deleteTexture(this.eqTex);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
  }
}
