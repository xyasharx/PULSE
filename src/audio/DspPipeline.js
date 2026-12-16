import {
  MUSICAL_BANDS,
  MEL_BANDS,
  CHROMA_BINS,
  SCOPE_SAMPLES,
  COF_NOTE_NAMES
} from '../state/Store.js';

const WEB_AUDIO_BLACKMAN_COMP = 4.76; // 1 / 0.21 restores unity magnitude from Web Audio 1/N Blackman FFT
const INV_SQRT2 = Math.SQRT1_2;

export class DspPipeline {
  constructor(sampleRate, fftSize) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new RangeError(`Invalid sampleRate: ${sampleRate}`);
    }
    if (!Number.isInteger(fftSize) || fftSize < 64) {
      throw new RangeError(`Invalid fftSize: ${fftSize}`);
    }

    this.sampleRate = sampleRate;
    this.fftSize = fftSize;
    this.binCount = fftSize >> 1;

    // Preallocated scratch buffers (zero GC pressure in render loop)
    this.magLinear = new Float32Array(this.binCount);
    this.binFreqsHz = new Float32Array(this.binCount);

    // 24 logarithmic bands for SuperFlux & unbounded momentum
    this.bandStarts = new Uint16Array(MUSICAL_BANDS);
    this.bandEnds = new Uint16Array(MUSICAL_BANDS);
    this.prevLogBands = new Float32Array(MUSICAL_BANDS);
    this.curLogBands = new Float32Array(MUSICAL_BANDS);

    // 64 Mel/Log bands for rolling spectrogram & equalizer
    this.melStarts = new Uint16Array(MEL_BANDS);
    this.melEnds = new Uint16Array(MEL_BANDS);
    this.prevMel = new Float32Array(MEL_BANDS);

    // 12-note Circle-of-Fifths lookup tables (55Hz .. 3520Hz)
    this.binCofIdx = new Int8Array(this.binCount);
    this.binCofWeight = new Float32Array(this.binCount);
    this.chromaScratch = new Float32Array(CHROMA_BINS);
    this.chromaSortedIdx = new Uint8Array(CHROMA_BINS);

    for (let i = 0; i < this.binCount; i++) {
      const f = (i * sampleRate) / fftSize;
      this.binFreqsHz[i] = f;
      if (f >= 55.0 && f <= 3520.0) {
        const midi = 69.0 + 12.0 * Math.log2(f / 440.0);
        const mRound = Math.round(midi);
        const delta = midi - mRound;
        const pc = ((mRound % 12) + 12) % 12;
        this.binCofIdx[i] = (pc * 7) % 12; // Circle of Fifths index
        this.binCofWeight[i] = Math.exp(-5.0 * delta * delta) / (1.0 + f / 1200.0);
      } else {
        this.binCofIdx[i] = -1;
        this.binCofWeight[i] = 0;
      }
    }

    const fMin = 30.0;
    const fMax = Math.min(14000.0, sampleRate * 0.45);
    for (let i = 0; i < MUSICAL_BANDS; i++) {
      const f0 = fMin * Math.pow(fMax / fMin, i / MUSICAL_BANDS);
      const f1 = fMin * Math.pow(fMax / fMin, (i + 1) / MUSICAL_BANDS);
      const b1 = Math.max(1, Math.min(this.binCount - 1, Math.floor((f0 * fftSize) / sampleRate)));
      const b2 = Math.max(b1, Math.min(this.binCount - 1, Math.ceil((f1 * fftSize) / sampleRate)));
      this.bandStarts[i] = b1;
      this.bandEnds[i] = b2;
    }

    const melMax = Math.min(16000.0, sampleRate * 0.47);
    for (let i = 0; i < MEL_BANDS; i++) {
      const f0 = fMin * Math.pow(melMax / fMin, i / MEL_BANDS);
      const f1 = fMin * Math.pow(melMax / fMin, (i + 1) / MEL_BANDS);
      const b1 = Math.max(1, Math.min(this.binCount - 1, Math.floor((f0 * fftSize) / sampleRate)));
      const b2 = Math.max(b1, Math.min(this.binCount - 1, Math.ceil((f1 * fftSize) / sampleRate)));
      this.melStarts[i] = b1;
      this.melEnds[i] = b2;
    }

    this.centroidStartBin = Math.max(1, Math.round((90 * fftSize) / sampleRate));
    this.centroidEndBin = Math.min(this.binCount - 1, Math.round((12000 * fftSize) / sampleRate));
    this.tonalStartBin = Math.max(1, Math.round((120 * fftSize) / sampleRate));
    this.tonalEndBin = Math.min(this.binCount - 1, Math.round((3800 * fftSize) / sampleRate));
    this.invTonalCount = 1 / Math.max(1, this.tonalEndBin - this.tonalStartBin + 1);

    this.metricsOut = {
      vel: 0,
      instEnergy: 0,
      bass: 0,
      mel: 0,
      speed: 0,
      flux: 0,
      centroidNorm: 0,
      tonality: 0
    };

    this.reset();
  }

  reset() {
    this.prevLogBands.fill(0);
    this.curLogBands.fill(0);
    this.prevMel.fill(0);

    this.velEma = 0;
    this.onsetRate = 0;
    this.streak = 0;
    this.eFast = null;
    this.eMed = null;
    this.eSlow = null;
    this.calmFloor = null;
    this.prevBright = null;
    this.bassSlow = 0;
    this.midSlow = 0;
    this.fluxSlow = 0;
  }

  processFrame(freqDb, timeFloats, store, dtScale = 1.0) {
    let sumSq = 0;
    for (let i = 0; i < timeFloats.length; i++) {
      const s = timeFloats[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / timeFloats.length);

    if (rms < 0.00025) {
      this.velEma *= Math.pow(0.70, dtScale);
      this.onsetRate *= Math.pow(0.92, dtScale);
      this.streak = Math.max(0, this.streak - 0.04 * dtScale);

      const melDecay = Math.pow(0.76, dtScale);
      const peakDecay = 0.008 * dtScale;
      for (let m = 0; m < MEL_BANDS; m++) {
        store.melLevels[m] *= melDecay;
        store.melFlux[m] = 0;
        store.melPeaks[m] = Math.max(store.melLevels[m], store.melPeaks[m] - peakDecay);
      }
      const chromaDecay = Math.pow(0.84, dtScale);
      for (let c = 0; c < CHROMA_BINS; c++) {
        store.chromaCoF[c] *= chromaDecay;
        store.chromaPeaks[c] = Math.max(store.chromaCoF[c], store.chromaPeaks[c] - peakDecay);
      }
      store.detectedChord = '--';

      this.metricsOut.vel = 0;
      this.metricsOut.instEnergy = 0;
      this.metricsOut.bass = 0;
      this.metricsOut.mel = 0;
      this.metricsOut.speed = Math.min(1, this.onsetRate * 0.25);
      this.metricsOut.flux = 0;
      this.metricsOut.centroidNorm = 0;
      this.metricsOut.tonality = 0;
      return this.metricsOut;
    }

    // 1. Convert dBFS -> linear magnitude compensating for Web Audio 1/N Blackman window
    for (let b = 0; b < this.binCount; b++) {
      const db = freqDb[b];
      this.magLinear[b] = Number.isFinite(db) && db > -100
        ? Math.pow(10, db * 0.05) * WEB_AUDIO_BLACKMAN_COMP
        : 0;
    }

    // 2. 24-Band SuperFlux + Parseval Band Power
    let subPowSq = 0;
    let melPowSq = 0;
    let hiPowSq = 0;

    for (let i = 0; i < MUSICAL_BANDS; i++) {
      const b1 = this.bandStarts[i];
      const b2 = this.bandEnds[i];
      let bandSq = 0;
      for (let b = b1; b <= b2; b++) {
        const m = this.magLinear[b];
        bandSq += m * m;
      }
      this.curLogBands[i] = Math.log1p(35.0 * Math.sqrt(bandSq));

      if (i < 6) subPowSq += bandSq;
      else if (i < 18) melPowSq += bandSq;
      else hiPowSq += bandSq;
    }

    let bassFluxSum = 0;
    let bassFluxMax = 0;
    let melFluxSum = 0;
    let melFluxMax = 0;

    for (let i = 0; i < MUSICAL_BANDS; i++) {
      let refMax = this.prevLogBands[i];
      if (i > 0 && this.prevLogBands[i - 1] > refMax) refMax = this.prevLogBands[i - 1];
      if (i + 1 < MUSICAL_BANDS && this.prevLogBands[i + 1] > refMax) refMax = this.prevLogBands[i + 1];

      const diff = Math.max(0, this.curLogBands[i] - refMax);
      if (i < 6) {
        bassFluxSum += diff;
        if (diff > bassFluxMax) bassFluxMax = diff;
      } else {
        melFluxSum += diff;
        if (diff > melFluxMax) melFluxMax = diff;
      }
    }
    this.prevLogBands.set(this.curLogBands);

    const bassEnergy = Math.sqrt(subPowSq);
    const melEnergy = Math.sqrt(melPowSq);
    const hiEnergy = Math.sqrt(hiPowSq);

    // 3. Sub-Band Wiener Entropy (Spectral Flatness -> Tonality)
    let arithSum = 0;
    let logPowSum = 0;
    for (let b = this.tonalStartBin; b <= this.tonalEndBin; b++) {
      const p = this.magLinear[b] * this.magLinear[b] + 1e-12;
      arithSum += p;
      logPowSum += Math.log(p);
    }
    const geomMean = Math.exp(logPowSum * this.invTonalCount);
    const arithMean = arithSum * this.invTonalCount;
    const flatness = Math.max(0, Math.min(1, geomMean / Math.max(1e-12, arithMean)));
    const tonality = Math.max(0.15, Math.min(1.0, 1.0 - flatness * 1.4));

    // 4. Spectral Centroid Brightness
    let centNum = 0;
    let centDen = 1e-12;
    for (let b = this.centroidStartBin; b <= this.centroidEndBin; b++) {
      const p = this.magLinear[b] * this.magLinear[b];
      centNum += this.binFreqsHz[b] * p;
      centDen += p;
    }
    const centroidHz = centNum / centDen;
    const bright = Math.max(0, Math.min(1, Math.log2(Math.max(90, centroidHz) / 180) / 4.8));
    if (this.prevBright === null) this.prevBright = bright;
    const brightDelta = (bright - this.prevBright) * tonality;
    this.prevBright += (bright - this.prevBright) * Math.min(1, 0.25 * dtScale);

    // 5. Uncapped Flux & Onset-Density Integrator + Escalation Momentum
    const bassFlux = bassFluxSum / 6 + 0.35 * bassFluxMax;
    const melFlux = melFluxSum / 18 + 0.55 * melFluxMax;
    const rawFlux = bassFlux * 0.90 + melFlux * 1.15;
    const transient = Math.tanh(rawFlux);

    const onsetDrive = Math.max(0, rawFlux - 0.03) * 0.42 + hiEnergy * 0.38;
    this.onsetRate = this.onsetRate * Math.pow(0.945, dtScale) + onsetDrive * dtScale;

    const eNow = (
      1.10 * Math.pow(rms, 0.88) +
      0.75 * bassEnergy +
      0.85 * (melEnergy + 1.15 * hiEnergy) +
      0.35 * (bright * Math.sqrt(melEnergy + hiEnergy + 1e-6)) +
      0.26 * this.onsetRate
    );

    if (this.eFast === null) {
      this.eFast = eNow;
      this.eMed = eNow;
      this.eSlow = eNow;
      this.calmFloor = Math.min(0.45, Math.max(0.08, eNow));
    }

    this.eFast += (eNow - this.eFast) * Math.min(1, 0.24 * dtScale);
    this.eMed += (eNow - this.eMed) * Math.min(1, 0.035 * dtScale);
    this.eSlow += (eNow - this.eSlow) * Math.min(1, 0.008 * dtScale);

    if (this.eMed < this.calmFloor) {
      this.calmFloor += (Math.max(0.06, this.eMed) - this.calmFloor) * Math.min(1, 0.02 * dtScale);
    } else {
      this.calmFloor += (this.eMed - this.calmFloor) * Math.min(1, 0.00010 * dtScale);
    }

    const excess = this.eMed - this.calmFloor;
    const macroAccel = this.eMed - this.eSlow;

    if (excess > 0.06 && macroAccel > -0.04) {
      this.streak = Math.min(2.5, this.streak + 0.0032 * Math.min(1.5, excess) * dtScale);
    } else {
      this.streak = Math.max(0, this.streak - 0.035 * dtScale);
    }

    const oscAlpha = Math.min(1, 0.08 * dtScale);
    this.bassSlow += oscAlpha * (bassEnergy - this.bassSlow);
    const bassOsc = Math.tanh((bassEnergy - this.bassSlow) * 3.5);

    const midTot = melEnergy + 0.85 * hiEnergy;
    this.midSlow += oscAlpha * (midTot - this.midSlow);
    const midOsc = Math.tanh((midTot - this.midSlow) * 3.5);

    this.fluxSlow += Math.min(1, 0.14 * dtScale) * (transient - this.fluxSlow);
    const fluxOsc = transient - this.fluxSlow;

    let trendDrive;
    if (Math.abs(excess) < 0.04 && Math.abs(macroAccel) < 0.04) {
      trendDrive = 0.0;
    } else if (excess >= 0) {
      trendDrive = excess * (0.00072 + 0.00050 * this.streak);
    } else {
      trendDrive = excess * 0.0035;
    }

    const accelDrive = macroAccel >= 0 ? macroAccel * 0.0042 : macroAccel * 0.0075;
    const beatOsc = bassOsc * 0.0085 + midOsc * 0.0055 + fluxOsc * 0.0085 + brightDelta * 0.022;

    const targetVel = (trendDrive + accelDrive + beatOsc) * store.sensitivityDrive;
    const velAlpha = Math.min(1, 0.52 * dtScale);
    this.velEma += velAlpha * (targetVel - this.velEma);

    // 6. 64-Band Mel Spectrum & Peak-Hold Caps
    this.computeMelBands(store, dtScale);

    // 7. 12-Bin Circle-of-Fifths Chromagram & Harmony Readout
    this.computeChromagram(store, dtScale);

    this.metricsOut.vel = this.velEma * dtScale;
    this.metricsOut.instEnergy = Math.min(1, eNow * 0.45);
    this.metricsOut.bass = Math.min(1, Math.tanh(bassEnergy * 1.65));
    this.metricsOut.mel = Math.min(1, Math.tanh((melEnergy + hiEnergy) * 1.45) * (0.35 + 0.65 * tonality));
    this.metricsOut.speed = Math.min(1, this.onsetRate * 0.28);
    this.metricsOut.flux = transient;
    this.metricsOut.centroidNorm = bright;
    this.metricsOut.tonality = tonality;
    return this.metricsOut;
  }

  computeMelBands(store, dtScale) {
    const smoothUp = 1 - Math.pow(1 - 0.65, dtScale);
    const smoothDown = 1 - Math.pow(1 - 0.22, dtScale);
    const peakGravity = 0.0055 * dtScale;

    for (let m = 0; m < MEL_BANDS; m++) {
      const b1 = this.melStarts[m];
      const b2 = this.melEnds[m];
      let powSq = 0;
      const count = b2 - b1 + 1;
      for (let b = b1; b <= b2; b++) {
        const mag = this.magLinear[b];
        powSq += mag * mag;
      }
      const rmsBand = Math.sqrt(powSq / count);
      const dbNorm = rmsBand > 1e-6
        ? Math.max(0, Math.min(1, (20 * Math.log10(rmsBand) + 64) / 58))
        : 0;

      const prev = store.melLevels[m];
      const alpha = dbNorm > prev ? smoothUp : smoothDown;
      const next = prev + alpha * (dbNorm - prev);
      store.melLevels[m] = next;
      store.melFlux[m] = Math.max(0, Math.min(1, (dbNorm - this.prevMel[m]) * 3.5));
      this.prevMel[m] = dbNorm;

      store.melPeaks[m] = next >= store.melPeaks[m]
        ? next
        : Math.max(next, store.melPeaks[m] - peakGravity);
    }
  }

  computeChromagram(store, dtScale) {
    this.chromaScratch.fill(0);
    for (let b = 2; b < this.binCount - 1; b++) {
      const cof = this.binCofIdx[b];
      if (cof < 0) continue;
      const m = this.magLinear[b];
      // Spectral peak emphasis suppresses flat noise bleed across adjacent semitones
      if (m >= this.magLinear[b - 1] * 0.65 && m >= this.magLinear[b + 1] * 0.65) {
        this.chromaScratch[cof] += m * m * this.binCofWeight[b];
      }
    }

    let maxVal = 0;
    let sumVal = 0;
    for (let i = 0; i < CHROMA_BINS; i++) {
      const v = Math.sqrt(this.chromaScratch[i]);
      this.chromaScratch[i] = v;
      if (v > maxVal) maxVal = v;
      sumVal += v;
    }

    const floor = (sumVal / CHROMA_BINS) * 0.55;
    const invMax = maxVal > 1e-5 ? 1 / maxVal : 0;
    const aUp = 1 - Math.pow(1 - 0.45, dtScale);
    const aDown = 1 - Math.pow(1 - 0.16, dtScale);
    const peakDecay = 0.006 * dtScale;

    for (let i = 0; i < CHROMA_BINS; i++) {
      const gated = Math.max(0, this.chromaScratch[i] - floor) * invMax;
      const shaped = Math.pow(Math.min(1, gated), 1.45);
      const prev = store.chromaCoF[i];
      const next = prev + (shaped > prev ? aUp : aDown) * (shaped - prev);
      store.chromaCoF[i] = next;
      store.chromaPeaks[i] = next >= store.chromaPeaks[i]
        ? next
        : Math.max(next, store.chromaPeaks[i] - peakDecay);
      this.chromaSortedIdx[i] = i;
    }

    // Identify top active notes cleanly (insertion sort on 12 indices)
    for (let i = 1; i < CHROMA_BINS; i++) {
      const key = this.chromaSortedIdx[i];
      const val = store.chromaCoF[key];
      let j = i - 1;
      while (j >= 0 && store.chromaCoF[this.chromaSortedIdx[j]] < val) {
        this.chromaSortedIdx[j + 1] = this.chromaSortedIdx[j];
        j--;
      }
      this.chromaSortedIdx[j + 1] = key;
    }

    const n0 = this.chromaSortedIdx[0];
    const n1 = this.chromaSortedIdx[1];
    const n2 = this.chromaSortedIdx[2];
    if (store.chromaCoF[n0] > 0.25) {
      const parts = [COF_NOTE_NAMES[n0]];
      if (store.chromaCoF[n1] > 0.42) parts.push(COF_NOTE_NAMES[n1]);
      if (store.chromaCoF[n2] > 0.48) parts.push(COF_NOTE_NAMES[n2]);
      store.detectedChord = parts.join(' · ');
    } else {
      store.detectedChord = '--';
    }
  }

  processStereoScope(leftSamples, rightSamples, store) {
    const n = Math.min(leftSamples.length, rightSamples.length);
    if (n === 0) return;

    // Detect silent right channel from mono source so vectorscope renders clean centered Mid trace
    let peakL = 0;
    let peakR = 0;
    let dotLR = 0;
    let sqL = 0;
    let sqR = 0;
    let sqM = 0;
    let sqS = 0;

    for (let i = 0; i < n; i++) {
      const l = leftSamples[i];
      const r = rightSamples[i];
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      if (al > peakL) peakL = al;
      if (ar > peakR) peakR = ar;
    }

    const monoFallback = peakR < 1e-6 && peakL > 1e-4;

    for (let i = 0; i < n; i++) {
      const l = leftSamples[i];
      const r = monoFallback ? l : rightSamples[i];
      dotLR += l * r;
      sqL += l * l;
      sqR += r * r;
      const m = (l + r) * INV_SQRT2;
      const s = (l - r) * INV_SQRT2;
      sqM += m * m;
      sqS += s * s;
    }

    const denom = Math.sqrt(sqL * sqR);
    const corr = denom > 1e-8 ? Math.max(-1, Math.min(1, dotLR / denom)) : 1.0;
    const rmsM = Math.sqrt(sqM / n);
    const rmsS = Math.sqrt(sqS / n);
    const width = (rmsM + rmsS) > 1e-7 ? Math.max(0, Math.min(1, rmsS / (rmsM + rmsS))) : 0;

    store.stereoCorr += 0.25 * (corr - store.stereoCorr);
    store.stereoWidth += 0.25 * (width - store.stereoWidth);
    store.peakDbL = peakL > 1e-5 ? Math.max(-96, Math.min(0, 20 * Math.log10(peakL))) : -96;
    store.peakDbR = (monoFallback ? peakL : peakR) > 1e-5
      ? Math.max(-96, Math.min(0, 20 * Math.log10(monoFallback ? peakL : peakR)))
      : -96;

    // Rising-edge zero-crossing trigger in first half of buffer to stabilize oscilloscope waveform
    let triggerIdx = 0;
    const searchLimit = Math.max(1, (n >> 1) - 1);
    for (let i = 1; i < searchLimit; i++) {
      const prev = leftSamples[i - 1] + (monoFallback ? leftSamples[i - 1] : rightSamples[i - 1]);
      const cur = leftSamples[i] + (monoFallback ? leftSamples[i] : rightSamples[i]);
      if (prev <= 0 && cur > 0) {
        triggerIdx = i;
        break;
      }
    }

    const oscSpan = Math.min(SCOPE_SAMPLES * 2, n - triggerIdx);
    const oscStep = Math.max(1, oscSpan / SCOPE_SAMPLES);
    const gonioStep = Math.max(1, n / SCOPE_SAMPLES);

    for (let i = 0; i < SCOPE_SAMPLES; i++) {
      const gi = Math.min(n - 1, Math.floor(i * gonioStep));
      const gL = leftSamples[gi];
      const gR = monoFallback ? gL : rightSamples[gi];
      const mid = (gL + gR) * INV_SQRT2;
      const side = (gL - gR) * INV_SQRT2;

      const oi = Math.min(n - 1, Math.floor(triggerIdx + i * oscStep));
      const tL = leftSamples[oi];
      const tR = monoFallback ? tL : rightSamples[oi];

      const base = i * 4;
      store.scopeTexData[base] = mid;
      store.scopeTexData[base + 1] = side;
      store.scopeTexData[base + 2] = tL;
      store.scopeTexData[base + 3] = tR;
    }

    store.scopeDirty = true;
  }
}
