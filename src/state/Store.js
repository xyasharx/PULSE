export const CAP = 2400;
export const DEFAULT_VISIBLE = 360;
export const MIN_VISIBLE = 60;
export const MAX_VISIBLE = CAP;
export const MAX_CANDLES = 1024;
export const VOL_RATIO = 0.16;
export const PAD_CSS = Object.freeze({ left: 16, right: 80, top: 22, bottom: 30 });

export const MUSICAL_BANDS = 24;
export const MEL_BANDS = 64;
export const SPECTRO_COLS = 360;
export const CHROMA_BINS = 12;
export const CHROMA_RING_COLS = 180;
export const SCOPE_SAMPLES = 192;

export const STEP_MS = 1000 / 60;
export const LOG_START = Math.log(100.0);

export const COF_NOTE_NAMES = Object.freeze([
  'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'
]);

export class Store {
  constructor() {
    this.histLogPrice = new Float32Array(CAP);
    this.histEmaFast = new Float32Array(CAP);
    this.histEmaSlow = new Float32Array(CAP);
    this.histFlux = new Float32Array(CAP);
    this.histBass = new Float32Array(CAP);
    this.histInstEnergy = new Float32Array(CAP);
    this.histTimeSec = new Float32Array(CAP);
    this.historyTexData = new Float32Array(CAP * 4);
    this.candleTexData = new Float32Array(MAX_CANDLES * 2 * 4);

    // 64-band Mel spectrum + full 360x64 mirror grid
    this.melLevels = new Float32Array(MEL_BANDS);
    this.melPeaks = new Float32Array(MEL_BANDS);
    this.melFlux = new Float32Array(MEL_BANDS);
    this.spectroColBytes = new Uint8Array(MEL_BANDS * 4);
    this.spectroGridBytes = new Uint8Array(SPECTRO_COLS * MEL_BANDS * 4);
    this.eqTexBytes = new Uint8Array(MEL_BANDS * 4);
    this.spectroHeadCol = 0;
    this.spectroRecordedCols = 0;
    this.spectroDirtyCol = false;

    // 12-note Circle-of-Fifths Chromagram + full 180x12 mirror grid
    this.chromaCoF = new Float32Array(CHROMA_BINS);
    this.chromaPeaks = new Float32Array(CHROMA_BINS);
    this.chromaLiveBytes = new Uint8Array(CHROMA_BINS * 4);
    this.chromaColBytes = new Uint8Array(CHROMA_BINS * 4);
    this.chromaGridBytes = new Uint8Array(CHROMA_RING_COLS * CHROMA_BINS * 4);
    this.chromaHeadCol = 0;
    this.chromaRecordedCols = 0;
    this.chromaDirtyCol = false;
    this.detectedChord = '--';

    // Stereo vectorscope & triggered oscilloscope buffers
    this.scopeTexData = new Float32Array(SCOPE_SAMPLES * 4);
    this.stereoCorr = 1.0;
    this.stereoWidth = 0.0;
    this.peakDbL = -96.0;
    this.peakDbR = -96.0;
    this.scopeDirty = false;

    this.activeMode = 'market';
    this.hasTrack = false;
    this.trackTitle = '';
    this.candlePeriod = 6;
    this.sensitivityDrive = 1.15;
    this.volume = 0.85;
    this.muted = false;

    // Monotonic reset epoch so inactive visualizers always detect CLR/track switches
    this.epoch = 0;
    this.totalFrames = 0;
    this.logPrice = LOG_START;
    this.emaFast = LOG_START;
    this.emaSlow = LOG_START;
    this.onsetPulse = 0;
    this.audioPhase = 0;
    this.latestBass = 0;
    this.latestMel = 0;
    this.latestSpeed = 0;
    this.latestFlux = 0;
    this.latestCentroidNorm = 0;
    this.latestTonality = 0;

    // 2D Market Viewport
    this.visibleFrames = DEFAULT_VISIBLE;
    this.panFrames = 0;
    this.autoScaleY = true;
    this.isLogScale = false;
    this.refLog = LOG_START;
    this.viewMinDisp = 0.86;
    this.viewMaxDisp = 1.14;

    // 3D Orbit Camera
    this.camYaw = 0.0;
    this.camPitch = 0.25;
    this.camZoom = 1.0;
    this.camTargetYaw = 0.0;
    this.camTargetPitch = 0.25;
    this.camTargetZoom = 1.0;

    this.candles = [];
    this.firstBucket = 0;
    this.lastBucket = 0;
    this.liveFrames = 1;

    this.cssW = 1;
    this.cssH = 1;
    this.dpr = 1;

    this.marketDirty = true;
    this.needsRender = true;

    this.hoverActive = false;
    this.hoverX = 0;
    this.hoverY = 0;
    this.dragMode = null;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragLastX = 0;
    this.dragLastY = 0;
    this.dragTotalY = 0;
    this.isScrubbing = false;

    this.resetAll();
  }

  resetAll() {
    this.epoch += 1;

    this.histLogPrice.fill(LOG_START);
    this.histEmaFast.fill(LOG_START);
    this.histEmaSlow.fill(LOG_START);
    this.histFlux.fill(0);
    this.histBass.fill(0);
    this.histInstEnergy.fill(0);
    this.histTimeSec.fill(0);
    this.historyTexData.fill(0);
    this.candleTexData.fill(0);

    this.melLevels.fill(0);
    this.melPeaks.fill(0);
    this.melFlux.fill(0);
    this.spectroColBytes.fill(0);
    this.spectroGridBytes.fill(0);
    this.eqTexBytes.fill(0);
    this.spectroHeadCol = 0;
    this.spectroRecordedCols = 0;
    this.spectroDirtyCol = true;

    this.chromaCoF.fill(0);
    this.chromaPeaks.fill(0);
    this.chromaLiveBytes.fill(0);
    this.chromaColBytes.fill(0);
    this.chromaGridBytes.fill(0);
    this.chromaHeadCol = 0;
    this.chromaRecordedCols = 0;
    this.chromaDirtyCol = true;
    this.detectedChord = '--';

    this.scopeTexData.fill(0);
    this.stereoCorr = 1.0;
    this.stereoWidth = 0.0;
    this.peakDbL = -96.0;
    this.peakDbR = -96.0;
    this.scopeDirty = true;

    this.totalFrames = 0;
    this.logPrice = LOG_START;
    this.emaFast = LOG_START;
    this.emaSlow = LOG_START;
    this.onsetPulse = 0;
    this.audioPhase = 0;
    this.latestBass = 0;
    this.latestMel = 0;
    this.latestSpeed = 0;
    this.latestFlux = 0;
    this.latestCentroidNorm = 0;
    this.latestTonality = 0;

    this.panFrames = 0;
    this.autoScaleY = true;
    this.refLog = LOG_START;
    if (this.isLogScale) {
      this.viewMinDisp = LOG_START - 0.14;
      this.viewMaxDisp = LOG_START + 0.14;
    } else {
      this.viewMinDisp = 0.86;
      this.viewMaxDisp = 1.14;
    }

    this.candles = [];
    this.firstBucket = 0;
    this.lastBucket = 0;
    this.liveFrames = 1;
    this.marketDirty = true;
    this.needsRender = true;
  }

  resetCamera3D() {
    this.camTargetYaw = 0.0;
    this.camTargetPitch = 0.25;
    this.camTargetZoom = 1.0;
    this.needsRender = true;
  }

  updateCamera3D(dtScale) {
    const dYaw = this.camTargetYaw - this.camYaw;
    const dPitch = this.camTargetPitch - this.camPitch;
    const dZoom = this.camTargetZoom - this.camZoom;
    if (Math.abs(dYaw) < 1e-4 && Math.abs(dPitch) < 1e-4 && Math.abs(dZoom) < 1e-4) {
      this.camYaw = this.camTargetYaw;
      this.camPitch = this.camTargetPitch;
      this.camZoom = this.camTargetZoom;
      return false;
    }
    const alpha = 1 - Math.pow(1 - 0.18, dtScale);
    this.camYaw += alpha * dYaw;
    this.camPitch += alpha * dPitch;
    this.camZoom += alpha * dZoom;
    return true;
  }

  getMaxPanFrames() {
    const recorded = Math.min(this.totalFrames, CAP);
    return Math.max(0, recorded - 24);
  }

  pushMarketFrame(metrics, currentTimeSec, dtScale) {
    const { vel, instEnergy, bass, mel, speed, flux, centroidNorm, tonality } = metrics;

    this.logPrice += vel;

    const alphaFast = 1 - Math.pow(1 - 0.24, dtScale);
    const alphaSlow = 1 - Math.pow(1 - 0.07, dtScale);

    if (this.totalFrames === 0) {
      this.emaFast = this.logPrice;
      this.emaSlow = this.logPrice;
    } else {
      this.emaFast += alphaFast * (this.logPrice - this.emaFast);
      this.emaSlow += alphaSlow * (this.logPrice - this.emaSlow);
    }

    this.histLogPrice.copyWithin(0, 1);
    this.histEmaFast.copyWithin(0, 1);
    this.histEmaSlow.copyWithin(0, 1);
    this.histFlux.copyWithin(0, 1);
    this.histBass.copyWithin(0, 1);
    this.histInstEnergy.copyWithin(0, 1);
    this.histTimeSec.copyWithin(0, 1);

    const last = CAP - 1;
    this.histLogPrice[last] = this.logPrice;
    this.histEmaFast[last] = this.emaFast;
    this.histEmaSlow[last] = this.emaSlow;
    this.histFlux[last] = flux;
    this.histBass[last] = bass;
    this.histInstEnergy[last] = instEnergy;
    this.histTimeSec[last] = currentTimeSec;

    this.historyTexData.copyWithin(0, 4);
    const tailBase = (CAP - 1) * 4;
    this.historyTexData[tailBase] = this.logPrice;
    this.historyTexData[tailBase + 1] = this.emaFast;
    this.historyTexData[tailBase + 2] = this.emaSlow;
    this.historyTexData[tailBase + 3] = flux;

    this.totalFrames += 1;

    if (this.panFrames > 0) {
      this.panFrames = Math.min(this.getMaxPanFrames(), this.panFrames + 1);
    }

    const impact = Math.max(flux * 0.85, Math.max(0, vel) * 32.0 + bass * 0.22);
    this.onsetPulse = Math.max(this.onsetPulse, Math.min(1.0, impact));
    this.audioPhase += (0.004 + 0.038 * speed + 0.020 * bass) * dtScale;
    this.latestBass = bass;
    this.latestMel = mel;
    this.latestSpeed = speed;
    this.latestFlux = flux;
    this.latestCentroidNorm = centroidNorm;
    this.latestTonality = tonality;

    this.rebuildCandles();
    this.marketDirty = true;
    this.needsRender = true;
  }

  rebuildCandles() {
    const total = this.totalFrames;
    const K = this.candlePeriod;
    if (total === 0) {
      this.candles = [];
      this.candleTexData.fill(0);
      this.marketDirty = true;
      this.needsRender = true;
      return;
    }

    const recordedCap = Math.min(total, CAP);
    const newestAbs = total - 1;
    const oldestStoreAbs = Math.max(0, newestAbs - (recordedCap - 1));

    const firstBucket = Math.floor(oldestStoreAbs / K);
    const lastBucket = Math.floor(newestAbs / K);
    const liveFrames = newestAbs - lastBucket * K + 1;

    this.firstBucket = firstBucket;
    this.lastBucket = lastBucket;
    this.liveFrames = liveFrames;

    const candles = [];
    this.candleTexData.fill(0);

    for (let b = firstBucket; b <= lastBucket; b++) {
      const cIdx = b - firstBucket;
      if (cIdx >= MAX_CANDLES) break;

      const bStartAbs = b * K;
      const bEndAbs = Math.min(b * K + K - 1, newestAbs);
      const sAbs = Math.max(bStartAbs, oldestStoreAbs);

      const idxStart = (CAP - 1) - (newestAbs - sAbs);
      const idxEnd = (CAP - 1) - (newestAbs - bEndAbs);

      const open = this.histLogPrice[idxStart];
      const close = this.histLogPrice[idxEnd];
      let high = -Infinity;
      let low = Infinity;
      let bassSum = 0;
      let instMax = 0;
      let fluxMax = 0;
      const count = idxEnd - idxStart + 1;

      for (let j = idxStart; j <= idxEnd; j++) {
        const v = this.histLogPrice[j];
        if (v > high) high = v;
        if (v < low) low = v;
        bassSum += this.histBass[j];
        if (this.histInstEnergy[j] > instMax) instMax = this.histInstEnergy[j];
        if (this.histFlux[j] > fluxMax) fluxMax = this.histFlux[j];
      }

      const isLive = b === lastBucket;
      const centerAbs = isLive
        ? bStartAbs + (liveFrames - 1) * 0.5
        : bStartAbs + (K - 1) * 0.5;
      const halfWidthF = isLive
        ? Math.min(K * 0.34, liveFrames * 0.42)
        : K * 0.34;
      const relCenterF = centerAbs - newestAbs;
      const volNorm = Math.min(1.0, 0.50 * (bassSum / count) + 0.25 * instMax + 0.28 * fluxMax);

      candles.push({
        bucket: b,
        open,
        high,
        low,
        close,
        volNorm,
        relCenterF,
        halfWidthF,
        isLive,
        timeSec: this.histTimeSec[idxEnd],
        emaFast: this.histEmaFast[idxEnd],
        flux: fluxMax
      });

      const r0 = cIdx * 4;
      this.candleTexData[r0] = open;
      this.candleTexData[r0 + 1] = high;
      this.candleTexData[r0 + 2] = low;
      this.candleTexData[r0 + 3] = close;

      const r1 = (MAX_CANDLES + cIdx) * 4;
      this.candleTexData[r1] = relCenterF;
      this.candleTexData[r1 + 1] = halfWidthF;
      this.candleTexData[r1 + 2] = volNorm;
      this.candleTexData[r1 + 3] = isLive ? 1.0 : 0.0;
    }

    this.candles = candles;
    this.marketDirty = true;
    this.needsRender = true;
  }

  advanceSpectroColumn() {
    this.spectroHeadCol = (this.spectroHeadCol + 1) % SPECTRO_COLS;
    this.spectroRecordedCols = Math.min(SPECTRO_COLS, this.spectroRecordedCols + 1);

    for (let m = 0; m < MEL_BANDS; m++) {
      const lvl = Math.max(0, Math.min(1, this.melLevels[m]));
      const pk = Math.max(0, Math.min(1, this.melPeaks[m]));
      const flx = Math.max(0, Math.min(1, this.melFlux[m]));
      const b = m * 4;
      const cByte = Math.round(lvl * 255);
      const gByte = Math.round(Math.min(1, lvl * 0.7 + flx * 0.45) * 255);
      const pByte = Math.round(pk * 255);
      const fByte = Math.round(flx * 255);

      this.spectroColBytes[b] = cByte;
      this.spectroColBytes[b + 1] = gByte;
      this.spectroColBytes[b + 2] = fByte;
      this.spectroColBytes[b + 3] = 255;

      const gridBase = (m * SPECTRO_COLS + this.spectroHeadCol) * 4;
      this.spectroGridBytes[gridBase] = cByte;
      this.spectroGridBytes[gridBase + 1] = gByte;
      this.spectroGridBytes[gridBase + 2] = fByte;
      this.spectroGridBytes[gridBase + 3] = 255;

      this.eqTexBytes[b] = cByte;
      this.eqTexBytes[b + 1] = pByte;
      this.eqTexBytes[b + 2] = fByte;
      this.eqTexBytes[b + 3] = 255;
    }
    this.spectroDirtyCol = true;
  }

  advanceChromaColumn() {
    this.chromaHeadCol = (this.chromaHeadCol + 1) % CHROMA_RING_COLS;
    this.chromaRecordedCols = Math.min(CHROMA_RING_COLS, this.chromaRecordedCols + 1);

    for (let i = 0; i < CHROMA_BINS; i++) {
      const val = Math.max(0, Math.min(1, this.chromaCoF[i]));
      const pk = Math.max(0, Math.min(1, this.chromaPeaks[i]));
      const b = i * 4;
      const vByte = Math.round(val * 255);
      const pByte = Math.round(pk * 255);
      const gByte = Math.round(Math.min(1, val * this.latestTonality) * 255);
      const bByte = Math.round(Math.min(1, this.latestBass) * 255);

      this.chromaLiveBytes[b] = vByte;
      this.chromaLiveBytes[b + 1] = pByte;
      this.chromaLiveBytes[b + 2] = Math.round(Math.min(1, this.latestTonality) * 255);
      this.chromaLiveBytes[b + 3] = 255;

      this.chromaColBytes[b] = vByte;
      this.chromaColBytes[b + 1] = gByte;
      this.chromaColBytes[b + 2] = bByte;
      this.chromaColBytes[b + 3] = 255;

      const gridBase = (i * CHROMA_RING_COLS + this.chromaHeadCol) * 4;
      this.chromaGridBytes[gridBase] = vByte;
      this.chromaGridBytes[gridBase + 1] = gByte;
      this.chromaGridBytes[gridBase + 2] = bByte;
      this.chromaGridBytes[gridBase + 3] = 255;
    }
    this.chromaDirtyCol = true;
  }
}
