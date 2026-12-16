import { CAP, MAX_CANDLES, PAD_CSS } from '../state/Store.js';
import { createProgram, createStd140Ubo, createImmutableTexture2D } from '../core/GlUtils.js';
import { getChartLayout, formatRealPrice, formatLogPrice, formatTime } from '../core/ViewportController.js';
import { FULLSCREEN_VERT_SRC } from '../shaders/common.glsl.js';
import { MARKET_FRAG_SRC } from '../shaders/market.frag.js';

export class MarketVisualizer {
  constructor(store, viewport) {
    this.store = store;
    this.viewport = viewport;

    this.program = null;
    this.ubo = null;
    this.historyTex = null;
    this.candleTex = null;

    this.uboBuf = new ArrayBuffer(96);
    this.uboF32 = new Float32Array(this.uboBuf);
    this.uboI32 = new Int32Array(this.uboBuf);
  }

  init(gl) {
    this.program = createProgram(gl, FULLSCREEN_VERT_SRC, MARKET_FRAG_SRC);
    this.ubo = createStd140Ubo(gl, this.program, 'ChartParams', 0, this.uboBuf.byteLength);

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_historyTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, 'u_candleTex'), 1);

    this.historyTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA32F,
      width: CAP,
      height: 1,
      format: gl.RGBA,
      type: gl.FLOAT,
      initialData: this.store.historyTexData
    });

    this.candleTex = createImmutableTexture2D(gl, {
      internalFormat: gl.RGBA32F,
      width: MAX_CANDLES,
      height: 2,
      format: gl.RGBA,
      type: gl.FLOAT,
      initialData: this.store.candleTexData
    });
  }

  renderGl(gl, width, height) {
    if (!this.program) return false;
    const s = this.store;
    const layout = getChartLayout(s.cssW, s.cssH);
    const gridStep = this.viewport.getGridStep();
    const timeGridStride = this.viewport.getTimeGridStride();

    gl.useProgram(this.program);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.historyTex);
    if (s.marketDirty) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CAP, 1, gl.RGBA, gl.FLOAT, s.historyTexData);
    }

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.candleTex);
    if (s.marketDirty) {
      const cCount = Math.min(MAX_CANDLES, s.candles.length);
      if (cCount > 0) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cCount, 1, gl.RGBA, gl.FLOAT, s.candleTexData.subarray(0, cCount * 4));
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 1, cCount, 1, gl.RGBA, gl.FLOAT, s.candleTexData.subarray(MAX_CANDLES * 4, MAX_CANDLES * 4 + cCount * 4));
      }
      s.marketDirty = false;
    }

    const dpr = s.dpr;
    const f = this.uboF32;
    const i = this.uboI32;

    f[0] = layout.plotLeft * dpr;
    f[1] = height - layout.plotBottom * dpr;
    f[2] = layout.plotRight * dpr;
    f[3] = height - layout.plotTop * dpr;

    f[4] = width;
    f[5] = height;
    f[6] = height - layout.volSplitY * dpr;
    f[7] = dpr;

    f[8] = s.viewMinDisp;
    f[9] = s.viewMaxDisp;
    f[10] = gridStep;
    f[11] = s.onsetPulse;

    f[12] = s.visibleFrames;
    f[13] = s.panFrames;
    f[14] = s.refLog;
    f[15] = 0;

    i[16] = CAP;
    i[17] = Math.min(s.totalFrames, CAP);
    i[18] = s.candlePeriod;
    i[19] = Math.min(MAX_CANDLES, s.candles.length);

    i[20] = s.liveFrames;
    i[21] = ((s.lastBucket % timeGridStride) + timeGridStride) % timeGridStride;
    i[22] = timeGridStride;
    i[23] = s.isLogScale ? 1 : 0;

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.uboBuf);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  renderCanvas2DFallback(ctx, layout, gridStep) {
    const s = this.store;
    ctx.fillStyle = '#060a13';
    ctx.fillRect(0, 0, s.cssW, s.cssH);

    ctx.strokeStyle = 'rgba(26, 41, 64, 0.75)';
    ctx.lineWidth = 1;
    const firstTick = Math.ceil((s.viewMinDisp - 1e-6) / gridStep) * gridStep;
    let safety = 0;
    for (let v = firstTick; v <= s.viewMaxDisp + 1e-6 && safety < 24; v += gridStep, safety++) {
      const y = this.viewport.dispToCanvasY(v, layout);
      if (y < layout.mainTop || y > layout.mainBottom) continue;
      ctx.beginPath();
      ctx.moveTo(layout.plotLeft, y);
      ctx.lineTo(layout.plotRight, y);
      ctx.stroke();
    }
    ctx.strokeRect(layout.plotLeft, layout.plotTop, layout.plotW, layout.plotH);

    if (s.totalFrames === 0) return;

    const pxPerFrame = layout.plotW / s.visibleFrames;
    const slotPx = s.candlePeriod * pxPerFrame;
    const maxHw = Math.max(0.75, slotPx * 0.42);

    ctx.save();
    ctx.beginPath();
    ctx.rect(layout.plotLeft, layout.plotTop, layout.plotW, layout.plotH);
    ctx.clip();

    for (const c of s.candles) {
      const cu = 1.0 + (c.relCenterF + s.panFrames) / s.visibleFrames;
      if (cu < -0.05 || cu > 1.05) continue;
      const cx = layout.plotLeft + cu * layout.plotW;
      const hw = Math.max(0.75, Math.min(maxHw, c.halfWidthF * pxPerFrame));
      const col = c.close >= c.open ? '#00f5b8' : '#ff2e7e';

      const volH = Math.max(2, c.volNorm * (layout.plotBottom - (layout.volSplitY + 4)));
      ctx.fillStyle = c.close >= c.open ? 'rgba(0,245,184,0.35)' : 'rgba(255,46,126,0.35)';
      ctx.fillRect(cx - hw * 0.85, layout.plotBottom - volH, hw * 1.7, volH);

      const oy = this.viewport.valToCanvasY(c.open, layout);
      const cy = this.viewport.valToCanvasY(c.close, layout);
      const hy = this.viewport.valToCanvasY(c.high, layout);
      const ly = this.viewport.valToCanvasY(c.low, layout);

      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx, hy);
      ctx.lineTo(cx, ly);
      ctx.stroke();

      const bTop = Math.min(oy, cy);
      const bH = Math.max(2, Math.abs(cy - oy));
      ctx.fillStyle = c.close >= c.open ? 'rgba(0,245,184,0.42)' : 'rgba(255,46,126,0.45)';
      ctx.fillRect(cx - hw, bTop, hw * 2, bH);
      ctx.strokeRect(cx - hw, bTop, hw * 2, bH);
    }

    const recorded = Math.min(s.totalFrames, CAP);
    const minValidIdx = CAP - recorded;
    const rightIdx = Math.min(CAP - 1, Math.ceil((CAP - 1) - s.panFrames));
    const leftIdx = Math.max(minValidIdx, Math.floor((CAP - 1) - s.panFrames - s.visibleFrames));

    ctx.strokeStyle = '#2ae8ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let started = false;
    for (let i = leftIdx; i <= rightIdx; i++) {
      const relF = i - (CAP - 1);
      const cu = 1.0 + (relF + s.panFrames) / s.visibleFrames;
      const x = layout.plotLeft + cu * layout.plotW;
      const y = this.viewport.valToCanvasY(s.histEmaFast[i], layout);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  renderHud(ctx, glRendered) {
    const s = this.store;
    const layout = getChartLayout(s.cssW, s.cssH);
    const gridStep = this.viewport.getGridStep();
    const timeGridStride = this.viewport.getTimeGridStride();

    if (!glRendered) {
      this.renderCanvas2DFallback(ctx, layout, gridStep);
    }

    ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5e7499';

    const axisX = layout.plotRight + 10;
    const firstTick = Math.ceil((s.viewMinDisp - 1e-6) / gridStep) * gridStep;
    let safety = 0;
    for (let v = firstTick; v <= s.viewMaxDisp + 1e-6 && safety < 24; v += gridStep, safety++) {
      const y = this.viewport.dispToCanvasY(v, layout);
      if (y < layout.mainTop + 8 || y > layout.mainBottom - 8) continue;
      ctx.fillText(formatRealPrice(this.viewport.displayToRealPrice(v)), axisX, y);
    }

    ctx.fillStyle = '#475c7d';
    ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('VOL', axisX, layout.volSplitY + 12);
    ctx.fillText(`${s.isLogScale ? 'LOG' : 'LIN'}-${s.autoScaleY ? 'A' : 'M'}`, axisX, layout.plotTop + 10);

    if (s.totalFrames > 0) {
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#5c7296';

      let lastLabelX = -100;
      for (const c of s.candles) {
        if (((c.bucket % timeGridStride) + timeGridStride) % timeGridStride !== 0) continue;
        const cu = 1.0 + (c.relCenterF + s.panFrames) / s.visibleFrames;
        const cx = layout.plotLeft + cu * layout.plotW;
        if (cx < layout.plotLeft + 24 || cx > layout.plotRight - 20) continue;
        if (cx - lastLabelX < 56) continue;
        ctx.fillText(formatTime(c.timeSec), cx, layout.plotBottom + 8);
        lastLabelX = cx;
      }
    }

    if (s.totalFrames > 0) {
      const liveLog = s.histLogPrice[CAP - 1];
      const liveEma = s.histEmaFast[CAP - 1];
      const isBull = liveLog >= liveEma;
      const rawPillY = this.viewport.valToCanvasY(liveLog, layout);
      const clampedTop = layout.mainTop + 12;
      const clampedBot = layout.mainBottom - 12;
      const pillY = Math.max(clampedTop, Math.min(clampedBot, rawPillY));
      const offUp = rawPillY < clampedTop;
      const offDown = rawPillY > clampedBot;

      const pillW = PAD_CSS.right - 10;
      const pillH = 21;
      const pillX = layout.plotRight + 4;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pillX, pillY - pillH / 2, pillW, pillH, 4);
      ctx.fillStyle = isBull ? '#00f5b8' : '#ff2e7e';
      ctx.shadowColor = isBull ? 'rgba(0, 245, 184, 0.45)' : 'rgba(255, 46, 126, 0.45)';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.restore();

      ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#041017';
      const prefix = offUp ? '▲ ' : (offDown ? '▼ ' : '');
      ctx.fillText(prefix + formatLogPrice(liveLog), pillX + pillW / 2, pillY + 0.5);
    }

    if (
      !s.dragMode &&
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

      if (my <= layout.mainBottom) {
        const hoverDisp = this.viewport.canvasYToDisplay(my, layout);
        const pillW = PAD_CSS.right - 10;
        ctx.beginPath();
        ctx.roundRect(layout.plotRight + 4, my - 10, pillW, 20, 4);
        ctx.fillStyle = '#1b2b47';
        ctx.fill();
        ctx.strokeStyle = '#334d7a';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#d7e6ff';
        ctx.fillText(formatRealPrice(this.viewport.displayToRealPrice(hoverDisp)), layout.plotRight + 4 + pillW / 2, my + 0.5);
      }

      if (s.totalFrames > 0) {
        const u = (mx - layout.plotLeft) / layout.plotW;
        const relFrame = -s.panFrames - (1.0 - u) * s.visibleFrames;
        const recorded = Math.min(s.totalFrames, CAP);
        const firstVisRel = -(recorded - 1);

        if (relFrame >= firstVisRel - 0.5 && relFrame <= 0.5) {
          let closestCandle = null;
          let bestDist = Infinity;
          for (const c of s.candles) {
            const d = Math.abs(c.relCenterF - relFrame);
            if (d < bestDist) {
              bestDist = d;
              closestCandle = c;
            }
          }

          if (closestCandle) {
            const tStr = formatTime(closestCandle.timeSec, true);
            ctx.beginPath();
            ctx.roundRect(mx - 28, layout.plotBottom + 4, 56, 18, 4);
            ctx.fillStyle = '#1b2b47';
            ctx.fill();
            ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#e8f0fe';
            ctx.fillText(tStr, mx, layout.plotBottom + 13);

            const isBull = closestCandle.close >= closestCandle.open;
            const cardW = 204;
            const cardH = 92;
            let cardX = mx + 14;
            let cardY = my - cardH - 12;
            if (cardX + cardW > layout.plotRight - 8) cardX = mx - cardW - 14;
            if (cardY < layout.plotTop + 8) cardY = my + 14;

            ctx.save();
            ctx.beginPath();
            ctx.roundRect(cardX, cardY, cardW, cardH, 8);
            ctx.fillStyle = 'rgba(9, 15, 28, 0.92)';
            ctx.fill();
            ctx.strokeStyle = isBull ? 'rgba(0, 245, 184, 0.4)' : 'rgba(255, 46, 126, 0.4)';
            ctx.lineWidth = 1;
            ctx.stroke();

            const chgPct = (Math.exp(closestCandle.close - closestCandle.open) - 1) * 100;
            ctx.font = '700 10.5px "JetBrains Mono", ui-monospace, monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillStyle = isBull ? '#00f5b8' : '#ff2e7e';
            ctx.fillText(`${isBull ? '▲' : '▼'} ${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(1)}%  @${tStr}`, cardX + 10, cardY + 9);

            ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
            ctx.fillStyle = '#9bb0d1';
            const o = formatLogPrice(closestCandle.open);
            const h = formatLogPrice(closestCandle.high);
            const l = formatLogPrice(closestCandle.low);
            const cl = formatLogPrice(closestCandle.close);
            const em = formatLogPrice(closestCandle.emaFast);
            const fl = (closestCandle.flux * 100).toFixed(0);

            ctx.fillText(`O ${o.padEnd(6)} H ${h}`, cardX + 10, cardY + 30);
            ctx.fillText(`L ${l.padEnd(6)} C ${cl}`, cardX + 10, cardY + 47);
            ctx.fillStyle = '#2ae8ff';
            ctx.fillText(`EMA ${em.padEnd(6)} FLX ${fl}%`, cardX + 10, cardY + 66);
            ctx.restore();
          }
        }
      }
    }
  }

  destroy(gl) {
    if (this.historyTex) gl.deleteTexture(this.historyTex);
    if (this.candleTex) gl.deleteTexture(this.candleTex);
    if (this.ubo) gl.deleteBuffer(this.ubo);
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
  }
}
