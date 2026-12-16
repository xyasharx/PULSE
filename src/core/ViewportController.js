import {
  CAP,
  DEFAULT_VISIBLE,
  MIN_VISIBLE,
  MAX_VISIBLE,
  VOL_RATIO,
  PAD_CSS,
  LOG_START
} from '../state/Store.js';

const NICE_LOG_STEPS = [0.005, 0.01, 0.02, 0.04, 0.05, 0.1, 0.2, 0.25, 0.5, 1.0, 2.0, 4.0, 8.0];
const TIME_GRID_STRIDES = [2, 4, 8, 16, 32, 64, 128];

export function getChartLayout(cssW, cssH) {
  const plotLeft = PAD_CSS.left;
  const plotRight = Math.max(plotLeft + 40, cssW - PAD_CSS.right);
  const plotTop = PAD_CSS.top;
  const plotBottom = Math.max(plotTop + 60, cssH - PAD_CSS.bottom);
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;
  const volSplitY = plotBottom - plotH * VOL_RATIO;
  const mainTop = plotTop;
  const mainBottom = volSplitY - 4;
  return { plotLeft, plotRight, plotTop, plotBottom, plotW, plotH, volSplitY, mainTop, mainBottom };
}

export function getPointerZone(x, y, layout) {
  if (x > layout.plotRight && y >= layout.plotTop && y <= layout.plotBottom) return 'y-axis';
  if (y > layout.plotBottom && x >= layout.plotLeft && x <= layout.plotRight) return 'x-axis';
  if (x >= layout.plotLeft && x <= layout.plotRight && y >= layout.plotTop && y <= layout.plotBottom) return 'plot';
  return 'other';
}

export function getNiceLinearStep(target) {
  if (!Number.isFinite(target) || target <= 0) return 1.0;
  const exp10 = Math.pow(10, Math.floor(Math.log10(target)));
  const frac = target / exp10;
  let nice;
  if (frac <= 1.0) nice = 1.0;
  else if (frac <= 2.0) nice = 2.0;
  else if (frac <= 2.5) nice = 2.5;
  else if (frac <= 5.0) nice = 5.0;
  else nice = 10.0;
  return nice * exp10;
}

export function formatRealPrice(p) {
  if (!Number.isFinite(p)) return '--';
  const ap = Math.abs(p);
  if (ap < 1e-9) return '0';
  const sign = p < 0 ? '-' : '';
  if (ap >= 1e9) return `${sign}${(ap / 1e9).toFixed(2)}B`;
  if (ap >= 1e6) return `${sign}${(ap / 1e6).toFixed(2)}M`;
  if (ap >= 1e4) return `${sign}${(ap / 1e3).toFixed(1)}K`;
  if (ap >= 1e3) return `${sign}${ap.toFixed(0)}`;
  if (ap >= 100) return `${sign}${ap.toFixed(1)}`;
  if (ap >= 1) return `${sign}${ap.toFixed(2)}`;
  if (ap >= 0.01) return `${sign}${ap.toFixed(3)}`;
  return `${sign}${ap.toExponential(2)}`;
}

export function formatLogPrice(logVal) {
  return formatRealPrice(Math.exp(Math.max(-30, Math.min(30, logVal))));
}

export function formatTime(sec, includeTenths = false) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  if (!includeTenths) return `${mm}:${ss}`;
  const tenths = Math.floor((sec % 1) * 10);
  return `${mm}:${ss}.${tenths}`;
}

export class ViewportController {
  constructor(store) {
    this.store = store;
  }

  logToDisplay(logVal) {
    if (this.store.isLogScale) return logVal;
    return Math.exp(Math.max(-12, Math.min(12, logVal - this.store.refLog)));
  }

  displayToRealPrice(dispVal) {
    if (this.store.isLogScale) return Math.exp(Math.max(-30, Math.min(30, dispVal)));
    return dispVal * Math.exp(this.store.refLog);
  }

  getGridStep() {
    const spanDisp = Math.max(1e-5, this.store.viewMaxDisp - this.store.viewMinDisp);
    if (this.store.isLogScale) {
      const target = spanDisp / 5.5;
      for (let k = 0; k < NICE_LOG_STEPS.length; k++) {
        if (NICE_LOG_STEPS[k] >= target) return NICE_LOG_STEPS[k];
      }
      return 8.0;
    }
    const refScale = Math.exp(this.store.refLog);
    const stepActual = getNiceLinearStep((spanDisp * refScale) / 5.5);
    return Math.max(1e-6, stepActual / refScale);
  }

  getTimeGridStride() {
    const visibleCandles = this.store.visibleFrames / this.store.candlePeriod;
    const target = visibleCandles / 10;
    for (let k = 0; k < TIME_GRID_STRIDES.length; k++) {
      if (TIME_GRID_STRIDES[k] >= target) return TIME_GRID_STRIDES[k];
    }
    return 128;
  }

  toggleScaleMode() {
    const s = this.store;
    if (s.isLogScale) {
      let newRef = s.refLog;
      if (Math.abs(s.viewMinDisp - newRef) > 8 || Math.abs(s.viewMaxDisp - newRef) > 8) {
        newRef = 0.5 * (s.viewMinDisp + s.viewMaxDisp);
      }
      s.viewMinDisp = Math.exp(Math.max(-12, s.viewMinDisp - newRef));
      s.viewMaxDisp = Math.exp(Math.min(12, s.viewMaxDisp - newRef));
      s.refLog = newRef;
      s.isLogScale = false;
    } else {
      const minPos = Math.max(1e-6, s.viewMinDisp);
      const maxPos = Math.max(minPos * 1.02, s.viewMaxDisp);
      s.viewMinDisp = s.refLog + Math.log(minPos);
      s.viewMaxDisp = s.refLog + Math.log(maxPos);
      s.isLogScale = true;
    }
    s.needsRender = true;
  }

  zoomX(factor, anchorU = 1.0) {
    const s = this.store;
    const oldVis = s.visibleFrames;
    const newVis = Math.max(MIN_VISIBLE, Math.min(MAX_VISIBLE, oldVis * factor));
    if (Math.abs(newVis - oldVis) < 0.01) return;

    if (s.panFrames > 0) {
      const anchorRelF = -s.panFrames - (1.0 - anchorU) * oldVis;
      const nextPan = -(anchorRelF + (1.0 - anchorU) * newVis);
      s.panFrames = Math.max(0, Math.min(s.getMaxPanFrames(), nextPan));
    }

    s.visibleFrames = newVis;
    s.needsRender = true;
  }

  zoomY(factor, anchorYRatio = 0.5) {
    const s = this.store;
    s.autoScaleY = false;
    const oldSpan = Math.max(1e-4, s.viewMaxDisp - s.viewMinDisp);
    const maxSpan = s.isLogScale ? 24.0 : 5000.0;
    const newSpan = Math.max(0.005, Math.min(maxSpan, oldSpan * factor));
    const anchorVal = s.viewMinDisp + anchorYRatio * oldSpan;
    let nextMin = anchorVal - anchorYRatio * newSpan;
    let nextMax = anchorVal + (1.0 - anchorYRatio) * newSpan;
    if (!s.isLogScale && nextMin < 0) {
      nextMin = 0;
      nextMax = Math.max(0.01, newSpan);
    }
    s.viewMinDisp = nextMin;
    s.viewMaxDisp = nextMax;
    s.needsRender = true;
  }

  panX(deltaFrames) {
    const s = this.store;
    if (s.totalFrames === 0) return;
    s.panFrames = Math.max(0, Math.min(s.getMaxPanFrames(), s.panFrames + deltaFrames));
    s.needsRender = true;
  }

  panY(deltaPixels, usableMainH) {
    const s = this.store;
    s.autoScaleY = false;
    const span = Math.max(1e-4, s.viewMaxDisp - s.viewMinDisp);
    const shift = (deltaPixels / Math.max(1, usableMainH)) * span;
    s.viewMinDisp += shift;
    s.viewMaxDisp += shift;
    s.needsRender = true;
  }

  snapToLiveEdge() {
    this.store.panFrames = 0;
    this.store.needsRender = true;
  }

  enableAutoY() {
    this.store.autoScaleY = true;
    this.store.needsRender = true;
  }

  resetXZoom() {
    this.store.visibleFrames = DEFAULT_VISIBLE;
    this.store.panFrames = 0;
    this.store.needsRender = true;
  }

  updateAutoRange(dtScale) {
    const s = this.store;
    if (!s.autoScaleY) return false;

    if (s.totalFrames === 0) {
      s.refLog = LOG_START;
      s.viewMinDisp = s.isLogScale ? LOG_START - 0.14 : 0.86;
      s.viewMaxDisp = s.isLogScale ? LOG_START + 0.14 : 1.14;
      return false;
    }

    const recorded = Math.min(s.totalFrames, CAP);
    const minValidIdx = CAP - recorded;
    const rightIdx = Math.min(CAP - 1, Math.round((CAP - 1) - s.panFrames));
    const leftIdx = Math.max(minValidIdx, Math.floor((CAP - 1) - s.panFrames - s.visibleFrames));

    let visLogMin = Infinity;
    let visLogMax = -Infinity;
    for (let i = leftIdx; i <= rightIdx; i++) {
      const v = s.histLogPrice[i];
      if (v < visLogMin) visLogMin = v;
      if (v > visLogMax) visLogMax = v;
    }
    if (!Number.isFinite(visLogMin) || !Number.isFinite(visLogMax)) {
      visLogMin = LOG_START - 0.05;
      visLogMax = LOG_START + 0.05;
    }

    if (s.isLogScale) {
      const rawSpan = Math.max(0.14, visLogMax - visLogMin);
      const pad = rawSpan * 0.13;
      const mid = 0.5 * (visLogMin + visLogMax);
      const tMin = Math.min(visLogMin - pad, mid - rawSpan * 0.5 - pad);
      const tMax = Math.max(visLogMax + pad, mid + rawSpan * 0.5 + pad);

      const dMin = tMin - s.viewMinDisp;
      const dMax = tMax - s.viewMaxDisp;
      if (Math.abs(dMin) < 1e-5 && Math.abs(dMax) < 1e-5) {
        s.viewMinDisp = tMin;
        s.viewMaxDisp = tMax;
        return false;
      }
      const aMin = dMin < 0 ? 1 - Math.pow(1 - 0.42, dtScale) : 1 - Math.pow(1 - 0.06, dtScale);
      const aMax = dMax > 0 ? 1 - Math.pow(1 - 0.42, dtScale) : 1 - Math.pow(1 - 0.06, dtScale);
      s.viewMinDisp += aMin * dMin;
      s.viewMaxDisp += aMax * dMax;
      return true;
    }

    const newRef = 0.5 * (visLogMin + visLogMax);
    const oldRef = s.refLog;
    if (newRef !== oldRef) {
      const rescale = Math.exp(Math.max(-12, Math.min(12, oldRef - newRef)));
      s.viewMinDisp *= rescale;
      s.viewMaxDisp *= rescale;
      s.refLog = newRef;
    }

    const loLin = Math.exp(Math.max(-12, visLogMin - newRef));
    const hiLin = Math.exp(Math.min(12, visLogMax - newRef));
    const rawSpan = Math.max(0.14, hiLin - loLin);
    const pad = rawSpan * 0.13;
    const midLin = 0.5 * (loLin + hiLin);
    const tMin = Math.max(0.01, Math.min(loLin - pad, midLin - rawSpan * 0.5 - pad));
    const tMax = Math.max(hiLin + pad, midLin + rawSpan * 0.5 + pad);

    const dMin = tMin - s.viewMinDisp;
    const dMax = tMax - s.viewMaxDisp;
    if (Math.abs(dMin) < 1e-5 && Math.abs(dMax) < 1e-5) {
      s.viewMinDisp = tMin;
      s.viewMaxDisp = tMax;
      return false;
    }

    const aMin = dMin < 0 ? 1 - Math.pow(1 - 0.42, dtScale) : 1 - Math.pow(1 - 0.06, dtScale);
    const aMax = dMax > 0 ? 1 - Math.pow(1 - 0.42, dtScale) : 1 - Math.pow(1 - 0.06, dtScale);
    s.viewMinDisp += aMin * dMin;
    s.viewMaxDisp += aMax * dMax;
    return true;
  }

  valToCanvasY(logVal, layout) {
    return this.dispToCanvasY(this.logToDisplay(logVal), layout);
  }

  dispToCanvasY(dispVal, layout) {
    const span = layout.mainBottom - layout.mainTop;
    const pad = span * 0.06;
    const range = Math.max(1e-5, this.store.viewMaxDisp - this.store.viewMinDisp);
    const normV = Math.max(-0.04, Math.min(1.04, (dispVal - this.store.viewMinDisp) / range));
    return (layout.mainBottom - pad) - normV * (span - 2 * pad);
  }

  canvasYToDisplay(y, layout) {
    const span = layout.mainBottom - layout.mainTop;
    const pad = span * 0.06;
    const usable = Math.max(1, span - 2 * pad);
    const normV = ((layout.mainBottom - pad) - y) / usable;
    const range = Math.max(1e-5, this.store.viewMaxDisp - this.store.viewMinDisp);
    return this.store.viewMinDisp + normV * range;
  }
}
