import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Store, MEL_BANDS, CHROMA_BINS, COF_NOTE_NAMES } from '../src/state/Store.js';
import { DspPipeline } from '../src/audio/DspPipeline.js';

// Pure JS iterative Radix-2 Cooley-Tukey FFT matching Web Audio AnalyserNode's 1/N Blackman dBFS
function computeWebAudioLikeDbfs(frame) {
  const N = frame.length;
  const re = new Float64Array(N);
  const im = new Float64Array(N);

  for (let n = 0; n < N; n++) {
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * n) / N) + 0.08 * Math.cos((4 * Math.PI * n) / N);
    re[n] = frame[n] * w;
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < len >> 1; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + (len >> 1)] * wRe - im[i + j + (len >> 1)] * wIm;
        const vIm = re[i + j + (len >> 1)] * wIm + im[i + j + (len >> 1)] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + (len >> 1)] = uRe - vRe;
        im[i + j + (len >> 1)] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  const outDb = new Float32Array(N >> 1);
  for (let k = 0; k < outDb.length; k++) {
    const mag = Math.hypot(re[k], im[k]) / N;
    outDb[k] = mag > 1e-10 ? 20 * Math.log10(mag) : -Infinity;
  }
  return outDb;
}

function synthSupersaw(t, freqs, bright = 1.0) {
  let y = 0;
  for (const f of freqs) {
    y += 0.30 * Math.sin(2 * Math.PI * f * t)
      + 0.20 * bright * Math.sin(2 * Math.PI * 2 * f * t)
      + 0.14 * Math.pow(bright, 1.5) * Math.sin(2 * Math.PI * 3 * f * t);
  }
  return y / freqs.length;
}

describe('DspPipeline', () => {
  it('validates constructor arguments cleanly', () => {
    assert.throws(() => new DspPipeline(0, 2048), RangeError);
    assert.throws(() => new DspPipeline(44100, 32), RangeError);
  });

  it('produces zero velocity on digital silence and handles -Infinity FFT bins safely', () => {
    const store = new Store();
    const dsp = new DspPipeline(44100, 2048);
    const silentDb = new Float32Array(1024).fill(-Infinity);
    const silentPcm = new Float32Array(2048);

    const m = dsp.processFrame(silentDb, silentPcm, store, 1.0);
    assert.equal(m.vel, 0);
    assert.equal(m.bass, 0);
    assert.equal(m.mel, 0);
    assert.equal(m.flux, 0);
    assert.equal(Number.isFinite(store.logPrice), true);
  });

  it('escalates upward continuously without ceiling as EDM intensity & speed increase, and crashes on dropout', () => {
    const sr = 44100;
    const N = 2048;
    const hop = Math.floor(sr / 60);
    const store = new Store();
    const dsp = new DspPipeline(sr, N);
    const pcm = new Float32Array(N);

    const sectionMeanVel = {};
    const sections = [
      { name: 'intro', durSec: 2.0 },
      { name: 'buildup', durSec: 3.0 },
      { name: 'drop1', durSec: 3.0 },
      { name: 'climax2x', durSec: 3.0 },
      { name: 'dropout', durSec: 3.0 }
    ];

    let sampleClock = 0;
    for (const sec of sections) {
      const frames = Math.floor(sec.durSec * 60);
      let velSum = 0;

      for (let f = 0; f < frames; f++) {
        const p = f / frames;
        for (let i = 0; i < N; i++) {
          const t = (sampleClock + i) / sr;
          if (sec.name === 'intro') {
            pcm[i] = 0.14 * synthSupersaw(t, [174, 207, 261], 0.15);
          } else if (sec.name === 'buildup') {
            const rate = p < 0.5 ? 4 : 8;
            const sn = Math.exp(-((t * rate) % 1) * 10) * Math.sin(2 * Math.PI * 220 * t);
            pcm[i] = Math.tanh((0.25 + 0.45 * p) * synthSupersaw(t, [261, 349, 415, 523], 0.3 + 0.9 * p) + 0.35 * sn) * 0.82;
          } else if (sec.name === 'drop1') {
            const bp = t % 0.46875;
            const kick = 0.80 * Math.exp(-bp * 10) * Math.sin(2 * Math.PI * (48 + 110 * Math.exp(-bp * 32)) * bp);
            const lead = 0.50 * synthSupersaw(t, [261, 349, 415], 0.9);
            pcm[i] = Math.tanh((kick + lead) * 1.3) * 0.90;
          } else if (sec.name === 'climax2x') {
            const bp = t % 0.234375;
            const kick = 0.90 * Math.exp(-bp * 12) * Math.sin(2 * Math.PI * (52 + 130 * Math.exp(-bp * 35)) * bp);
            const arp = [523.25, 659.25, 783.99, 1046.5][Math.floor(t * 8.533) % 4];
            const lead = 0.65 * synthSupersaw(t, [349, 523, 698], 1.25) + 0.42 * synthSupersaw(t, [arp], 1.3);
            pcm[i] = Math.tanh((kick + lead) * 1.45) * 0.96;
          } else {
            pcm[i] = 0.14 * synthSupersaw(t, [174, 261], 0.15);
          }
        }

        const db = computeWebAudioLikeDbfs(pcm);
        const m = dsp.processFrame(db, pcm, store, 1.0);
        store.pushMarketFrame(m, sampleClock / sr, 1.0);
        velSum += m.vel;
        sampleClock += hop;
      }

      sectionMeanVel[sec.name] = velSum / frames;
    }

    assert.ok(sectionMeanVel.buildup > sectionMeanVel.intro, `Expected buildup (${sectionMeanVel.buildup}) > intro (${sectionMeanVel.intro})`);
    assert.ok(sectionMeanVel.drop1 > sectionMeanVel.buildup * 0.8, `Expected drop1 (${sectionMeanVel.drop1}) to sustain/climb after buildup (${sectionMeanVel.buildup})`);
    assert.ok(sectionMeanVel.climax2x > sectionMeanVel.drop1 * 1.3, `Expected faster 2x climax (${sectionMeanVel.climax2x}) > drop1 (${sectionMeanVel.drop1})`);
    assert.ok(sectionMeanVel.dropout < 0, `Expected negative dropout velocity (${sectionMeanVel.dropout})`);
  });

  it('detects C, G, E as top Circle-of-Fifths pitch classes on a C-major triad and fills 64 Mel bands', () => {
    const sr = 44100;
    const N = 2048;
    const store = new Store();
    const dsp = new DspPipeline(sr, N);
    const pcm = new Float32Array(N);

    for (let i = 0; i < N; i++) {
      const t = i / sr;
      pcm[i] = 0.3 * (
        Math.sin(2 * Math.PI * 261.63 * t) +
        Math.sin(2 * Math.PI * 329.63 * t) +
        Math.sin(2 * Math.PI * 392.00 * t)
      );
    }

    const db = computeWebAudioLikeDbfs(pcm);
    for (let k = 0; k < 5; k++) {
      dsp.processFrame(db, pcm, store, 1.0);
    }

    assert.equal(store.melLevels.length, MEL_BANDS);
    const melSum = store.melLevels.reduce((acc, v) => acc + v, 0);
    assert.ok(melSum > 1.0);

    const ranked = Array.from({ length: CHROMA_BINS }, (_, idx) => ({
      note: COF_NOTE_NAMES[idx],
      val: store.chromaCoF[idx]
    })).sort((a, b) => b.val - a.val);

    const top3Notes = new Set(ranked.slice(0, 3).map((x) => x.note));
    assert.deepEqual(top3Notes, new Set(['C', 'G', 'E']));
  });

  it('computes accurate stereo phase correlation (+1 mono, 0 quadrature, -1 inverted)', () => {
    const store = new Store();
    const dsp = new DspPipeline(44100, 2048);
    const N = 1024;
    const L = new Float32Array(N);
    const R = new Float32Array(N);

    // 1. In-phase mono
    for (let i = 0; i < N; i++) {
      const v = Math.sin((2 * Math.PI * i) / 64);
      L[i] = v;
      R[i] = v;
    }
    for (let k = 0; k < 20; k++) dsp.processStereoScope(L, R, store);
    assert.ok(store.stereoCorr > 0.98, `Expected +1.0 mono corr, got ${store.stereoCorr}`);
    assert.ok(store.stereoWidth < 0.05);

    // 2. Out-of-phase inverted stereo
    for (let i = 0; i < N; i++) R[i] = -L[i];
    for (let k = 0; k < 25; k++) dsp.processStereoScope(L, R, store);
    assert.ok(store.stereoCorr < -0.95, `Expected -1.0 inverted corr, got ${store.stereoCorr}`);
    assert.ok(store.stereoWidth > 0.95);

    // 3. Quadrature (cos / sin) -> 0 correlation
    for (let i = 0; i < N; i++) {
      L[i] = Math.sin((2 * Math.PI * i) / 64);
      R[i] = Math.cos((2 * Math.PI * i) / 64);
    }
    for (let k = 0; k < 30; k++) dsp.processStereoScope(L, R, store);
    assert.ok(Math.abs(store.stereoCorr) < 0.05, `Expected ~0.0 quadrature corr, got ${store.stereoCorr}`);
  });
});
